import { randomUUID } from "node:crypto";
import { AI_NAME, type MessageDTO } from "@mah/shared";
import { prisma } from "../db.js";
import type { Hub } from "../hub.js";
import type { KeyedQueue } from "../queue.js";
import { loadFilesForPrompt } from "../artifacts.js";
import { appendMessage } from "../rooms.js";
import type { AiProvider } from "./provider.js";
import { buildFileTools } from "./tools.js";
import {
  buildReplyPrompt,
  buildSummaryPrompt,
  buildSystemPrompt,
  estimateTokens,
  formatLine,
  SUMMARY_SYSTEM_PROMPT,
  type TranscriptMessage,
} from "./prompt.js";

export interface AiConfig {
  /** Fold older messages into the summary once unsummarized history passes this (after a reply). */
  summaryTriggerTokens: number;
  /** If history is already this big when a reply starts, summarize first so the prompt stays bounded. */
  summaryHardTokens: number;
  /** Always keep this many most-recent messages verbatim. */
  keepRecentMessages: number;
  /** Max time for one reply. */
  replyTimeoutMs: number;
  /** Max AI runs queued or running per room. */
  maxPendingRuns: number;
  /** Max AI runs started per room per minute (cost guard). */
  maxRunsPerMinute: number;
  /** Delta batching window for streaming. */
  flushMs: number;
}

export const defaultAiConfig: AiConfig = {
  summaryTriggerTokens: 6_000,
  summaryHardTokens: 18_000,
  keepRecentMessages: 20,
  replyTimeoutMs: 90_000,
  maxPendingRuns: 4,
  maxRunsPerMinute: 12,
  flushMs: 40,
};

export interface AiTrigger {
  roomId: string;
  /** The human message that mentioned the AI. */
  message: MessageDTO;
  requesterId: string;
  requesterName: string;
}

function userFacingError(err: unknown, timedOut: boolean): string {
  if (timedOut) return `${AI_NAME} took too long to answer. Try mentioning it again.`;
  const text = err instanceof Error ? err.message : String(err);
  if (/rate.?limit|429/i.test(text)) return `${AI_NAME} is rate limited right now. Try again in a moment.`;
  return `${AI_NAME} couldn't answer this time. Try mentioning it again.`;
}

/**
 * Runs the AI participant: replies only when mentioned, one run at a time per room,
 * streams to everyone, and keeps a rolling summary so prompts stay bounded.
 */
export class AiOrchestrator {
  private runs: KeyedQueue;
  private recentRuns = new Map<string, number[]>();
  readonly config: AiConfig;

  constructor(
    private deps: { hub: Hub; provider: AiProvider; messageQueue: KeyedQueue; runQueue: KeyedQueue },
    config: Partial<AiConfig> = {},
  ) {
    this.runs = deps.runQueue;
    this.config = { ...defaultAiConfig, ...config };
  }

  /** Fire-and-forget: queue a reply. Never throws. */
  trigger(t: AiTrigger): void {
    const { hub } = this.deps;
    if (this.runs.pending(t.roomId) >= this.config.maxPendingRuns) {
      hub.broadcast(t.roomId, {
        type: "ai_error",
        runId: randomUUID(),
        message: `${AI_NAME} is busy with other requests. Try again in a moment.`,
      });
      return;
    }
    const now = Date.now();
    const recent = (this.recentRuns.get(t.roomId) ?? []).filter((at) => now - at < 60_000);
    if (recent.length >= this.config.maxRunsPerMinute) {
      this.recentRuns.set(t.roomId, recent);
      hub.broadcast(t.roomId, {
        type: "ai_error",
        runId: randomUUID(),
        message: `${AI_NAME} is getting a lot of requests in this room. Wait a minute and try again.`,
      });
      return;
    }
    this.recentRuns.set(t.roomId, [...recent, now]);
    this.runs
      .run(t.roomId, () => this.reply(t))
      .catch((err) => console.error("ai run failed", err));
  }

