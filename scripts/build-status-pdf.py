"""Builds docs/08-status-report.html (screenshots embedded) and prints it to PDF with headless Chrome.

Kept as a script rather than a hand-written HTML file so the report can be rebuilt from fresh
screenshots after the next sprint instead of being edited by hand and drifting.
"""
import base64, pathlib, subprocess, sys

ROOT = pathlib.Path(__file__).resolve().parent.parent
IMG = ROOT / 'docs' / 'img'
CHROME = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'

def img(name):
    return 'data:image/jpeg;base64,' + base64.b64encode((IMG / name).read_bytes()).decode()

SHOTS = [
    ('app-today.jpg', 'Home', 'Role-aware home',
     'Counts are computed from the local copy, so it opens instantly and works offline. The '
     'attention list is ordered by an on-device lead score. An owner sees the whole workspace; '
     'a rep opening the same screen sees only their own.'),
    ('app-leads.jpg', 'Leads', 'The lead list',
     'Five seeded leads with value, temperature and stage. Everything here is read from the '
     'browser’s own database; the server is only contacted to sync changes.'),
    ('app-pipeline.jpg', 'Pipeline', 'Stages are per-workspace data (A16)',
     'The columns are not hard-coded. A workspace can rename a stage or add one — "Site visit", '
     'say — and every client picks it up with no deploy. Removing a stage that still holds leads '
     'is refused, and the refusal names them.'),
    ('app-duplicate-warning.jpg', 'Capture', 'Duplicate detection while typing (A13 + A14)',
     'A number typed the way a rep types it, 098765 44444, is matched against the stored +91 form '
     'and the existing lead is named before the rep saves. It warns, it does not block — and a '
     'candidate the rep is not allowed to see is still reported, with its details masked.'),
    ('app-tasks.jpg', 'Tasks', 'Tasks, ticked off offline',
     'Completing a task writes locally and queues the change; it reaches the server on the next '
     'sync. Nothing in the app waits on the network.'),
]

DONE = [
    ('S1', 'merged', 'Foundations', [
        ('A1', 'CI gate: every PR runs the suite against a real Postgres'),
        ('A2', 'Every environment variable validated at boot, with a clear failure'),
        ('A3', 'OpenAPI contract published, with a test that fails on drift'),
        ('B1 B2 B31', 'Design tokens, app shell, per-module folders and CODEOWNERS'),
        ('A12 A14', 'Stage history; phone numbers stored in E.164 with a backfill'),
        ('C12', 'The mobile app is typechecked in CI'),
    ]),
    ('S2', 'merged', 'The workspace becomes configurable', [
        ('A16', 'Stages, sources, tags, currency and working hours are per-tenant data'),
        ('A13', 'Duplicate detection and merge'),
        ('A15', 'CSV import (dry run by default) and audited export'),
        ('A7', 'Team hierarchy behind a cache, invalidated when a user is created'),
        ('A29', 'Role × endpoint matrix and an RLS suite — which found two real permission defects'),
        ('C1 C11', 'Mobile shell with four screens; EAS build profiles'),
    ]),
    ('S3', 'in review', 'Visibility, protocol and paging', [
        ('A8', 'Notes and messages are visible through the lead, not their author'),
        ('A19', 'Protocol floor enforced on pull as well as push, with a 426 that names versions'),
        ('A30', 'The records list is a keyset page — which caught a cursor bug that skipped rows'),
    ]),
]

DEVS = [
    ('Dev 1', 'Platform, sync &amp; release', '64 d', 'A6 · the audit read API (2 d)',
     'The audit rows are already written by settings changes, merges, imports and exports — and '
     'nobody can read them. That is the kind of gap a customer finds first.',
     [('A6 A11', 'Audit read API; field-level masking for viewers', '4 d'),
      ('A20 A21 A22 A23', 'Initial-sync paging, conflict feed, change-log compaction, convergence test', '11 d'),
      ('A24 A4 A5 A28', 'Durable job queue, structured logs, metrics, release pipeline', '10 d'),
      ('B4 C8', 'Sync status UX on web and mobile (the engine can already reach a state nothing renders)', '5 d'),
      ('B23 A32 A33', 'Desktop shell, signed installers, test matrix', '9 d'),
      ('C7 C29', 'Push registration and scheduled jobs', '5 d'),
      ('A31 B19 B20 B21 C30', 'i18n and accessibility', '10 d'),
      ('A25 A26 A27 B22 B29 B30 C10', 'Security, load, backups, Playwright, launch', '17 d')]),
    ('Dev 2', 'Clients, leads &amp; AI', '73 d', 'A9 · user lifecycle (4 d)',
     'Three later tasks wait on it, and half its schema is already written: invite by email, '
     'password reset, deactivate with a remote wipe. Then C2, because mobile still has no refresh '
     'rotation.',
     [('A9 C2 A10 B3 B25 C3', 'User lifecycle, mobile auth, device registry, app locks, encrypted store', '16 d'),
      ('B5 B6 B9 B28', 'Lead list, lead form, won/lost flow, web performance pass', '12 d'),
      ('B7 B8 B10', 'Kanban, Lead 360, import wizard', '10 d'),
      ('C4 C9', 'Leads on mobile, mobile data performance', '8 d'),
      ('B14 C6', 'WhatsApp inbox on web and mobile', '9 d'),
      ('B16 C21–C25', 'AI screens, scoring, plumbing, evals, fallback', '18 d')]),
    ('Dev 3', 'Domain server, comms &amp; reporting', '72 d', 'C16 + C18 · consent and assignment (4 d)',
     'Both tables are already in the migration, both touch the same inbound path, and together they '
     'make inbound WhatsApp behave like a product: STOP is honoured, and a new lead lands on the '
     'right rep instead of always the owner.',
     [('C16 C18 C20 C19', 'Consent and STOP, assignment rules, replay harness, thread model', '10 d'),
      ('C13', 'WhatsApp connect — blocked on Meta business verification', '3 d'),
      ('A17 B18', 'Tenant export and erasure; the admin screens', '8 d'),
      ('B11 B12 B24 C5', 'Tasks, role-aware home, reminders on desktop and mobile', '13 d'),
      ('C14 C15 B15 C17', 'Template manager, media messages, send throttling', '14 d'),
      ('A18 B13', 'Reports API and screens', '10 d'),
      ('B17 C26–C28', 'Campaigns: builder, model, approval, results', '14 d')]),
]

