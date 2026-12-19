import http from "node:http";
import { WebSocketServer, type WebSocket } from "ws";
import { clientEventSchema, mentionsAi, type CreateRoomResponse, type ErrorCode } from "@mah/shared";
import { AiOrchestrator, type AiConfig } from "./ai/orchestrator.js";
import { createGatewayProvider, type AiProvider } from "./ai/provider.js";
import { KeyedQueue } from "./queue.js";
import { config, isOriginAllowed } from "./config.js";
import { Hub, send, type Conn } from "./hub.js";
import { getArtifactContent, listArtifacts } from "./artifacts.js";
import { appendMessage, createRoom, listParticipants, loadMessages, resolveParticipant, roomExists } from "./rooms.js";

const HEARTBEAT_MS = 30_000;
// Per connection: at most 10 chat messages per 10 seconds.
const RATE_WINDOW_MS = 10_000;
const RATE_MAX = 10;

function err(ws: WebSocket, code: ErrorCode, message: string) {
  send(ws, { type: "error", code, message });
}

export interface AppOptions {
  /** Defaults to the Vercel AI Gateway. Tests inject a fake. */
  ai?: AiProvider;
  aiConfig?: Partial<AiConfig>;
}

export function createAppServer(options: AppOptions = {}) {
  const hub = new Hub();
  const messageQueue = new KeyedQueue();
  const orchestrator = new AiOrchestrator(
    { hub, provider: options.ai ?? createGatewayProvider(), messageQueue, runQueue: new KeyedQueue() },
    options.aiConfig,
  );

  // ---------- HTTP (health + room REST) ----------
  const server = http.createServer(async (req, res) => {
    const origin = req.headers.origin;
    if (origin && isOriginAllowed(origin)) {
      res.setHeader("Access-Control-Allow-Origin", origin);
      res.setHeader("Vary", "Origin");
    }
    res.setHeader("Access-Control-Allow-Methods", "GET,POST,OPTIONS");
    res.setHeader("Access-Control-Allow-Headers", "Content-Type");

    const json = (status: number, body: unknown) => {
      res.writeHead(status, { "Content-Type": "application/json" });
      res.end(JSON.stringify(body));
    };

    try {
      const url = new URL(req.url ?? "/", "http://localhost");
      if (req.method === "OPTIONS") {
        res.writeHead(204);
        res.end();
      } else if (req.method === "GET" && url.pathname === "/health") {
        json(200, { ok: true });
      } else if (req.method === "POST" && url.pathname === "/api/rooms") {
        if (!isOriginAllowed(origin)) return json(403, { error: "origin_not_allowed" });
        const body: CreateRoomResponse = { roomId: await createRoom() };
        json(201, body);
      } else if (req.method === "GET" && /^\/api\/rooms\/[^/]+\/artifacts\/[^/]+(\/download)?$/.test(url.pathname)) {
        // Read-only. Files can only be written by the AI's tools on the server.
        const [, , , roomId = "", , artifactId = "", download] = url.pathname.split("/").map(decodeURIComponent);
        const versionParam = url.searchParams.get("version");
        const version = versionParam === null ? undefined : Number(versionParam);
        if (version !== undefined && !Number.isInteger(version)) return json(400, { error: "bad_version" });
        const file = await getArtifactContent(roomId, artifactId, version);
        if (!file) return json(404, { error: "not_found" });
        if (!download) return json(200, file);

        // Always an attachment (never rendered on the API origin), so HTML can't run here.
        const isHtml = file.artifact.type === "HTML";
        const base = file.artifact.name.replace(/\.[^.]+$/, "");
        const ext = file.artifact.name.slice(base.length);
        const filename = file.version === file.artifact.currentVersion ? file.artifact.name : `${base}-v${file.version}${ext}`;
        res.writeHead(200, {
          "Content-Type": `${isHtml ? "text/html" : "text/markdown"}; charset=utf-8`,
          "Content-Disposition": `attachment; filename="${filename.replace(/"/g, "")}"; filename*=UTF-8''${encodeURIComponent(filename)}`,
          "X-Content-Type-Options": "nosniff",
          "Content-Security-Policy": "sandbox",
          "Cache-Control": "no-store",
        });
        res.end(file.content);
      } else if (req.method === "GET" && /^\/api\/rooms\/[^/]+$/.test(url.pathname)) {
        const id = decodeURIComponent(url.pathname.split("/")[3] ?? "");
        (await roomExists(id)) ? json(200, { roomId: id }) : json(404, { error: "room_not_found" });
      } else {
        json(404, { error: "not_found" });
      }
    } catch (e) {
      console.error(e);
      json(500, { error: "internal" });
    }
  });

  // ---------- WebSocket ----------
  const wss = new WebSocketServer({
    server,
    path: "/ws",
    maxPayload: 16 * 1024,
    verifyClient: ({ origin }: { origin: string }) => isOriginAllowed(origin),
  });

  const alive = new WeakSet<WebSocket>();
  const heartbeat = setInterval(() => {
    for (const ws of wss.clients) {
      if (!alive.has(ws)) {
        ws.terminate();
        continue;
      }
      alive.delete(ws);
      ws.ping();
    }
  }, HEARTBEAT_MS);

  const broadcastParticipants = async (roomId: string) => {
    hub.broadcast(roomId, { type: "participants", participants: await listParticipants(roomId, hub) });
  };

  wss.on("connection", (ws) => {
    let conn: Conn | null = null;
    let joining = false;
    let sentAt: number[] = [];

    alive.add(ws);
    ws.on("pong", () => alive.add(ws));

    ws.on("message", async (raw) => {
      alive.add(ws);
      try {
        let parsed;
        try {
          parsed = clientEventSchema.safeParse(JSON.parse(raw.toString()));
        } catch {
          return err(ws, "invalid_event", "Malformed JSON");
        }
        if (!parsed.success) {
          return err(ws, "invalid_event", parsed.error.issues[0]?.message ?? "Invalid event");
        }
        const ev = parsed.data;

        if (ev.type === "join") {
          if (conn || joining) return err(ws, "already_joined", "Already joined");
          joining = true;
          try {
            const result = await resolveParticipant(ev);
            if (!result.ok) {
              return err(
                ws,
                result.code,
                result.code === "room_not_found" ? "Room not found" : "That nickname is already taken in this room",
              );
            }
            conn = {
              ws,
              roomId: ev.roomId,
              participantId: result.participant.id,
              nickname: result.participant.nickname,
            };
            hub.add(conn);
            send(ws, {
              type: "joined",
              roomId: ev.roomId,
              you: result.participant,
              participants: await listParticipants(ev.roomId, hub),
              messages: await loadMessages(ev.roomId, ev.lastSeq),
              artifacts: await listArtifacts(ev.roomId),
            });
            await broadcastParticipants(ev.roomId);
          } finally {
            joining = false;
          }
          return;
        }

        // send_message
        if (!conn) return err(ws, "not_joined", "Join a room first");
        const now = Date.now();
        sentAt = sentAt.filter((t) => now - t < RATE_WINDOW_MS);
        if (sentAt.length >= RATE_MAX) return err(ws, "rate_limited", "You're sending messages too fast");
        sentAt.push(now);

        // Save + broadcast one message at a time per room so everyone sees
        // them in seq order (handlers are async and would otherwise interleave).
        const { roomId, participantId, nickname } = conn;
        await messageQueue.run(roomId, async () => {
          const message = await appendMessage(roomId, participantId, ev.content);
          hub.broadcast(roomId, { type: "message", message });
          // The AI only speaks when mentioned. Its run is queued separately so chat never waits on it.
          if (mentionsAi(ev.content)) {
            orchestrator.trigger({ roomId, message, requesterId: participantId, requesterName: nickname });
          }
        });
      } catch (e) {
        console.error(e);
        err(ws, "internal", "Something went wrong");
      }
    });

    ws.on("close", () => {
      if (!conn) return;
      hub.remove(conn);
      broadcastParticipants(conn.roomId).catch((e) => console.error(e));
    });
  });

  const close = async () => {
    clearInterval(heartbeat);
    for (const ws of wss.clients) ws.terminate();
    await new Promise<void>((r) => wss.close(() => r()));
    await new Promise<void>((r) => server.close(() => r()));
  };

  return { server, close, port: config.port };
}
