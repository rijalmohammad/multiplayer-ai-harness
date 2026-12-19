import { randomBytes } from "node:crypto";
import { Prisma, type Message } from "@prisma/client";
import { AI_NAME, type MessageDTO, type ParticipantDTO } from "@mah/shared";
import { prisma } from "./db.js";
import type { Hub } from "./hub.js";

/** Unguessable, URL-safe room id (~96 bits). */
export function newRoomId(): string {
  return randomBytes(12).toString("base64url");
}

const aiParticipantData = () => ({
  nickname: AI_NAME,
  nicknameKey: AI_NAME.toLowerCase(),
  // Never sent to clients; the AI does not connect over WebSocket.
  token: randomBytes(24).toString("base64url"),
  kind: "AI" as const,
});

/** Creates a room with the AI already in it as a named participant. */
export async function createRoom(): Promise<string> {
  const id = newRoomId();
  await prisma.room.create({ data: { id, participants: { create: aiParticipantData() } } });
  return id;
}

/** Rooms created before the AI existed get one lazily. Null if a human already took the name. */
export async function ensureAiParticipant(roomId: string): Promise<string | null> {
  const existing = await prisma.participant.findFirst({ where: { roomId, kind: "AI" }, select: { id: true } });
  if (existing) return existing.id;
  try {
    const created = await prisma.participant.create({ data: { ...aiParticipantData(), roomId }, select: { id: true } });
    return created.id;
  } catch (err) {
    if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === "P2002") return null;
    throw err;
  }
}

export async function roomExists(id: string): Promise<boolean> {
  return (await prisma.room.count({ where: { id } })) > 0;
}

export function toMessageDTO(m: Message): MessageDTO {
  return {
    id: m.id,
    seq: m.seq,
    participantId: m.participantId,
    content: m.content,
    createdAt: m.createdAt.toISOString(),
  };
}

export async function listParticipants(roomId: string, hub: Hub): Promise<ParticipantDTO[]> {
  const online = hub.onlineIds(roomId);
  const rows = await prisma.participant.findMany({
    where: { roomId },
    orderBy: { createdAt: "asc" },
  });
  return rows.map((p) => ({
    id: p.id,
    nickname: p.nickname,
    kind: p.kind,
    // The AI has no socket; it is always available.
    online: p.kind === "AI" || online.has(p.id),
  }));
}

const FRESH_HISTORY_LIMIT = 500;
const REPLAY_LIMIT = 1000;

/** History for a fresh join, or messages missed since `lastSeq` for a re-join. */
export async function loadMessages(roomId: string, lastSeq: number | undefined): Promise<MessageDTO[]> {
  if (lastSeq === undefined) {
    const rows = await prisma.message.findMany({
      where: { roomId },
      orderBy: { seq: "desc" },
      take: FRESH_HISTORY_LIMIT,
    });
    return rows.reverse().map(toMessageDTO);
  }
  const rows = await prisma.message.findMany({
    where: { roomId, seq: { gt: lastSeq } },
    orderBy: { seq: "asc" },
    take: REPLAY_LIMIT,
  });
  return rows.map(toMessageDTO);
}

/** Saves a message with the next per-room seq. The row lock on Room serializes writers. */
export async function appendMessage(
  roomId: string,
  participantId: string,
  content: string,
): Promise<MessageDTO> {
  const msg = await prisma.$transaction(async (tx) => {
    const room = await tx.room.update({
      where: { id: roomId },
      data: { lastSeq: { increment: 1 } },
      select: { lastSeq: true },
    });
    return tx.message.create({
      data: { roomId, participantId, content, seq: room.lastSeq },
    });
  });
  return toMessageDTO(msg);
}

export type JoinResult =
  | { ok: true; participant: { id: string; token: string; nickname: string } }
  | { ok: false; code: "room_not_found" | "nickname_taken" };

/** Resolves a returning participant by token, or registers a new one. */
export async function resolveParticipant(input: {
  roomId: string;
  nickname: string;
  participantId?: string;
  token?: string;
}): Promise<JoinResult> {
  const room = await prisma.room.findUnique({ where: { id: input.roomId }, select: { id: true } });
  if (!room) return { ok: false, code: "room_not_found" };
  await ensureAiParticipant(input.roomId);

  if (input.participantId && input.token) {
    const existing = await prisma.participant.findFirst({
      where: { id: input.participantId, roomId: input.roomId, token: input.token },
    });
    if (existing) {
      return { ok: true, participant: { id: existing.id, token: existing.token, nickname: existing.nickname } };
    }
  }

  try {
    const created = await prisma.participant.create({
      data: {
        roomId: input.roomId,
        nickname: input.nickname,
        nicknameKey: input.nickname.toLowerCase(),
        token: randomBytes(24).toString("base64url"),
      },
    });
    return { ok: true, participant: { id: created.id, token: created.token, nickname: created.nickname } };
  } catch (err) {
    if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === "P2002") {
      return { ok: false, code: "nickname_taken" };
    }
    throw err;
  }
}
