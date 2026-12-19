import { useCallback, useEffect, useRef, useState } from "react";
import type { ArtifactDTO, ClientEvent, ErrorCode, MessageDTO, ParticipantDTO, ServerEvent } from "@mah/shared";
import { WS_URL } from "../lib/config";
import type { Identity } from "../lib/identity";

export type Status = "idle" | "connecting" | "online" | "reconnecting" | "failed";

export interface JoinInfo {
  nickname: string;
  participantId?: string;
  token?: string;
}

/** An AI reply being written right now (not saved yet). */
export interface StreamingReply {
  runId: string;
  participantId: string;
  text: string;
  /** e.g. "Writing plan.md…" while a file tool runs. */
  activity?: string;
}

export interface FileUpdate {
  action: "created" | "edited";
  artifact: ArtifactDTO;
  /** Changes on every update so the UI can react to repeats. */
  key: number;
}

export interface RoomError {
  code: ErrorCode;
  message: string;
}

/** Errors that retrying cannot fix. */
const FATAL: ErrorCode[] = ["room_not_found", "nickname_taken"];

function mergeMessages(prev: MessageDTO[], incoming: MessageDTO[]): MessageDTO[] {
  if (incoming.length === 0) return prev;
  const bySeq = new Map(prev.map((m) => [m.seq, m]));
  for (const m of incoming) bySeq.set(m.seq, m);
  return [...bySeq.values()].sort((a, b) => a.seq - b.seq);
}

/**
 * Owns the WebSocket for one room: joins, keeps messages/presence in state,
 * and reconnects with backoff, replaying anything missed via lastSeq.
 */
export function useRoom(roomId: string, join: JoinInfo | null, onIdentity: (identity: Identity) => void) {
  const [status, setStatus] = useState<Status>("idle");
  const [messages, setMessages] = useState<MessageDTO[]>([]);
  const [participants, setParticipants] = useState<ParticipantDTO[]>([]);
  const [you, setYou] = useState<Identity | null>(null);
  const [error, setError] = useState<RoomError | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [streaming, setStreaming] = useState<StreamingReply | null>(null);
  const [artifacts, setArtifacts] = useState<ArtifactDTO[]>([]);
  const [lastUpdate, setLastUpdate] = useState<FileUpdate | null>(null);

  const wsRef = useRef<WebSocket | null>(null);
  const onIdentityRef = useRef(onIdentity);
  onIdentityRef.current = onIdentity;

  useEffect(() => {
    if (!join) {
      setStatus("idle");
      return;
    }
    let disposed = false;
    let fatal = false;
    let attempt = 0;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let lastSeq: number | undefined;
    let cred = { participantId: join.participantId, token: join.token };

    setMessages([]);
    setParticipants([]);
    setYou(null);
    setError(null);
    setStreaming(null);
    setArtifacts([]);
    setLastUpdate(null);

    const connect = () => {
      setStatus(attempt === 0 ? "connecting" : "reconnecting");
      const ws = new WebSocket(WS_URL);
      wsRef.current = ws;

      ws.onopen = () => {
        const ev: ClientEvent = { type: "join", roomId, nickname: join.nickname, ...cred, lastSeq };
        ws.send(JSON.stringify(ev));
      };

      ws.onmessage = (e) => {
        const ev = JSON.parse(e.data as string) as ServerEvent;
        switch (ev.type) {
          case "joined": {
            attempt = 0;
            cred = { participantId: ev.you.id, token: ev.you.token };
            const identity: Identity = { participantId: ev.you.id, token: ev.you.token, nickname: ev.you.nickname };
            onIdentityRef.current(identity);
            setYou(identity);
            setParticipants(ev.participants);
            setArtifacts(ev.artifacts);
            setMessages((prev) => mergeMessages(prev, ev.messages));
            // Deltas missed while disconnected can't be recovered; the saved reply arrives via history.
            setStreaming(null);
            const last = ev.messages.at(-1)?.seq;
            if (last !== undefined) lastSeq = Math.max(lastSeq ?? 0, last);
            else lastSeq ??= 0;
            setStatus("online");
            break;
          }
          case "message":
            lastSeq = Math.max(lastSeq ?? 0, ev.message.seq);
            setMessages((prev) => mergeMessages(prev, [ev.message]));
            break;
          case "participants":
            setParticipants(ev.participants);
            break;
          case "ai_start":
            setStreaming({ runId: ev.runId, participantId: ev.participantId, text: "" });
            break;
          case "ai_delta":
            setStreaming((cur) => (cur && cur.runId === ev.runId ? { ...cur, text: cur.text + ev.delta } : cur));
            break;
          case "ai_activity":
            setStreaming((cur) => (cur && cur.runId === ev.runId ? { ...cur, activity: ev.text } : cur));
            break;
          case "artifact_updated":
            setArtifacts((prev) =>
              prev.some((a) => a.id === ev.artifact.id)
                ? prev.map((a) => (a.id === ev.artifact.id ? ev.artifact : a))
                : [...prev, ev.artifact],
            );
            setLastUpdate({ action: ev.action, artifact: ev.artifact, key: Date.now() });
            break;
          case "ai_done":
            lastSeq = Math.max(lastSeq ?? 0, ev.message.seq);
            setMessages((prev) => mergeMessages(prev, [ev.message]));
            setStreaming((cur) => (cur && cur.runId === ev.runId ? null : cur));
            break;
          case "ai_error":
            setNotice(ev.message);
            setStreaming((cur) => (cur && cur.runId === ev.runId ? null : cur));
            break;
          case "error":
            if (FATAL.includes(ev.code)) {
              fatal = true;
              setError({ code: ev.code, message: ev.message });
              setStatus("failed");
              ws.close();
            } else {
              setNotice(ev.message);
            }
            break;
        }
      };

      ws.onclose = () => {
        if (disposed || fatal || wsRef.current !== ws) return;
        setStatus("reconnecting");
        attempt += 1;
        timer = setTimeout(connect, Math.min(8000, 400 * 2 ** attempt));
      };
    };

    // Phones suspend sockets in the background: reconnect right away on return.
    const wake = () => {
      const ws = wsRef.current;
      if (disposed || fatal || document.visibilityState === "hidden") return;
      if (!ws || ws.readyState === WebSocket.CLOSING || ws.readyState === WebSocket.CLOSED) {
        clearTimeout(timer);
        connect();
      }
    };
    document.addEventListener("visibilitychange", wake);
    window.addEventListener("online", wake);

    connect();

    return () => {
      disposed = true;
      clearTimeout(timer);
      document.removeEventListener("visibilitychange", wake);
      window.removeEventListener("online", wake);
      const ws = wsRef.current;
      wsRef.current = null;
      ws?.close();
    };
  }, [roomId, join]);

  useEffect(() => {
    if (!notice) return;
    const t = setTimeout(() => setNotice(null), 4000);
    return () => clearTimeout(t);
  }, [notice]);

  const send = useCallback((content: string): boolean => {
    const ws = wsRef.current;
    if (!ws || ws.readyState !== WebSocket.OPEN) return false;
    const ev: ClientEvent = { type: "send_message", content };
    ws.send(JSON.stringify(ev));
    return true;
  }, []);

  return { status, messages, participants, you, error, notice, streaming, artifacts, lastUpdate, send };
}
