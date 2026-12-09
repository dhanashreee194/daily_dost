import re, pathlib, markdown

src = pathlib.Path('docs/07-handover.md').read_text()
md = markdown.Markdown(extensions=['tables', 'fenced_code', 'toc', 'sane_lists', 'attr_list'],
                       extension_configs={'toc': {'toc_depth': '2-3'}})
body = md.convert(src)
toc = md.toc

# Status pills come from the table text, so the tables stay readable as tables.
def pill(m):
    word = m.group(2).lower()
    cls = {'next': 'next', 'open': 'open', 'blocked': 'blocked'}.get(word)
    return f'<td><span class="pill {cls}">{m.group(2)}</span></td>' if cls else m.group(0)
body = re.sub(r'<td>(<strong>)?(next|open|blocked|Next|Open|Blocked)(</strong>)?</td>', pill, body)

DESC = ("A handover for the SimpleCRM (daily_dost) monorepo: which branches hold which work and what is unverified, "
        "how to run the API, web, desktop and mobile apps and every check from an empty machine, and the 216 remaining "
        "ideal-days split across three developers in pick-up order. Includes three next tickets with acceptance criteria, "
        "external blockers and known traps. Reads like an engineering onboarding and work-assignment document.")

html = f"""<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>SimpleCRM Handover</title>
<meta name="claude:search" content="{DESC}">
<link rel="preconnect" href="https://fonts.googleapis.com">
<link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
<link href="https://fonts.googleapis.com/css2?family=Archivo:wght@500;600;700&family=IBM+Plex+Mono:wght@500;600&family=IBM+Plex+Sans:ital,wght@0,400;0,500;0,600;1,400&display=swap" rel="stylesheet">
<style>
:root{{
  --bg:#eceff3; --surface:#ffffff; --surface-2:#f5f7f9; --ink:#1a222c; --muted:#5b6977; --line:#d4dbe3;
  --accent:#1f4e79; --a:#1a6a85; --b:#a5562a; --c:#4d6b2e; --risk:#99302f; --ok:#3d6b45;
  --shadow:0 1px 2px rgba(26,34,44,.06), 0 8px 24px rgba(26,34,44,.05);
  --display:'Archivo','Helvetica Neue',Arial,sans-serif;
  --body:'IBM Plex Sans',system-ui,-apple-system,Segoe UI,sans-serif;
  --mono:'IBM Plex Mono',ui-monospace,SFMono-Regular,Menlo,monospace;
  color-scheme:light;
}}
@media (prefers-color-scheme:dark){{
  :root:not([data-theme="light"]){{
    --bg:#121820;--surface:#1b232d;--surface-2:#222c37;--ink:#e7edf3;--muted:#9aa9b8;--line:#2e3a47;
    --accent:#83b4e2;--a:#6fb8ce;--b:#e2996d;--c:#a8c57c;--risk:#e58a88;--ok:#8fc89c;
    --shadow:0 1px 2px rgba(0,0,0,.4), 0 10px 28px rgba(0,0,0,.28);color-scheme:dark;
  }}
}}
:root[data-theme="dark"]{{
  --bg:#121820;--surface:#1b232d;--surface-2:#222c37;--ink:#e7edf3;--muted:#9aa9b8;--line:#2e3a47;
  --accent:#83b4e2;--a:#6fb8ce;--b:#e2996d;--c:#a8c57c;--risk:#e58a88;--ok:#8fc89c;
  --shadow:0 1px 2px rgba(0,0,0,.4), 0 10px 28px rgba(0,0,0,.28);color-scheme:dark;
}}
*{{box-sizing:border-box}}
html{{-webkit-text-size-adjust:100%;scroll-behavior:smooth}}
body{{margin:0;background:var(--bg);color:var(--ink);font-family:var(--body);font-size:16px;line-height:1.6;padding:0 16px 80px}}
.wrap{{max-width:1180px;margin:0 auto}}
a{{color:var(--accent)}}
header.top{{padding:40px 0 18px;border-bottom:1px solid var(--line);margin-bottom:26px}}
.eyebrow{{font-family:var(--mono);font-size:12px;letter-spacing:.14em;text-transform:uppercase;color:var(--muted)}}
h1{{font-family:var(--display);font-size:clamp(28px,5vw,44px);font-weight:700;letter-spacing:-.02em;line-height:1.08;margin:8px 0 10px}}
.lede{{color:var(--muted);max-width:68ch;margin:0}}
.strip{{display:grid;grid-template-columns:repeat(auto-fit,minmax(168px,1fr));gap:12px;margin:22px 0 0}}
.tile{{background:var(--surface);border:1px solid var(--line);border-radius:12px;padding:14px 16px;box-shadow:var(--shadow)}}
.tile b{{font-family:var(--display);font-size:26px;display:block;line-height:1.1}}
.tile span{{color:var(--muted);font-size:13px}}
.layout{{display:grid;grid-template-columns:240px minmax(0,1fr);gap:40px;align-items:start}}
nav.toc{{position:sticky;top:20px;max-height:calc(100vh - 40px);overflow:auto;font-size:14px;padding-right:8px}}
nav.toc ul{{list-style:none;margin:0;padding:0}}
nav.toc ul ul{{padding-left:12px;border-left:1px solid var(--line);margin:4px 0 8px}}
nav.toc li{{margin:5px 0}}
nav.toc a{{color:var(--muted);text-decoration:none;display:block;line-height:1.35}}
nav.toc a:hover{{color:var(--ink)}}
nav.toc a.on{{color:var(--accent);font-weight:600}}
main h2{{font-family:var(--display);font-size:clamp(21px,2.6vw,27px);font-weight:600;letter-spacing:-.01em;margin:44px 0 6px;padding-top:10px;border-top:1px solid var(--line)}}
main h2:first-child{{margin-top:0;border-top:0}}
main h3{{font-family:var(--display);font-size:17px;font-weight:600;margin:28px 0 6px}}
main h4{{font-family:var(--display);font-size:15px;font-weight:600;margin:20px 0 4px}}
main p{{margin:10px 0;max-width:78ch}}
main ul,main ol{{max-width:78ch;padding-left:20px}}
main li{{margin:6px 0}}
hr{{border:0;border-top:1px solid var(--line);margin:34px 0}}
code{{font-family:var(--mono);font-size:.86em;background:var(--surface-2);padding:1px 5px;border-radius:4px;border:1px solid var(--line)}}
pre{{position:relative;background:var(--surface);border:1px solid var(--line);border-radius:10px;padding:14px 16px;overflow:auto;box-shadow:var(--shadow)}}
pre code{{background:none;border:0;padding:0;font-size:13px;line-height:1.6}}
pre .copy{{position:absolute;top:8px;right:8px;font-family:var(--body);font-size:12px;border:1px solid var(--line);background:var(--surface-2);color:var(--muted);border-radius:6px;padding:3px 9px;cursor:pointer}}
pre .copy:hover{{color:var(--ink)}}
blockquote{{margin:14px 0;padding:10px 16px;border-left:3px solid var(--b);background:var(--surface-2);border-radius:0 8px 8px 0;max-width:78ch}}
blockquote p{{margin:4px 0}}
.tablewrap{{overflow-x:auto;margin:14px 0;border:1px solid var(--line);border-radius:12px;background:var(--surface);box-shadow:var(--shadow)}}
table{{border-collapse:collapse;width:100%;font-size:14.5px}}
th,td{{text-align:left;padding:9px 13px;border-bottom:1px solid var(--line);vertical-align:top}}
th{{font-family:var(--display);font-weight:600;font-size:13px;letter-spacing:.01em;background:var(--surface-2);position:sticky;top:0}}
tbody tr:last-child td{{border-bottom:0}}
tbody tr:hover{{background:var(--surface-2)}}
.pill{{display:inline-block;font-family:var(--mono);font-size:11.5px;text-transform:uppercase;letter-spacing:.06em;padding:2px 8px;border-radius:999px;border:1px solid}}
.pill.next{{color:var(--ok);border-color:var(--ok);background:color-mix(in srgb,var(--ok) 12%,transparent)}}
.pill.open{{color:var(--muted);border-color:var(--line);background:var(--surface-2)}}
.pill.blocked{{color:var(--risk);border-color:var(--risk);background:color-mix(in srgb,var(--risk) 12%,transparent)}}
.themer{{position:fixed;right:16px;bottom:16px;z-index:5;font-family:var(--body);font-size:13px;border:1px solid var(--line);background:var(--surface);color:var(--muted);border-radius:999px;padding:7px 14px;cursor:pointer;box-shadow:var(--shadow)}}
@media (max-width:900px){{
  .layout{{grid-template-columns:1fr;gap:20px}}
  nav.toc{{position:static;max-height:none;border:1px solid var(--line);border-radius:12px;background:var(--surface);padding:14px 16px}}
  nav.toc::before{{content:'Contents';display:block;font-family:var(--display);font-weight:600;margin-bottom:6px;color:var(--ink)}}
}}
@media print{{
  body{{padding:0}} nav.toc,.themer,.copy{{display:none}} .layout{{grid-template-columns:1fr}}
  .tablewrap,pre{{box-shadow:none}} main h2{{page-break-after:avoid}}
}}
</style>
</head>
<body>
<div class="wrap">
  <header class="top">
    <div class="eyebrow">SimpleCRM · daily_dost · 9 December 2026</div>
    <h1>Handover</h1>
    <p class="lede">Where the work stands, how to run every part of it, and the remaining 216 ideal-days split
      across three developers in the order they should be picked up.</p>
    <div class="strip">
      <div class="tile"><b>44 d</b><span>delivered — S1, S2, part of S3</span></div>
      <div class="tile"><b>216 d</b><span>remaining across 3 developers</span></div>
      <div class="tile"><b>#2 · #3</b><span>both green, waiting to merge</span></div>
      <div class="tile"><b>S8</b><span>MVP gate, unchanged</span></div>
    </div>
  </header>
  <div class="layout">
    <nav class="toc">{toc}</nav>
    <main>{body}</main>
  </div>
</div>
<button class="themer" id="themer">Dark</button>
<script>
// Tables scroll on their own rather than stretching the page.
for (const t of document.querySelectorAll('main table')) {{
  const w = document.createElement('div'); w.className = 'tablewrap';
  t.parentNode.insertBefore(w, t); w.appendChild(t);
}}
// Every command block can be copied: this page is mostly instructions.
for (const pre of document.querySelectorAll('pre')) {{
  const b = document.createElement('button'); b.className = 'copy'; b.textContent = 'Copy';
  b.addEventListener('click', async () => {{
    try {{ await navigator.clipboard.writeText(pre.querySelector('code').innerText); b.textContent = 'Copied'; }}
    catch {{ b.textContent = 'Select and copy'; }}
    setTimeout(() => (b.textContent = 'Copy'), 1600);
  }});
  pre.appendChild(b);
}}
// Highlight the section being read.
const links = [...document.querySelectorAll('nav.toc a')];
const byId = new Map(links.map((a) => [a.getAttribute('href').slice(1), a]));
const seen = new Set();
const io = new IntersectionObserver((entries) => {{
  for (const e of entries) e.isIntersecting ? seen.add(e.target.id) : seen.delete(e.target.id);
  const first = [...document.querySelectorAll('main h2, main h3')].find((h) => seen.has(h.id));
  links.forEach((a) => a.classList.remove('on'));
  if (first && byId.has(first.id)) byId.get(first.id).classList.add('on');
}}, {{ rootMargin: '-10% 0px -70% 0px' }});
document.querySelectorAll('main h2, main h3').forEach((h) => io.observe(h));
// Theme toggle, remembered per browser; the page reads fine without it.
const root = document.documentElement, themer = document.getElementById('themer');
const dark = () => (root.dataset.theme || (matchMedia('(prefers-color-scheme:dark)').matches ? 'dark' : 'light')) === 'dark';
const paint = () => (themer.textContent = dark() ? 'Light' : 'Dark');
try {{ const s = localStorage.getItem('handover.theme'); if (s) root.dataset.theme = s; }} catch {{}}
paint();
themer.addEventListener('click', () => {{
  root.dataset.theme = dark() ? 'light' : 'dark';
  try {{ localStorage.setItem('handover.theme', root.dataset.theme); }} catch {{}}
  paint();
}});
</script>
</body>
</html>
"""
pathlib.Path('docs/07-handover.html').write_text(html)
print('wrote', len(html), 'bytes')
