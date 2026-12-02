# 00 · Analysis of the HTML demo (`index.html`)

The demo is a single-file, in-memory prototype: 5 seeded leads, 5 seeded tasks, 4 pages (Today, Leads, Tasks, Sales), two modals, a lead detail drawer and a browser voice helper. It is a good **UX reference** (calm, task-first, few clicks). It is not a product yet. Everything below was checked against the source.

## 1. What to keep (UX principles carried into the product)

| Demo element | Keep as |
|---|---|
| "Today" home with the few things worth doing | Home dashboard, role-aware (rep sees tasks, manager sees team) |
| Lead drawer with call / WhatsApp / email, stage bar, next action, note | Lead 360 panel (the main work surface) |
| "Make this a task" from a lead's next action | One-click next-action → task |
| Global search | Global search (offline, local index) |
| Voice helper ("add a lead named Rahul") | Voice commands, extended and made offline-capable on mobile/desktop |
| Light, calm green theme, INR formatting | Design tokens in `packages/shared`, multi-currency |

## 2. Defects and gaps found in the code

### Correctness / bugs
| # | Finding (location) | Fix in product |
|---|---|---|
| B1 | No persistence: `leads` / `tasks` are JS arrays, lost on refresh | Local DB + server sync (see 03) |
| B2 | **XSS**: user text is injected with template strings into `innerHTML` (`renderLeads`, `openLead`, `renderToday`) | Framework escaping (React), CSP, server-side validation |
| B3 | Stats hard-coded: "₹8.4L Potential sales", "Good morning", initial `3` / `5` | Computed from data, localised greeting |
| B4 | "Active leads" counts all leads incl. future Won/Lost | Active = stage not in (Won, Lost) |
| B5 | Stage can never change, so **"Won" is unreachable**; no "Lost" stage | Stage transitions with history, Won/Lost + reason |
| B6 | `temp` (Hot/Warm/Cold) is set once; new leads are always "Warm" | Editable, plus AI lead score |
| B7 | `when` is a free string (`"Tomorrow · 11:30 AM"`, `'Today'`); tasks filter by `=== 'Today'` | Real `due_at` timestamp, timezone-aware |
| B8 | "Make this a task" can create duplicates, no link back to lead UI | Idempotent next-action, task ↔ lead link |
| B9 | `value` is a formatted string parsed with `parseInt(...replace(/[₹,]/g,''))`; add-lead form has no value field so every new lead is ₹0 | Integer minor units + currency code |
| B10 | Search box is on every page but only filters Leads | Global search across leads, tasks, contacts, messages |
| B11 | `Date.now()` ids, no uniqueness across devices | UUIDv7 generated on client |
| B12 | Call / WhatsApp / Email / Settings only show a toast | Real integrations (tel:, WhatsApp Cloud API, SMTP/IMAP later) |
| B13 | Voice uses `webkitSpeechRecognition`, which in Chrome streams audio to Google (needs internet, privacy issue); `.includes()` keyword matching; "add a lead named Rahul" is promised in the hint but the name is never parsed | Intent parser with slots; on-device speech on mobile; cloud fallback (opt-in) |
| B14 | Modals do not close on Esc/backdrop, no focus trap, no labels bound to inputs, sidebar becomes unlabeled "•" bullets under 800px | Accessible components, bottom tab bar on mobile |
| B15 | Only `INR` and `en-IN`; no i18n | i18n (en, hi, mr to start), per-tenant currency |

### Missing features (needed for a real CRM)
1. **Identity & roles**: login, users, teams, role-based access, audit trail.
2. **Multi-tenancy**: each business has isolated data.
3. **Data model**: contacts / companies separate from deals, products, quotes, notes timeline, activity log, attachments, custom fields, tags, lead source.
4. **Pipeline**: kanban board, configurable stages, probability, expected close date, stage history, lost reasons.
5. **Tasks & calendar**: due dates, reminders (push/desktop notifications), recurring, calendar view, assignment.
6. **Communication**: WhatsApp inbox, templates, broadcast; call log; email (phase 2).
7. **Marketing + AI**: segments, campaigns, AI copy, lead scoring, next-best-action, conversation summaries.
8. **Reports**: funnel, conversion, rep leaderboard, forecast, campaign ROI; export CSV.
9. **Import/export**: CSV/Excel import with dedupe, bulk actions.
10. **Settings/admin**: users, roles, pipeline config, WhatsApp connect, billing, data retention, backups.
11. **Offline-first** sync with conflict handling (desktop + mobile), web PWA.
12. **Notifications**, **duplicate detection**, **GDPR/DPDP** consent + erasure.
13. **Non-functional**: rate limiting, backups, observability, tests, CI/CD, accessibility.

## 3. Outcome

All of the above are turned into numbered requirements in [`01-SRS.md`](./01-SRS.md). The demo's visual language is reused (tokens in `apps/web/src/styles.css`); the logic is rewritten on a typed, secure foundation.
