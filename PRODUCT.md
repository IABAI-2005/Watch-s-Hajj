# Product

<!-- impeccable:product-schema 1 -->

## Platform

web

## Users

All six product roles are in scope with equal importance: operations room operators, system administrators, ministry viewers, group supervisors, hotel inventory staff, and hotel operations staff. The virtual watch is also a simulated pilgrim-facing surface.

## Product Purpose

Smart Pilgrim Watch is a local software simulation platform for the watch, hotel provisioning, and ministry operations workflows described in `specs/001-phase1-simulation-platform/` and `specs/002-ai-ritual-companion/`. It helps users exercise those workflows with synthetic data and verify role-specific behavior.

## Positioning

The project combines a virtual watch, simulation clock, pilgrim and watch lifecycle, hotel provisioning, operational alerts, journey guidance, and role-scoped dashboards in one local demo. It is software simulation only.

## Operating Context

Users sign in under six roles, operate the virtual watch or role-specific hotel and ministry screens, and run controlled simulations. The app supports Arabic RTL and English. Development uses a React/Vite frontend, Fastify API, and SQLite database without required cloud services.

## Capabilities and Constraints

- Existing working capabilities and API contracts are defined by the feature specifications and implementation under `frontend/`, `backend/`, and `packages/watch-core/`.
- The six role permissions, hotel capability differences, synthetic routes, simulated alerts, and ritual workflows must be preserved.
- All included demo people and operational events are synthetic. The interface must identify demo data as synthetic.
- The project database path is configurable through `DB_PATH`. Demo and reset workflows must target a separate demo database and must not reset the configured project database.
- Offline map data is absent and map coverage, licensing, scholarly approval, PDPL review, physical hardware validation, and regulatory readiness remain open external gates in `data/PRE-DEMO-GATES.md`.
- No real pilgrim, medical, map-licensing, production-readiness, or AI accuracy claims may be introduced.

## Brand Commitments

Keep the product name “Smart Pilgrim Watch” / “ساعة الحاج الذكية”, preserve the existing Arabic and English support, and use clear operational language. No visual brand system is established in the project documentation.

## Evidence on Hand

Product specifications, API contracts, deterministic synthetic seed data, automated unit/API/E2E tests, and the existing application are present in the repository. No verified offline map bundle or production validation evidence is present.

## Product Principles

- Preserve the behavior and permissions specified for each role.
- Make operational status, alerts, and next actions easy to scan.
- Keep simulation and synthetic content explicit.
- Keep essential demo workflows local and repeatable.
- Do not present simulation as production readiness.

## Accessibility & Inclusion

Support Arabic RTL and English, readable contrast, keyboard-operable controls, and responsive layouts. Preserve role-specific data access and make critical status understandable without relying on color alone.
