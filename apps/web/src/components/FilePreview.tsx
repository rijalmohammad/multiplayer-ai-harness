import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { ArtifactDTO } from "@mah/shared";
import { useEscape } from "../hooks/useEscape";
import { downloadUrl, fetchArtifact } from "../lib/api";
import { formatDay, formatTime } from "../lib/format";
import { htmlPreviewDoc } from "../lib/previewDoc";
import { Markdown } from "./Markdown";

type Load = { content: string | null; error: string | null; loading: boolean };

interface Props {
  roomId: string;
  artifact: ArtifactDTO;
  names: Map<string, string>;
  onClose: () => void;
}

/** Slide-over preview of a file: rendered or source view, any version, download. Read-only by design. */
export function FilePreview({ roomId, artifact, names, onClose }: Props) {
  // null = follow the latest version as the AI updates it.
  const [pinned, setPinned] = useState<number | null>(null);
  const [view, setView] = useState<"preview" | "source">("preview");
  const [load, setLoad] = useState<Load>({ content: null, error: null, loading: true });
  const [attempt, setAttempt] = useState(0);
  const closeRef = useRef<HTMLButtonElement>(null);

  const shown = pinned ?? artifact.currentVersion;
  const isLatest = shown === artifact.currentVersion;
  const who = (id: string | undefined) => names.get(id ?? "") ?? "someone";
  const meta = artifact.versions.find((v) => v.version === shown);
  const created = artifact.versions[0];

  useEscape(true, onClose);
  useEffect(() => closeRef.current?.focus(), [artifact.id]);

  // Reset when switching to another file.
  useEffect(() => {
    setPinned(null);
    setView("preview");
    setLoad({ content: null, error: null, loading: true });
  }, [artifact.id]);

  useEffect(() => {
    let cancelled = false;
    setLoad((l) => ({ ...l, error: null, loading: true }));
    fetchArtifact(roomId, artifact.id, shown)
      .then((r) => !cancelled && setLoad({ content: r.content, error: null, loading: false }))
      .catch((e: unknown) => !cancelled && setLoad((l) => ({ ...l, error: e instanceof Error ? e.message : "Could not load the file.", loading: false })));
    return () => {
      cancelled = true;
    };
  }, [roomId, artifact.id, shown, attempt]);

  const retry = useCallback(() => setAttempt((n) => n + 1), []);
  const srcDoc = useMemo(() => (artifact.type === "HTML" && load.content !== null ? htmlPreviewDoc(load.content) : ""), [artifact.type, load.content]);

  return (
    <section className="preview" role="dialog" aria-label={`Preview of ${artifact.name}`}>
      <header className="preview-head">
        <div className="preview-title">
          <h2 title={artifact.name}>{artifact.name}</h2>
          <p>
            Created by <strong>{who(created?.requestedById)}</strong>
            {artifact.currentVersion > 1 && (
              <>
                {" · "}latest edit by <strong>{who(artifact.versions.at(-1)?.requestedById)}</strong>
              </>
            )}
          </p>
        </div>
        <button ref={closeRef} className="btn btn-ghost" onClick={onClose} aria-label="Close preview">
          ✕
        </button>
      </header>

      <div className="preview-bar">
        <label className="select">
          <span className="sr-only">Version</span>
          <select value={isLatest ? "latest" : String(shown)} onChange={(e) => setPinned(e.target.value === "latest" ? null : Number(e.target.value))}>
            {[...artifact.versions].reverse().map((v) => (
              <option key={v.version} value={v.version === artifact.currentVersion ? "latest" : String(v.version)}>
                v{v.version}
                {v.version === artifact.currentVersion ? " (latest)" : ""} · {who(v.requestedById)} · {formatDay(v.createdAt)} {formatTime(v.createdAt)}
              </option>
            ))}
          </select>
        </label>
        <div className="seg" role="group" aria-label="View">
          <button className={view === "preview" ? "active" : ""} aria-pressed={view === "preview"} onClick={() => setView("preview")}>
            Preview
          </button>
          <button className={view === "source" ? "active" : ""} aria-pressed={view === "source"} onClick={() => setView("source")}>
            Source
          </button>
        </div>
        <a className="btn btn-primary" href={downloadUrl(roomId, artifact.id, isLatest ? undefined : shown)} download={artifact.name}>
          Download
        </a>
      </div>

      {!isLatest && (
        <div className="banner" role="status">
          Viewing an older version{meta ? ` (by ${who(meta.requestedById)})` : ""}.{" "}
          <button className="link" onClick={() => setPinned(null)}>
            Back to latest
          </button>
        </div>
      )}

      <div className={`preview-body ${load.loading && load.content !== null ? "dim" : ""}`}>
        {load.error && load.content === null ? (
          <div className="side-empty" role="alert">
            <p>{load.error}</p>
            <button className="btn btn-primary" onClick={retry}>
              Try again
            </button>
          </div>
        ) : load.content === null ? (
          <div className="skeleton" aria-label="Loading file" role="status">
            <i /><i /><i /><i />
          </div>
        ) : view === "source" ? (
          <pre className="source" tabIndex={0}>
            <code>{load.content}</code>
          </pre>
        ) : artifact.type === "MARKDOWN" ? (
          <article className="doc">
            <Markdown>{load.content}</Markdown>
          </article>
        ) : (
          <iframe
            className="html-frame"
            title={`${artifact.name} preview`}
            // Scripts may run, but in an opaque origin: no access to this app, no popups, no forms, no top navigation.
            sandbox="allow-scripts"
            referrerPolicy="no-referrer"
            srcDoc={srcDoc}
          />
        )}
      </div>
    </section>
  );
}
