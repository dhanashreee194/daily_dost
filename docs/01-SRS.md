# 01 · Software Requirements Specification (SRS) — SimpleCRM

Version 0.1 (draft for review) · Format follows IEEE 830 / ISO 29148 headings.
Priority: **M** = must (MVP), **S** = should (v1.1), **C** = could (later).

## 1. Introduction

### 1.1 Purpose
Define the requirements for **SimpleCRM**, a role-based CRM for small and mid-size sales teams (primary market: India; multi-currency capable) that runs as a **Windows/macOS desktop app and a mobile app that work fully offline**, and as a **web app** when online, with **WhatsApp integration** and **AI-powered marketing**.

### 1.2 Scope
In scope: leads/pipeline, contacts, tasks/calendar, notes/activities, WhatsApp inbox + campaigns, AI marketing assistant, reports, RBAC, offline sync, admin. Out of scope for v1: email sync, telephony/VoIP, invoicing/accounting, marketplace/plugins.

### 1.3 Definitions
Tenant = one customer business. Owner = record owner (user). HLC = hybrid logical clock. WABA = WhatsApp Business Account. CSW = WhatsApp 24-hour customer-service window.

### 1.4 Stakeholders / users
| Persona | Needs |
|---|---|
| Business Owner / Admin | Setup, users, billing, see everything |
| Sales Manager | Team pipeline, reassign, targets, reports |
| Sales Executive | My leads, tasks, WhatsApp, fast mobile use, offline in the field |
| Marketing Manager | Segments, campaigns, templates, AI copy, ROI |
| Support / Viewer | Read-only or limited access |

## 2. Overall description

### 2.1 Product perspective
Local-first system. Each client holds a local database and syncs with a central API when connectivity exists. See [`02-architecture.md`](./02-architecture.md).

### 2.2 Platforms
| Platform | Tech | Offline |
|---|---|---|
| Web (Chrome/Edge/Safari/Firefox, latest 2 versions) | React PWA | Read + queued writes (service worker + IndexedDB) |
| Desktop Windows 10 (1809+)/11, macOS 12+ | Tauri 2 shell around the web app | Full offline |
| Mobile Android 8+ / iOS 15+ | Expo React Native | Full offline |

### 2.3 Operating environment, constraints, assumptions
- WhatsApp sending, AI calls, push and sync **need internet**. Everything else works offline; outbound WhatsApp messages and AI requests are **queued** and flushed when online.
- WhatsApp messaging follows Meta's rules (opt-in, approved templates outside CSW). Meta pricing and policies change; verify before launch.
- AI features use an LLM API (provider-abstracted; default Claude). Data sent to the LLM is minimised and tenant-opt-in.
- Cost target: run MVP for up to ~50 tenants on a single small server (see 02).

## 3. Roles and permissions (RBAC)

Permission = `resource:action:scope` where scope ∈ `own | team | all`. The authoritative matrix is code: [`packages/shared/src/rbac.ts`](../packages/shared/src/rbac.ts); enforced on **server (authoritative)** and **client (UX only)**.

| Capability | Owner/Admin | Sales Manager | Sales Exec | Marketing Mgr | Viewer |
|---|:-:|:-:|:-:|:-:|:-:|
| Leads read | all | team | own | all (no phone masking*) | all |
| Leads create / edit | all | team | own | – | – |
| Leads reassign | ✓ | ✓ (team) | – | – | – |
| Leads delete | ✓ | – | – | – | – |
| Tasks | all | team | own | own | – |
| WhatsApp inbox read/send | all | team | own | – | – |
| Campaign create/send | ✓ | approve | – | ✓ | – |
| AI assistant | ✓ | ✓ | ✓ (reply/summary) | ✓ | – |
| Reports | all | team | own | marketing | read |
| Users / roles / billing / WhatsApp connect | ✓ | – | – | – | – |
| Export data | ✓ | team | – | segment only | – |
| Audit log | ✓ | – | – | – | – |

\*Field-level masking (e.g., hide phone numbers for Viewer) is configurable (FR-RBAC-05). Custom roles (S) are built from the same permission strings.

## 4. Functional requirements

### 4.1 Authentication & accounts (AUTH)
- FR-AUTH-01 (M) Email + password login; passwords hashed with argon2id; min policy enforced.
- FR-AUTH-02 (M) Short-lived access JWT (15 min) + rotating refresh token bound to device; refresh reuse detection revokes the family.
- FR-AUTH-03 (M) Offline session: after one online login the app remains usable offline for N days (default 14, tenant-configurable); then online re-auth is required.
- FR-AUTH-04 (M) App lock on desktop/mobile: PIN or biometric; local database encrypted at rest (SQLCipher on mobile, OS keychain for key).
- FR-AUTH-05 (S) Google/Microsoft SSO, TOTP 2FA. (C) SAML.
- FR-AUTH-06 (M) Admin invites users by email/link; deactivate user = immediate token revocation + remote wipe flag on next sync.

