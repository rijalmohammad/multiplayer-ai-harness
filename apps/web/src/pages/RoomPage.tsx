import { useCallback, useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { FilePreview } from "../components/FilePreview";
import { SidePanel, type SideTab } from "../components/SidePanel";
import { MessageList } from "../components/MessageList";
import { Composer } from "../components/Composer";
import { NicknameForm } from "../components/NicknameForm";
import { useRoom, type JoinInfo } from "../hooks/useRoom";
import { checkRoom } from "../lib/api";
import { clearIdentity, loadIdentity, saveIdentity, type Identity } from "../lib/identity";

type Exists = "loading" | "yes" | "no" | "error";

export function RoomPage({ roomId }: { roomId: string }) {
  const [exists, setExists] = useState<Exists>("loading");
  const [join, setJoin] = useState<JoinInfo | null>(() => {
    const id = loadIdentity(roomId);
    return id ? { nickname: id.nickname, participantId: id.participantId, token: id.token } : null;
  });
  const [formError, setFormError] = useState<string | null>(null);
  const [sideOpen, setSideOpen] = useState(false);
  const [sideTab, setSideTab] = useState<SideTab>("members");
  const [openFileId, setOpenFileId] = useState<string | null>(null);
  const [toast, setToast] = useState<{ text: string; fileId: string; key: number } | null>(null);
  const [copied, setCopied] = useState(false);

  const checkExists = useCallback(() => {
    setExists("loading");
    checkRoom(roomId).then(setExists);
  }, [roomId]);
  useEffect(checkExists, [checkExists]);

  const onIdentity = useCallback((id: Identity) => saveIdentity(roomId, id), [roomId]);
  const room = useRoom(roomId, exists === "yes" ? join : null, onIdentity);

  // Nickname taken (or a stale identity clashes): go back to the form.
  useEffect(() => {
    if (room.error?.code === "nickname_taken") {
      clearIdentity(roomId);
      setFormError(room.error.message);
      setJoin(null);
    } else if (room.error?.code === "room_not_found") {
      setExists("no");
    }
  }, [room.error, roomId]);

  const names = useMemo(() => new Map(room.participants.map((p) => [p.id, p.nickname])), [room.participants]);

  // Tell everyone when the AI creates or edits a file, with a way to open it.
  const update = room.lastUpdate;
  useEffect(() => {
    if (!update) return;
    const last = update.artifact.versions.at(-1);
    const who = names.get(last?.requestedById ?? "") ?? "someone";
    const aiName = room.participants.find((p) => p.kind === "AI")?.nickname ?? "The AI";
    setToast({
      text: `${aiName} ${update.action} ${update.artifact.name} for ${who}`,
      fileId: update.artifact.id,
      key: update.key,
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [update?.key]);
  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => setToast(null), 9000);
    return () => clearTimeout(t);
  }, [toast]);

  const openFile = (id: string) => {
    setOpenFileId(id);
    setSideOpen(false);
    setToast(null);
  };
  const openSide = (tab: SideTab) => {
    setSideTab(tab);
    setSideOpen(true);
  };
  const openArtifact = room.artifacts.find((a) => a.id === openFileId) ?? null;

  const invite = async () => {
    const url = window.location.href;
    try {
      if (navigator.share && matchMedia("(pointer: coarse)").matches) {
        await navigator.share({ title: "Join my chat room", url });
        return;
      }
      await navigator.clipboard.writeText(url);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      /* share dismissed or clipboard blocked */
    }
  };

  if (exists === "loading") {
    return (
      <div className="center-screen">
        <div className="spinner" role="status" aria-label="Loading" />
      </div>
    );
  }
  if (exists === "no" || exists === "error") {
    return (
      <div className="center-screen">
        <div className="card">
          <h1>{exists === "no" ? "Room not found" : "Can't reach the server"}</h1>
          <p className="muted">
            {exists === "no" ? "This invite link may be wrong or expired." : "Check your connection and try again."}
          </p>
          {exists === "error" ? (
            <button className="btn btn-primary btn-block" onClick={checkExists}>
              Try again
            </button>
          ) : (
            <Link className="btn btn-primary btn-block" to="/">
              Create a new room
            </Link>
          )}
        </div>
      </div>
    );
  }

  if (!join) {
    return (
      <NicknameForm
        error={formError}
        onSubmit={(nickname) => {
          setFormError(null);
          setJoin({ nickname });
        }}
      />
    );
  }

  const online = room.participants.filter((p) => p.online && p.kind === "HUMAN").length;
  const connected = room.status === "online";

  return (
    <div className="room">
      <header className="room-header">
        <Link to="/" className="brand" aria-label="Home">
          <span className="brand-mark small" aria-hidden="true" />
        </Link>
        <div className="room-title">
          <h1>Chat room</h1>
          <span className={`status ${room.status}`} role="status">
            {room.status === "online" ? `${online} online` : room.status === "failed" ? "Disconnected" : "Connecting…"}
          </span>
        </div>
        <button className="btn btn-ghost icon-btn" onClick={() => openSide("files")} aria-label={`Files (${room.artifacts.length})`}>
          <svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true">
            <path fill="currentColor" d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8zm-1 7V3.5L18.500 9z" />
          </svg>
          <span className="count">{room.artifacts.length}</span>
        </button>
        <button className="btn btn-ghost icon-btn" onClick={() => openSide("members")} aria-label="Show members">
          <svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true">
            <path
              fill="currentColor"
              d="M16 11c1.66 0 2.99-1.34 2.99-3S17.66 5 16 5c-1.66 0-3 1.34-3 3s1.34 3 3 3zm-8 0c1.66 0 2.99-1.34 2.99-3S9.66 5 8 5C6.34 5 5 6.34 5 8s1.34 3 3 3zm0 2c-2.33 0-7 1.17-7 3.5V19h14v-2.5c0-2.33-4.67-3.5-7-3.5zm8 0c-.29 0-.62.02-.97.05 1.16.84 1.97 1.97 1.97 3.45V19h6v-2.5c0-2.33-4.67-3.5-7-3.5z"
            />
          </svg>
          <span className="count">{online}</span>
        </button>
        <button className="btn btn-primary" onClick={invite}>
          {copied ? "Link copied" : "Invite"}
        </button>
      </header>

      {room.status === "reconnecting" && (
        <div className="banner" role="status">
          Connection lost. Reconnecting…
        </div>
      )}
      {room.notice && (
        <div className="banner warn" role="alert">
          {room.notice}
        </div>
      )}

      <div className="room-body">
        <main className="chat">
          <MessageList
            messages={room.messages}
            participants={room.participants}
            youId={room.you?.participantId}
            streaming={room.streaming}
          />
          <Composer disabled={!connected} onSend={room.send} />
        </main>
        <SidePanel
          participants={room.participants}
          artifacts={room.artifacts}
          youId={room.you?.participantId}
          tab={sideTab}
          onTab={setSideTab}
          open={sideOpen}
          onClose={() => setSideOpen(false)}
          openFileId={openFileId}
          onOpenFile={openFile}
        />
      </div>

      {openArtifact && (
        <FilePreview roomId={roomId} artifact={openArtifact} names={names} onClose={() => setOpenFileId(null)} />
      )}

      {toast && (
        <div className="toast" role="status" key={toast.key}>
          <span>{toast.text}</span>
          <button className="btn btn-primary" onClick={() => openFile(toast.fileId)}>
            View
          </button>
          <button className="btn btn-ghost" onClick={() => setToast(null)} aria-label="Dismiss">
            ✕
          </button>
        </div>
      )}
    </div>
  );
}
