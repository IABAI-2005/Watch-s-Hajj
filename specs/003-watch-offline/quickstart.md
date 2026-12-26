# Validation Quickstart: 003-watch-offline

**Status**: **Planned Post-Implementation Validation Guide** (do NOT claim Feature 003 tests have run yet).

## Prerequisites
- Node.js `>= 24.0.0`
- HTTPS or `http://127.0.0.1:3000` (required for Service Worker, Geolocation, Wake Lock)
- **Important**: Do **NOT** run `npm run db:reset:demo` against `data/demo/spw-demo.sqlite` unless the Product Owner explicitly approves it. Use an isolated scratch database for automated validation tests when protecting demo data.

## References
- Data model & migrations: [data-model.md](./data-model.md)
- REST API & RBAC matrix: [contracts/rest-api.md](./contracts/rest-api.md)
- Watch-core, adapters, outbox & SW contracts: [contracts/watch-offline-protocol.md](./contracts/watch-offline-protocol.md)

## Planned Verification Commands (Post-Implementation — Not Yet Created or Executed)
1. **Build & typecheck**:
   - `npm run build`
   - `npm run typecheck`
2. **Unit & Backend API tests** (includes Feature 001/002 regression + planned Feature 003 suites):
   - `npm --workspace=packages/watch-core run test` (planned: `decision-engine.test.ts`, `outbox-engine.test.ts`)
   - `npm --workspace=frontend run test` *(planned script running `vitest run --config vitest.config.ts` reusing hoisted `vitest ^3.1.0`: `frontend/tests/timestamp.test.ts`, `frontend/tests/outbox-sync.test.ts` — outside `frontend/src`)*
   - `npm test` (runs all workspace unit + backend API suites)
3. **End-to-End & Runtime Audits**:
   - `npm run test:e2e` (Feature 001 baseline — requires demo DB state with reset enabled for `role-smoke.spec.ts`)
   - `npm run test:e2e:002` (Feature 002 baseline)
   - `npm run test:e2e:003` *(planned script running `e2e/watch-offline.spec.ts` and `e2e/watch-offline-network-audit.spec.ts` — real browser `IndexedDB`, `Service Worker` offline reload, verified wipe, off-route `±3 m` vs `±40 m`, missing audio scripts, isolation, zero public-host audit)*

## External Gates Reminder
All five gates in [data/PRE-DEMO-GATES.md](../../data/PRE-DEMO-GATES.md) remain **OPEN / UNVERIFIED**.
