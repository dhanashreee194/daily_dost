// Black-box smoke test against a running API + seeded DB.
//   API=http://localhost:3000 node apps/api/test/e2e-smoke.mjs   (password = see src/db/seed.ts)
import { randomUUID } from 'node:crypto';
const API = process.env.API ?? 'http://localhost:3000';
const PW = process.env.SEED_PASSWORD ?? 'Demo@12345';
let failed = 0, total = 0;
const ok = (c, m) => { total++; console.log((c ? '  PASS ' : '  FAIL ') + m); if (!c) failed++; };
const j = async (path, { token, method = 'GET', body } = {}) => {
  const r = await fetch(API + path, { method, headers: { 'content-type': 'application/json', ...(token ? { authorization: `Bearer ${token}` } : {}) }, body: body ? JSON.stringify(body) : undefined });
  return { status: r.status, body: await r.json().catch(() => ({})) };
};
const login = async (u) => (await j('/v1/auth/login', { method: 'POST', body: { tenant: 'demo', email: `${u}@demo.test`, password: PW, deviceId: 'smoke' } })).body;
let ctr = 0;
const hlc = (node) => `${String(Date.now()).padStart(13, '0')}-${String(ctr++).padStart(4, '0')}-${node}`;
const push = (token, mutations) => j('/v1/sync/push', { token, method: 'POST', body: { protocol: 1, deviceId: 'smoke', mutations } });
const pull = async (token, cursor = 0) => (await j(`/v1/sync/pull?cursor=${cursor}&limit=1000`, { token })).body;
const mut = (entity, rowId, patch, node = 'smoke') => ({ id: randomUUID(), entity, rowId, op: 'upsert', patch, hlc: hlc(node) });

const users = {};
for (const u of ['owner', 'manager', 'exec1', 'exec2', 'marketing', 'viewer']) users[u] = await login(u);
ok(Object.values(users).every((u) => u.accessToken), 'all 6 roles can log in');

console.log('# scope-aware pull');
const pulls = {};
for (const u of Object.keys(users)) pulls[u] = await pull(users[u].accessToken);
const count = (u, e) => pulls[u].changes.filter((c) => c.entity === e && !c.deleted).length;
ok(count('owner', 'leads') === 5, 'owner sees all 5 leads');
ok(count('manager', 'leads') === 5, 'manager sees team leads (5)');
ok(count('exec1', 'leads') === 3 && count('exec2', 'leads') === 2, 'execs see only own leads (3 / 2)');
ok(count('viewer', 'leads') === 5 && count('viewer', 'tasks') === 0, 'viewer reads leads, no tasks');
ok(count('exec1', 'tasks') === 3, 'exec sees only own tasks');

console.log('# write permissions');
const e1Lead = pulls.exec1.changes.find((c) => c.entity === 'leads').row;
let r = await push(users.exec2.accessToken, [mut('leads', e1Lead.id, { stage: 'Won' })]);
ok(r.body.results[0].reason === 'forbidden', "exec2 cannot edit exec1's lead");
r = await push(users.viewer.accessToken, [mut('leads', randomUUID(), { name: 'x' })]);
ok(r.body.results[0].reason === 'forbidden', 'viewer cannot create');
const m1 = mut('leads', e1Lead.id, { stage: 'Negotiation' });
r = await push(users.exec1.accessToken, [m1]);
ok(r.body.results[0].status === 'applied', 'exec1 edits own lead');
r = await push(users.exec1.accessToken, [m1]);
ok(r.body.results[0].status === 'duplicate', 'replayed mutation is idempotent');
r = await push(users.exec1.accessToken, [{ ...mut('leads', e1Lead.id, { stage: 'Lost' }), hlc: `9999999999999-0000-evil` }]);
ok(r.body.results[0].reason === 'clock', 'far-future HLC rejected');
r = await push(users.exec1.accessToken, [mut('leads', e1Lead.id, { stage: 'bogus' })]);
ok(r.body.results[0].reason === 'invalid', 'invalid stage rejected by schema');

