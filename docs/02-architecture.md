# 02 · Architecture

## 1. Decision summary (cost-effective, yet scalable)

| Concern | Choice | Why (cost / scale) |
|---|---|---|
| Language | **TypeScript everywhere** | One team, shared domain/RBAC/sync code across web, desktop, mobile, API |
| Monorepo | npm workspaces + Turborepo | Free, simple, cached builds |
| Web | React 18 + Vite + PWA | Static assets are served by Caddy in the VPS Docker Compose deployment |
| **Desktop (Win/Mac)** | **Tauri 2** wrapping the same web build | ~10 MB installers vs ~150 MB Electron, low RAM, uses OS WebView, built-in signed auto-updater. Zero extra UI code |
| **Mobile** | **Expo (React Native)** | One codebase iOS+Android, OTA JS updates, team already has Expo experience |
| Local DB | Web/Desktop: **IndexedDB (Dexie)**; Mobile: **SQLite** (`expo-sqlite`, SQLCipher in prod) | Same `StorageAdapter` interface, so sync/domain code is identical. Desktop can move to SQLite later without touching features |
| Backend | **NestJS modular monolith** | One deployable, clear module boundaries (extractable later), DI, OpenAPI, guards for RBAC |
| Database | **PostgreSQL 16** with **row-level security** per tenant | Single DB serves all tenants cheaply; RLS is a safety net against app bugs |
| Queue / cache | **Redis + BullMQ** | WhatsApp sends, webhooks, AI jobs, campaigns with retry/throttle |
| Files | S3-compatible (**Cloudflare R2**, MinIO locally) | No egress fees |
| WhatsApp | **Meta WhatsApp Cloud API** (direct) | No BSP markup; pay Meta per message only |
| AI | `LlmProvider` interface, default **Claude API**, metered per tenant | Pay-per-use, swappable, quota-capped |
| Auth | JWT access + rotating refresh, argon2id | No vendor fee; SSO later |
| Hosting (MVP) | 1 Linux/amd64 VPS (4 vCPU/8 GB) running Docker Compose: Caddy → web + API, with Postgres + Redis | ≈ US$20–40/mo |
| Hosting (scale) | Same containers on ECS/Fly/K8s, managed Postgres + replica, Redis managed, CDN | No rewrite; scale the stateless API/worker horizontally |

Rejected alternatives (and why): Electron (heavy), Flutter (second language, no code sharing), Firebase/Supabase-only (poor fit for custom conflict-aware sync and cost grows with reads), microservices (ops cost for a small team), PouchDB/CouchDB (weak RBAC scoping per row), CRDT libraries (overkill for CRM records; field-level LWW with HLC is enough and simpler).

## 2. System context

```mermaid
flowchart LR
  subgraph Clients["Clients (offline-first)"]
    W["Web PWA<br/>React + Dexie"]
    D["Desktop Win/Mac<br/>Tauri + same web build"]
    M["Mobile iOS/Android<br/>Expo + SQLite"]
  end
  subgraph Cloud["Cloud (single VPS → scalable)"]
    GW["Caddy / CDN<br/>TLS, rate-limit"]
    API["NestJS API<br/>REST + Sync"]
    WK["Worker (BullMQ)<br/>WhatsApp, AI, campaigns"]
    PG[("PostgreSQL<br/>RLS multi-tenant")]
    RD[("Redis")]
    S3[("Object storage<br/>R2/MinIO")]
  end
  subgraph Ext["External"]
    WA["WhatsApp Cloud API<br/>(Meta)"]
    LLM["LLM provider<br/>(Claude)"]
    PUSH["FCM / APNs"]
  end
  W & D & M -- "HTTPS /v1 + /sync" --> GW --> API
  API --> PG
  API --> RD
  API --> S3
  WK --> PG
  WK --> RD
  WK -- "send msgs" --> WA
  WA -- "webhooks" --> GW
  WK -- "prompts" --> LLM
  WK --> PUSH
```

## 3. Client architecture (shared logic)

```mermaid
flowchart TB
  UI["UI layer<br/>(web/desktop: React DOM · mobile: React Native)"]
  HK["Feature hooks & view-models"]
  DOM["@simplecrm/shared<br/>entities (zod) · RBAC · HLC · scoring rules"]
  SY["@simplecrm/sync<br/>SyncEngine · outbox · cursor"]
  SA{{"StorageAdapter"}}
  DX["Dexie / IndexedDB<br/>(web, desktop)"]
  SQ["SQLite (mobile)"]
  TR{{"Transport (HTTP)"}}
  UI --> HK --> DOM
  HK --> SY
  SY --> SA --> DX
  SA --> SQ
  SY --> TR --> API["API /v1/sync/*"]
```

