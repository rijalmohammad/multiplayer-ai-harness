import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import type { MessageDTO, ParticipantDTO } from "@mah/shared";
import { dayKey, formatDay, formatTime } from "../lib/format";
import { Avatar } from "./Avatar";

type Row =
  | { kind: "day"; key: string; label: string }
  | { kind: "msg"; key: string; message: MessageDTO; first: boolean };

const GROUP_GAP_MS = 5 * 60_000;

function buildRows(messages: MessageDTO[]): Row[] {
  const rows: Row[] = [];
  let prev: MessageDTO | undefined;
  for (const m of messages) {
    const newDay = !prev || dayKey(prev.createdAt) !== dayKey(m.createdAt);
    if (newDay) rows.push({ kind: "day", key: `day-${m.seq}`, label: formatDay(m.createdAt) });
    const first =
      newDay ||
      prev!.participantId !== m.participantId ||
      Date.parse(m.createdAt) - Date.parse(prev!.createdAt) > GROUP_GAP_MS;
    rows.push({ kind: "msg", key: m.id, message: m, first });
    prev = m;
  }
  return rows;
}

export function MessageList({
  messages,
  participants,
  youId,
}: {
  messages: MessageDTO[];
  participants: ParticipantDTO[];
  youId?: string;
}) {
  const scroller = useRef<HTMLDivElement>(null);
  const stick = useRef(true);
  const seen = useRef(0);
  const [unread, setUnread] = useState(0);

  const names = useMemo(() => new Map(participants.map((p) => [p.id, p.nickname])), [participants]);
  const rows = useMemo(() => buildRows(messages), [messages]);

  const toBottom = (smooth = false) => {
    const el = scroller.current;
    if (el) el.scrollTo({ top: el.scrollHeight, behavior: smooth ? "smooth" : "auto" });
    setUnread(0);
  };

  useLayoutEffect(() => {
    const last = messages.at(-1);
    const added = messages.length - seen.current;
    seen.current = messages.length;
    if (!last) return;
    if (stick.current || last.participantId === youId) toBottom();
    else if (added > 0) setUnread((n) => n + added);
  }, [messages, youId]);

  // Keep pinned to the bottom when the viewport resizes (mobile keyboard).
  useEffect(() => {
    const onResize = () => stick.current && toBottom();
    window.addEventListener("resize", onResize);
    return () => window.removeEventListener("resize", onResize);
  }, []);

  const onScroll = () => {
    const el = scroller.current!;
    stick.current = el.scrollHeight - el.scrollTop - el.clientHeight < 80;
    if (stick.current) setUnread(0);
  };

  return (
    <div className="messages-wrap">
      <div className="messages" ref={scroller} onScroll={onScroll} role="log" aria-live="polite" aria-label="Messages">
        {rows.length === 0 && (
          <div className="empty">
            <p>No messages yet</p>
            <span className="muted">Say hi, and share the invite link so others can join.</span>
          </div>
        )}
        {rows.map((row) => {
          if (row.kind === "day") {
            return (
              <div key={row.key} className="day">
                <span>{row.label}</span>
              </div>
            );
          }
          const { message: m, first } = row;
          const mine = m.participantId === youId;
          const name = names.get(m.participantId) ?? "Unknown";
          return (
            <div key={row.key} className={`msg ${mine ? "mine" : ""} ${first ? "first" : ""}`}>
              {!mine && (first ? <Avatar name={name} /> : <span className="avatar-spacer" />)}
              <div className="bubble-col">
                {first && (
                  <div className="meta">
                    {!mine && <strong>{name}</strong>}
                    <time dateTime={m.createdAt}>{formatTime(m.createdAt)}</time>
                  </div>
                )}
                <div className="bubble">{m.content}</div>
              </div>
            </div>
          );
        })}
      </div>
      {unread > 0 && (
        <button className="btn btn-primary jump" onClick={() => toBottom(true)}>
          {unread} new message{unread > 1 ? "s" : ""} ↓
        </button>
      )}
    </div>
  );
}
