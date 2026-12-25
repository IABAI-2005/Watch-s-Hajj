# Deploy to Vercel — Smart Pilgrim Watch (Public Demo)

This project can be deployed as a **public demo** on Vercel with serverless functions. It is **not** a production deployment; it demonstrates the software-only simulation platform with documented limitations.

## Prerequisites

- A GitHub repo (`IABAI-2005/Watch-s-Hajj`) with this code on `main`.
- A Vercel account (free tier OK).
- The following env vars must be set on the Vercel project (UI or CLI):

  | Variable | Description | Generation command |
  |---|---|---|
  | `JWT_SECRET` | HMAC secret for session JWTs (HS256). Use: `node -e "console.log(crypto.randomBytes(32).toString('base64'))"` | |
  | `FIELD_ENC_KEY_BASE64` | Base64-encoded 32-byte field encryption key. Use: `node -e "console.log(crypto.randomBytes(32).toString('base64'))"` | |
  | `NODE_VERSION` | Runtime version; set to `24` for `node:sqlite` compatibility. | |

- The repository uses **pnpm** workspaces (`packages/watch-core`, `backend`, `frontend`). Vercel's build hook must run at the root.

## Vercel Dashboard — Exact Settings (numbered steps)

After importing the GitHub repo:

1. **New Project** → Import GitHub → select `IABAI-2005/Watch-s-Hajj` → `main` branch.
2. **Framework Preset**: choose **Other** (no auto-detection; this is a custom build).
3. **Root Directory**: `.` (empty, root of repo).
4. **Build & Output Settings**:
   - **Framework Preset**: `Other`
   - **Build Command**: `npm run build`
   - **Output Directory**: `frontend/dist`
   - **Install Command**: `npm ci`
5. **Environment Variables** (add each, check "Protection: Production" if available):
   - `JWT_SECRET` = `<the 32-byte base64 secret you generated>`
   - `FIELD_ENC_KEY_BASE64` = `<the 32-byte base64 secret you generated>`
   - `NODE_VERSION` = `24` (if the runtime selector is available)
6. **Root Redirects / Rewrites** (add to the bottom of `vercel.json`'s `rewrites` array, or set via UI):

   ```json
   "rewrites": [
     { "source": "/api/(.*)", "destination": "/api/index.ts", "statusCode": 200 }
   ]
   ```

   This rewrites all `/api/*` paths to the single Vercel function `api/index.ts` (see below).

7. **Functions Section** (Vercel UI → Functions → Add Function, or via `vercel.json`):
   - **Function**: `api/index.ts` (Node 24 runtime if selectable)
   - This file is the serverless entry that boots Fastify with the SQLite database, registers all routes (including pilgrim sessions, telemetry/field-iot uplinks, map, etc.), and serves the built frontend via `send()` for non-`/api` paths. See `api/index.ts` in the repo.

8. **Deploy** → Click **Deploy**. After the first deploy, visit the provided URL.

## `api/index.ts` — Serverless Entry Point

The file at `backend/src/api/index.ts` (created for Vercel deployment) does:

- On cold start: boots the SQLite database (`:memory:` or a persistent `:memory:` that resets each cold start — data does **not** persist across deploys), seeds it, and instantiates Fastify with all routes.
- On request: caches the booted `FastifyInstance` via Vercel's edge cache so warm starts are fast.
- Handles two categories of paths:

  1. **`/api/*`** → Fastify app handles telemetry, field-iot, pilgrim, map, auth, etc. (same as the single-process local server).
  2. **All other paths** (`/`, `/p/*`, `/watch`, `/simulator`, etc.) → `send()` the built `frontend/dist/index.html` (SPA fallback).

- The function configures CSRF (`X-SPW-CSRF: 1`), SameSite-Lax session cookies, and the `/api/v1/stream` SSE endpoint scoped to the user's hotel capabilities.

> **Important**: The database is **ephemeral** — it resets on every cold start. This is a Vercel serverless constraint (see "What does NOT work on Vercel" below). For a real always-on host, use Render/Railway/Fly.io with a mounted persistent disk.

## `DEPLOY.md` — Vercel Dashboard Clicks

This section duplicates steps 1–8 above as a numbered checklist for the exact Vercel dashboard clicks.

## What Does NOT Work on Vercel (serverless constraints)

The following features **cannot** be provided in a Vercel serverless deployment. Document these honestly so supervisors do not mistake the demo for a production system:

1. **SQLite persistence** — Vercel's `/tmp` directory is **ephemeral** and resets on every cold start. Database data (watch state, telemetry events, alerts, hotel flags) is **not preserved** across deploys or requests. Use `:memory:` only; every deploy starts fresh.

2. **Background clock/timer intervals** — The one-second simulation clock interval (`clockService.startInterval(1000)`) relies on `setInterval` running inside a long-lived Node process. Vercel serverless functions terminate after ~30s and do not maintain persistent intervals. The simulation clock only advances when an API request triggers it. **SOS escalation timers will not fire by themselves.**

3. **Long-lived SSE connections** (`/api/v1/stream`) — Serverless functions cannot maintain open EventSource connections. The stream endpoint will close when the function response ends. Live push from pilgrim SOS to operator dashboard is **not supported**.

4. **Always-on host** — There is no always-on VM with persistent disk in this deployment mode. Steps 1 and 6 of the build plan (always-on host with persistent disk, escalation proof on host) are **blocked** for Vercel. See the "Limitations" section below.

5. **Map glyph serving / symbol layers** — Glyph PBFs and symbol layers require a persistent file server under `/api/v1/map/glyphs/...`. Vercel's read-only filesystem cannot host these binary assets reliably; the map will show no text labels in the browser demo. See `data/map/style.json` for the `verified: false` note.

6. **Real geolocation on static frontend** — The browser geolocation API works in Vercel deploys (same-origin), but position reports go to the serverless API which is ephemeral; positions are lost on cold start.

7. **Hotel journey tab depends on `cap_journey_operations = 1`** — The tab appears only if the seeded hotel H-MON has the flag set (which it does in the demo seed). It will appear on the first request and disappear on the next cold start.

8. **Data does not persist** — Any telemetry uplinks, alert creations, or watch state changes made during a Vercel session are lost when the function container restarts. The demo is stateless by design.

## Three Things to Check After Deploy

1. Visit the live URL and verify the **Pilgrim page** opens at `/p/<code>` (use a code generated by ops/admin via `POST /api/v1/watches/:id/access-code`).
2. Log in as `ops` / `admin` and verify the **operations dashboard** sees position updates when the pilgrim phone sends telemetry uplinks.
3. Verify the **map** loads (it will show the pmtiles style without glyph labels — this is expected on Vercel; the map tiles and attribution are visible but no place names render).

## Local Development (for reference, not deployment)

Run locally with `npm run build && npm run start` (backend) and open `http://127.0.0.1:3000`. The local server keeps a persistent SQLite file at the path configured by `DB_PATH` env var, runs the simulation clock interval, and supports SSE. This matches the "Steps 1–9" build plan on a single machine.