import { useState } from "react";
import { useNavigate } from "react-router-dom";
import { AI_NAME } from "@mah/shared";
import { createRoom } from "../lib/api";

export function HomePage() {
  const navigate = useNavigate();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const create = async () => {
    setBusy(true);
    setError(null);
    try {
      navigate(`/r/${await createRoom()}`);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Something went wrong.");
      setBusy(false);
    }
  };

  return (
    <div className="center-screen">
      <main className="card hero">
        <div className="brand-mark" aria-hidden="true" />
        <h1>Chat rooms with an AI in them</h1>
        <p className="muted">
          Create a room, share the link, and talk in real time. Mention @{AI_NAME} to get the AI's help. No sign-up, just
          pick a nickname.
        </p>
        <button className="btn btn-primary btn-block" onClick={create} disabled={busy}>
          {busy ? "Creating…" : "Create a room"}
        </button>
        {error && (
          <p className="form-error" role="alert">
            {error}
          </p>
        )}
      </main>
    </div>
  );
}
