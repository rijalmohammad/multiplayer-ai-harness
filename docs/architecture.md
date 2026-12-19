# Multiplayer AI Harness: Architecture

People join a shared chat room in real time. An AI participant answers when mentioned and can produce markdown/HTML files for the group.

## 1. System Overview

```
 Browser (React + Vite, Vercel)            Railway
┌────────────────────────────┐   WS    ┌──────────────────────────────┐
│ Chat UI · Task panel       │◄───────►│ Node.js WebSocket server     │
│ Preview (md / sandboxed    │  HTTP   │  ├ Room hub (connections)    │
│ html iframe) · Download    │◄───────►│  ├ Message service           │
└────────────────────────────┘         │  ├ AI orchestrator ──────────┼─► Vercel AI Gateway ─► LLM
                                       │  └ Artifact service          │
                                       └──────────────┬───────────────┘
                                                      │ Prisma
                                                 PostgreSQL
```

Monorepo (Turborepo): `apps/web`, `apps/server`, `packages/shared` (TypeScript types for WS events, shared by both apps).

## 2. Identity and Rooms

- No login. On first visit the user picks a **nickname**. The server issues an anonymous `participantId` token, kept in `localStorage`, so a refresh or reconnect keeps the same identity.
- Creating a room creates a `Room` and adds the **AI participant** (`kind = AI`, name e.g. `@Assistant`) as a real member.
- The invite link is `/r/:roomId` (unguessable id). Opening it asks for a nickname, then joins over WebSocket.

## 3. Real-Time Flow

1. The client opens a WebSocket and sends `join {roomId, participantId, lastSeq}`.
2. The server replays missed messages (by sequence number), then sends presence updates.
3. `send_message` is saved to Postgres, assigned a per-room `seq`, and **broadcast to every connection in the room**.
4. The hub keeps rooms in memory: `roomId → Set<socket>`. It is a single instance for now. Scaling out would add Redis pub/sub.

## 4. AI Participant

- **Trigger:** the orchestrator runs only if a message mentions the AI (`@Assistant`). All other messages are stored and ignored by the AI.
- **Context:** the prompt is the room's **rolling summary** (older messages) plus the **recent messages** verbatim, formatted with the author (`Alice: ...`, `Bob: ...`), so the AI knows who said what. The current requester is named explicitly. Current file contents are added separately, so edits never depend on chat history.
- **Summarization:** when the unsummarized messages pass a token threshold, the server asks the model to fold the oldest ones into the summary (keeping names, decisions and open tasks). It stores the result in `Room.summary` and advances `Room.summarizedUpToSeq`. This runs after a reply, inside the room's AI queue. All messages stay in Postgres; only the prompt is trimmed.
- **Call:** the server calls the model through the Vercel AI Gateway (AI SDK) with streaming. The default model is `mistral/mistral-5-nano` (override with `AI_MODEL`). Token deltas are broadcast as `ai_delta` events, then saved as a normal AI message. Everyone sees the same reply.
- **Concurrency:** one AI run at a time per room. Mentions that arrive during a run are queued, so replies stay ordered.

## 5. Tasks and Artifacts

- The AI is given tools: `create_file(name, type, content)` and `edit_file(id, content)`. Type is `markdown` or `html`.
- Tools run **only on the server**. Clients have no write endpoint, so **only the AI can create or edit** a file.
- Each change stores an `ArtifactVersion` with `requestedBy` (the participant whose message triggered it) and the version number. The UI shows "created/edited by Alice".
- **Preview:** markdown is rendered client-side and sanitized. HTML is shown in an `<iframe sandbox="allow-scripts">` (opaque origin: no access to the app, no forms, popups or navigation) with a CSP that blocks all network requests from the page. **Download:** `GET /api/rooms/:roomId/artifacts/:id/download?version=N` returns the latest (or a chosen) version, always as an attachment.
- File updates are broadcast (`artifact_updated`) so every client's panel stays current.

## 6. Data Model (Prisma / PostgreSQL)

| Table | Key fields |
|---|---|
| Room | id, createdAt, summary, summarizedUpToSeq |
| Participant | id, roomId, nickname, kind (HUMAN/AI) |
| Message | id, roomId, seq, participantId, content, createdAt |
| Artifact | id, roomId, name, type (MD/HTML), currentVersion |
| ArtifactVersion | id, artifactId, version, content, requestedById, createdAt |

## 7. Frontend and UX

- Responsive, mobile-first layout. On desktop, chat and file panel sit side by side. On mobile the file panel is a tab or bottom sheet.
- Shows presence, a typing/streaming indicator for the AI, and a share-link button.

## 8. Deployment and Risks

- **Web:** Vercel (static Vite build). **Server + WebSocket:** Railway, with `DATABASE_URL` and the AI Gateway key as env vars. **DB:** Railway Postgres.
- **Risks:** untrusted AI-generated HTML (mitigated by the sandboxed iframe). No auth means anyone with the link can join (mitigated by unguessable room ids). Per-room AI queueing and rolling summaries keep prompts bounded, at the cost of some detail from old messages being lost.
