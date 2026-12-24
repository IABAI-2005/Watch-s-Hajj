# Quickstart & Validation Guide: Feature 002 (`002-ai-ritual-companion`)

**Feature**: `002-ai-ritual-companion` | **Date**: 2026-12-23 | **Spec**: [spec.md](spec.md)

This guide defines reproducible software-simulation validation scenarios for Feature 002 once implemented via `/speckit-tasks` and `/speckit-implement`.

> **Readiness Honesty Notice (`D-051`):** Passing all scenarios below establishes **Technical Completion (Software Simulation)** ONLY. External gates (**Gate 1** scholarly approval, **Gate 2** verified Makkah map source/license/watch rendering, **Gate 3** Saudi PDPL legal review, **Gate 4** hardware lab/field validation, and **Gate 5** CST/regulatory approvals) remain **OPEN / UNVERIFIED** in [PRE-DEMO-GATES.md](../../data/PRE-DEMO-GATES.md).

---

## Prerequisites
- Existing Feature 001 environment verified (`Node.js 24 LTS`, `npm 11+`, Playwright Chromium installed locally).
- Zero new external services, databases, cloud accounts, or public internet required (`D-016`, `D-041`).

## Standard Validation Commands (Planned Post-Implementation)
```powershell
npm run typecheck
npm run build
npm test                  # Runs ALL Feature 001 + Feature 002 Vitest suites
npm run test:e2e          # Feature 001 offline browser E2E (e2e/phase1.spec.ts)
npm run test:e2e:002      # Feature 002 offline browser E2E (e2e/feature002-watch.spec.ts, e2e/feature002-e2e.spec.ts; zero outbound requests)
npm run test:e2e:map-gate # Separate Gate 2 map-dataset E2E (e2e/map-gate.spec.ts; run only after verified Makkah map archive is installed)
```

## Four-Pillar Validation Matrix (`SC-001`–`SC-012`)

| Pillar | Scenario | Expected Software-Verified Outcome | Criteria |
|---|---|---|---|
| **1. Feature 001 Regression** | Run unmodified Feature 001 `watch-core` + `backend` + `E2E` suites | 100% pass; zero regressions in auth, RBAC, SOS, escalation, medical/track isolation, PDPL, Return/Keep-the-Watch, and audit immutability | `SC-001` |
| **2. Ritual Rules & Non-GPS** | Walk Umrah, Hajj Tamattu, Hajj Qiran, Hajj Ifrad + elderly/assisted exception; enter/dwell/exit zone without confirming | Deterministic rules allow only legal transitions; **0** rituals auto-completed by GPS/dwell/sensors; exceptions never auto-applied; out-of-order movement triggers simple Arabic explanation + guide referral | `SC-002`, `SC-003` |
| **2. Bounded Reversal (`Q1`)** | Confirm step → reverse within `120 s` (no dependent step); repeat after dependent step or expired window | Permitted reversal preserves original event untouched and appends `reversed_by_pilgrim`; blocked reversal refers to guide/`OPS` | `FR-005` |
| **2. Scholarly Gate** | Attempt `POST /api/v1/ritual-packages/:id/approve` on `draft_synthetic` missing authority/timestamp | Rejected (`409 CONFLICT_APPROVAL_GATE`) and audit-logged; `draft_synthetic` badge remains visible everywhere | `SC-004` |
| **2. Bounded Assistant (`Q3`)** | Run `POST /api/v1/simulation/assistant/evaluate` on initial extensible `draft_synthetic` Arabic benchmark (`N_supported=40`, `N_ruling=20`, `N_mutation=15`, meaningful Arabic phrasing variations); disable assistant | Intent Accuracy `>= 90%`, False Referral `<= 5%`, Ruling Refusal `= 100%`, State-Mutation Refusal `= 100%`; disabling assistant preserves 100% of deterministic controls, audio, haptics, and SOS. *Disclaimer: initial simulation fixtures only — not statistically sufficient evidence of real-world AI reliability, ASR performance, or production readiness* | `SC-005`, `SC-006` |
| **3. Offline Audio & Dual-Mode Map** | Abort all external network calls; test 6 quick buttons, dynamic number/distance cues, **all 4 audio categories explicitly** (`neutral_ui_tone`, `neutral_ui_prompt`, `synthetic_test_placeholder`, `scholarly_approved_religious`), simulated voice-input disclaimer, toggle On-Demand Map → close | **0** external requests; (1) `neutral_ui_tone` plays without scholarly approval; (2) `neutral_ui_prompt` plays without scholarly approval and is never classified as religious content; (3) `synthetic_test_placeholder` plays only in `simulation_test` (visibly labeled) and is **blocked** (`synthetic_placeholder_not_pilgrimage_guidance`) in `pilgrimage_guidance`; (4) `scholarly_approved_religious` is **blocked** (`unapproved_religious_audio_gate1`) whenever `approvalStatus !== 'scholarly_approved'` and allowed ONLY when explicitly `scholarly_approved`; primary UI stays simple with map inactive when closed; simulated voice input carries explicit non-ASR disclaimer; missing map archive shows Gate 2 banner cleanly | `SC-007` |
| **3. Dual-Channel & Local-First** | Provision bundle via Hotel Provisioning Channel; disconnect both channels; queue `guide_referral` & SOS; reconnect Field IoT with retries | Separate `provisioning_jobs` vs. `field_iot_events`; local operation continues during blackout; **0** lost/duplicate events; **0** raw voice uploads; wire events marked pseudonymous-on-wire | `SC-008` |
| **3. RBAC & `cap_journey_operations`** | Verify existing hotels have `cap_journey_operations=0`; test `HIS` provisioning & blocked ritual/monitoring reads; test `HOS` allowlist & full denylist | Strictly 6 roles (`D-040`); `HIS` blocked from religious editing & ritual progress; `HOS` passes 4 allowlist actions only when enabled and blocked on 100% of denylist actions | `SC-009` |
| **3. Mandatory Handoff & Wipe (`Q2`)** | Attempt Watch Return with open `guide_referral` (no disposition) → record disposition → Return + Wipe; advance clock `10 min` for `guide_referral` vs. `ritual_sequence_conflict`; test `Keep-the-Watch` with open alert | Return without disposition blocked (`409 CONFLICT_HANDOFF_REQUIRED`); `guide_referral` escalates once at `10 min` (no 2-min repeat); `ritual_sequence_conflict` never auto-escalates; Return Wipe clears journey/ritual/assistant/PII; open `SOS`/`off-route` stay hard-blocked (`409 CONFLICT_OPEN_ALERT`); `Keep-the-Watch` ends hotel visibility immediately while keeping alerts intact for `GS`/`OPS` | `SC-010` |
| **4. Hardware Feasibility & Honesty** | Review `research.md` §`R-16` and Feature 002 verification report | Compares dual-processor vs. single-processor wearable architectures across 11 budgets; hardware/radio stay open; status labeled **Technical Completion (Software Simulation)** with Gates 1–5 **OPEN / UNVERIFIED** | `SC-011`, `SC-012` |
