# Smart Pilgrim Watch

Local software simulation for the Smart Pilgrim Watch project. It includes an Arabic/English role-based web app, a Fastify API, a SQLite database, and deterministic synthetic data.

## Requirements

- Node.js 24 or newer
- npm 11 or newer

## Start locally

1. Copy `.env.example` to `.env` and set local secrets if not already configured.
2. Start the API with `npm run dev`.
3. In another terminal, start the frontend with `npm run dev:frontend`.
4. Open `http://127.0.0.1:5173/`.

The API uses `DB_PATH` from `.env`. It initializes an empty database with synthetic demo data on first start.

## Reset a separate demo database

Run `npm run db:reset:demo`. This creates or replaces only `data/demo/spw-demo.sqlite` with the built-in synthetic dataset. The command refuses to target the configured project database. To use this database in the app, set `DB_PATH=data/demo/spw-demo.sqlite` in `.env` and restart the API. When the app is already running on that isolated demo database, OPS and ADM can also use **Reset demo data** in the top bar; the app asks before clearing demo changes and history.

The built-in dataset includes 50 synthetic pilgrims, 56 watches, three hotels with different capabilities, four synthetic routes, and accounts for all six roles. All demo accounts share the locally configured demo password (`DEMO_PASSWORD`, default set in `backend/src/db/seed.ts`).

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
