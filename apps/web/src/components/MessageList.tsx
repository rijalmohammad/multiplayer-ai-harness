import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { AI_NAME, type MessageDTO, type ParticipantDTO } from "@mah/shared";
import { dayKey, formatDay, formatTime } from "../lib/format";
import type { StreamingReply } from "../hooks/useRoom";
import { Avatar } from "./Avatar";
import { Markdown } from "./Markdown";
import { MentionText } from "./MentionText";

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
  streaming,
}: {
  messages: MessageDTO[];
  participants: ParticipantDTO[];
  youId?: string;
  streaming: StreamingReply | null;
}) {
  const scroller = useRef<HTMLDivElement>(null);
  const stick = useRef(true);
  const seen = useRef(0);
  const [unread, setUnread] = useState(0);

  const names = useMemo(() => new Map(participants.map((p) => [p.id, p.nickname])), [participants]);
  const aiIds = useMemo(() => new Set(participants.filter((p) => p.kind === "AI").map((p) => p.id)), [participants]);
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

  // Follow the AI's reply as it grows, unless the reader scrolled up.
  useLayoutEffect(() => {
    if (streaming && stick.current) toBottom();
  }, [streaming?.text, streaming?.runId]);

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
            <span className="muted">
              Say hi and share the invite link. Mention <span className="mention">@{AI_NAME}</span> to ask the AI.
            </span>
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
          const isAi = aiIds.has(m.participantId);
          return (
            <div key={row.key} className={`msg ${mine ? "mine" : ""} ${isAi ? "from-ai" : ""} ${first ? "first" : ""}`}>
              {!mine && (first ? <Avatar name={name} ai={isAi} /> : <span className="avatar-spacer" />)}
              <div className="bubble-col">
                {first && (
                  <div className="meta">
                    {!mine && <strong>{name}</strong>}
                    {isAi && <span className="ai-badge">AI</span>}
                    <time dateTime={m.createdAt}>{formatTime(m.createdAt)}</time>
                  </div>
                )}
                <div className="bubble">{isAi ? <Markdown>{m.content}</Markdown> : <MentionText text={m.content} />}</div>
              </div>
            </div>
          );
        })}
        {streaming && (
          <div className="msg from-ai first" aria-busy="true">
            <Avatar name={names.get(streaming.participantId) ?? AI_NAME} ai />
            <div className="bubble-col">
              <div className="meta">
                <strong>{names.get(streaming.participantId) ?? AI_NAME}</strong>
                <span className="ai-badge">AI</span>
                <span>{streaming.activity ?? (streaming.text ? "typing…" : "thinking…")}</span>
              </div>
              <div className="bubble">
                {streaming.text ? <Markdown>{streaming.text}</Markdown> : (
                  <span className="dots" aria-label={`${AI_NAME} is thinking`}>
                    <i /><i /><i />
                  </span>
                )}
              </div>
            </div>
          </div>
        )}
      </div>
      {unread > 0 && (
        <button className="btn btn-primary jump" onClick={() => toBottom(true)}>
          {unread} new message{unread > 1 ? "s" : ""} ↓
        </button>
      )}
    </div>
  );
}