console.log('# field-level merge (two devices)');
const old = hlc('A'); const newer = hlc('B');
await push(users.exec1.accessToken, [{ id: randomUUID(), entity: 'leads', rowId: e1Lead.id, op: 'upsert', patch: { note: 'newer' }, hlc: newer }]);
await push(users.exec1.accessToken, [{ id: randomUUID(), entity: 'leads', rowId: e1Lead.id, op: 'upsert', patch: { note: 'older', temp: 'Cold' }, hlc: old }]);
const mgrPull = await pull(users.manager.accessToken);
const merged = mgrPull.changes.find((c) => c.row.id === e1Lead.id).row;
ok(merged.note === 'newer' && merged.temp === 'Cold', 'older note loses, different field still merges');

console.log('# offline-created rows + reassign visibility');
const cursor = mgrPull.nextCursor; const c1 = (await pull(users.exec1.accessToken)).nextCursor;
const newId = randomUUID();
r = await push(users.exec1.accessToken, [mut('leads', newId, { name: 'Offline Lead', stage: 'New', temp: 'Warm', valueMinor: 500000, currency: 'INR', tags: ['a'], waOptIn: false })]);
ok(r.body.results[0].status === 'applied', 'client-generated id create');
r = await push(users.manager.accessToken, [mut('leads', newId, { ownerId: users.exec2.user.id })]);
ok(r.body.results[0].status === 'applied', 'manager reassigns within team');
const p1 = await pull(users.exec1.accessToken, c1);
ok(p1.changes.some((c) => c.row.id === newId && c.deleted && c.reason === 'scope'), 'previous owner receives scope-delete');
const p2 = await pull(users.exec2.accessToken, 0);
ok(p2.changes.some((c) => c.row.id === newId && !c.deleted), 'new owner receives the row');
r = await push(users.exec2.accessToken, [mut('leads', newId, { ownerId: users.exec1.user.id })]);
ok(r.body.results[0].reason === 'forbidden', 'exec cannot reassign');

console.log('# WhatsApp send path (not connected => fails gracefully + status syncs)');
const msgId = randomUUID();
await push(users.exec1.accessToken, [mut('messages', msgId, { leadId: e1Lead.id, body: 'hello', templateName: null, templateVars: null })]);
await new Promise((res) => setTimeout(res, 1200));
const mp = await pull(users.exec1.accessToken);
const msg = mp.changes.find((c) => c.row.id === msgId)?.row;
ok(msg?.status === 'failed' && msg?.error === 'whatsapp_not_connected' && msg?.direction === 'out', 'server sets direction/status, status change reaches client');
ok(msg && msg._clocks.status, 'server-side change carries a field clock');

console.log('# webhook security');
ok((await j('/webhooks/whatsapp?hub.mode=subscribe&hub.verify_token=vt&hub.challenge=123')).status === 200, 'verify handshake ok');
ok((await j('/webhooks/whatsapp?hub.mode=subscribe&hub.verify_token=bad&hub.challenge=123')).status === 403, 'bad verify token rejected');
ok((await j('/webhooks/whatsapp', { method: 'POST', body: { entry: [] } })).status === 403, 'unsigned webhook rejected');

console.log('# stage history (A12)');
{
  const hist = (p) => p.changes.filter((c) => c.entity === 'leadStageHistory' && !c.deleted);
  const before = hist(await pull(users.exec1.accessToken));
  ok(before.length >= 3, `exec1 pulls history for own leads (${before.length})`);
  ok(before.every((c) => c.row.leadId && c.row.toStage && c.row.at), 'each history row carries lead, stage and timestamp');

  const lead = (await pull(users.exec1.accessToken)).changes.find((c) => c.entity === 'leads' && !c.deleted).row;
  await push(users.exec1.accessToken, [mut('leads', lead.id, { stage: 'Proposal' })]);
  const after = hist(await pull(users.exec1.accessToken));
  const moved = after.find((c) => c.row.leadId === lead.id && c.row.toStage === 'Proposal');
  ok(!!moved, 'a stage change writes a history row');
  ok(moved?.row.actorId === users.exec1.user.id, 'the history row names who moved it');
  ok(moved?.row.fromStage === lead.stage, `fromStage is the previous stage (${moved?.row.fromStage})`);

  const r = await push(users.exec1.accessToken, [mut('leadStageHistory', randomUUID(), { toStage: 'Won' })]);
  ok(r.body.results[0].reason === 'forbidden', 'clients cannot write stage history');

  const viewerHist = hist(await pull(users.viewer.accessToken));
  ok(viewerHist.length > 0, 'a viewer with lead:read also pulls history');
  const otherHist = hist(await pull(users.exec2.accessToken));
  ok(otherHist.every((c) => c.row.leadId !== lead.id), "exec2 sees no history for exec1's leads");
}

