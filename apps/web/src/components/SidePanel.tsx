import { useEffect, useMemo, useRef } from "react";
import { AI_NAME, type ArtifactDTO, type ParticipantDTO } from "@mah/shared";
import { useEscape } from "../hooks/useEscape";
import { formatRelative } from "../lib/format";
import { Avatar } from "./Avatar";

export type SideTab = "members" | "files";

interface Props {
  participants: ParticipantDTO[];
  artifacts: ArtifactDTO[];
  youId?: string;
  tab: SideTab;
  onTab: (tab: SideTab) => void;
  /** Mobile drawer state. On wide screens the panel is always visible. */
  open: boolean;
  onClose: () => void;
  openFileId: string | null;
  onOpenFile: (id: string) => void;
}

function FileIcon({ type }: { type: ArtifactDTO["type"] }) {
  return (
    <span className={`file-icon ${type === "HTML" ? "html" : "md"}`} aria-hidden="true">
      {type === "HTML" ? "</>" : "MD"}
    </span>
  );
}

export function SidePanel(p: Props) {
  const names = useMemo(() => new Map(p.participants.map((x) => [x.id, x.nickname])), [p.participants]);
  const sortedMembers = useMemo(
    () => [...p.participants].sort((a, b) => Number(b.online) - Number(a.online)),
    [p.participants],
  );
  const files = useMemo(
    () => [...p.artifacts].sort((a, b) => Date.parse(b.updatedAt) - Date.parse(a.updatedAt)),
    [p.artifacts],
  );

  const closeRef = useRef<HTMLButtonElement>(null);
  useEscape(p.open, p.onClose);
  useEffect(() => {
    if (p.open) closeRef.current?.focus();
  }, [p.open]);

  return (
    <>
      <div className={`scrim ${p.open ? "open" : ""}`} onClick={p.onClose} aria-hidden="true" />
      <aside className={`members ${p.open ? "open" : ""}`} aria-label="Room sidebar">
        <div className="side-head">
          <div className="tabs" role="tablist" aria-label="Sidebar">
            {(["members", "files"] as const).map((t) => (
              <button
                key={t}
                role="tab"
                id={`tab-${t}`}
                aria-selected={p.tab === t}
                aria-controls={`panel-${t}`}
                className={p.tab === t ? "active" : ""}
                onClick={() => p.onTab(t)}
              >
                {t === "members" ? "Members" : "Files"}
                <span className="tab-count">{t === "members" ? p.participants.length : p.artifacts.length}</span>
              </button>
            ))}
          </div>
          <button ref={closeRef} className="btn btn-ghost close-members" onClick={p.onClose} aria-label="Close sidebar">
            ✕
          </button>
        </div>

        {p.tab === "members" ? (
          <ul role="tabpanel" id="panel-members" aria-labelledby="tab-members" className="side-list">
            {sortedMembers.map((m) => (
              <li key={m.id} className={m.online ? "" : "offline"}>
                <Avatar name={m.nickname} size={32} ai={m.kind === "AI"} />
                <span className="member-name">
                  {m.nickname}
                  {m.id === p.youId && <em> (you)</em>}
                </span>
                {m.kind === "AI" && <span className="ai-badge">AI</span>}
                <span className={`dot ${m.online ? "on" : ""}`} role="img" aria-label={m.online ? "online" : "offline"} />
              </li>
            ))}
          </ul>
        ) : (
          <div role="tabpanel" id="panel-files" aria-labelledby="tab-files" className="side-scroll">
            {files.length === 0 ? (
              <div className="side-empty">
                <p>No files yet</p>
                <span className="muted">
                  Ask <span className="mention">@{AI_NAME}</span> to write something, like a plan, a report or a web page.
                  Everyone can preview and download it.
                </span>
              </div>
            ) : (
              <ul className="side-list">
                {files.map((f) => {
                  const last = f.versions[f.versions.length - 1];
                  const first = f.versions[0];
                  const edited = f.currentVersion > 1;
                  return (
                    <li key={f.id}>
                      <button
                        className={`file-row ${p.openFileId === f.id ? "active" : ""}`}
                        onClick={() => p.onOpenFile(f.id)}
                        aria-label={`Open ${f.name}`}
                      >
                        <FileIcon type={f.type} />
                        <span className="file-main">
                          <strong>{f.name}</strong>
                          <small>
                            {edited
                              ? `v${f.currentVersion} · edited by ${names.get(last?.requestedById ?? "") ?? "someone"}`
                              : `created by ${names.get(first?.requestedById ?? "") ?? "someone"}`}
                            {" · "}
                            {formatRelative(f.updatedAt)}
                          </small>
                        </span>
                      </button>
                    </li>
                  );
                })}
              </ul>
            )}
          </div>
        )}
      </aside>
    </>
  );
}
