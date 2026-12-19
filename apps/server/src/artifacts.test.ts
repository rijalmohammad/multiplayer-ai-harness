import assert from "node:assert/strict";
import { afterEach, describe, it } from "node:test";
import type { ArtifactContentResponse, ClientEvent } from "@mah/shared";
import { normalizeFileName } from "./artifacts.js";
import type { AiProvider, AiRequest } from "./ai/provider.js";
import type { AiConfig } from "./ai/orchestrator.js";
import { startApp, type Client } from "./test-utils.js";

// The fake model "decides" what to do by calling the tools the server gives it,
// exactly like a real model would, so this exercises the real tool code.

type Script = (call: (tool: string, args: unknown) => Promise<string>, req: AiRequest) => AsyncGenerator<string>;

class ScriptedAi implements AiProvider {
  script: Script = async function* () {
    yield "Done.";
  };
  requests: AiRequest[] = [];
  toolResults: string[] = [];
  isConfigured() {
    return true;
  }
  async *stream(req: AiRequest) {
    this.requests.push(req);
    const call = async (name: string, args: unknown) => {
      const tool = req.tools?.find((t) => t.name === name);
      assert.ok(tool, `tool ${name} offered`);
      const out = await tool.execute(args);
      this.toolResults.push(out);
      return out;
    };
    yield* this.script(call, req);
  }
  async complete() {
    return "summary";
  }
}

const apps: Array<{ close(): Promise<void> }> = [];
afterEach(async () => {
  await Promise.all(apps.splice(0).map((a) => a.close()));
});

async function setup(aiConfig: Partial<AiConfig> = {}) {
  const ai = new ScriptedAi();
  const t = await startApp({ ai, aiConfig });
  apps.push(t);
  const roomId = await t.newRoom();
  const alice = await t.connect();
  const bob = await t.connect();
  const aliceJoin = await alice.join(roomId, "Alice");
  const bobJoin = await bob.join(roomId, "Bob");
  const say = (c: Client, content: string) => c.send({ type: "send_message", content });
  const get = async (path: string) => fetch(`${t.base}/api/rooms/${roomId}/artifacts/${path}`);
  return { ai, t, roomId, alice, bob, aliceId: aliceJoin.you.id, bobId: bobJoin.you.id, say, get };
}

describe("normalizeFileName", () => {
  it("adds the right extension and strips unsafe characters", () => {
    assert.equal(normalizeFileName("Project Plan", "MARKDOWN"), "Project Plan.md");
    assert.equal(normalizeFileName("plan.md", "MARKDOWN"), "plan.md");
    assert.equal(normalizeFileName("page", "HTML"), "page.html");
    assert.equal(normalizeFileName("page.htm", "HTML"), "page.htm");
    assert.equal(normalizeFileName("../../etc/passwd", "MARKDOWN"), "etc-passwd.md");
    assert.equal(normalizeFileName("<script>.md", "MARKDOWN"), "script-.md");
    assert.equal(normalizeFileName("  ...  ", "HTML"), null);
    assert.ok(normalizeFileName("x".repeat(200), "MARKDOWN")!.length <= 83);
  });
});

