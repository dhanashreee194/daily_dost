# 05 · Module-wise development plan

Assumptions: team of ~6 (2 backend, 2 web/desktop, 1 mobile, 1 QA/DevOps part-time) · 2-week sprints · estimates are *ideal-dev-days*, ±30 %.

## 1. Roadmap

| Phase | Sprints | Outcome |
|---|---|---|
| **0 Foundation** | S0–S1 | Repo, CI, auth, RBAC, DB+RLS, design system, sync skeleton |
| **1 MVP core** | S2–S5 | Leads, pipeline, tasks, notes, offline sync on all clients, installers |
| **2 Communication** | S6–S8 | WhatsApp inbox/templates/opt-in, notifications, reports |
| **3 AI marketing** | S9–S11 | Segments, campaigns, AI copy/score/reply, quotas |
| **4 Harden & launch** | S12–S13 | Security review, load test, store release, billing, onboarding |
| **5 Growth** | after | Contacts/companies, quotes, email, calendar sync, custom roles, automation |

## 2. Modules, owners, deliverables

Legend: **BE** backend, **FE** web/desktop, **MB** mobile, **QA**, **OPS**. Requirement IDs from the SRS.

### M0 · Platform & DevOps (OPS, BE) — 8 d
- Monorepo, lint/format, husky, CI (lint, typecheck, test, build), docker-compose, env management, Sentry, release pipelines (web → Pages, API image, Tauri signed builds, EAS).
- **Done when**: PR gates green; `docker compose up` gives working API + DB; tagged release produces `.msi`, `.dmg`, web bundle.

### M1 · Auth & users (BE 5 d, FE 3 d, MB 3 d) — FR-AUTH-*
- Login/refresh/logout, device sessions, invites, password reset, offline session policy, app lock (PIN/biometric), keychain storage.
- **Done when**: refresh rotation + reuse detection tested; deactivated user loses access within one request; offline grace window works.

### M2 · RBAC & tenancy (BE 6 d, FE 2 d) — FR-RBAC-*
- Permission matrix (`shared/rbac.ts`), guards, scope resolver (own/team/all), RLS policies, audit log.
- **Done when**: matrix unit tests + API tests for each role × endpoint; RLS test proves cross-tenant isolation even with a deliberately buggy query.

### M3 · Sync engine (BE 10 d, FE 6 d, MB 6 d, QA 5 d) — FR-SYNC-* — *highest risk, start first*
- HLC, push/pull, change_log, tombstones, scope-aware visibility, outbox, Dexie + SQLite adapters, status UI, wipe, schema versioning.
- **Done when**: 3-device property test converges; airplane test passes; 100k rows initial sync < 60 s on mid laptop.

### M4 · Leads & pipeline (FE 10 d, MB 8 d, BE 4 d) — FR-LEAD-01…08
- List/filter/search, Lead 360, stage history, kanban, import/export, duplicate detection, tags.
- **Done when**: demo parity + stage Won/Lost + reasons, works offline on all clients.

### M5 · Tasks, reminders, home (FE 6 d, MB 5 d, BE 2 d) — FR-TASK-*, FR-REP-01
- Due dates, Today view, local notifications, next-action → task idempotent, role-aware home.

### M6 · Admin & settings (FE 6 d, BE 4 d) — FR-ADM-*
- Users/roles, pipeline config, sources/tags, tenant settings, data export/delete.

### M7 · Desktop packaging (FE/OPS 6 d) 
- Tauri shell, tray + OS notifications, auto-updater, code-signing/notarisation, deep links, single-instance, crash reporting.
- **Done when**: signed installers update in place Win 10/11 + macOS (Intel/ARM).

### M8 · WhatsApp (BE 14 d, FE 8 d, MB 6 d) — FR-WA-*
- Embedded signup, webhooks, inbox, CSW logic, templates, opt-in, queue/retry/throttle, status ticks, media.
- **Done when**: sandbox + real number round-trip; template send outside CSW; STOP handling; queued-offline send verified.

### M9 · Reports (BE 5 d, FE 6 d, MB 3 d) — FR-REP-02…03
- Funnel, pipeline value, source performance, leaderboard; local compute + server team reports; CSV.

