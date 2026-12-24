# Additive REST API Contract: Feature 002 (`002-ai-ritual-companion`)

**Feature**: `002-ai-ritual-companion` | **Date**: 2026-12-23 | **Base Path**: `/api/v1`

All Feature 001 endpoints documented in `specs/001-phase1-simulation-platform/contracts/rest-api.md` remain **unchanged** for zero regression risk (`D-041`), except for the additive Mandatory Handoff / Soft-Gate check on `POST /watches/:id/return` (`D-050`) and extended `complete-reset` / `simulate-subsequent-transfer-wipe` wipe fields.

All protected endpoints use the existing signed **HTTP-only JWT cookie** (`spw_session`), existing **6 RBAC roles** (`GS`, `OPS`, `ADM`, `MV`, `HIS`, `HOS` — no seventh role per `D-040`), centralized `policy.ts`, and audit logging of every denial (`403`) and action.

---

## New & Extended Endpoints

### 1. Ritual Content Packages & Scholarly Approval Gate (`D-044`, `FR-007`, `FR-008`)
| Method & Path | Allowed Roles | Notes / Safety Guards |
|---|---|---|
| `GET /ritual-packages` | `ADM`, `OPS` | Lists versioned packages with `approval_status` (`draft_synthetic` \| `scholarly_approved`), `reviewer_authority`, `approved_at`, `provenance` |
| `POST /ritual-packages` | `ADM`, `OPS` | Creates a new versioned package — forced to `approval_status = 'draft_synthetic'` by default |
| `POST /ritual-packages/:id/approve` | `ADM`, `OPS` | Attempts to promote package to `scholarly_approved`. **Rejects (`409 CONFLICT_APPROVAL_GATE`)** if `reviewer_authority` or `approved_at` or `provenance` is missing/empty (or if flagged `synthetic_only`). Logs attempt (allowed/denied) in `audit_logs`. *Note: Feature 002 itself does NOT provide scholarly approval (`Gate 1`).* |

### 2. Journey Templates (`D-043`, `FR-020`)
| Method & Path | Allowed Roles | Notes |
|---|---|---|
| `GET /journey-templates` | `ADM`, `OPS`, `HIS` (read active catalog for own-hotel checkout) | Returns template metadata (`pathway_type`: `umrah`/`hajj_tamattu`/`hajj_qiran`/`hajj_ifrad`), `ritual_package_id`, `approval_status` badge (`draft_synthetic` clearly visible!) |
| `POST /journey-templates`, `PATCH /journey-templates/:id` | `ADM`, `OPS` | Creates/updates reusable templates; **`403`** for `HIS`, `HOS`, `GS`, `MV` |

### 3. Hotel Provisioning Channel (`D-043`, `D-048`, `FR-021`, `FR-026`)
| Method & Path | Allowed Roles | Notes / Isolation |
|---|---|---|
| `POST /watches/:id/provision-journey` | `HIS` (own hotel only, checkout/available watch + active `hotel_stays` guest), `ADM`, `OPS` | Selects approved `template_id` + permitted non-religious preferences (`pref_locale`, `pref_volume_pct`, `pref_default_visual_mode`). Creates `pilgrim_journeys` + `provisioning_jobs` (`channel_mode: 'hotel_provisioning_local'`). **Never** accepts custom religious rules or ritual sequences. Cross-hotel → `403` + audit log |
| `GET /watches/:id/provisioning-jobs` | `HIS` (own hotel, non-PII manifest/status only), `ADM`, `OPS` | Lists bundle version manifests & transfer status (`queued`, `transferring`, `verified`, `applied`, `failed`) separately from `watch_commands` / `field_iot_events` |

