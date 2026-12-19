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
    }
  | { type: "message"; message: MessageDTO }
  | { type: "participants"; participants: ParticipantDTO[] }
  | { type: "error"; code: ErrorCode; message: string };

// ---------- REST ----------

export interface CreateRoomResponse {
  roomId: string;
}
