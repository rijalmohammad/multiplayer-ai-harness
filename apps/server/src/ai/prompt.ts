import { AI_NAME } from "@mah/shared";

export interface TranscriptMessage {
  seq: number;
  author: string;
  content: string;
}

/** Rough token estimate (~4 chars/token); good enough for budgeting. */
export function estimateTokens(text: string): number {
  return Math.ceil(text.length / 4);
}

export function formatLine(m: TranscriptMessage): string {
  return `[${m.author}]: ${m.content}`;
}

export function formatTranscript(messages: TranscriptMessage[]): string {
  return messages.map(formatLine).join("\n");
}

export function buildSystemPrompt(opts: { requester: string; members: string[] }): string {
  return [
    `You are ${AI_NAME}, an AI participant in a group chat room where several people talk in real time. Everyone in the room sees your replies.`,
    `You only speak when someone mentions you with @${AI_NAME}.`,
    `Chat messages are shown as "[Name]: text". Use the names to keep track of who said what, never attribute one person's words to another, and address people by name when it helps.`,
    `You are replying to ${opts.requester}, who just mentioned you.`,
    `Keep replies concise and conversational. Markdown (lists, code blocks) is fine. Do not start your reply with your own name or a "[${AI_NAME}]:" prefix.`,
    `You cannot create or edit files yet; if asked, say so plainly.`,
    `People in the room: ${opts.members.join(", ")}.`,
  ].join("\n");
}

export function buildReplyPrompt(opts: {
  summary: string;
  messages: TranscriptMessage[];
  trigger: TranscriptMessage;
}): string {
  return [
    "<summary_of_earlier_conversation>",
    opts.summary.trim() || "(none, the conversation is still short)",
    "</summary_of_earlier_conversation>",
    "",
    "<recent_messages>",
    formatTranscript(opts.messages),
    "</recent_messages>",
    "",
    `${opts.trigger.author} mentioned you in message #${opts.trigger.seq}. Write your reply to them now.`,
  ].join("\n");
}

export const SUMMARY_SYSTEM_PROMPT = [
  "You maintain a running summary of a group chat for an AI participant who will later continue the conversation.",
  "Merge the existing summary with the new messages into one updated summary.",
  "Keep: who said, asked, decided or agreed to what (always use the people's names), decisions, open questions and pending tasks, important facts and preferences, and names of any files or documents.",
  "Drop greetings and small talk. Use compact bullet points, under about 400 words.",
  "Output only the updated summary.",
].join("\n");

export function buildSummaryPrompt(existing: string, messages: TranscriptMessage[]): string {
  return [
    "<existing_summary>",
    existing.trim() || "(none)",
    "</existing_summary>",
    "",
    "<new_messages>",
    formatTranscript(messages),
    "</new_messages>",
  ].join("\n");
}