console.log('# phone numbers in E.164 (A14)');
{
  const id = randomUUID();
  await push(users.exec1.accessToken, [mut('leads', id, { name: 'Messy Number', phone: '098765 43210', stage: 'New', temp: 'Warm', valueMinor: 0, currency: 'INR', tags: [], ownerId: users.exec1.user.id })]);
  const row = (await pull(users.exec1.accessToken)).changes.find((c) => c.entity === 'leads' && c.row.id === id)?.row;
  ok(row?.phone === '+919876543210', `a locally typed number is stored E.164 (got ${row?.phone})`);

  const id2 = randomUUID();
  await push(users.exec1.accessToken, [mut('leads', id2, { name: 'Already Plus', phone: '+91 98765 43210', stage: 'New', temp: 'Warm', valueMinor: 0, currency: 'INR', tags: [], ownerId: users.exec1.user.id })]);
  const row2 = (await pull(users.exec1.accessToken)).changes.find((c) => c.entity === 'leads' && c.row.id === id2)?.row;
  ok(row2?.phone === row?.phone, 'the same number typed two ways lands on one value');
}

console.log('# REST + auth');
const rest = await j('/v1/records/leads', { token: users.exec1.accessToken });
ok(rest.status === 200 && rest.body.every((l) => l.ownerId === users.exec1.user.id), 'REST list is scoped to own leads');
ok((await j('/v1/admin/users', { token: users.exec1.accessToken })).status === 403, 'exec cannot list users (RBAC)');
ok((await j('/v1/admin/users', { token: users.owner.accessToken })).status === 200, 'owner can list users');
ok((await j('/v1/sync/pull')).status === 401, 'no token => 401');
const rt = users.exec1.refreshToken;
const r1 = await j('/v1/auth/refresh', { method: 'POST', body: { refreshToken: rt } });
ok(r1.status === 201 || r1.status === 200, 'refresh rotates');
const r2 = await j('/v1/auth/refresh', { method: 'POST', body: { refreshToken: rt } });
ok(r2.status === 401, 'old refresh token rejected (reuse)');
const r3 = await j('/v1/auth/refresh', { method: 'POST', body: { refreshToken: r1.body.refreshToken } });
ok(r3.status === 401, 'reuse revoked the whole token family');

