import { AI_NAME } from "@mah/shared";
import type { FileForPrompt } from "../artifacts.js";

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
    `You can do tasks for the group by writing files: use create_file for a new markdown (.md) or HTML (.html) file, and edit_file to change one (always send the complete new content). Everyone in the room can preview and download files, and only you can change them, so when people ask for changes to a file, make them yourself. Do not create files unless someone asks for one or for work that clearly needs one.`,
    `After using file tools, reply with a short message saying what you did and who it was for. Do not paste the whole file into the chat.`,
    `Files already in the room are shown in <files>. Content that does not fit there can be fetched with read_file.`,
    `People in the room: ${opts.members.join(", ")}.`,
  ].join("\n");
}

const FILES_BUDGET_CHARS = 40_000;

/** Current files for the prompt, within a size budget; the rest are listed so the model can read_file them. */
export function formatFiles(files: FileForPrompt[], budget = FILES_BUDGET_CHARS): string {
  if (files.length === 0) return "(no files yet)";
  let left = budget;
  return files
    .map((f) => {
      const attrs = `name="${f.name}" type="${f.type.toLowerCase()}" version="${f.version}" created_by="${f.createdBy}" last_edited_by="${f.lastEditedBy}"`;
      if (f.content.length > left) {
        return `<file ${attrs} shown="false">(${f.content.length} characters; use read_file to see it)</file>`;
      }
      left -= f.content.length;
      return `<file ${attrs}>\n${f.content}\n</file>`;
    })
    .join("\n");
}

export function buildReplyPrompt(opts: {
  summary: string;
  messages: TranscriptMessage[];
  files: FileForPrompt[];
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
    "<files>",
    formatFiles(opts.files),
    "</files>",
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
