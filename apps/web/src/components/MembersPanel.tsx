import type { ParticipantDTO } from "@mah/shared";
import { Avatar } from "./Avatar";

export function MembersPanel({
  participants,
  youId,
  open,
  onClose,
}: {
  participants: ParticipantDTO[];
  youId?: string;
  open: boolean;
  onClose: () => void;
}) {
  const sorted = [...participants].sort((a, b) => Number(b.online) - Number(a.online));
  return (
    <>
      <div className={`scrim ${open ? "open" : ""}`} onClick={onClose} aria-hidden="true" />
      <aside className={`members ${open ? "open" : ""}`} aria-label="Members">
        <div className="members-head">
          <h2>Members</h2>
          <button className="btn btn-ghost close-members" onClick={onClose} aria-label="Close members">
            ✕
          </button>
        </div>
        <ul>
          {sorted.map((p) => (
            <li key={p.id} className={p.online ? "" : "offline"}>
              <Avatar name={p.nickname} size={32} ai={p.kind === "AI"} />
              <span className="member-name">
                {p.nickname}
                {p.id === youId && <em> (you)</em>}
              </span>
              {p.kind === "AI" && <span className="ai-badge">AI</span>}
              <span className={`dot ${p.online ? "on" : ""}`} role="img" aria-label={p.online ? "online" : "offline"} />
            </li>
          ))}
        </ul>
      </aside>
    </>
  );
}
