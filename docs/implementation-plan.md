# Multiplayer AI Harness: Implementation Plan

Three phases, each ending in a **deployable** product (Vercel web + Railway server + Postgres). Each phase adds user-visible functionality on top of the last. See [architecture.md](architecture.md) for design and [requirements.md](requirements.md) for scope.

## Phase 1: Multiplayer Chat Rooms (no AI)

**Goal:** people can create a room, share a link and chat in real time.

- Turborepo scaffold: `apps/web` (React + Vite), `apps/server` (Node + `ws`), `packages/shared` (WS event types).
- Prisma schema and first migration: `Room`, `Participant`, `Message`.
- Nickname entry and the anonymous `participantId` token in `localStorage`. No login.
- Create room, `/r/:roomId` invite link, copy-link button.
- WebSocket protocol: `join`, `send_message`, `presence`. Per-room `seq`, replay by `lastSeq` after a reconnect, in-memory room hub.
- Responsive chat UI (desktop and mobile), presence list, auto-reconnect.
- Deploy: Vercel (web), Railway (server + Postgres), env vars, CORS/WS origin config. CI runs lint, typecheck and build.

**Done when:** two browsers, one on a phone, chat in the same room via the link, and a refresh keeps the nickname and history.

## Phase 2: AI Participant

**Goal:** the AI is a named member that answers when mentioned, and everyone sees the reply.

- Create the AI `Participant` (`kind = AI`) automatically with each room. Show it in the member list.
- Mention detection (`@Assistant`) with autocomplete in the input. Messages without a mention are stored and ignored by the AI.
- AI orchestrator: build the prompt from the room history with author names, call Vercel AI Gateway through the AI SDK, and stream `ai_delta` events to the room. Save the final message.
- Per-room queue so only one AI run happens at a time. Show typing/streaming state and handle errors (retry message, timeout).
- Rolling summary: add `Room.summary` and `summarizedUpToSeq`. Summarize when unsummarized messages pass the token threshold, and send summary + recent messages to the model.
- Tune the system prompt: the AI knows who is speaking, the room participants and how to address people.

**Done when:** several people talk in a room, `@Assistant` replies to the mentioner with correct awareness of earlier messages from others, all see it live, and long rooms still work after summarization.

## Phase 3: Tasks and Files

**Goal:** the AI does task work for the group and produces files everyone can preview and download.

- Prisma: `Artifact` and `ArtifactVersion` (with `requestedById`).
- AI tools on the server: `create_file` and `edit_file` for markdown/HTML. Clients get no write endpoint, so only the AI can change files. Add current file contents to the AI context.
- Record who asked for each version, and broadcast `artifact_updated` so every client updates.
- Files panel (tab or bottom sheet on mobile): list of files, version info, "created/edited by Alice".
- Preview: sanitized markdown rendering. HTML in a sandboxed `<iframe>` (no same-origin access, no top navigation).
- Download via `GET /artifacts/:id/download` (latest or a chosen version).
- Final polish: empty and error states, loading skeletons, accessibility pass, mobile QA, basic rate limit on messages and AI runs per room.

**Done when:** a user asks `@Assistant` to write a report, everyone can preview and download it, another user asks for an edit, and the new version shows their name.

## Order and Risks

| Risk | Handling |
|---|---|
| WebSocket origin/CORS issues between Vercel and Railway | Solve in Phase 1 with a real deployment, before adding features |
| AI cost or runaway runs | One run per room, request timeout, rate limit (Phase 3) |
| Unsafe AI-generated HTML | Sandboxed iframe from its first use, in Phase 3 |
| Summary drops important details | Keep recent messages verbatim and keep decisions/tasks in the summary prompt |
