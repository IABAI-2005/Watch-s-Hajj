# WATCH-MODE — Pilgrim Watch Reference Capabilities & Transport Reality

This document describes the offline-first reference watch page (`/p/<code>`) implemented in Feature 003 (`003-watch-offline`) on branch `003-watch-offline`.

> **Important Honesty Notice:** This is a **software reference implementation** running in a mobile/desktop web browser over HTTPS or `localhost`. It is **not** microcontroller firmware, and all five external readiness gates in `data/PRE-DEMO-GATES.md` remain **OPEN / UNVERIFIED**.

---

## 1. Action Availability Matrix

| Action | Server Reachable (Online) | Local Wi-Fi Only (Hotel/Camp Gateway) | Nothing (Fully Offline) |
|---|---|---|---|
| Open / reload `/p/<code>` | Works (live + refreshes SW cache) | Works (local gateway + SW cache) | Works (cached SW shell + IndexedDB `pilgrim_plan`) |
| View time, stage, next instruction | Works | Works | Works (cached state + local `Decision Engine`) |
| Tap face: "أين أنا؟" / "ما الخطوة التالية؟" | Works | Works | Works (local) |
| Day view & manual confirm (`تم` / `لم يتم` / `لست متأكداً`) | Works + syncs `stage_summary` | Works + syncs to local gateway | Works locally (queued in IndexedDB outbox) |
| Local GPS position recording (10 s normal / 60 s ≤ 20% battery) | Works (local + duty-cycle uplink) | Works (local + duty-cycle uplink) | Works (local IndexedDB `track` store only) |
| Off-route & poor-accuracy warnings (`Decision Engine`) | Works | Works | Works (pure TypeScript on-device) |
| Pre-recorded Arabic audio clips (`draft_synthetic`) | Works when files exist; else honest missing-script list | Same | Same (cached locally) |
| Numbers-only speech synthesis | Works if Arabic voice installed | Same | Same |
| On-demand offline Makkah map (`D-042`) | Works if `data/map/makkah.pmtiles` installed | Works from local gateway | Works only if tiles/package cached |
| 3 s SOS hold | Queued → delivered after HTTP 200 ack | Queued → delivered to local gateway after ack | Queued locally; shows «محفوظة ولم تصل بعد» + seek staff |
| 4 preset help buttons (`D-055`) | Queued → delivered after HTTP 200 ack | Queued → delivered to local gateway after ack | Queued locally until gateway returns |
| Session expiry / revocation (`D-054`) | Server denies (`401`/`403`); outbox preserved | Gateway denies; outbox preserved | Local watch keeps working; outbox never discarded |
| Return wipe (`D-050`, `D-056`) | Flushes/hands over + real IndexedDB & CacheStorage wipe | Same | Honest handover required; wipe reported ONLY when executed |

---

## 2. How a Message Leaves the Device

### What exists today (Web Reference Implementation)
1. The watch page captures each event with original device `recordedAtMs` and optional `gpsTimestampMs`.
2. The event is stored in persistent browser `IndexedDB` (`watch-offline-v1`, store `outbox`) keyed by `clientEventId`.
3. When the local hotel/camp gateway is reachable over **HTTP/HTTPS on local Wi-Fi or localhost**, `OutboxSyncEngine` replays pending items in FIFO order with bounded exponential backoff (`5 s → 60 s`).
4. Only after an explicit HTTP `200` acknowledgement containing `receivedAtMs` and `ackId` does the UI mark the event «تم التسليم» (`Delivered`).
5. **Web platform limitation:** **A web page cannot do LoRa or BLE mesh.** Browsers have no access to raw sub-GHz LoRa transceivers or background BLE mesh advertising/relaying, and they cannot guarantee execution while hidden or suspended (disclosed honestly via the hidden-page gap banner).

### What requires native code or dedicated hardware
- **LoRa / LoRaWAN:** Requires a dedicated sub-GHz transceiver chip, antenna, firmware/native driver, local gateways, and Saudi CST regulatory approval (**External Gate 5**).
- **BLE Mesh:** Requires native mobile/embedded BLE radio APIs and background power/relay scheduling not available to standard web pages.
- **Range & cost figures:** This repository does **not** invent hardware unit costs, BOM prices, or field range claims. Actual Makkah/Holy Sites RF range, power draw, thermal limits, and hardware pricing must be measured and quoted from verifiable vendor/bench sources during **External Gate 4** (Hardware Lab & Field Validation).

---

## 3. Privacy & Safety Invariants
- Zero direct PII, zero raw voice recordings, and zero free-text conversations leave the watch wire (`D-050`).
- Zero requests leave `/p/<code>` to any public host (`watch-offline-network-audit.spec.ts`).
- GPS never auto-completes a ritual step (`D-045`).
- Religious content and audio clips remain explicitly marked `draft_synthetic` until qualified scholarly approval (**External Gate 1**).