console.log('# stages are data, not code (A16)');
let stages;
{
  const s0 = await j('/v1/tenant/settings', { token: users.exec1.accessToken });
  stages = s0.body;
  ok(s0.status === 200 && Array.isArray(stages.stages) && stages.stages.length >= 4,
    `every signed-in user reads the workspace's pipeline (${stages.stages?.join(' > ')})`);
  ok(stages.stages.includes(stages.wonStage) && stages.stages.includes(stages.lostStage), 'won and lost are part of that list');
  ok(typeof stages.currency === 'string' && stages.defaultRegion === 'IN', `and its currency and dialling region (${stages.currency} / ${stages.defaultRegion})`);

  const open = stages.stages.filter((x) => x !== stages.wonStage && x !== stages.lostStage);
  r = await push(users.exec1.accessToken, [mut('leads', e1Lead.id, { stage: 'Site visit' })]);
  ok(r.body.results[0].reason === 'invalid', 'a stage this workspace has not defined is rejected');

  const added = [...open, 'Site visit', stages.wonStage, stages.lostStage];
  let up = await j('/v1/tenant/settings', { token: users.owner.accessToken, method: 'PATCH', body: { stages: added } });
  ok(up.status === 200 && up.body.stages.includes('Site visit'), 'the owner adds a stage');
  r = await push(users.exec1.accessToken, [mut('leads', e1Lead.id, { stage: 'Site visit' })]);
  ok(r.body.results[0].status === 'applied', 'the same mutation is now accepted, with no deploy in between');

  up = await j('/v1/tenant/settings', { token: users.owner.accessToken, method: 'PATCH', body: { stages: added.filter((x) => x !== 'Site visit') } });
  ok(up.status === 400 && up.body.error === 'settings_invalid', 'removing a stage that still has leads is refused');
  ok(JSON.stringify(up.body.problems ?? []).includes('Site visit'), 'and the refusal names the stage');

  up = await j('/v1/tenant/settings', { token: users.owner.accessToken, method: 'PATCH', body: { wonStage: 'Nowhere' } });
  ok(up.status === 400, 'a won stage outside the list is refused too');
  ok((await j('/v1/tenant/settings', { token: users.exec1.accessToken })).body.wonStage === stages.wonStage, 'and nothing was written');
}

console.log('# duplicate leads: find, then merge (A13)');
const dupeA = randomUUID();
{
  await push(users.exec1.accessToken, [mut('leads', dupeA, { name: 'Ravi Kumar', company: 'Kumar Steel', phone: '98765 00001', stage: 'New', temp: 'Warm', valueMinor: 0, currency: 'INR', tags: [], waOptIn: false, ownerId: users.exec1.user.id })]);
  const check = (token, body) => j('/v1/leads/dedupe-check', { token, method: 'POST', body });

  let d = await check(users.exec1.accessToken, { phone: '+91 98765 00001' });
  ok(d.body.candidates?.length === 1 && d.body.candidates[0].id === dupeA, 'the same number typed differently finds the existing lead');
  ok(d.body.candidates[0].reasons.includes('phone'), 'and says what matched');
  d = await check(users.exec1.accessToken, { name: 'ravi kumar', company: 'KUMAR STEEL' });
  ok(d.body.candidates?.[0]?.reasons.includes('name+company'), 'name and company together also match, whatever the case');
  d = await check(users.exec1.accessToken, { name: 'Ravi Kumar' });
  ok((d.body.candidates ?? []).every((c) => !c.reasons.includes('name+company')), 'a name on its own is not enough');
  d = await check(users.exec1.accessToken, { phone: '+919876500001', excludeId: dupeA });
  ok(d.body.candidates?.length === 0, 'a lead is not its own duplicate');

  d = await check(users.exec2.accessToken, { phone: '+919876500001' });
  const masked = d.body.candidates?.[0];
  ok(!!masked && masked.visible === false, "another exec is still warned about a lead they cannot see");
  ok(masked?.phone === null && masked?.company === null, 'but is shown none of its details');

  const dupeB = randomUUID();
  await push(users.exec1.accessToken, [mut('leads', dupeB, { name: 'Ravi Kumar', email: 'ravi@kumarsteel.test', stage: 'New', temp: 'Hot', valueMinor: 250000, currency: 'INR', tags: ['expo'], waOptIn: true, ownerId: users.exec1.user.id })]);
  await push(users.exec1.accessToken, [mut('notes', randomUUID(), { leadId: dupeB, body: 'met at the expo' })]);

  let mg = await j(`/v1/leads/${dupeA}/merge`, { token: users.exec2.accessToken, method: 'POST', body: { duplicateId: dupeB } });
  ok(mg.status === 403, "an exec cannot merge someone else's leads");
  mg = await j(`/v1/leads/${dupeA}/merge`, { token: users.exec1.accessToken, method: 'POST', body: { duplicateId: dupeA } });
  ok(mg.status === 400, 'a lead cannot be merged into itself');
  mg = await j(`/v1/leads/${dupeA}/merge`, { token: users.exec1.accessToken, method: 'POST', body: { duplicateId: dupeB } });
  ok(mg.status === 200 || mg.status === 201, 'an exec merges two of their own leads');
  ok((mg.body.filled ?? []).includes('email') && mg.body.movedRows >= 1, `the survivor gains the missing email and the note follows (${(mg.body.filled ?? []).join(', ')})`);

  const after = (await pull(users.exec1.accessToken)).changes.filter((c) => c.entity === 'leads');
  const survivor = after.filter((c) => c.row.id === dupeA).pop()?.row;
  ok(survivor?.email === 'ravi@kumarsteel.test', 'the filled-in email reaches the client');
  ok(survivor?.phone === '+919876500001' && survivor?.temp === 'Warm', 'and a field the survivor already had is untouched');
  ok(survivor?.tags.includes('expo'), 'tags are unioned, not replaced');
  const corpse = after.filter((c) => c.row.id === dupeB).pop();
  ok(corpse?.deleted === true, 'the duplicate is tombstoned for every device');
  const notes = (await pull(users.exec1.accessToken)).changes.filter((c) => c.entity === 'notes' && !c.deleted);
  ok(notes.some((n) => n.row.leadId === dupeA && n.row.body === 'met at the expo'), 'the note now hangs off the survivor');
}

