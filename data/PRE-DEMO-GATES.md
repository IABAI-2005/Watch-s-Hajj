# External Readiness & Pre-Demo Gates — Smart Pilgrim Watch (Features 001, 002 & 003)

**Status**: Open external dependencies tracked explicitly and honestly (NOT silently resolved).

> **Important Distinction (`D-051`):** **Technical Completion** of Feature 001 (`001-phase1-simulation-platform`), Feature 002 (`002-ai-ritual-companion`), or Feature 003 (`003-watch-offline`) means the software, simulation, automated tests, documentation, and feasibility deliverables meet approved technical acceptance criteria. Technical completion **MUST NEVER** be represented as production readiness, religious approval, legal PDPL compliance certification, or proven physical hardware readiness while any gate below remains open.

---

## Five External Readiness Gates (`D-051`)

### Gate 1 — Qualified Scholarly Approval of Religious Content & Arabic Audio (`D-044`, `D-045`, `D-047`, `D-051`)
- **Status:** **OPEN / UNVERIFIED**
- **Scope:** Umrah, Hajj Tamattu, Hajj Qiran, Hajj Ifrad rules, principal stages, approved variations, exceptions for elderly/assisted pilgrims, approved assistant response templates, and pre-recorded Modern Standard Arabic audio scripts/recordings.
- **Required before production use:** Formal review and traceable sign-off metadata (`content_version`, `approval_status = 'scholarly_approved'`, `reviewer / approving authority`, `approved_at`, `provenance`) from a qualified scholarly authority.
- **Simulation safeguard:** All synthetic/placeholder religious content remains explicitly marked `draft_synthetic` and blocked from production deployment. Feature 002 itself does **not** grant scholarly approval.

### Gate 2 — Verified Offline Makkah & Holy Sites Map Source, Licensing, Coverage & Real-Watch Rendering (`SC-008`, `T071`, `CHK034`, `D-013`, `D-042`, `D-051`)
- **Status:** **OPEN / UNVERIFIED** — no dataset, exact bounding coordinates, building-footprint coverage guarantee, legal license clearance, or physical watch rendering performance is claimed.
- **Required before Ministry demo (`001` dashboard map):** Select a legally reusable source (e.g., OSM extract under ODbL 1.0 with attribution + share-alike review, or authorized Saudi Ministry GIS extract with written permission), place `makkah.pmtiles`, `style.json`, `glyphs/`, `sprites/`, `rtl-text.js`, and `manifest.json` in runtime `data/map/` (outside `frontend/public/`), then run:
  - `npm run map:verify`
  - `npm run test:e2e:map-gate`
- **Additional requirement for Feature 002+ (on-watch dual-mode map):** Independently validate compressed archive size, storage footprint, battery impact, thermal behavior, and rendering performance on physical watch hardware (`D-042`, `D-049`). Feature 003's browser-side on-device storage budgets (documented in `WATCH-MODE.md`) do not close this hardware gate.

### Gate 3 — Formal Saudi PDPL Legal Review (`CHK026`, `CHK036`, `D-008`, `D-050`, `D-051`)
- **Status:** **OPEN / UNVERIFIED**
- **Scope:** Synthetic data only is used in Features 001 and 002.
- **Required before any real pilgrim personal, medical, or journey data enters the platform:** Formal legal review covering:
  - Data-controller / processor split between hotels, the Saudi Ministry of Hajj and Umrah, and platform operators.
  - Legal classification of ritual-state, journey-summary, and assistant-interaction data (pseudonymous-on-wire / server-identifiable vs. anonymized).
  - Distinction between operationally necessary data and optional data collection, consent requirements, and legal retention start-triggers.
  - Saudi PDPL implementing regulations, cross-border/in-Kingdom hosting rules, and liability limits.

- **Additional note for Feature 003 (`D-056`):** Browser-side persistent storage (`IndexedDB` / `CacheStorage`) and honest wipe-on-return semantics require formal PDPL review alongside server-side retention before any real pilgrim data is stored on devices.

### Gate 4 — Hardware Laboratory & Field Validation (`D-003`, `D-042`, `D-047`, `D-049`, `D-051`)
- **Status:** **OPEN / UNVERIFIED** — hardware architecture decision remains open (`dual-processor MCU + App SoC` vs. `single-processor wearable SoC`).
- **Required before committing to physical hardware deployment:** Measured bench and Saudi environmental/field validation against the Feature 002 hardware-neutral engineering budgets:
  - CPU, RAM, storage capacity, and offline map/audio/NLU package sizes.
  - Battery endurance under realistic pilgrimage scenarios.
  - Thermal behavior in Saudi environmental conditions.
  - GNSS performance and known indoor/multi-level limitations (e.g., Haram/Mas'a).
  - Speaker audibility in crowded/noisy environments (and microphone + experimental offline Arabic ASR feasibility, if pursued).
  - Display/haptics usability, IoT power consumption/connectivity, durability, and operational reliability.

### Gate 5 — Saudi Communications & Regulatory Approvals (incl. CST) (`D-003`, `D-048`, `D-051`)
- **Status:** **OPEN / UNVERIFIED**
- **Scope:** Physical `Field IoT Channel` radio technology selection (`LoRaWAN`, `LTE-M`, `NB-IoT`, or hybrid) and local `Hotel Provisioning Channel` hardware transport remain undecided pending Gate 4.
- **Required before field pilot or production deployment:** Applicable Saudi communications and regulatory approvals, including **CST** frequency/device certification and gateway approvals where required.

---

## Additional Non-Blocking Open Policies & Copy Items

1. **Unresolved Commercial Policies (`D-019`, `CHK036`):** Legal watch ownership (`watches.inventory_ownership_type = 'unspecified'`), pricing, season rentals, deposits, Keep-the-Watch eligibility, warranty, firmware-update responsibility, and commercial connectivity subscriptions remain **Open**.
2. **Bilingual Simulated Notification Message Templates (`CHK012`):** Working Arabic/English simulated templates are implemented for Phase 1; final copy sign-off for Ministry demo remains a non-blocking open item.