BLOCKERS = [
    ('Meta business verification + a WhatsApp Business account', 'about 30 d of Dev 3 and Dev 2 work', 'weeks — the long pole'),
    ('Apple Developer, Google Play and Expo accounts', 'real mobile builds (the config exists, no build has run)', 'days'),
    ('Windows code-signing and Apple Developer ID certificates', 'signed desktop installers', 'weeks'),
    ('Anthropic API key', '18 d of AI work; everything else runs without it', 'minutes'),
    ('Three GitHub handles in CODEOWNERS + branch protection', 'the module cut’s review rule', 'minutes'),
]

def shots_html():
    out = []
    for name, tag, title, body in SHOTS:
        out.append(f"""
      <figure>
        <img src="{img(name)}" alt="{title}">
        <figcaption><span class="tag">{tag}</span><b>{title}.</b> <span>{body}</span></figcaption>
      </figure>""")
    return '\n'.join(out)

def done_html():
    out = []
    for sprint, state, title, rows in DONE:
        trs = '\n'.join(f"<tr><td class='id'>{i}</td><td>{d}</td></tr>" for i, d in rows)
        out.append(f"""
      <div class="sprint">
        <h3>{sprint} &middot; {title} <span class="state {state.replace(' ', '-')}">{state}</span></h3>
        <table>{trs}</table>
      </div>""")
    return '\n'.join(out)

def devs_html():
    out = []
    for name, role, days, nxt, why, rows in DEVS:
        trs = '\n'.join(f"<tr><td class='id'>{i}</td><td>{d}</td><td class='d'>{x}</td></tr>" for i, d, x in rows)
        out.append(f"""
      <section class="dev">
        <h3>{name} <span class="role">{role}</span> <span class="days">{days} left</span></h3>
        <p class="next"><b>Start with {nxt}</b> {why}</p>
        <table>{trs}</table>
      </section>""")
    return '\n'.join(out)

