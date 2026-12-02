# SimpleCRM

Role-based CRM that runs as a **Windows/macOS desktop app and mobile app fully offline**, and as a **web app**,
with **WhatsApp** and **AI marketing**. One TypeScript codebase for domain logic, sync and API.

> Start with `docs/`. Everything the team needs to begin is here: requirements, architecture, sync design, plan, and a working skeleton.

## Documents
| Doc | Purpose |
|---|---|
| [docs/00-demo-analysis.md](docs/00-demo-analysis.md) | What the HTML demo gets right, its bugs, and missing features |
| [docs/01-SRS.md](docs/01-SRS.md) | Requirements (IDs, roles matrix, NFRs, acceptance) |
| [docs/02-architecture.md](docs/02-architecture.md) · [architecture.html](docs/architecture.html) | Stack decisions, diagrams, deployment, scaling, cost |
| [docs/03-offline-sync-design.md](docs/03-offline-sync-design.md) | Sync protocol, conflicts, edge cases |
| [docs/04-whatsapp-and-ai.md](docs/04-whatsapp-and-ai.md) | WhatsApp rules/flow and AI marketing design + guardrails |
| [docs/05-development-plan.md](docs/05-development-plan.md) | Module-wise plan, sprints, risks |

## Repo layout
```
packages/shared   RBAC matrix, entity schemas (zod), HLC, LWW merge, lead scoring, segment DSL, uuidv7
packages/sync     SyncEngine + StorageAdapter/Transport interfaces (+ memory adapter, tests)
apps/api          NestJS: auth, RBAC guard, sync push/pull, records REST, WhatsApp, AI marketing; Postgres RLS
apps/web          React + Vite PWA, Dexie adapter, role-aware screens ported from the demo
apps/desktop      Tauri 2 shell around apps/web (Windows + macOS)
apps/mobile       Expo app + SQLite adapter (NOT in the npm workspace on purpose; see its metro.config.js)
```

## Quick start
Requirements: Node 20+, Docker (or any Postgres 16).
```bash
cp .env.example .env            # set secrets
npm install
npm run db:up                   # postgres, redis, minio
npm run db:migrate && npm run db:seed
npm run build                   # builds shared/sync first
npm run dev                     # api :3000 + web :5173
```
Sign in at http://localhost:5173 with workspace `demo`; the seeded users (one per role) and their password are printed by `npm run db:seed` (`apps/api/src/db/seed.ts`). Change them outside local dev.

Desktop: install Rust, then `npm run desktop:dev` (see apps/desktop/README.md).
Mobile: `cd apps/mobile && npm install && npx expo start` (Android emulator: `EXPO_PUBLIC_API_URL=http://10.0.2.2:3000`).

Smoke test (needs API running + seeded DB): `API=http://localhost:3000 node apps/api/test/e2e-smoke.mjs`

## What is verified vs. not
Verified in this repo: shared/sync/api unit tests, TypeScript builds for shared/sync/api/web, and a 30-check
black-box test (`e2e-smoke.mjs`) against real Postgres 17 covering: login for all 6 roles, scope-aware sync pull,
RBAC on push, idempotent replay, HLC skew rejection, field-level merge, offline-created rows, reassign visibility,
server-side status propagation, WhatsApp webhook signature checks, refresh-token rotation + reuse detection,
and RLS (zero rows without a tenant).

**Not run here:** the Tauri desktop build (needs Rust), the Expo mobile app (typecheck/run not performed),
real WhatsApp and LLM calls (need credentials), browser UI walkthrough.

## Known simplifications (tracked in the plan)
- Notes/messages are scoped by author/sender, not by the parent lead's visibility (fix in M4/M8).
- Job queue is in-process with retry; swap for BullMQ/Redis in M8 (interface unchanged).
- Phone numbers are not normalised to E.164 yet; WhatsApp lead matching uses the last 10 digits.
- Web stores the session in `localStorage`; desktop/mobile should use OS keychain/SecureStore (mobile does).
- Mobile does not yet refresh tokens or use SQLCipher; desktop updater/notifications/signing are M7.
- No pagination UI, custom roles, contacts/companies, quotes, email, campaigns CRUD, billing (see SRS priorities S/C).
- `change_log` grows forever; compaction/partitioning is listed in the scaling path.
