import assert from "node:assert/strict";
import type { AddressInfo } from "node:net";
import WebSocket from "ws";
import type { ClientEvent, ServerEvent } from "@mah/shared";
import { createAppServer, type AppOptions } from "./server.js";

export const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

export async function startApp(options: AppOptions = {}) {
  const app = createAppServer(options);
  await new Promise<void>((r) => app.server.listen(0, r));
  const base = `http://localhost:${(app.server.address() as AddressInfo).port}`;

  const newRoom = async (): Promise<string> => {
    const res = await fetch(`${base}/api/rooms`, { method: "POST" });
    assert.equal(res.status, 201);
    return ((await res.json()) as { roomId: string }).roomId;
  };
  const connect = () => Client.connect(base);
  return { app, base, newRoom, connect, close: () => app.close() };
}

export class Client {
  events: ServerEvent[] = [];
  private waiters: Array<() => void> = [];

  private constructor(private ws: WebSocket) {
    ws.on("message", (d) => {
      this.events.push(JSON.parse(d.toString()));
      this.waiters.splice(0).forEach((w) => w());
    });
  }

  static async connect(base: string): Promise<Client> {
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

  /** Joins a room and resolves with the `joined` event. */
  async join(roomId: string, nickname: string) {
    this.send({ type: "join", roomId, nickname });
    return this.next("joined");
  }

  /** Removes and returns the first not-yet-consumed event of `type` (skipping `skip` matches). */
  async next<T extends ServerEvent["type"]>(
    type: T,
    skip = 0,
    timeoutMs = 3000,
  ): Promise<Extract<ServerEvent, { type: T }>> {
    const deadline = Date.now() + timeoutMs;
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

  has(type: ServerEvent["type"]): boolean {
    return this.events.some((e) => e.type === type);
  }
}
