import assert from "node:assert/strict";
import { afterEach, describe, it } from "node:test";
import type { MessageDTO } from "@mah/shared";
import type { AiProvider, AiRequest } from "./ai/provider.js";
import type { AiConfig } from "./ai/orchestrator.js";
import { prisma } from "./db.js";
import { sleep, startApp } from "./test-utils.js";

// Uses a fake model: no network, no API key needed. Needs DATABASE_URL like the other tests.

class FakeAi implements AiProvider {
  configured = true;
  failWith: Error | null = null;
  delayMs = 0;
  chunks = ["Hello ", "from ", "Assistant."];
  streamCalls: AiRequest[] = [];
  summaryCalls: AiRequest[] = [];

  isConfigured() {
    return this.configured;
  }
  async *stream(req: AiRequest) {
    this.streamCalls.push(req);
    if (this.failWith) throw this.failWith;
    for (const c of this.chunks) {
      if (this.delayMs) await sleep(this.delayMs);
      yield c;
    }
  }
  async complete(req: AiRequest) {
    this.summaryCalls.push(req);
    return "SUMMARY-V" + this.summaryCalls.length;
  }
}

const apps: Array<{ close(): Promise<void> }> = [];
afterEach(async () => {
  await Promise.all(apps.splice(0).map((a) => a.close()));
});

async function setup(aiConfig: Partial<AiConfig> = {}) {
  const ai = new FakeAi();
  const t = await startApp({ ai, aiConfig });
  apps.push(t);
  const roomId = await t.newRoom();
  return { ai, t, roomId };
}

const say = (c: { send(e: never): void }, content: string) =>
  (c as { send(e: unknown): void }).send({ type: "send_message", content });