console.log('# CSV import and export (A15)');
{
  const csv = [
    'name,phone,email,stage,amount',
    'Asha Mehta,98700 11111,asha@mehta.test,New,150000',
    'Asha Mehta,98700 11111,,New,',
    'Ravi Kumar,98765 00001,,New,',
    'No Phone Person,,bad-email,New,',
    ',,,,',
  ].join('\n');
  const mapping = { name: 'name', phone: 'phone', email: 'email', stage: 'stage', amount: 'valueMinor' };
  const run = (body) => j('/v1/leads/import', { token: users.exec1.accessToken, method: 'POST', body });

  const countLeads = async () => (await pull(users.exec1.accessToken)).changes.filter((c) => c.entity === 'leads' && !c.deleted).length;
  const before = await countLeads();

  let imp = await run({ csv, mapping });
  ok(imp.body.dryRun === true && imp.body.total === 5, 'an import is a dry run unless asked otherwise');
  ok(imp.body.created === 1 && imp.body.skipped === 2 && imp.body.errors === 2,
    `one new lead, two duplicates, two bad rows (${imp.body.created}/${imp.body.skipped}/${imp.body.errors})`);
  ok(imp.body.rows.find((x) => x.row === 3)?.reason?.includes('row 2'), 'a duplicate inside the file points at the earlier row');
  ok(imp.body.rows.find((x) => x.row === 4)?.duplicateOf === dupeA, 'a duplicate already in the workspace is named by id');
  ok(imp.body.rows.find((x) => x.row === 5)?.reason?.includes('email'), 'a malformed email is reported per row, not as a failed file');
  ok(await countLeads() === before, 'and the dry run wrote nothing');

  imp = await run({ csv, mapping, dryRun: false });
  ok(imp.body.dryRun === false && imp.body.created === 1, 'committing creates exactly what the dry run promised');
  const now = (await pull(users.exec1.accessToken)).changes.filter((c) => c.entity === 'leads' && !c.deleted);
  ok(now.length === before + 1, `and nothing else (${now.length} vs ${before + 1})`);
  const asha = now.find((c) => c.row.name === 'Asha Mehta')?.row;
  ok(asha?.phone === '+919870011111' && asha.valueMinor === 150000, 'the imported row is normalized on the way in');
  ok(asha?.ownerId === users.exec1.user.id && asha.source === 'Import', 'and is owned by whoever imported it');

  imp = await run({ csv: 'name,stage\nWrong Stage,Nonsense', mapping: { name: 'name', stage: 'stage' } });
  ok(imp.body.rows[0]?.reason?.includes("workspace's stages"), 'a stage outside the workspace is an error, not a silent default');
  imp = await run({ csv: 'phone\n98700 22222', mapping: { phone: 'phone' } });
  ok(imp.status === 400, 'a file with no name column is refused outright');

  ok((await j('/v1/leads/export', { token: users.exec1.accessToken })).status === 403, 'an exec cannot export the customer list');
  const ex = await j('/v1/leads/export', { token: users.manager.accessToken });
  const lines = (ex.body.csv ?? '').replace(/\r\n$/, '').split('\r\n'); // RFC 4180 line endings, for Excel
  ok(ex.status === 200 && lines[0] === 'id,name,company,phone,email,interest,source,stage,temp,valueMinor,currency,ownerId,createdAt', 'a manager exports, with a stable header');
  ok(ex.body.rows >= 5 && lines.length === ex.body.rows + 1, `the file holds every row it claims (${ex.body.rows})`);
  ok(/leads-\d{4}-\d{2}-\d{2}\.csv/.test(ex.body.filename ?? ''), 'and arrives with a dated filename');
}