describe("files made by the AI", () => {
  it("creates a file on request, tells everyone, and records who asked", async () => {
    const { ai, alice, bob, aliceId, say } = await setup();
    ai.script = async function* (call) {
      await call("create_file", { name: "plan", type: "markdown", content: "# Plan\n\n- ship it" });
      yield "I wrote the plan for Alice.";
    };

    say(alice, "@Assistant write a plan");
    const activity = await bob.next("ai_activity");
    assert.equal(activity.text, "Writing plan…");
    const updated = await bob.next("artifact_updated");
    assert.equal(updated.action, "created");
    assert.equal(updated.artifact.name, "plan.md");
    assert.equal(updated.artifact.type, "MARKDOWN");
    assert.equal(updated.artifact.currentVersion, 1);
    assert.equal(updated.artifact.versions[0]!.requestedById, aliceId);
    assert.equal((await bob.next("ai_done")).message.content, "I wrote the plan for Alice.");
  });

  it("serves previews and downloads, and late joiners see existing files", async () => {
    const { ai, t, roomId, alice, say, get } = await setup();
    ai.script = async function* (call) {
      await call("create_file", { name: "site", type: "html", content: "<h1>Hello</h1><script>1</script>" });
      yield "Page ready.";
    };
    say(alice, "@Assistant make a page");
    const { artifact } = await alice.next("artifact_updated");
    await alice.next("ai_done");

    const body = (await (await get(artifact.id)).json()) as ArtifactContentResponse;
    assert.equal(body.content, "<h1>Hello</h1><script>1</script>");
    assert.equal(body.version, 1);

    const dl = await get(`${artifact.id}/download`);
    assert.equal(dl.status, 200);
    assert.match(dl.headers.get("content-type")!, /^text\/html/);
    assert.match(dl.headers.get("content-disposition")!, /^attachment; filename="site\.html"/);
    assert.equal(dl.headers.get("x-content-type-options"), "nosniff");
    assert.equal(dl.headers.get("content-security-policy"), "sandbox");
    assert.equal(await dl.text(), "<h1>Hello</h1><script>1</script>");

    const carol = await t.connect();
    const joined = await carol.join(roomId, "Carol");
    assert.deepEqual(joined.artifacts.map((a) => a.name), ["site.html"]);
  });

  it("edits create new versions attributed to whoever asked, and keep old ones", async () => {
    const { ai, alice, bob, aliceId, bobId, say, get } = await setup();
    ai.script = async function* (call) {
      await call("create_file", { name: "notes.md", type: "markdown", content: "v1 text" });
      yield "ok";
    };
    say(alice, "@Assistant start notes");
    const created = await alice.next("artifact_updated");
    await alice.next("ai_done");
    await bob.next("ai_done");

    ai.script = async function* (call) {
      await call("edit_file", { name: "notes", content: "v2 text" });
      yield "updated";
    };
    say(bob, "@Assistant please change the notes");
    const edited = await bob.next("artifact_updated", 1);
    assert.equal(edited.action, "edited");
    assert.equal(edited.artifact.currentVersion, 2);
    assert.deepEqual(edited.artifact.versions.map((v) => v.requestedById), [aliceId, bobId]);
    await bob.next("ai_done");

    // The model saw the current file and who made it.
    const prompt = ai.requests.at(-1)!.prompt;
    assert.match(prompt, /<file name="notes\.md" type="markdown" version="1" created_by="Alice" last_edited_by="Alice">\nv1 text\n<\/file>/);

    assert.equal(((await (await get(created.artifact.id)).json()) as ArtifactContentResponse).content, "v2 text");
    const old = (await (await get(`${created.artifact.id}?version=1`)).json()) as ArtifactContentResponse;
    assert.equal(old.content, "v1 text");
    const oldDl = await get(`${created.artifact.id}/download?version=1`);
    assert.match(oldDl.headers.get("content-disposition")!, /filename="notes-v1\.md"/);
  });

  it("returns tool problems to the model as text instead of failing the run", async () => {
    const { ai, alice, say } = await setup();
    ai.script = async function* (call) {
      await call("create_file", { name: "a.md", type: "markdown", content: "one" });
      await call("create_file", { name: "A", type: "markdown", content: "again" });
      await call("edit_file", { name: "missing.md", content: "x" });
      await call("edit_file", { name: "a.md", content: "one" });
      await call("create_file", { name: "empty.md", type: "markdown", content: "   " });
      await call("create_file", { name: "big.md", type: "markdown", content: "x".repeat(100_001) });
      yield "tried several things";
    };
    say(alice, "@Assistant do stuff");
    await alice.next("ai_done");
    assert.match(ai.toolResults[0]!, /^Created a\.md/);
    assert.match(ai.toolResults[1]!, /already exists/);
    assert.match(ai.toolResults[2]!, /no file named "missing\.md".*Existing files: a\.md/);
    assert.match(ai.toolResults[3]!, /No changes/);
    assert.match(ai.toolResults[4]!, /empty/i);
    assert.match(ai.toolResults[5]!, /too large/i);
    // Only the first call changed anything, so only one update was announced.
    assert.equal(alice.events.filter((e) => e.type === "artifact_updated").length, 1);
  });

  it("falls back to a summary of the tool work if the model says nothing", async () => {
    const { ai, alice, say } = await setup();
    ai.script = async function* (call) {
      await call("create_file", { name: "quiet", type: "markdown", content: "hi" });
    };
    say(alice, "@Assistant make a file silently");
    assert.equal((await alice.next("ai_done")).message.content, "Created quiet.md (v1).");
  });

  it("is read-only for clients: no write endpoints or events", async () => {
    const { t, roomId, alice, get } = await setup();
    alice.send({ type: "create_file", name: "x.md", content: "hack" } as unknown as ClientEvent);
    assert.equal((await alice.next("error")).code, "invalid_event");

    const put = await fetch(`${t.base}/api/rooms/${roomId}/artifacts/abc`, { method: "PUT", body: "x" });
    assert.equal(put.status, 404);
    assert.equal((await get("does-not-exist")).status, 404);
    assert.equal((await get("does-not-exist/download")).status, 404);
  });

  it("scopes files to their room and validates the version", async () => {
    const { ai, t, roomId, alice, say } = await setup();
    ai.script = async function* (call) {
      await call("create_file", { name: "private", type: "markdown", content: "secret" });
      yield "ok";
    };
    say(alice, "@Assistant make a file");
    const { artifact } = await alice.next("artifact_updated");
    await alice.next("ai_done");

    const otherRoom = await t.newRoom();
    const wrong = await fetch(`${t.base}/api/rooms/${otherRoom}/artifacts/${artifact.id}`);
    assert.equal(wrong.status, 404);

    const bad = await fetch(`${t.base}/api/rooms/${roomId}/artifacts/${artifact.id}?version=x`);
    assert.equal(bad.status, 400);
    const missing = await fetch(`${t.base}/api/rooms/${roomId}/artifacts/${artifact.id}?version=9`);
    assert.equal(missing.status, 404);
  });

  it("limits how many AI runs a room can start per minute", async () => {
    const { alice, say } = await setup({ maxRunsPerMinute: 2 });
    say(alice, "@Assistant one");
    await alice.next("ai_done");
    say(alice, "@Assistant two");
    await alice.next("ai_done");
    say(alice, "@Assistant three");
    assert.match((await alice.next("ai_error")).message, /lot of requests/i);
  });
});