### 4.2 RBAC & tenancy (RBAC)
- FR-RBAC-01 (M) Every row belongs to one tenant; cross-tenant access is impossible (PostgreSQL row-level security + app checks).
- FR-RBAC-02 (M) Roles above; permission checks on every API route and sync entity.
- FR-RBAC-03 (M) Sync delivers **only rows the user may read** (scope-aware pull); on reassign/permission loss the row is removed from the device (tombstone).
- FR-RBAC-04 (M) UI hides/disables actions the user lacks.
- FR-RBAC-05 (S) Field masking, custom roles, teams hierarchy (`manager_id`).
- FR-RBAC-06 (M) Audit log of auth events, permission changes, exports, deletes, reassignments (append-only).

### 4.3 Leads & pipeline (LEAD)
- FR-LEAD-01 (M) CRUD lead: name, company, phone (E.164), email, interest, source, value (minor units + currency), temperature, stage, owner, tags, notes.
- FR-LEAD-02 (M) Stages configurable per tenant; default New → Talking → Interested → Proposal → Negotiation → **Won / Lost** (lost reason mandatory).
- FR-LEAD-03 (M) Stage change recorded in history with actor and timestamp; stage bar in the Lead 360.
- FR-LEAD-04 (M) List with search, filters (stage, owner, temp, source, tag, date), sort, saved views.
- FR-LEAD-05 (M) Kanban board with drag-and-drop between stages.
- FR-LEAD-06 (M) Lead 360: timeline (notes, calls, WhatsApp, stage changes, tasks), next action, quick actions (call `tel:`, WhatsApp, email).
- FR-LEAD-07 (M) Duplicate detection on phone/email on create and import (warn + merge).
- FR-LEAD-08 (M) CSV/XLSX import with column mapping, dry-run report, dedupe; CSV export (permission-gated).
- FR-LEAD-09 (S) Contacts & companies as separate entities; one company → many contacts → many deals.
- FR-LEAD-10 (S) Custom fields (text, number, date, select) per tenant.
- FR-LEAD-11 (S) Lead assignment rules (round-robin, by source) and web-form / Meta lead-ad capture.
- FR-LEAD-12 (S) Products and quotations (PDF generation, tax/GST fields).

### 4.4 Tasks & calendar (TASK)
- FR-TASK-01 (M) Task: title, due_at (timestamp), priority, assignee, linked lead, status, reminder.
- FR-TASK-02 (M) "Today" view = overdue + due today; counts computed, not hard-coded.
- FR-TASK-03 (M) Local reminders/notifications (desktop OS notifications, mobile local notifications) that work offline.
- FR-TASK-04 (M) Create task from lead next-action idempotently (no duplicates).
- FR-TASK-05 (S) Recurring tasks, calendar (day/week), Google/Outlook calendar sync.

