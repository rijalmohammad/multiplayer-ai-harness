import { useId, useRef, useState, type KeyboardEvent } from "react";
import { AI_NAME, MESSAGE_MAX } from "@mah/shared";
import { Avatar } from "./Avatar";

/** The "@par" the caret is currently inside, if any. */
function activeMention(text: string, caret: number): { start: number; query: string } | null {
  const m = /(^|\s)@(\w*)$/.exec(text.slice(0, caret));
  if (!m) return null;
  return { start: caret - m[2]!.length - 1, query: m[2]! };
}

export function Composer({ disabled, onSend }: { disabled: boolean; onSend: (text: string) => boolean }) {
  const [text, setText] = useState("");
  const [caret, setCaret] = useState(0);
  const [dismissed, setDismissed] = useState(false);
  const ref = useRef<HTMLTextAreaElement>(null);
  const listId = useId();

  const mention = activeMention(text, caret);
  const suggestOpen =
    !dismissed && !disabled && mention !== null && AI_NAME.toLowerCase().startsWith(mention.query.toLowerCase()) &&
    mention.query.toLowerCase() !== AI_NAME.toLowerCase();

  const grow = () => {
    const el = ref.current;
    if (!el) return;
    el.style.height = "auto";
    el.style.height = `${Math.min(el.scrollHeight, 140)}px`;
    el.style.overflowY = el.scrollHeight > 140 ? "auto" : "hidden";
  };

  const pickMention = () => {
    if (!mention) return;
    const before = text.slice(0, mention.start);
    const after = text.slice(caret);
    const next = `${before}@${AI_NAME} ${after}`;
    const pos = before.length + AI_NAME.length + 2;
    setText(next);
    setCaret(pos);
    setDismissed(false);
    requestAnimationFrame(() => {
      const el = ref.current;
      if (!el) return;
      el.focus();
      el.setSelectionRange(pos, pos);
      grow();
    });
  };

  const submit = () => {
    const content = text.trim();
    if (!content || disabled) return;
    if (onSend(content)) {
      setText("");
      setCaret(0);
      requestAnimationFrame(grow);
      ref.current?.focus();
    }
  };

  const onKeyDown = (e: KeyboardEvent<HTMLTextAreaElement>) => {
    if (suggestOpen) {
      if (e.key === "Enter" || e.key === "Tab") {
        e.preventDefault();
        return pickMention();
      }
      if (e.key === "Escape") {
        e.preventDefault();
        return setDismissed(true);
      }
    }
    if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
      e.preventDefault();
      submit();
    }
  };

  return (
    <form
      className="composer"
      onSubmit={(e) => {
        e.preventDefault();
        submit();
      }}
    >
      {suggestOpen && (
        <ul className="suggest" role="listbox" id={listId} aria-label="Mention suggestions">
          <li role="option" aria-selected="true">
            <button type="button" onMouseDown={(e) => e.preventDefault()} onClick={pickMention}>
              <Avatar name={AI_NAME} size={28} ai />
              <span>
                <strong>@{AI_NAME}</strong>
                <small>AI assistant · replies to everyone</small>
              </span>
            </button>
          </li>
        </ul>
      )}
      <textarea
        ref={ref}
        rows={1}
        value={text}
        maxLength={MESSAGE_MAX}
        aria-label="Message"
        role="combobox"
        aria-expanded={suggestOpen}
        aria-controls={suggestOpen ? listId : undefined}
        aria-autocomplete="list"
        placeholder={disabled ? "Reconnecting…" : `Message, or @${AI_NAME} for the AI`}
        enterKeyHint="send"
        onChange={(e) => {
          setText(e.target.value);
          setCaret(e.target.selectionStart);
          setDismissed(false);
          grow();
        }}
        onSelect={(e) => setCaret(e.currentTarget.selectionStart)}
        onKeyDown={onKeyDown}
      />
      <button className="btn btn-primary send" type="submit" disabled={disabled || !text.trim()} aria-label="Send message">
        <svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true">
          <path fill="currentColor" d="M3.4 20.4 21 12 3.4 3.6 3.4 10l12.6 2-12.6 2z" />
        </svg>
      </button>
    </form>
  );
}