HTML = f"""<!DOCTYPE html>
<html lang="en"><head><meta charset="utf-8"><title>SimpleCRM — build status</title>
<style>
  @page {{ size: A4; margin: 14mm 13mm 16mm; }}
  * {{ box-sizing: border-box; }}
  body {{ margin:0; font: 10.5pt/1.5 -apple-system, "Helvetica Neue", Helvetica, Arial, sans-serif; color:#1a222c; }}
  h1 {{ font-size: 25pt; margin:0 0 4pt; letter-spacing:-.4pt; }}
  h2 {{ font-size: 14pt; margin:0 0 8pt; padding-bottom:5pt; border-bottom:1.5pt solid #1f4e79; color:#1f4e79; }}
  h3 {{ font-size: 11pt; margin:0 0 5pt; }}
  p {{ margin:0 0 8pt; }}
  .sub {{ color:#5b6977; font-size:10pt; margin-bottom:12pt; }}
  .tiles {{ display:flex; gap:7pt; margin:0 0 14pt; }}
  .tile {{ flex:1; border:.8pt solid #d4dbe3; border-radius:5pt; padding:7pt 9pt; }}
  .tile b {{ display:block; font-size:16pt; line-height:1.15; }}
  .tile span {{ font-size:8pt; color:#5b6977; }}
  section {{ margin:0 0 14pt; }}
  figure {{ margin:0 0 11pt; page-break-inside:avoid; }}
  figure img {{ width:100%; border:.8pt solid #d4dbe3; border-radius:4pt; display:block; }}
  figcaption {{ font-size:9pt; color:#5b6977; padding-top:5pt; }}
  figcaption b {{ color:#1a222c; display:inline; }}
  figcaption span {{ display:inline; }}
  .tag {{ display:inline-block; background:#1f4e79; color:#fff; font-size:7pt; letter-spacing:.4pt;
         text-transform:uppercase; padding:1pt 5pt; border-radius:8pt; margin-right:5pt; vertical-align:1pt; }}
  table {{ width:100%; border-collapse:collapse; font-size:9.5pt; }}
  td {{ padding:3.5pt 6pt; border-bottom:.5pt solid #e6eaef; vertical-align:top; }}
  tr:last-child td {{ border-bottom:0; }}
  td.id {{ width:88pt; font-family:"SF Mono", Menlo, monospace; font-size:8.5pt; color:#1f4e79; white-space:nowrap; }}
  td.d {{ width:34pt; text-align:right; color:#5b6977; white-space:nowrap; }}
  .sprint {{ margin-bottom:10pt; page-break-inside:avoid; }}
  .state {{ font-size:7.5pt; text-transform:uppercase; letter-spacing:.4pt; padding:1pt 5pt;
            border-radius:8pt; border:.6pt solid; margin-left:4pt; }}
  .state.merged {{ color:#3d6b45; border-color:#3d6b45; }}
  .state.in-review {{ color:#a5562a; border-color:#a5562a; }}
  .dev {{ page-break-inside:avoid; border:.8pt solid #d4dbe3; border-radius:5pt; padding:9pt 11pt; margin-bottom:10pt; }}
  .dev h3 .role {{ font-weight:400; color:#5b6977; font-size:9.5pt; }}
  .dev h3 .days {{ float:right; color:#1f4e79; font-size:9.5pt; }}
  .next {{ font-size:9.5pt; background:#f3f6f9; border-left:2.5pt solid #1f4e79; padding:5pt 8pt; margin-bottom:7pt; }}
  .proof {{ font-size:9.5pt; background:#f3f6f9; border-radius:4pt; padding:7pt 9pt; }}
  .proof code {{ font-family:"SF Mono", Menlo, monospace; font-size:8.5pt; }}
  .page-break {{ page-break-before:always; }}
  .endnote {{ margin-top:14pt; padding-top:7pt; border-top:.5pt solid #d4dbe3;
              font-size:8.5pt; color:#5b6977; }}
</style></head><body>

<header>
  <h1>SimpleCRM &middot; build status</h1>
  <p class="sub">What is working today, what has been delivered, and what each developer picks up next.
    9 December 2026 &middot; three sprints in.</p>
</header>

<div class="tiles">
  <div class="tile"><b>44 / 260</b><span>ideal dev-days delivered (17%)</span></div>
  <div class="tile"><b>2 merged</b><span>S1 and S2 are on main</span></div>
  <div class="tile"><b>150</b><span>automated checks per CI run</span></div>
  <div class="tile"><b>S8</b><span>MVP gate, unchanged</span></div>
</div>

<section>
  <h2>1 &middot; What is working today</h2>
  <p>Screenshots from the app running against a seeded workspace. Everything shown reads from the
    device&rsquo;s own copy of the data, which is why it works with the network off.</p>
  {shots_html()}
</section>

<section class="page-break">
  <h2>2 &middot; What has been delivered</h2>
  {done_html()}
  <div class="proof">
    <b>How it is proven.</b> Every pull request runs, against a real Postgres: module boundaries,
    types, unit tests, a build, migrations, the seed, then <code>132</code> black-box checks and
    <code>18</code> row-level-security checks that connect as the application&rsquo;s own database role
    and run deliberately buggy queries. The suite prints its own count, so no document can go stale
    about it. Two real permission defects and one paging defect were caught this way rather than by
    a customer.
  </div>
</section>

<section class="page-break">
  <h2>3 &middot; What each developer picks up next</h2>
  <p>Each developer owns whole modules end to end — server, web, desktop and mobile — so three
    people are never editing one screen. Days are the plan&rsquo;s ideal-day estimates.</p>
  {devs_html()}
</section>

<section>
  <h2>4 &middot; What is waiting on someone outside the team</h2>
  <p>These need starting now rather than when their sprint arrives — the first one gates about a
    month of work.</p>
  <table>
    {''.join(f"<tr><td><b>{a}</b></td><td>{b}</td><td class='d'>{c}</td></tr>" for a, b, c in BLOCKERS)}
  </table>
</section>

<p class="endnote">SimpleCRM &middot; build status &middot; 9 December 2026. The full plan is in
  <b>docs/06-task-split-3-devs.md</b> (every task, estimate and dependency) and the day-one handover,
  including how to run all four apps from an empty machine, is in <b>docs/07-handover.md</b>.</p>
</body></html>
"""

html_path = ROOT / 'docs' / '08-status-report.html'
pdf_path = ROOT / 'docs' / '08-status-report.pdf'
html_path.write_text(HTML)
subprocess.run([CHROME, '--headless', '--disable-gpu', '--no-pdf-header-footer',
                f'--print-to-pdf={pdf_path}', html_path.as_uri()], check=True,
               capture_output=True, timeout=180)
print(f'{pdf_path.name}: {pdf_path.stat().st_size // 1024} KB')