### 4. Active Pilgrim Journeys & Exclusive `HOS` Allowlist (`D-043`, `FR-022`–`FR-024`)
| Method & Path | Allowed Roles | Notes / Isolation |
|---|---|---|
| `GET /journeys` | `OPS` (all), `GS` (assigned groups, minimized summary), `HOS` (own hotel active stays ONLY when `cap_journey_operations = 1`) | **`403`** for `HIS` (no ritual progress access!), `MV` (aggregate only), `ADM` (no personal journey progress), and `HOS` when `cap_journey_operations = 0`. Returns **minimized operational summary only** — zero raw voice, zero detailed ritual history, zero assistant logs, zero medical values, zero detailed location tracks. `OPS`/`GS` use `LEFT JOIN` so detached `Keep-the-Watch` records remain visible where authorized |
| `PATCH /journeys/:id/operational` | **`HOS` (strictly `cap_journey_operations = 1` + own hotel + `hotel_stays.hotel_view_active = 1`)**, `OPS` | **Exclusive 4-item allowlist:** permits updating ONLY `assigned_route_id` (within pilgrim's group approved routes), `assigned_assembly_point_id` (within group), `pref_locale`, `pref_volume_pct`, `pref_default_visual_mode`, and optional `triggerOperationalSync: true`. **Strict denylist (`403` + audit log):** rejects any field attempting to change `pathway_type`, `ritual_package_id`, ritual rules, completion state, or `Keep-the-Watch` devices |

### 5. Field IoT Channel Compact Events (`D-048`, `D-050`, `FR-026`, `FR-029`)
| Method & Path | Allowed Roles | Notes |
|---|---|---|
| `POST /field-iot/uplink` | **`OPS`, `ADM`** (HTTP-only session cookie for `/watch`; server simulator runs in-process; zero static frontend secrets) | Transport-agnostic compact event ingestion (`FieldIoTPacket`). Rejects stale `stateEpoch` (`409 CONFLICT_STALE_EPOCH`), deduplicates on `UNIQUE(watch_id, client_event_id)`, rejects any payload containing direct PII or raw audio fields (`400 VALIDATION_ERROR`). Explicitly documented as **pseudonymous-on-wire / server-identifiable** (never anonymous). Triggers `journey_alerts` creation for `guide_referral` and `ritual_sequence_conflict` |

### 6. Journey Alerts & Mandatory Handoff Dispositions (`D-050`, `Q2` Option C, `FR-030`–`FR-034`)
| Method & Path | Allowed Roles | Notes |
|---|---|---|
| `GET /journey-alerts` | `OPS` (all), `GS` (assigned groups, minimized), `HOS` (own hotel active `hotel_view_active = 1` ONLY when `cap_journey_operations = 1`) | **`403`** for `HIS`, `ADM`, `MV`, and `HOS` without `cap_journey_operations = 1`. On `Keep-the-Watch` or Return, `hotel_view_active = 0` immediately hides alerts from hotels while `GS`/`OPS` retain access (`M4`) |
| `POST /journey-alerts/:id/acknowledge` | `GS` (group), `HOS` (own hotel + `cap_journey_operations = 1` + active stay), `OPS` | Marks alert `acknowledged`, logs actor & timestamp |
| `POST /journey-alerts/:id/escalate` | `GS`, `HOS` (authorized) | Manual escalation to `OPS` (remember: `guide_referral` also auto-escalates once at `10 min` default; `ritual_sequence_conflict` never auto-escalates) |
| `POST /journey-alerts/:id/disposition` | `GS` (group), `HOS` (own hotel + `cap_journey_operations = 1` + active stay), `OPS` | Records **Mandatory Handoff / Soft-Gate Disposition** (`resolved_with_assistance` \| `handed_over` \| `unresolved_escalated`) + `transferred_to_role` + mandatory `note`. Marks alert `disposed` and writes immutable `audit_logs` entry |

### 7. Extended Watch Lifecycle Return (`D-032`, `D-050`, `FR-031`–`FR-034`)
- **`POST /watches/:id/return`**:
  - Open Feature 001 `sos` / `off_route` → **`409 CONFLICT_OPEN_ALERT`** (unchanged hard block).
  - Open Feature 002 `guide_referral` / `ritual_sequence_conflict` without disposition → **`409 CONFLICT_HANDOFF_REQUIRED`** (lists unresolved alert IDs; never silently auto-closes!).
  - Once all open journey alerts have recorded dispositions → transitions watch to `returned_pending_reset`, immediately sets `hotel_view_active = 0` on `hotel_stays`, `pilgrim_journeys`, and `journey_alerts`.
- **`POST /watches/:id/complete-reset` & `POST /watches/:id/simulate-subsequent-transfer-wipe`**:
  - Also wipe `journeyPlan`, `ritualState`, `localConfirmationHistory`, and `assistantHistory` on the watch, increment `state_epoch`, emit SSE `watch_state_reset`.
- **`POST /watches/:id/keep-transfer`**:
  - Sets `hotel_view_active = 0` on `hotel_stays`, `pilgrim_journeys` (`status = 'kept_detached'`), and `journey_alerts` — **immediately ending hotel visibility while preserving unresolved alerts for `GS`/`OPS`!**

### 8. Bounded Assistant Reproducible Benchmark (`Q3` Option A, `SC-005`)
| Method & Path | Allowed Roles | Notes |
|---|---|---|
| `POST /simulation/assistant/evaluate` | `OPS`, `ADM` | Runs the deterministic `draft_synthetic` Arabic benchmark dataset (`N_supported`, `N_ruling`, `N_mutation`) against `bounded-assistant.ts` and returns exact numerators, denominators, pass/fail against `SC-005` thresholds, and explicit non-ASR / non-production disclaimer |

### 9. Hotel Capability Profile Extension (`D-043`)
- Existing `PATCH /hotels/:id/capabilities` accepts optional boolean `cap_journey_operations` (defaults to `0`, audited, never exposed to `HIS` as a granted permission).

---

## Updated Error Codes (Additive to Feature 001)
- `CONFLICT_HANDOFF_REQUIRED` (`409`) — Open `guide_referral` or `ritual_sequence_conflict` alert lacks an explicit disposition before Watch Return.
- `CONFLICT_APPROVAL_GATE` (`409`) — Attempt to deploy or mark `draft_synthetic` religious content as `scholarly_approved` without complete approval metadata.

---

## Updated 6-Role × 6-Flag Summary (`D-040`, `D-043`, `D-050`)

| Action / Resource | `OPS` | `ADM` | `GS` | `MV` | `HIS` | `HOS` (`cap_journey_operations=1`) | `HOS` (`=0`) |
|---|---|---|---|---|---|---|---|
| Publish Ritual Packages & Journey Templates | Yes | Yes | No | No | No | No | No |
| Promote `draft_synthetic` without metadata | **Blocked** | **Blocked** | No | No | No | No | No |
| Checkout Select Approved Template & Provision | Yes | Yes | No | No | **Yes (own hotel)** | No | No |
| View Minimized Journey Summary (`GET /journeys`) | All | No | Assigned | No | **No** | Active stays | **No** |
| Adjust Route/Prefs & `operational_sync` | Yes | No | No | No | **No** | **Yes (allowlist)** | **No** |
| Change Ritual Type / Rules / Completion State | No* | No | No | No | **No** | **No (denylist)** | **No** |
| Read Raw Voice / Detailed Ritual / Tracks / Medical | Medical+Tracks only | **No** | **No** | **No** | **No** | **No** | **No** |
| View `guide_referral` / `ritual_sequence_conflict` | All | No | Assigned | No | **No** | Active stays | **No** |
| Record Mandatory Handoff Disposition | Yes | No | Assigned | No | **No** | Active stays | **No** |
| Run Assistant Benchmark (`evaluate`) | Yes | Yes | No | No | No | No | No |

*\*Even `OPS` cannot bypass the deterministic Ritual Rules Engine or mark a ritual completed via GPS alone.*
