import { useState, type FormEvent } from "react";
import { NICKNAME_MAX, normalizeNickname } from "@mah/shared";
import { lastNickname } from "../lib/identity";

export function NicknameForm({ onSubmit, error }: { onSubmit: (nickname: string) => void; error?: string | null }) {
  const [value, setValue] = useState(lastNickname);
  const nickname = normalizeNickname(value);

  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (nickname) onSubmit(nickname);
  };

  return (
    <div className="center-screen">
      <form className="card" onSubmit={submit}>
        <div className="brand-mark" aria-hidden="true" />
        <h1>You're invited to a chat room</h1>
        <p className="muted">Pick a nickname to join. No account needed.</p>
        <label className="field">
          <span>Nickname</span>
          <input
            autoFocus
            autoComplete="nickname"
            value={value}
            maxLength={NICKNAME_MAX}
            onChange={(e) => setValue(e.target.value)}
            placeholder="e.g. Alex"
            aria-invalid={error ? true : undefined}
            aria-describedby={error ? "nick-error" : undefined}
          />
        </label>
        {error && (
          <p id="nick-error" className="form-error" role="alert">
            {error}
          </p>
        )}
        <button className="btn btn-primary btn-block" type="submit" disabled={!nickname}>
          Join room
        </button>
      </form>
    </div>
  );
}
