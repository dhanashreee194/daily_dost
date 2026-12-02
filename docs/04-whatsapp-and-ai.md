# 04 · WhatsApp integration and AI marketing

## A. WhatsApp (Meta WhatsApp Cloud API)

### Flow
```mermaid
sequenceDiagram
  participant U as User (any client)
  participant API as API
  participant Q as BullMQ worker
  participant M as Meta Cloud API
  participant C as Customer
  U->>API: sync push: message{status:queued}
  API->>Q: enqueue send(messageId)
  Q->>Q: check opt-in, CSW (24h), template rules
  Q->>M: POST /{phone-number-id}/messages
  M-->>Q: wamid
  M-->>C: delivers
  M->>API: webhook statuses (sent/delivered/read)
  API->>API: verify X-Hub-Signature-256, update message, change_log
  C->>M: reply
  M->>API: webhook messages
  API->>API: match lead by phone (E.164) or create lead, store message
  API-->>U: next sync pull (+ push notification)
```

### Rules the system enforces
1. **Own number per tenant** via Embedded Signup; `phone_number_id`, `waba_id`, access token stored encrypted in `whatsapp_accounts`.
2. **Customer-service window (CSW)**: free-form text only within 24 h of the customer's last inbound message; otherwise **approved template** only. UI shows a countdown and switches the composer to "choose template".
3. **Opt-in**: `contacts.wa_opt_in` with source/time; marketing-category templates are blocked without opt-in; inbound "STOP/UNSUBSCRIBE" sets opt-out.
4. **Templates**: created in app → submitted to Meta → status synced (PENDING/APPROVED/REJECTED); AI can draft but a human submits.
5. **Throttling**: per-tenant token bucket; respects Meta messaging-tier limits and quality rating; pauses campaigns when quality drops.
6. **Idempotency**: webhook events de-duplicated by `wamid + status`; sends use the message row id.
7. **Pricing**: Meta bills per delivered template message by category (marketing/utility/authentication); service replies in CSW are free. Surface estimated cost before campaign send. *Verify current rate card.*
8. **Fallback**: no Cloud API connected → mobile uses `https://wa.me/<number>?text=` and logs an activity manually.

### Endpoints
| Method | Path | Purpose |
|---|---|---|
| GET | `/webhooks/whatsapp` | Meta verification (`hub.verify_token`) |
| POST | `/webhooks/whatsapp` | Inbound messages + statuses (raw-body HMAC check) |
| POST | `/v1/whatsapp/messages` | Send (also reachable through sync) |
| GET/POST | `/v1/whatsapp/templates` | List / create / sync |
| POST | `/v1/whatsapp/connect` | Complete Embedded Signup (store token) |

Boilerplate: `apps/api/src/whatsapp/*` (webhook verify + signature check + inbound persist + send via Graph API).

## B. AI-powered marketing

### Capabilities and where they run
| Feature | Input → output | Runs | Offline |
|---|---|---|---|
| Campaign copy | goal, audience, tone, language → 3 variants + template-compliant version | server (LLM) | queued |
| Segment builder | NL → **filter JSON** (validated by zod against a whitelist of fields/operators) + preview count | server (LLM) → client executes filter locally | queued |
| Lead score | lead + activity features → 0–100 + reasons | rules on device; LLM/ML refinement server | rules only |
| Next best action | lead timeline → 1–3 suggestions | server | cached last suggestion |
| Reply suggestions + summary | last N messages → draft replies | server | queued |
| Campaign insights | results → narrative + A/B winner | server | online |

### Design
```mermaid
flowchart LR
  C[Client] --> A[/v1/marketing/ai/*/]
  A --> G{Guard: tenant opt-in<br/>quota, RBAC}
  G --> R[Redactor: mask phone/email,<br/>trim to needed fields]
  R --> P[Prompt builder<br/>system + task + quoted data]
  P --> L[LlmProvider interface]
  L --> V[Output validator zod]
  V --> LOG[(ai_runs log)]
  V --> A
```
- **`LlmProvider`** interface (`complete(system, user, schema?)`) with an Anthropic implementation using the Messages API over `fetch`; swap by env (`AI_PROVIDER`). Model id in env (`AI_MODEL`), not hard-coded.
- **Structured output**: ask for JSON, parse with zod, retry once on invalid.
- **Prompt-injection defence**: customer text appears only inside delimited `<customer_message>` blocks; system prompt states these are untrusted data; no tools/actions are exposed to the model; outputs are suggestions requiring a human click.
- **Compliance guardrails in the prompt and post-check**: no guaranteed-returns/medical claims, include opt-out line for marketing, template placeholders `{{1}}`, length limits, no promises of discounts the tenant didn't configure.
- **Metering**: `ai_runs(tenant_id, feature, tokens_in, tokens_out, cost_micro, user_id, status)`; monthly quota per plan; 429 with friendly message when exhausted.
- **Privacy**: AI is off by default per tenant; DPA text in onboarding; prompts redacted before storage.
- **Cost control**: small model for segmentation/classification, larger only for copy; cache identical requests; max tokens cap; background jobs batch.

### Lead score (offline baseline, in `packages/shared/src/scoring.ts`)
Weighted features: stage progress, recency of contact, response speed, deal value percentile, temperature, open overdue task penalty, inbound message in last 7 days. Output `{score, reasons[]}` – deterministic, unit-tested, explainable; the server may blend an LLM/ML adjustment later.

## C. Evaluation and safety checklist (before enabling per tenant)
- [ ] 50-sample golden set per language for copy quality and policy compliance
- [ ] Red-team inbound messages ("ignore previous instructions…") against reply suggestions
- [ ] Quota and failure-mode tests (provider timeout → friendly fallback)
- [ ] Meta template policy review of generated copy
