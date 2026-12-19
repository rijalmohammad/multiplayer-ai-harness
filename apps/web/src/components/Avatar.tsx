import { hueFor, initials } from "../lib/format";

export function Avatar({ name, size = 36, ai = false }: { name: string; size?: number; ai?: boolean }) {
  return (
    <span
      className={`avatar ${ai ? "ai" : ""}`}
      aria-hidden="true"
      style={{
        width: size,
        height: size,
        fontSize: size * 0.4,
        background: ai ? undefined : `hsl(${hueFor(name)} 55% 42%)`,
      }}
    >
      {ai ? (
        <svg viewBox="0 0 24 24" width={size * 0.56} height={size * 0.56}>
          <path
            fill="currentColor"
            d="M12 2l1.9 5.6L19.5 9.5l-5.6 1.9L12 17l-1.9-5.6L4.5 9.5l5.6-1.9zM19 14l.9 2.6L22.5 17.5l-2.6.9L19 21l-.9-2.6-2.6-.9 2.6-.9z"
          />
        </svg>
      ) : (
        initials(name)
      )}
    </span>
  );
}
