import assert from "node:assert/strict";
import { after, before, describe, it } from "node:test";
import { prisma } from "./db.js";
import { startApp } from "./test-utils.js";

// Integration tests: need DATABASE_URL pointing at a migrated Postgres.

let t: Awaited<ReturnType<typeof startApp>>;

before(async () => {
  t = await startApp();
});

after(async () => {
  await t.close();
  await prisma.$disconnect();
});

describe("rooms REST", () => {
  it("creates a room and reports whether it exists", async () => {
    const id = await t.newRoom();
    assert.equal((await fetch(`${t.base}/api/rooms/${id}`)).status, 200);
    assert.equal((await fetch(`${t.base}/api/rooms/nope`)).status, 404);
  });
});

describe("realtime chat", () => {
  it("broadcasts messages to everyone in the room with increasing seq", async () => {
    const roomId = await t.newRoom();
    const a = await t.connect();
    const b = await t.connect();
    const aJoined = await a.join(roomId, "Alice");
    await b.join(roomId, "Bob");

    a.send({ type: "send_message", content: "hello" });
    a.send({ type: "send_message", content: "world" });
    const m1 = await b.next("message");
    const m2 = await b.next("message");
    assert.deepEqual([m1.message.seq, m2.message.seq], [1, 2]);
    assert.equal(m1.message.content, "hello");
    assert.equal(m1.message.participantId, aJoined.you.id);
    assert.equal((await a.next("message")).message.content, "hello");

    a.close();
    b.close();
  });

  it("rejects a duplicate nickname (case-insensitive) and unknown rooms", async () => {
    const roomId = await t.newRoom();
    const a = await t.connect();
    await a.join(roomId, "Alice");

    const b = await t.connect();
    b.send({ type: "join", roomId, nickname: "  alice " });
    assert.equal((await b.next("error")).code, "nickname_taken");

    const c = await t.connect();
    c.send({ type: "join", roomId: "missing", nickname: "Carol" });
    assert.equal((await c.next("error")).code, "room_not_found");

    [a, b, c].forEach((x) => x.close());
  });

  it("requires join before sending", async () => {
    const a = await t.connect();
    a.send({ type: "send_message", content: "hi" });
    assert.equal((await a.next("error")).code, "not_joined");
    a.close();
  });

  it("restores identity by token and replays only missed messages", async () => {
    const roomId = await t.newRoom();
    const a = await t.connect();
    const b = await t.connect();
    await a.join(roomId, "Alice");
    const bJoined = await b.join(roomId, "Bob");

    a.send({ type: "send_message", content: "one" });
    await b.next("message");
    b.close(); // Bob drops after seeing seq 1

    a.send({ type: "send_message", content: "two" });
    a.send({ type: "send_message", content: "three" });
    await a.next("message", 2);

    const b2 = await t.connect();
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
    const c = await t.connect();
    assert.equal((await c.join(roomId, "Carol")).messages.length, 3);

    [a, b2, c].forEach((x) => x.close());
  });

  it("shows presence changes (the AI is always online)", async () => {
    const roomId = await t.newRoom();
    const a = await t.connect();
    await a.join(roomId, "Alice");
    await a.next("participants");

    const b = await t.connect();
    await b.join(roomId, "Bob");
    const online = await a.next("participants");
    assert.deepEqual(online.participants.map((p) => [p.nickname, p.online]), [
      ["Assistant", true],
      ["Alice", true],
      ["Bob", true],
    ]);

    b.close();
    const offline = await a.next("participants");
    assert.deepEqual(offline.participants.map((p) => [p.nickname, p.online]), [
      ["Assistant", true],
      ["Alice", true],
      ["Bob", false],
    ]);
    a.close();
  });
});
