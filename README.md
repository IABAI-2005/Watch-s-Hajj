# Smart Pilgrim Watch

[![Open in GitHub Codespaces](https://github.com/codespaces/badge.svg)](https://codespaces.new/IABAI-2005/Watch-s-Hajj?quickstart=1)

Local software simulation for the Smart Pilgrim Watch project. It includes an Arabic/English role-based web app, a Fastify API, a SQLite database, and deterministic synthetic data.

**Run the complete project (real backend + SQLite + frontend + offline map) with one link — no install:** open **https://codespaces.new/IABAI-2005/Watch-s-Hajj?quickstart=1**, sign in with GitHub, wait for setup, then open the forwarded port **3000** preview. The start script generates a unique local `DEMO_PASSWORD` in the gitignored `.env` without printing it; read it in the Codespace terminal with `grep '^DEMO_PASSWORD=' .env` and sign in as `ops`.

## Requirements

- Node.js 24 or newer
- npm 11 or newer

## Start locally

1. Copy `.env.example` to `.env` and set your own local secrets: a unique strong `DEMO_PASSWORD` (at least 16 characters; there is no default and the server/seeding refuses missing or old committed values), `JWT_SECRET`, and `FIELD_ENC_KEY_BASE64`. Never commit `.env` or print the password in logs.
2. Start the API with `npm run dev`.
3. In another terminal, start the frontend with `npm run dev:frontend`.
4. Open `http://127.0.0.1:5173/`.

The API uses `DB_PATH` from `.env`. It initializes an empty database with synthetic demo data on first start.

## Public static demo (GitHub Pages)

Open **https://iabai-2005.github.io/Watch-s-Hajj/** on any device (phone, tablet, desktop). No install or server is required.

This page is built from `main` by `.github/workflows/deploy-pages.yml` with `VITE_STATIC_DEMO=1` and `VITE_BASE_PATH=/Watch-s-Hajj/`. It is a **browser-only fake demo for GitHub Pages**, not the real backend or real system: the browser runs a bundled synthetic demo backend (`frontend/src/static/demoBackend.ts` + `fixtures.json`) that mirrors the Fastify API contracts: demo accounts, role-scoped dashboards, alert/journey actions, telemetry uplinks, the bounded assistant, and the simulation clock. On Pages, the clearly labelled fake-only demo password is `pages-fake-demo-only` (it works only inside the browser-only fake backend and is never accepted by the real server). Changes persist in `localStorage` and **Reset demo data** restores the seed. Offline map tiles are not part of the static demo. Normal builds (`npm run build`), the real backend, and Playwright e2e suites require your local `.env` (including `DEMO_PASSWORD`) because the static backend only activates with the build flag.

## Run the full stack publicly from GitHub (real backend)

GitHub Pages is static-only, so the complete Node/Fastify + SQLite backend is exposed publicly in two GitHub-native ways:

1. **Temporary public link via GitHub Actions (no local setup)**
   - Go to **Actions → Full-stack public demo (temporary public link) → Run workflow** (or run `gh workflow run fullstack-public-demo.yml`).
   - The job builds the project, starts the real backend (`backend/dist/index.js`) with the offline map data and fresh throwaway secrets, then exposes port 3000 through a Cloudflare quick tunnel.
   - The live URL is posted as a comment on the tracking issue **“Full-stack public demo — live link (temporary)”** (and in the job summary). It stays online for up to ~6 hours per run; starting a new run replaces the link.
   - The workflow generates a fresh throwaway `DEMO_PASSWORD` on the runner for each run and does **not** publish it; all data is synthetic and the database resets on every run. Use the static Pages fake demo for no-setup browsing, or Codespaces/local for real backend access with your own `.env` password.
2. **GitHub Codespaces — one-click link to send to anyone who should run the whole project themselves**
   - Share: **https://codespaces.new/IABAI-2005/Watch-s-Hajj?quickstart=1**
   - The recipient signs in with a free GitHub account. `.devcontainer/devcontainer.json` runs `npm ci && npm run build` automatically, then `scripts/codespace-start.sh` generates throwaway local `.env` secrets and starts the real full stack on port 3000. The port preview opens automatically (or click the globe icon on port 3000 in the **Ports** tab).
   - In the **Ports** tab, right-click port 3000 → **Port Visibility → Public** to get a shareable `https://…-3000.app.github.dev` URL (or run `gh codespace ports visibility 3000:public -c <codespace-name>`).
   - Each person gets their own isolated copy and database. A Codespace keeps running while open (free monthly quota applies).

For a permanent custom domain with the real backend, deploy the same repo to any Node host (Render, Railway, Fly.io, VPS) with `npm run build && node backend/dist/index.js`, plus `JWT_SECRET` and `FIELD_ENC_KEY_BASE64` environment variables.

## Reset a separate demo database

Run `npm run db:reset:demo`. This creates or replaces only `data/demo/spw-demo.sqlite` with the built-in synthetic dataset. The command refuses to target the configured project database. To use this database in the app, set `DB_PATH=data/demo/spw-demo.sqlite` in `.env` and restart the API. When the app is already running on that isolated demo database, OPS and ADM can also use **Reset demo data** in the top bar; the app asks before clearing demo changes and history.

The built-in dataset includes 50 synthetic pilgrims, 56 watches, three hotels with different capabilities, four synthetic routes, and accounts for all six roles. All demo accounts share the locally configured demo password (`DEMO_PASSWORD`, required in `.env` with no default; seeding refuses missing, weak, placeholder, or old committed values).

| Username | Role | Demo context |
| --- | --- | --- |
| `ops` | Operations room operator | Ministry operations |
| `admin` | System administrator | Administration and audit |
| `viewer` | Ministry viewer | Read-only aggregate reports |
| `supervisor1` | Group supervisor | Assigned groups |
| `his_inv` | Hotel inventory staff | Inventory-only hotel |
| `hos_mon` | Hotel operations staff | Monitoring-enabled hotel |
| `hos_sos` | Hotel operations staff | SOS-enabled hotel |

All included data is synthetic and for local software simulation only. The map bundle is not included; external readiness gates remain documented in `data/PRE-DEMO-GATES.md`.

## Verification

```powershell
npm run typecheck
npm test
npm run test:e2e
```

Additional feature 002 browser coverage: `npm run test:e2e:002`.

Feature 003 offline watch coverage: `npm run test:e2e:003` (offline reload, outbox replay, watch face/day view/help/audio, hotel route/package/handover/wipe, and zero-public-host network audit). Each E2E script resets the isolated demo database (`data/demo/spw-demo.sqlite`) before running and starts its own server on port `3100`.

See `WATCH-MODE.md` for the offline watch capability/transport matrix, `ARCHITECTURE.md` for the local-gateway/store-and-forward topology, and `data/PRE-DEMO-GATES.md` for the five external gates that remain OPEN.