### M10 · AI marketing (BE 14 d, FE 8 d, MB 4 d, QA 4 d) — FR-AI-*
- Provider abstraction, metering/quota, redaction, copy generator, segment builder (+filter engine shared), scoring (rules + enhance), NBA, reply suggestions, ai_runs log, eval harness.
- **Done when**: golden-set pass ≥ 90 %, injection tests pass, quotas enforced.

### M11 · Campaigns (BE 8 d, FE 6 d) — FR-WA-09, FR-AI-06
- Segment → template → schedule → approve → throttled send → results; A/B.

### M12 · Voice & notifications (MB 4 d, FE 3 d, BE 3 d) — FR-VOI-01, FR-NOT-01
- Intent parser (shared, unit-tested), push registration, per-user notification prefs.

### M13 · Quality, security, launch (all) — 15 d
- Pen-test + ASVS checklist, load test (k6), backup/restore drill, a11y audit, i18n review, store listings, billing, docs.

## 3. Sprint plan (first 6 sprints in detail)

| Sprint | Goals | Exit demo |
|---|---|---|
| S0 | M0, auth skeleton, DB migrations, design tokens, `shared` + `sync` packages compiling | Login on web against local API |
| S1 | M1 finish, M2, sync push/pull happy path, Dexie adapter | Edit lead offline in browser, syncs on reconnect |
| S2 | M3 hardening, M4 lists + Lead 360 (web/desktop), SQLite adapter | Desktop installer (unsigned) works offline |
| S3 | M4 kanban/import, M5 tasks, mobile lead + tasks | Mobile airplane-mode demo |
| S4 | M5 reminders, home dashboards, M6 admin, role-based UI polish | 4 roles demo; manager sees team |
| S5 | M7 signing/updates, QA hardening, pilot with 1–2 friendly tenants | **MVP internal release** |

## 4. Parallelisation map
```
Week 1-4:  M0 ─┬─ M1 ─ M2 ─┐
               └─ M3 (sync) ┼─ M4 ─ M5 ─ M6 ─ M7
Week 9+:                    └─ M8 (WA) ─ M9 ─ M10 ─ M11 ─ M12 ─ M13
```
Backend WhatsApp (M8) can start in S3 in parallel with client work because it only needs `messages`/`leads` tables.

## 5. Working agreements (for every module)
- Shared types/schemas first (`packages/shared`), then API, then clients.
- Every new synced entity: add to `SYNC_ENTITIES`, migration with RLS + `change_log` trigger/handler, adapter table, contract tests.
- PR checklist: permission check + test, offline behaviour defined, i18n strings, a11y, telemetry, docs.
- Definition of Done: unit + integration tests, OpenAPI updated, feature flag if risky, demo recorded.
- Branching: trunk-based, short-lived branches, conventional commits.

## 6. Risks and mitigations
| Risk | Mitigation |
|---|---|
| Sync bugs corrupt data | Start M3 first, property tests, server is authoritative, daily backups, per-tenant resync tool |
| WhatsApp approval/policy delays | Start Meta business verification in S0; sandbox number for dev; `wa.me` fallback |
| WebView differences on desktop | Test matrix Win10/11 (WebView2) + macOS; ship WebView2 bootstrapper |
| IndexedDB eviction (web) | `navigator.storage.persist()`, server is source of truth, desktop/mobile are primary offline targets |
| AI cost/abuse | Quotas, small models by default, caching, per-tenant caps |
| Code-signing lead time | Order certs/Apple notarisation in S1 |
| Scope creep | Phase gates; Phase 5 items stay out of MVP |

## 7. Team onboarding path (day 1)
1. Read `README.md`, then SRS §3–4 and `03-offline-sync-design.md`.
2. `npm install && npm run db:up && npm run dev`.
3. Pick a ticket from your module; read `apps/api/src/sync/sync.service.ts` and `records/records.controller.ts` (REST + sync + RBAC share one write path) and `apps/api/test/e2e-smoke.mjs` (the behaviours that must never break).
