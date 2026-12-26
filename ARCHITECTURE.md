# ARCHITECTURE — Smart Pilgrim Watch (Offline-First Reference System)

This document summarizes the implemented architecture through Feature 003 (`003-watch-offline`) on branch `003-watch-offline`.

---

## 1. High-Level Topology (Local Gateways + Store-and-Forward)

```text
Pilgrim Watch Browser (/p/<code>)
  ├── Service Worker (frontend/public/sw.js)     — app shell cache; /api/* network-only
  ├── IndexedDB (watch-offline-v1)               — package, progress, track, outbox, meta
  ├── 5 Hardware-Neutral Adapters                — GPS, Audio, Storage, Transport, Battery
  └── @spw/watch-core (pure TypeScript)          — Decision Engine, Ritual Engine, Outbox Engine
         │
         │  Same-origin local Wi-Fi / HTTPS (zero public hosts)
         ▼
Hotel / Camp Local Gateway (Node.js Fastify + SQLite WAL)
  ├── Hotel Provisioning Channel (D-048)         — approved hotel routes, versioned SHA-256 packages
  ├── Field IoT Channel (D-048, D-055)           — compact PII-free events, preset help alerts
  ├── Telemetry & Alert Pipeline                 — preserved device timestamps, late-SOS wall-clock flag,
  │                                                sim-clock escalation timers, D-030 repeat-SOS dedup
  └── Multi-Hotel RBAC (strictly 6 roles, D-040) — hotel_id isolation, D-038 OPS-only server tracks
```

> **City-Wide Coverage Reality:** Continuous city-wide live coverage across Makkah, Mina, Arafat, and Muzdalifah requires **per-device dedicated radio hardware plus physical gateway coverage**, which is **not implemented** in this software simulation. Here, the local hotel/camp Node.js server acts as the gateway standing in for the field channel, and transit between gateways relies on on-device **store-and-forward** (`IndexedDB` outbox + FIFO replay).

---

## 2. Dual-Channel Separation (`D-048`)
1. **Hotel Provisioning Channel:**
   - Used during hotel preparation and handover to distribute large static bundles: versioned SHA-256 `hotel_packages` (approved own-hotel/global routes + precomputed `turn_points_json`, map archive reference, audio pack manifest) and compact per-pilgrim plans (`GET /api/v1/pilgrim/package`, `GET /api/v1/pilgrim/me`).
2. **Field IoT Channel:**
   - Carries compact, personally non-identifying uplink packets (`POST /api/v1/field-iot/uplink` & `POST /api/v1/telemetry/uplink`) with `clientEventId` deduplication, `stateEpoch` conflict checking, preserved `recordedAtMs`/`gpsTimestampMs`, and explicit acknowledgement metadata (`receivedAtMs`, `ackId`).

---

## 3. Core Safety & Governance Boundaries
- **Decision Engine vs. Ritual Rules Engine (`D-045`, `D-046`):**
  - Both run deterministically in pure TypeScript inside `packages/watch-core`.
  - The **Decision Engine** (`decision-engine.ts`) is **never called "AI"**, performs zero external calls, and reads `ritual-engine.ts` without mutating state.
  - GPS never auto-completes a ritual; only explicit pilgrim confirmation (`تم` / `لم يتم` / `لست متأكداً`) updates progress.
- **Six-Role RBAC & Multi-Hotel Isolation (`D-040`, `D-043`, `D-053`):**
  - `HOS` (`cap_journey_operations = 1`) authors own-hotel route drafts (`is_approved = 0`) and builds approved hotel packages.
  - `OPS`/`ADM` approve routes (`is_approved = 1`, computing `turn_points_json`).
  - `HIS` provisions only approved routes, performs handover readiness checks (readiness only; zero location/SOS/ritual history), and is explicitly denied track replay.
  - Server-side historical location tracks (`GET /api/v1/pilgrims/:id/tracks`) remain strictly `OPS`-only (`D-038`).
- **Return Flow & Honest Wipe (`D-050`, `D-056`):**
  - Unsent outbox events are flushed or formally handed over before running real `IndexedDB` + `CacheStorage` deletion.
  - The server computes `wipe_confirmed = (indexeddb_wiped && cache_wiped)` — never trusting an unverified client summary.

---

## 4. Open External Readiness Gates (`data/PRE-DEMO-GATES.md`)
All five external gates remain **OPEN / UNVERIFIED**:
1. Qualified scholarly approval of religious content & Arabic audio.
2. Verified Makkah offline map source, licensing, coverage, and real watch rendering validation.
3. Formal Saudi PDPL legal review.
4. Physical watch hardware laboratory & field validation.
5. Saudi communications & regulatory approvals (including CST).