console.log('# the team tree is cached, and the cache is dropped when it changes (A7)');
{
  const teamBefore = (await pull(users.manager.accessToken)).changes.filter((c) => c.entity === 'leads' && !c.deleted).length;
  const email = `junior-${Date.now()}@demo.test`;
  const made = await j('/v1/admin/users', { token: users.owner.accessToken, method: 'POST',
    body: { email, name: 'Junior Exec', role: 'sales_exec', password: PW, managerId: users.manager.user.id } });
  ok(made.status === 200 || made.status === 201, 'the owner adds an exec under the manager');
  const junior = made.body.id;

  const handed = randomUUID();
  r = await push(users.manager.accessToken, [mut('leads', handed, { name: 'Handed Down', stage: 'New', temp: 'Warm', valueMinor: 0, currency: 'INR', tags: [], waOptIn: false, ownerId: junior })]);
  ok(r.body.results[0].status === 'applied', 'and can create a lead owned by their new report straight away');

  const teamAfter = (await pull(users.manager.accessToken)).changes.filter((c) => c.entity === 'leads' && !c.deleted);
  ok(teamAfter.some((c) => c.row.id === handed), "the manager sees the new report's lead without waiting for a cache to expire");
  ok(teamAfter.length === teamBefore + 1, 'and sees it exactly once');

  const junr = await login(email.replace('@demo.test', ''));
  ok(!!junr.accessToken, 'the new user can sign in');
  const juniorSees = (await pull(junr.accessToken)).changes.filter((c) => c.entity === 'leads' && !c.deleted);
  ok(juniorSees.length === 1 && juniorSees[0].row.id === handed, 'a new exec sees their own lead and nothing else');
  const peer = (await pull(users.exec1.accessToken)).changes.filter((c) => c.entity === 'leads' && !c.deleted);
  ok(!peer.some((c) => c.row.id === handed), 'a peer exec sees nothing of it');
  ok((await j('/v1/admin/users', { token: users.owner.accessToken })).body.some((u) => u.email === email), 'and the new user is listed');
}

