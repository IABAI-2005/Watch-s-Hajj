---
surface: app
mode: operate
---

# Smart Pilgrim Watch — Design Direction

## Product and audience

An Arabic and English local simulation used by ministry operations, supervisors, administrators, hotel teams, and a virtual watch workflow. Roles remain equal in product scope; each role sees its existing permitted tasks and data. The interface supports frequent scanning and deliberate operational actions.

## Design philosophy

Use the visual language of a pilgrim journey atlas: warm stone and paper surfaces, deep Haram green, crisp route marks, and explicit Arabic first instructions. The sign-in story uses a real Kaaba photograph with a soft readable veil. Inside the application, horizontal top navigation replaces the tall menu bar. The virtual watch has a wearable bezel and a clear direction face. Maps and route guidance are local. Demo journeys remain synthetic.

## Palette

| Token | Value | Use |
| --- | --- | --- |
| `canvas` | `#F3F1E9` | Warm paper and stone main background |
| `surface` | `#FFFEFA` | Work surfaces and forms |
| `ink` | `#182521` | Main text and dark header surfaces |
| `muted` | `#65736D` | Secondary text |
| `line` | `#DCE3DD` | Dividers and control borders |
| `route` | `#176B50` | Primary actions and active route state |
| `route-soft` | `#E4F1EA` | Selected navigation and calm route status |
| `attention` | `#A65C14` | Needs-attention states |
| `attention-soft` | `#FFF2D9` | Attention background |
| `critical` | `#B43D3A` | Active emergency state |
| `info` | `#316B94` | Informational and connection states |

Color never carries status by itself; pair it with text or an icon. Keep the warm neutral ground and green accent across Arabic and English.

## Typography

- Arabic: locally bundled Noto Sans Arabic.
- English and Latin identifiers: locally bundled Inter.
- Body: 14–16px, comfortable line height; dense data may use 12–13px with clear contrast.
- Page title: 24–28px, medium or semibold. Section titles: 16–18px.
- Use tabular figures for timestamps and counts; use monospace only for IDs and technical values.
- Mixed language identifiers and codes should be isolated with `bdi` or LTR direction.

## Spacing and grid

- 4px base spacing scale; common gaps are 8, 12, 16, 24, and 32px.
- Desktop: fixed 248px role navigation rail, flexible content, maximum content measure around 1440px.
- Tablet: collapsible rail and two-column work areas where content allows.
- Mobile: single-column content, compact top bar, touch-sized actions, and bottom navigation for the primary destinations available to that role.
- Tables become horizontally scrollable or transform to labeled rows on narrow screens; never drop required actions or role information.

## Surfaces, borders, and shadows

- Work areas use white surfaces, a full 1px border, and 12px corners.
- Reserve shadows for overlays that need separation; do not use shadows as the default card treatment.
- Inputs and buttons use 8px corners and a visible focus ring.
- Use Lucide icons consistently at 16–20px with labels for high-impact actions.

## Navigation and components

- The shell shows product identity, the current role, simulation state, language, and account actions.
- Role navigation is stable and only exposes destinations already allowed by the existing role logic.
- Dashboards lead with their actual primary task and status, followed by alert queues, tables, or workflow controls.
- Alerts use labeled severity and lifecycle state. Empty, loading, error, and permission states explain what happened and the next available action.
- Demo accounts and synthetic data are explicitly labeled.
- Keep existing API contracts, feature content, authentication, RBAC, and workflows.

## Motion and interaction

- Use a 120–180ms ease-out for hover, focus, and pressed feedback.
- Animate navigation selection, page entry, and meaningful status changes; keep timing short and calm.
- Route instructions can be spoken after a user gesture. Automatic spoken updates require opt-in and use the deterministic local route cue.
- No continuous decorative motion. Respect `prefers-reduced-motion`.

## Responsive and accessibility behavior

- Root document language and direction follow the selected locale.
- Use CSS logical properties so navigation and layouts mirror correctly in RTL.
- Keep all actions keyboard reachable, with visible focus and at least 44px touch targets where practical.
- Maintain WCAG AA text contrast and expose non-color state cues.
- Check Arabic and English at 320px, 768px, 1280px, and 1440px widths.

## Trust boundaries

- Every person, route, alert, and benchmark in the demo is synthetic.
- The bundled offline map is built from an OpenStreetMap extract and must display OSM attribution. Virtual watch routes remain synthetic, so simulated device coordinates must not be described as live pilgrim tracking.
- Route direction is computed locally from existing route state. The bounded assistant does not provide religious rulings.
- API credentials belong in server environment variables. Never commit user-provided keys or expose them in client code.
- Do not claim scholarly approval, PDPL certification, validated hardware, or production readiness. Keep the five external readiness gates visible where the existing app presents them.

## Research notes

Nusuk publicly describes a journey spanning permits, lodging, transport, and on-ground services; that supports organizing this simulation around journey stages and role tasks. The official platform is a domain reference only, not a layout template. References: [Nusuk](https://www.nusuk.sa/en/about/) and [Pilgrim Experience Program](https://www.pep.gov.sa/en/news/984).

The product review also reinforces three useful expectations: one connected journey view, maps that can explain routes and nearby services, and group/companion context. The Hajj Suvidha app describes navigation across Makkah and the holy sites, emergency support, and an assistant. This project applies the pieces it can verify locally: role-specific journey context, route-derived Arabic voice guidance, offline map tiles, and a distinct SOS path. It does not claim integration with official services. References: [Nusuk Maps and services](https://www.pep.gov.sa/en/news/984), [Nusuk group and digital card features](https://www.nusuk.sa/en/about/), [Haj Suvidha App 2.0 circular](https://www.hajcommittee.gov.in/uploads/circulars/174662365523Circular%20No.45_Haj%20Suvidha%20App%202.0-1.pdf).
