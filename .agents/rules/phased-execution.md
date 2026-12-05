---
description: Phased execution protocol for building ELMS across Phases 1 through 8
---

# Phased Execution Rules

1. **Follow Phase Order**: Implement Phases 1 → 8 sequentially as defined in [docs/PHASE_PLAN.md](docs/PHASE_PLAN.md). Do not implement later-phase features prematurely unless an explicit stub/extension point is required by the current phase.
2. **Pre-Phase Check**: Before writing code for any phase, read its section in `docs/PHASE_PLAN.md`, `DATABASE_SCHEMA.md`, `API_DOCUMENTATION.md`, and `BUSINESS_RULES.md`.
3. **Complete Slice**: Every feature in a phase must deliver database migration + backend service/engine + validated API + React UI (with loading/empty/error/success states) + RBAC enforcement + automated tests.
4. **Phase Exit Gate**: A phase is only complete when:
   - Typecheck (`tsc --noEmit`), lint, and build pass for both frontend and backend.
   - Prisma migrations and seed scripts run cleanly.
   - All unit, integration, and concurrency tests for the phase pass.
   - Relevant `.md` documentation (`API_DOCUMENTATION.md`, `DATABASE_SCHEMA.md`, `TESTING.md`, `README.md`) reflects the actual implemented behavior.
5. **Keep Track**: Report exact completed items, commands executed, test counts, and any remaining gaps honestly at the end of each phase.
