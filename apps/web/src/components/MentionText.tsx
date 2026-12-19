import { AI_NAME } from "@mah/shared";

const MENTION = new RegExp(`(^|[^\\w])(@${AI_NAME})(?![\\w])`, "gi");

/** Plain text with the AI mention highlighted. */
export function MentionText({ text }: { text: string }) {
  const parts: React.ReactNode[] = [];
  let last = 0;
  for (const m of text.matchAll(MENTION)) {
    const start = (m.index ?? 0) + m[1]!.length;
    if (start > last) parts.push(text.slice(last, start));
    parts.push(
      <span key={start} className="mention">
        {m[2]}
      </span>,
    );
    last = start + m[2]!.length;
  }
  if (last < text.length) parts.push(text.slice(last));
  return <>{parts}</>;
}
