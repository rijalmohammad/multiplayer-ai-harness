# Multiplayer AI Harness

Real-time chat rooms where a group talks together and an AI participant (`@Assistant`) answers when mentioned.
See [docs/requirements.md](docs/requirements.md), [docs/architecture.md](docs/architecture.md) and
[docs/implementation-plan.md](docs/implementation-plan.md).

**Status:** Phase 3 (the AI can write and edit markdown/HTML files for the room; everyone can preview and download them).

## Layout

| Path | What |
|---|---|
| `apps/web` | React + Vite client (deploys to Vercel) |
| `apps/server` | Node.js HTTP + WebSocket server, Prisma (deploys to Railway) |
| `packages/shared` | WebSocket event types and validation shared by both |

## Local development

Requires Node 20+, pnpm, and Postgres.

```bash
pnpm install
docker compose up -d                      # Postgres on :5432 (or use your own)
cp apps/server/env.example apps/server/.env     # add AI_GATEWAY_API_KEY to enable @Assistant
cp apps/web/env.example apps/web/.env
pnpm db:migrate                           # create tables
pnpm dev                                  # web on :5173, server on :3001
```

Other commands: `pnpm typecheck`, `pnpm test` (needs `DATABASE_URL`; AI tests use a fake model, no key needed), `pnpm build`.

## Deployment

**Server (Railway):** create a service from this repo (root directory = repo root; `railway.json` sets build/start),
add a Postgres plugin, and set:

- `DATABASE_URL`: from the Postgres plugin
- `CLIENT_ORIGINS`: your Vercel URL, e.g. `https://your-app.vercel.app` (comma-separate several)
- `AI_GATEWAY_API_KEY`: Vercel AI Gateway key, so `@Assistant` can reply (optional `AI_MODEL`, `AI_SUMMARY_MODEL`)

The start command runs `prisma migrate deploy` before booting. Health check: `/health`.

**Web (Vercel):** import the repo, set **Root Directory** to `apps/web` and enable "Include source files outside of the
Root Directory" (the app imports `packages/shared`). Set `VITE_SERVER_URL` to the Railway public URL
(e.g. `https://your-server.up.railway.app`). `vercel.json` rewrites all routes to `index.html` so `/r/:roomId` links work.