describe("AI participant", () => {
  it("is a named member of every new room", async () => {
    const { t, roomId } = await setup();
    const a = await t.connect();
    const joined = await a.join(roomId, "Alice");
    const assistant = joined.participants.find((p) => p.kind === "AI");
    assert.equal(assistant?.nickname, "Assistant");
    assert.equal(assistant?.online, true);

    // Humans can't take the AI's name.
    const b = await t.connect();
    b.send({ type: "join", roomId, nickname: "assistant" });
    assert.equal((await b.next("error")).code, "nickname_taken");
  });

  it("replies to everyone, streamed, only when mentioned", async () => {
    const { ai, t, roomId } = await setup();
    const a = await t.connect();
    const b = await t.connect();
    await a.join(roomId, "Alice");
    await b.join(roomId, "Bob");

    say(a, "just chatting with Bob, no AI needed");
    await b.next("message");
    await sleep(250);
    assert.equal(ai.streamCalls.length, 0);
    assert.equal(b.has("ai_start"), false);

    say(a, "hey @assistant, what is 2+2?");
    const start = await b.next("ai_start");
    const deltas: string[] = [];
    for (let i = 0; i < 3; i++) {
      // Deltas can be batched, so collect until the full text is in.
      if (deltas.join("") === "Hello from Assistant.") break;
      deltas.push((await b.next("ai_delta")).delta);
    }
    const done = await b.next("ai_done");

    assert.equal(deltas.join(""), "Hello from Assistant.");
    assert.equal(done.runId, start.runId);
    assert.equal(done.message.content, "Hello from Assistant.");
    assert.equal(done.message.participantId, start.participantId);
    // Alice sees the same thing.
    assert.equal((await a.next("ai_done")).message.content, "Hello from Assistant.");

    // And it is persisted: a late joiner sees it in history, authored by the AI.
    const c = await t.connect();
    const joined = await c.join(roomId, "Carol");
    const last = joined.messages.at(-1) as MessageDTO;
    assert.equal(last.content, "Hello from Assistant.");
    assert.equal(joined.participants.find((p) => p.id === last.participantId)?.kind, "AI");
  });

  it("knows who said what, including its own earlier replies", async () => {
    const { ai, t, roomId } = await setup();
    const a = await t.connect();
    const b = await t.connect();
    await a.join(roomId, "Alice");
    await b.join(roomId, "Bob");

    say(a, "I prefer tabs");
    say(b, "I prefer spaces");
    await a.next("message", 1);
    say(a, "@Assistant who prefers what?");
    await a.next("ai_done");

    const first = ai.streamCalls[0]!;
    assert.match(first.prompt, /\[Alice\]: I prefer tabs/);
    assert.match(first.prompt, /\[Bob\]: I prefer spaces/);
    assert.match(first.prompt, /Alice mentioned you/);
    assert.match(first.system, /replying to Alice/);
    assert.match(first.system, /Alice, Bob/);

    await b.next("ai_done"); // Bob also saw the first reply
    say(b, "@Assistant and what did you just say?");
    await b.next("ai_done");
    assert.match(ai.streamCalls[1]!.prompt, /\[Assistant\]: Hello from Assistant\./);
    assert.match(ai.streamCalls[1]!.system, /replying to Bob/);
  });

  it("handles one run at a time per room, in order", async () => {
    const { ai, t, roomId } = await setup();
    ai.delayMs = 40;
    const a = await t.connect();
    await a.join(roomId, "Alice");

    say(a, "@Assistant first");
    say(a, "@Assistant second");
    await a.next("ai_start");
    // The second run must not start until the first finished.
    assert.equal(a.has("ai_start"), false);
    const d1 = await a.next("ai_done");
    const s2 = await a.next("ai_start");
    const d2 = await a.next("ai_done");
    assert.ok(d2.message.seq > d1.message.seq);
    assert.notEqual(s2.runId, d1.runId);
    assert.equal(ai.streamCalls.length, 2);
  });

  it("tells the room when it is busy, missing a key, or fails", async () => {
    const { ai, t, roomId } = await setup({ maxPendingRuns: 1 });
    ai.delayMs = 60;
    const a = await t.connect();
    await a.join(roomId, "Alice");

    say(a, "@Assistant one");
    say(a, "@Assistant two");
    assert.match((await a.next("ai_error")).message, /busy/i);
    await a.next("ai_done");

    ai.configured = false;
    say(a, "@Assistant again");
    assert.match((await a.next("ai_error")).message, /AI_GATEWAY_API_KEY/);

    ai.configured = true;
    ai.failWith = new Error("boom");
    say(a, "@Assistant once more");
    await a.next("ai_start");
    assert.match((await a.next("ai_error")).message, /couldn't answer/i);
    assert.equal(a.has("ai_done"), false);
  });

  it("folds old messages into a rolling summary and sends summary + recent messages", async () => {
    // ~4 chars/token: a threshold of 30 tokens is crossed after a handful of messages.
    const { ai, t, roomId } = await setup({
      summaryTriggerTokens: 30,
      summaryHardTokens: 1_000_000,
      keepRecentMessages: 2,
    });
    const a = await t.connect();
    await a.join(roomId, "Alice");

    for (let i = 1; i <= 6; i++) say(a, `filler message number ${i}`);
    await a.next("message", 5);

    say(a, "@Assistant hello");
    await a.next("ai_done");

    // Summarization runs after the reply.
    let room = await prisma.room.findUniqueOrThrow({ where: { id: roomId } });
    for (let i = 0; i < 20 && room.summary === ""; i++) {
      await sleep(50);
      room = await prisma.room.findUniqueOrThrow({ where: { id: roomId } });
    }
    assert.equal(room.summary, "SUMMARY-V1");
    // 7 messages + Assistant's reply = 8; keep the last 2 verbatim, fold seq 1-6.
    assert.equal(room.summarizedUpToSeq, 6);
    assert.match(ai.summaryCalls[0]!.prompt, /\[Alice\]: filler message number 1/);
    assert.doesNotMatch(ai.summaryCalls[0]!.prompt, /@Assistant hello/);

    // The next reply gets the summary plus only the recent messages.
    say(a, "@Assistant what did I say earlier?");
    await a.next("ai_done");
    const prompt = ai.streamCalls[1]!.prompt;
    assert.match(prompt, /SUMMARY-V1/);
    assert.doesNotMatch(prompt, /filler message number 1\b/);
    assert.match(prompt, /@Assistant what did I say earlier\?/);
  });

  it("summarizes first when history is already over the hard limit", async () => {
    const { ai, t, roomId } = await setup({
      summaryTriggerTokens: 1_000_000,
      summaryHardTokens: 30,
      keepRecentMessages: 2,
    });
    const a = await t.connect();
    await a.join(roomId, "Alice");
    for (let i = 1; i <= 6; i++) say(a, `filler message number ${i}`);
    await a.next("message", 5);

    say(a, "@Assistant summarize please");
    await a.next("ai_done");
    assert.equal(ai.summaryCalls.length, 1, "summary should be built before the reply");
    assert.match(ai.streamCalls[0]!.prompt, /SUMMARY-V1/);
    assert.doesNotMatch(ai.streamCalls[0]!.prompt, /filler message number 1\b/);
  });
});