console.log('# role x endpoint matrix (A29)');
{
  // Written out by hand rather than derived from PERMISSIONS, so that a change to the matrix has
  // to be made twice, on purpose. Columns: owner, sales_manager, sales_exec, marketing_manager, viewer.
  const cols = ['owner', 'manager', 'exec1', 'marketing', 'viewer'];
  // A lead owned by exec2, so that the PATCH row below is one exec1 must not touch.
  const othersLead = (await pull(users.exec2.accessToken)).changes.find((c) => c.entity === 'leads' && !c.deleted).row.id;
  const nowhere = randomUUID();
  // 'y' = allowed through, '-' = refused. `deny` says what a refusal looks like for that route.
  const ENDPOINTS = [
    ['GET    /v1/auth/me',              'y y y y y', { m: 'GET',   p: '/v1/auth/me' }],
    ['GET    /v1/tenant/settings',      'y y y y y', { m: 'GET',   p: '/v1/tenant/settings' }],
    ['PATCH  /v1/tenant/settings',      'y - - - -', { m: 'PATCH', p: '/v1/tenant/settings', b: {} }],
    ['GET    /v1/admin/users',          'y - - - -', { m: 'GET',   p: '/v1/admin/users' }],
    ['POST   /v1/admin/users',          'y - - - -', { m: 'POST',  p: '/v1/admin/users', b: { nonsense: true } }],
    ['GET    /v1/records/leads',        'y y y y y', { m: 'GET',   p: '/v1/records/leads' }],
    ['GET    /v1/records/tasks',        'y y y y -', { m: 'GET',   p: '/v1/records/tasks', deny: 404 }],
    ['GET    /v1/records/notes',        'y y y y -', { m: 'GET',   p: '/v1/records/notes', deny: 404 }],
    ['GET    /v1/records/messages',     'y y y - -', { m: 'GET',   p: '/v1/records/messages', deny: 404 }],
    ['POST   /v1/records/leads',        'y y y - -', { m: 'POST',  p: '/v1/records/leads', b: { name: 'Matrix probe', stage: 'New', temp: 'Warm', valueMinor: 0, currency: 'INR', tags: [], waOptIn: false }, deny: 'reason' }],
    ['PATCH  /v1/records/leads/:id',    'y y - - -', { m: 'PATCH', p: `/v1/records/leads/${othersLead}`, b: { note: 'matrix probe' }, deny: 'reason' }],
    ['DELETE /v1/records/leads/:id',    'y - - - -', { m: 'DELETE', p: `/v1/records/leads/${nowhere}`, deny: 'reason' }],
    ['POST   /v1/leads/dedupe-check',   'y y y y y', { m: 'POST',  p: '/v1/leads/dedupe-check', b: { phone: '+919000000001' } }],
    ['POST   /v1/leads/:id/merge',      'y y y - -', { m: 'POST',  p: `/v1/leads/${nowhere}/merge`, b: { duplicateId: randomUUID() } }],
    ['POST   /v1/leads/import',         'y y y - -', { m: 'POST',  p: '/v1/leads/import', b: { csv: 'x', mapping: {} } }],
    ['GET    /v1/leads/export',         'y y - y -', { m: 'GET',   p: '/v1/leads/export' }],
    ['POST   /v1/marketing/ai/copy',    'y - - y -', { m: 'POST',  p: '/v1/marketing/ai/copy', b: {} }],
    ['POST   /v1/marketing/ai/segment', 'y y y y -', { m: 'POST',  p: '/v1/marketing/ai/segment', b: {} }],
    ['POST   /v1/whatsapp/connect',     'y - - - -', { m: 'POST',  p: '/v1/whatsapp/connect', b: {} }],
    ['POST   /v1/sync/push',            'y y y y y', { m: 'POST',  p: '/v1/sync/push', b: { protocol: 1, deviceId: 'matrix', mutations: [] } }],
  ];
  console.log(`  ${''.padEnd(34)}${cols.map((c) => c.padEnd(10)).join('')}`);
  for (const [label, expect, req] of ENDPOINTS) {
    const want = expect.split(' ');
    const got = [];
    let wrong = '';
    for (let i = 0; i < cols.length; i++) {
      const res = await j(req.p, { token: users[cols[i]].accessToken, method: req.m, body: req.b });
      const refused = req.deny === 404 ? res.status === 404
        : req.deny === 'reason' ? JSON.stringify(res.body).includes('forbidden')
        : res.status === 403;
      const mark = refused ? '-' : 'y';
      got.push(`${mark}:${res.status}`.padEnd(10));
      if (mark !== want[i]) wrong += ` ${cols[i]} wanted ${want[i]} got ${mark} (${res.status} ${JSON.stringify(res.body).slice(0, 60)})`;
    }
    total++;
    console.log(`  ${(wrong ? 'FAIL ' : 'PASS ') + label.padEnd(29)}${got.join('')}`);
    if (wrong) { failed++; console.log('       ' + wrong); }
  }
}

console.log(failed ? `\n${failed} of ${total} checks FAILED` : `\nALL PASSED (${total} checks)`);
process.exit(failed ? 1 : 0);