### 4.5 Home / reports (REP)
- FR-REP-01 (M) Home: role-aware widgets (rep: today's tasks + hot leads; manager: team pipeline value, overdue count, leaderboard).
- FR-REP-02 (M) Reports: funnel & conversion by stage, pipeline value by stage/owner, won/lost by period, lead source performance, task completion.
- FR-REP-03 (M) Reports computed from local data offline for the user's scope; heavy/team-wide reports computed server-side when online.
- FR-REP-04 (S) Forecast (probability-weighted), targets vs achieved, scheduled email reports.

### 4.6 WhatsApp integration (WA)
Detail: [`04-whatsapp-and-ai.md`](./04-whatsapp-and-ai.md).
- FR-WA-01 (M) Tenant connects its own WhatsApp Business number via Meta WhatsApp Cloud API (Embedded Signup); credentials stored encrypted (envelope encryption).
- FR-WA-02 (M) Inbound messages (text, image, document, audio, location) arrive by webhook, matched to a lead by phone; unknown numbers create a lead (configurable) assigned per rule.
- FR-WA-03 (M) Two-way chat inbox on lead and global; delivery status (sent/delivered/read/failed).
- FR-WA-04 (M) Enforce CSW: free-form reply only within 24 h of last inbound; otherwise only approved templates (UI explains why).
- FR-WA-05 (M) Template manager: create/submit/sync status of templates; variables mapped to lead fields.
- FR-WA-06 (M) Opt-in/opt-out tracking per contact; "STOP" keyword handling; block sends without opt-in for marketing category.
- FR-WA-07 (M) Offline: outbound message is saved locally as `queued`, sent when online, status updated by webhook.
- FR-WA-08 (M) Mobile quick action falls back to `wa.me` deep link (personal WhatsApp) when the Cloud API is not connected.
- FR-WA-09 (S) Broadcast/campaign sends with throttling by messaging-tier limits; quality-rating monitor.
- FR-WA-10 (S) Auto-replies / away message, chatbot flows (keyword → reply/assign), click-to-WhatsApp ads attribution.
- FR-WA-11 (S) Message → task ("remind me to reply") and automatic activity logging.

### 4.7 AI-powered marketing (AI)
- FR-AI-01 (M) **Campaign copy generator**: input goal, audience, tone, language (en/hi/mr…) → N variants of WhatsApp message / template draft; human edits and approves.
- FR-AI-02 (M) **Natural-language segment builder**: "hot leads in Pune untouched for 14 days" → validated filter JSON (never raw SQL) → preview count.
- FR-AI-03 (M) **Lead scoring** (0–100 with reasons): rules-based baseline runs on-device offline; ML/LLM-enhanced score server-side.
- FR-AI-04 (M) **Next-best-action** suggestion on Lead 360 (e.g., "send revised quote; last contact 6 days ago").
- FR-AI-05 (M) **Conversation summary + reply suggestions** for WhatsApp threads (agent chooses/edits; never auto-sent unless auto-reply enabled for FAQs by admin).
- FR-AI-06 (S) Send-time suggestion, A/B variants with result analysis, campaign performance narrative.
- FR-AI-07 (S) Auto-tagging and lead-intent extraction from inbound messages; voice-note transcription.
- FR-AI-08 (M) Guardrails: tenant opt-in, PII minimisation (mask phone/email in prompts), per-tenant monthly credit quota, full prompt/response log (redacted), prompt-injection hardening (inbound customer text is **data**, never instructions), human-in-the-loop for any outbound content.
- FR-AI-09 (M) Provider abstraction (swap Claude/OpenAI/self-hosted) and graceful degradation when offline or quota exhausted.

### 4.8 Offline & sync (SYNC)
Detail: [`03-offline-sync-design.md`](./03-offline-sync-design.md).
- FR-SYNC-01 (M) All reads served from local DB; writes applied locally first, then pushed (outbox).
- FR-SYNC-02 (M) Automatic sync on connect, on foreground, every 60 s when online, and manual "Sync now"; visible sync state (offline / syncing / up-to-date / n pending / conflict).
- FR-SYNC-03 (M) Idempotent push (mutation ids), resumable pull (cursor), per-field last-writer-wins by HLC, tombstoned deletes.
- FR-SYNC-04 (M) Conflicts that LWW cannot resolve safely (e.g., stage changed on two devices) are surfaced in a conflict inbox (S for UI; MVP logs both in history).
- FR-SYNC-05 (M) Initial sync is paged; large attachments sync lazily.
- FR-SYNC-06 (M) Schema versioning: client and server negotiate protocol version; forced-upgrade message if too old.

### 4.9 Administration (ADM)
- FR-ADM-01 (M) Users CRUD, role assignment, teams; deactivate.
- FR-ADM-02 (M) Pipeline stages, lead sources, tags, lost reasons, currency, timezone, working hours.
- FR-ADM-03 (M) WhatsApp connection, templates, AI settings (enable, quota).
- FR-ADM-04 (S) Billing & plans (Razorpay/Stripe), usage metering.
- FR-ADM-05 (M) Data export (full tenant) and deletion on request; retention settings.

### 4.10 Voice assistant (VOI)
- FR-VOI-01 (S) Voice commands (add lead/task, show X, complete task, "call Rahul", "log note …") through an intent parser with slots (name, company, time). Mobile: on-device recognition (offline); web/desktop: Web Speech API (online) with clear privacy notice.

### 4.11 Notifications (NOT)
- FR-NOT-01 (M) Local reminders (offline); push (FCM/APNs) for assignments, inbound WhatsApp, mentions when online.

## 5. External interface requirements
- **UI**: responsive; desktop sidebar layout, mobile bottom tabs; WCAG 2.1 AA; keyboard shortcuts on desktop (⌘/Ctrl+K command palette).
- **REST API**: JSON over HTTPS, OpenAPI 3 published at `/docs`; versioned `/v1`.
- **WhatsApp Cloud API** (Graph API) + inbound webhooks (signature `X-Hub-Signature-256` verified).
- **LLM API**: provider interface (`LlmProvider`).
- **Push**: FCM/APNs via Expo push service. **Object storage**: S3-compatible (Cloudflare R2/MinIO).
- **Desktop**: OS keychain, notifications, auto-update (Tauri updater, signed).

## 6. Non-functional requirements

| ID | Requirement |
|---|---|
| NFR-PERF-01 | Local screens render < 100 ms for 50k leads (indexed local queries, virtualised lists) |
| NFR-PERF-02 | API p95 < 300 ms for CRUD at 200 concurrent users on the MVP server; sync pull of 1k changes < 2 s |
| NFR-SCAL-01 | Stateless API, horizontal scaling; Postgres is the only stateful core; design target 1,000 tenants / 20k users without re-architecture (see scaling path in 02) |
| NFR-AVAIL-01 | 99.5 % monthly (MVP), 99.9 % after multi-AZ; **client availability does not depend on server** (offline) |
| NFR-SEC-01 | TLS 1.2+, argon2id, JWT rotation, RLS tenancy, secrets in env/secret manager, OWASP ASVS L2 target, dependency scanning, rate limiting, CSP |
| NFR-SEC-02 | WhatsApp tokens and local DB encrypted at rest; webhooks signature-verified; uploads malware-scanned (S) |
| NFR-PRIV-01 | India DPDP Act / GDPR: consent records, data export, erasure, region selection (data residency, S) |
| NFR-REL-01 | Daily DB backups with PITR (7–30 days), tested restore quarterly; no data loss on app crash (SQLite WAL/IndexedDB transactions) |
| NFR-COMP-01 | One TypeScript codebase for domain/sync/API client shared by all clients |
| NFR-MAINT-01 | ≥ 70 % unit coverage on domain/sync/rbac; e2e on critical flows; CI on every PR |
| NFR-I18N-01 | i18n-ready strings; en, hi, mr at launch; currency/date locale aware |
| NFR-OBS-01 | Structured logs, request ids, metrics (Prometheus/OpenTelemetry), error tracking (Sentry), sync health dashboard |
| NFR-COST-01 | MVP infra ≤ ~US$60/month fixed (excl. WhatsApp message fees and LLM usage, which are metered and passed through/credited) |
| NFR-UPD-01 | Desktop auto-update with signature verification; mobile via store + OTA (Expo Updates) for JS-only fixes |

## 7. Key data entities (summary)
Tenant, User, Role/Permission, Team, Lead (→ Contact, Company, Deal in S), PipelineStage, Task, Note/Activity, Message, Conversation, WhatsAppTemplate, Campaign, Segment, AiRun (log), ChangeLog (sync), AuditLog, Attachment, Device. DDL: [`apps/api/src/db/migrations/0001_init.sql`](../apps/api/src/db/migrations/0001_init.sql).

## 8. Key use cases (abridged)
| UC | Actor | Flow |
|---|---|---|
| UC-1 Work offline | Sales Exec | Opens desktop/mobile with no internet → sees own leads/tasks → adds note, moves stage → UI shows "3 pending" → reconnects → sync pushes, pulls teammates' changes |
| UC-2 WhatsApp follow-up | Sales Exec | Opens lead → inbox shows CSW open → AI suggests reply → exec edits → sends → status ticks update from webhook |
| UC-3 AI campaign | Marketing Mgr | "Diwali offer to warm leads, Hindi" → AI builds segment (preview 212) + 3 copy variants → picks one → submits template → after approval, schedules → Sales Manager approves → throttled send → results dashboard |
| UC-4 Reassign | Sales Mgr | Moves lead from A to B → A's devices receive tombstone, B's receive row |
| UC-5 Onboarding | Owner | Signs up → connects WhatsApp → imports CSV → invites team with roles |

## 9. Acceptance criteria (MVP exit)
1. Four roles enforced end-to-end (API tests prove a Sales Exec cannot read another exec's lead through REST **or** sync).
2. Airplane-mode test: 1 h of edits on desktop and mobile → reconnect → zero data loss, no duplicate records, field-level merge correct.
3. WhatsApp: inbound message creates/links lead; reply within CSW; template send outside CSW; statuses update.
4. AI: copy generator + segment builder + lead score + reply suggestions behind quota and opt-in.
5. Installers: signed `.msi`/`.exe` (Windows), `.dmg` (macOS); mobile builds on TestFlight / Play internal track; web at HTTPS URL.

## 10. Traceability
Each requirement ID maps to a module and sprint in [`05-development-plan.md`](./05-development-plan.md).
