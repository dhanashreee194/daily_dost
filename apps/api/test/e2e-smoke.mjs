// Black-box smoke test against a running API + seeded DB.
//   API=http://localhost:3000 node apps/api/test/e2e-smoke.mjs   (password = see src/db/seed.ts)
import { randomUUID } from 'node:crypto';
const API = process.env.API ?? 'http://localhost:3000';
const PW = process.env.SEED_PASSWORD ?? 'Demo@12345';
let failed = 0;
const ok = (c, m) => { console.log((c ? '  PASS ' : '  FAIL ') + m); if (!c) failed++; };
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

console.log(failed ? `\n${failed} FAILED` : '\nALL PASSED');
process.exit(failed ? 1 : 0);