  private async reply(t: AiTrigger): Promise<void> {
    const { hub, provider, messageQueue } = this.deps;
    const runId = randomUUID();

    if (!provider.isConfigured()) {
      hub.broadcast(t.roomId, {
        type: "ai_error",
        runId,
        message: "The AI isn't set up on this server yet (missing AI_GATEWAY_API_KEY).",
      });
      return;
    }

    const ai = await prisma.participant.findFirst({ where: { roomId: t.roomId, kind: "AI" }, select: { id: true } });
    if (!ai) return;

    const abort = new AbortController();
    let timedOut = false;
    const timer = setTimeout(() => {
      timedOut = true;
      abort.abort();
    }, this.config.replyTimeoutMs);

    let started = false;
    try {
      await this.summarizeIfOver(t.roomId, this.config.summaryHardTokens, abort.signal);

      const ctx = await this.loadContext(t.roomId);
      const files = await loadFilesForPrompt(t.roomId);
      const actions: string[] = [];
      const tools = buildFileTools({
        roomId: t.roomId,
        hub,
        requesterId: t.requesterId,
        announce: (text) => hub.broadcast(t.roomId, { type: "ai_activity", runId, text }),
        record: (summary) => actions.push(summary),
      });
      const system = buildSystemPrompt({ requester: t.requesterName, members: ctx.members });
      const prompt = buildReplyPrompt({
        summary: ctx.summary,
        messages: ctx.messages,
        files,
        trigger: { seq: t.message.seq, author: t.requesterName, content: t.message.content },
      });

      hub.broadcast(t.roomId, { type: "ai_start", runId, participantId: ai.id, requestedBy: t.requesterId });
      started = true;

      let text = "";
      let pending = "";
      let flushTimer: ReturnType<typeof setTimeout> | undefined;
      const flush = () => {
        flushTimer = undefined;
        if (pending) hub.broadcast(t.roomId, { type: "ai_delta", runId, delta: pending });
        pending = "";
      };

      try {
        for await (const delta of provider.stream({ system, prompt, signal: abort.signal, tools })) {
          text += delta;
          pending += delta;
          flushTimer ??= setTimeout(flush, this.config.flushMs);
        }
      } finally {
        if (flushTimer) clearTimeout(flushTimer);
        flush();
      }

      // A model may do the work and say nothing; fall back to what the tools reported.
      const reply = text.trim() || actions.join("\n");
      if (!reply) throw new Error("empty reply");

      // Save + announce through the same queue as human messages so seq order matches delivery order.
      await messageQueue.run(t.roomId, async () => {
        const message = await appendMessage(t.roomId, ai.id, reply);
        hub.broadcast(t.roomId, { type: "ai_done", runId, message });
      });
    } catch (err) {
      console.error("ai reply error", err);
      hub.broadcast(t.roomId, { type: "ai_error", runId, message: userFacingError(err, timedOut) });
      if (!started) return;
    } finally {
      clearTimeout(timer);
    }

    // Housekeeping after the reply; failures here never affect the chat.
    try {
      await this.summarizeIfOver(t.roomId, this.config.summaryTriggerTokens);
    } catch (err) {
      console.error("summarization failed", err);
    }
  }

  private async loadContext(roomId: string) {
    const room = await prisma.room.findUniqueOrThrow({
      where: { id: roomId },
      select: { summary: true, summarizedUpToSeq: true },
    });
    const [rows, people] = await Promise.all([
      prisma.message.findMany({
        where: { roomId, seq: { gt: room.summarizedUpToSeq } },
        orderBy: { seq: "asc" },
        include: { participant: { select: { nickname: true } } },
      }),
      prisma.participant.findMany({ where: { roomId, kind: "HUMAN" }, select: { nickname: true } }),
    ]);
    const messages: TranscriptMessage[] = rows.map((m) => ({
      seq: m.seq,
      author: m.participant.nickname,
      content: m.content,
    }));
    return { summary: room.summary, messages, members: people.map((p) => p.nickname) };
  }

  /** Folds the oldest unsummarized messages into Room.summary when history is over `threshold` tokens. */
  async summarizeIfOver(roomId: string, threshold: number, signal?: AbortSignal): Promise<boolean> {
    const { provider } = this.deps;
    const ctx = await this.loadContext(roomId);
    const total = ctx.messages.reduce((n, m) => n + estimateTokens(formatLine(m)), 0);
    if (total <= threshold) return false;

    const keep = this.config.keepRecentMessages;
    const toFold = ctx.messages.slice(0, Math.max(0, ctx.messages.length - keep));
    if (toFold.length === 0) return false;

    const summary = (
      await provider.complete({
        system: SUMMARY_SYSTEM_PROMPT,
        prompt: buildSummaryPrompt(ctx.summary, toFold),
        signal,
      })
    ).trim();
    if (!summary) return false;

    const upTo = toFold[toFold.length - 1]!.seq;
    // Only advance if nobody else changed the summary meanwhile.
    const { count } = await prisma.room.updateMany({
      where: { id: roomId, summarizedUpToSeq: { lt: upTo } },
      data: { summary, summarizedUpToSeq: upTo },
    });
    return count > 0;
  }
}
