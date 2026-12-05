---
description: Frontend conventions for React, TypeScript, Vite, Tailwind CSS, shadcn/ui, TanStack Query, React Hook Form, Zod, and Recharts
---

# Frontend React & UI Rules

## Architecture & Data Fetching
- Stack: React + TypeScript + Vite + Tailwind CSS + shadcn/ui + React Hook Form + Zod + TanStack Query + Recharts.
- Keep `src/lib/api-client.ts` centralized with automatic auth header / cookie handling, refresh-token retry queue, and typed API errors.
- All server state goes through TanStack Query hooks (`useQuery`, `useMutation`) with structured query keys scoped by `organizationId` and `userId`.
- All forms use `react-hook-form` + `@hookform/resolvers/zod` sharing validation constraints with backend rules where applicable.
- Never perform authoritative leave day, sandwich, or balance calculations only on the client: call the backend calculation preview endpoint (`POST /api/v1/leaves/calculate-preview`) and display its transparent breakdown.

## UI/UX Standards
- Every page and widget must explicitly handle **loading** (skeletons), **empty** (helpful message + action), **success**, and **error** (recoverable retry/feedback) states.
- Tables must use **server-side pagination, sorting, filtering, and search** — never load unbounded lists into memory.
- Destructive actions (delete, deactivate, cancel approved leave, revoke, terminate employee) require an explicit confirmation dialog (and reason input where required by policy).
- Navigation items are filtered by user permissions, but always rely on backend 403 enforcement as the source of truth.
- Zero dead buttons, zero fake/static charts, zero placeholder "Coming soon" views in delivered phase modules.
- Responsive design: collapsible desktop sidebar, breadcrumbs, top bar with profile & notification bell; mobile-friendly navigation and card/table adaptations.
