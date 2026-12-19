import assert from "node:assert/strict";
import type { AddressInfo } from "node:net";
import { after, before, describe, it } from "node:test";
import WebSocket from "ws";
import type { ClientEvent, ServerEvent } from "@mah/shared";
import { prisma } from "./db.js";
import { createAppServer } from "./server.js";

// Integration tests: need DATABASE_URL pointing at a migrated Postgres.

const app = createAppServer();
let base = "";

class Client {
  events: ServerEvent[] = [];
  private waiters: Array<() => void> = [];
  constructor(private ws: WebSocket) {
    ws.on("message", (d) => {
      this.events.push(JSON.parse(d.toString()));
      this.waiters.splice(0).forEach((w) => w());
    });
  }
  static async connect(): Promise<Client> {
    const ws = new WebSocket(`${base.replace("http", "ws")}/ws`);
    await new Promise((r, j) => ws.once("open", r).once("error", j));
    return new Client(ws);
  }
  send(ev: ClientEvent) {
    this.ws.send(JSON.stringify(ev));
  }
  close() {
    this.ws.close();
  }
  async next<T extends ServerEvent["type"]>(type: T, skip = 0): Promise<Extract<ServerEvent, { type: T }>> {
    const deadline = Date.now() + 3000;
    let seen = 0;
    for (;;) {
      const idx = this.events.findIndex((e) => e.type === type);
      if (idx >= 0) {
        const [ev] = this.events.splice(idx, 1);
        if (seen++ >= skip) return ev as Extract<ServerEvent, { type: T }>;
        continue;
      }
      if (Date.now() > deadline) throw new Error(`timed out waiting for ${type}`);
      await new Promise<void>((r) => {
        this.waiters.push(r);
        setTimeout(r, 100);
      });
    }
  }
}

async function newRoom(): Promise<string> {
  const res = await fetch(`${base}/api/rooms`, { method: "POST" });
  assert.equal(res.status, 201);
  return ((await res.json()) as { roomId: string }).roomId;
}

before(async () => {
  await new Promise<void>((r) => app.server.listen(0, r));
  base = `http://localhost:${(app.server.address() as AddressInfo).port}`;
});

after(async () => {
  await app.close();
  await prisma.$disconnect();
});

describe("rooms REST", () => {
  it("creates a room and reports whether it exists", async () => {
    const id = await newRoom();
    assert.equal((await fetch(`${base}/api/rooms/${id}`)).status, 200);
    assert.equal((await fetch(`${base}/api/rooms/nope`)).status, 404);
  });
});

describe("realtime chat", () => {
  it("broadcasts messages to everyone in the room with increasing seq", async () => {
    const roomId = await newRoom();
    const a = await Client.connect();
    const b = await Client.connect();
    a.send({ type: "join", roomId, nickname: "Alice" });
    const aJoined = await a.next("joined");
    b.send({ type: "join", roomId, nickname: "Bob" });
    await b.next("joined");

    a.send({ type: "send_message", content: "hello" });
    a.send({ type: "send_message", content: "world" });
    const m1 = await b.next("message");
    const m2 = await b.next("message");
    assert.deepEqual([m1.message.seq, m2.message.seq], [1, 2]);
    assert.equal(m1.message.participantId, aJoined.you.id);
    assert.equal((await a.next("message")).message.content, "hello");

    a.close();
    b.close();
  });

  it("rejects a duplicate nickname (case-insensitive) and unknown rooms", async () => {
    const roomId = await newRoom();
    const a = await Client.connect();
    a.send({ type: "join", roomId, nickname: "Alice" });
    await a.next("joined");

    const b = await Client.connect();
    b.send({ type: "join", roomId, nickname: "  alice " });
    assert.equal((await b.next("error")).code, "nickname_taken");

    const c = await Client.connect();
    c.send({ type: "join", roomId: "missing", nickname: "Carol" });
    assert.equal((await c.next("error")).code, "room_not_found");

    [a, b, c].forEach((x) => x.close());
  });

  it("requires join before sending", async () => {
    const a = await Client.connect();
    a.send({ type: "send_message", content: "hi" });
    assert.equal((await a.next("error")).code, "not_joined");
    a.close();
  });

  it("restores identity by token and replays only missed messages", async () => {
    const roomId = await newRoom();
    const a = await Client.connect();
    const b = await Client.connect();
    a.send({ type: "join", roomId, nickname: "Alice" });
    await a.next("joined");
    b.send({ type: "join", roomId, nickname: "Bob" });
    const bJoined = await b.next("joined");

    a.send({ type: "send_message", content: "one" });
    await b.next("message");
    b.close(); // Bob drops after seeing seq 1

    a.send({ type: "send_message", content: "two" });
    a.send({ type: "send_message", content: "three" });
    await a.next("message", 2);

    const b2 = await Client.connect();
    b2.send({
      type: "join",
      roomId,
      nickname: "Bob",
      participantId: bJoined.you.id,
      token: bJoined.you.token,
      lastSeq: 1,
    });
    const rejoined = await b2.next("joined");
    assert.equal(rejoined.you.id, bJoined.you.id);
    assert.deepEqual(rejoined.messages.map((m) => m.content), ["two", "three"]);

    // A fresh join gets full history.
    const c = await Client.connect();
    c.send({ type: "join", roomId, nickname: "Carol" });
    assert.equal((await c.next("joined")).messages.length, 3);

    [a, b2, c].forEach((x) => x.close());
  });

  it("shows presence changes", async () => {
    const roomId = await newRoom();
    const a = await Client.connect();
    a.send({ type: "join", roomId, nickname: "Alice" });
    await a.next("joined");
    await a.next("participants");

    const b = await Client.connect();
    b.send({ type: "join", roomId, nickname: "Bob" });
    await b.next("joined");
    const online = await a.next("participants");
    assert.deepEqual(online.participants.map((p) => [p.nickname, p.online]), [["Alice", true], ["Bob", true]]);

    b.close();
    const offline = await a.next("participants");
    assert.deepEqual(offline.participants.map((p) => [p.nickname, p.online]), [["Alice", true], ["Bob", false]]);
    a.close();
  });
});
