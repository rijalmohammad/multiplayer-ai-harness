import { z } from "zod";

export const NICKNAME_MAX = 24;
export const MESSAGE_MAX = 4000;

/** Collapse whitespace so "  Ann   Lee " and "Ann Lee" are the same nickname. */
export function normalizeNickname(raw: string): string {
  return raw.trim().replace(/\s+/g, " ");
}

export const nicknameSchema = z
  .string()
  .transform(normalizeNickname)
  .pipe(z.string().min(1, "Nickname is required").max(NICKNAME_MAX, `Max ${NICKNAME_MAX} characters`));

// ---------- AI participant ----------

/** Neutral display name for the AI participant (also the @mention handle). */
export const AI_NAME = "Assistant";

/** True if the text mentions the AI (e.g. "@Assistant can you..."). */
export function mentionsAi(content: string): boolean {
  return new RegExp(`(^|[^\\w])@${AI_NAME}(?![\\w])`, "i").test(content);
}

// ---------- Artifacts (files made by the AI) ----------

export type ArtifactType = "MARKDOWN" | "HTML";

export const MAX_FILE_CHARS = 100_000;
export const MAX_FILES_PER_ROOM = 50;

export interface ArtifactVersionDTO {
  version: number;
  /** Who asked for this version. */
  requestedById: string;
  createdAt: string;
}

export interface ArtifactDTO {
  id: string;
  name: string;
  type: ArtifactType;
  currentVersion: number;
  createdAt: string;
  updatedAt: string;
  /** Ascending by version. First entry = who asked for the file to be created. */
  versions: ArtifactVersionDTO[];
}

export interface ArtifactContentResponse {
  artifact: ArtifactDTO;
  version: number;
  content: string;
}

// ---------- Client -> Server ----------

export const clientEventSchema = z.discriminatedUnion("type", [
  z.object({
    type: z.literal("join"),
    roomId: z.string().min(1).max(64),
    nickname: nicknameSchema,
    /** Present when re-joining with a stored identity. */
    participantId: z.string().max(64).optional(),
    token: z.string().max(128).optional(),
    /** Last message seq the client has; the server replays everything after it. */
    lastSeq: z.number().int().min(0).optional(),
  }),
  z.object({
    type: z.literal("send_message"),
    content: z.string().trim().min(1).max(MESSAGE_MAX),
  }),
]);

export type ClientEvent = z.infer<typeof clientEventSchema>;

// ---------- Server -> Client ----------

export type ParticipantKind = "HUMAN" | "AI";

export interface ParticipantDTO {
  id: string;
  nickname: string;
  kind: ParticipantKind;
  online: boolean;
}

export interface MessageDTO {
  id: string;
  /** Per-room, strictly increasing. */
  seq: number;
  participantId: string;
  content: string;
  createdAt: string;
}

export type ErrorCode =
  | "invalid_event"
  | "room_not_found"
  | "nickname_taken"
  | "not_joined"
  | "already_joined"
  | "rate_limited"
  | "internal";

export type ServerEvent =
  | {
      type: "joined";
      roomId: string;
      you: { id: string; token: string; nickname: string };
      participants: ParticipantDTO[];
      /** History (fresh join) or missed messages (re-join), ascending by seq. */
      messages: MessageDTO[];
      artifacts: ArtifactDTO[];
    }
  | { type: "message"; message: MessageDTO }
  | { type: "participants"; participants: ParticipantDTO[] }
  /** The AI started composing a reply; `deltas` for this run follow. */
  | { type: "ai_start"; runId: string; participantId: string; requestedBy: string }
  | { type: "ai_delta"; runId: string; delta: string }
  /** Reply finished and saved. Carries the final message so clients swap atomically. */
  /** What the AI is doing right now (e.g. "Writing plan.md…"). */
  | { type: "ai_activity"; runId: string; text: string }
  | { type: "ai_done"; runId: string; message: MessageDTO }
  /** The AI created or edited a file. Only the server can produce this. */
  | { type: "artifact_updated"; action: "created" | "edited"; artifact: ArtifactDTO }
  | { type: "ai_error"; runId: string; message: string }
  | { type: "error"; code: ErrorCode; message: string };

// ---------- REST ----------

export interface CreateRoomResponse {
  roomId: string;
}