Rules: UI never calls the API directly for synced entities. It reads from the local store (live queries) and writes through `SyncEngine.mutate()`. Online-only features (WhatsApp send, AI) go through the API client and use an offline queue when applicable.

## 4. Backend modules (modular monolith)

```mermaid
flowchart LR
  AUTH[auth] --- RBAC[rbac guard]
  LEADS[leads] --- SYNC[sync]
  TASKS[tasks] --- SYNC
  NOTES[notes/activity] --- SYNC
  WA[whatsapp] --- LEADS
  MKT[marketing] --- AI[ai provider]
  MKT --- WA
  REP[reports] --- LEADS
  ADM[admin/tenant]
  AUD[audit]
  FILES[files]
  NOTIF[notifications]
```

| Module | Responsibility | Exposed |
|---|---|---|
| `auth` | login, refresh, invite, device sessions | `/v1/auth/*` |
| `rbac` | permission guard, scope resolver (own/team/all) | decorator `@Can('lead:update')` |
| `sync` | push/pull, HLC merge, change_log | `/v1/sync/push`, `/v1/sync/pull` |
| `leads`, `tasks`, `notes` | online REST + domain rules (stage transitions) | `/v1/leads` … |
| `whatsapp` | webhook, send queue, templates, opt-in, CSW | `/v1/whatsapp/*`, `/webhooks/whatsapp` |
| `marketing` | segments, campaigns, AI copy, scoring | `/v1/marketing/*` |
| `reports` | aggregates | `/v1/reports/*` |
| `admin` | users, pipeline, settings, billing | `/v1/admin/*` |
| `audit`, `files`, `notifications` | cross-cutting | internal |

Tenancy: each request opens a transaction and runs `select set_config('app.tenant_id', $1, true)`; every table has `tenant_id` and an RLS policy `tenant_id = current_setting('app.tenant_id')::uuid` (with `FORCE ROW LEVEL SECURITY`). The app connects as a non-owner role.

## 5. Deployment

```mermaid
flowchart LR
  dev["GitHub tag"] --> CI["GitHub Actions<br/>lint · test · build"]
  CI --> REG["GitHub Container Registry<br/>API + web images"]
  REG --> MIG["VPS migration gate<br/>run ordered DB migrations"]
  MIG --> VPS["Update VPS services<br/>Docker Compose · Caddy · API · web · PG · Redis"]
```

### Scaling path (no rewrite)
| Stage | Trigger | Change |
|---|---|---|
| 0 MVP | < 50 tenants | 1 VPS, docker-compose, nightly `pg_dump` + WAL to R2 |
| 1 | CPU > 60 % or HA needed | Managed Postgres (+PITR), 2–3 API replicas behind LB, worker separate |
| 2 | 500+ tenants | Read replica for reports, partition `change_log` by tenant hash/month, Redis managed, CDN for media |
| 3 | 5k+ tenants / noisy tenants | Shard by tenant (or Citus), extract `whatsapp` + `marketing` workers as services, event bus |

## 6. Cost sketch (estimates — verify current vendor prices)

| Item | MVP / month |
|---|---|
| VPS 4 vCPU/8 GB | $20–40 |
| Cloudflare R2 (low-volume uploads/backups) | $0–5 |
| Domain, email (transactional) | $2–10 |
| Sentry/Grafana free tiers | $0 |
| Apple Developer / Google Play | $99/yr + $25 once |
| Windows code-signing cert / Apple notarisation | ~$100–400/yr (Azure Trusted Signing is cheaper than classic EV) |
| **Fixed total** | **≈ $30–60/mo** + yearly store/signing |
| Variable | WhatsApp per-message fees (Meta), LLM tokens (metered, quota per plan) |

## 7. Security architecture
- Layers: TLS → rate-limit → JWT → permission guard → scope filter → RLS.
- Secrets: env/secret manager; WhatsApp tokens AES-256-GCM encrypted with a KMS/env master key (`ENCRYPTION_KEY`).
- Webhooks: HMAC `X-Hub-Signature-256` verification with raw body.
- Clients: refresh token in OS keychain / Keystore / Keychain; HttpOnly cookie not used (API clients are native); web stores refresh in IndexedDB with short TTL + device binding (trade-off documented), CSP strict.
- Local DB encryption on mobile (SQLCipher) and desktop (key in OS keychain; app-level field encryption for phone/email in IndexedDB as a baseline).
- Prompt-injection: inbound customer text is wrapped as quoted data, tools-less LLM calls, output validated (zod) before use.
- Remote wipe flag on deactivation; session lifetime offline capped.

## 8. Technology versions (baseline, bump deliberately)
Node 20/22 LTS · TypeScript 5 · NestJS 10 · PostgreSQL 16 · Redis 7 · React 18 · Vite 5 · Tauri 2 · Expo SDK 52+.
