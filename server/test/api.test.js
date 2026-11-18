// Integration test: needs the API (default http://localhost:4000) and a freshly seeded database.
// Run: npm run seed -w server && npm start -w server  then  npm test -w server
const test = require('node:test');
const assert = require('node:assert/strict');

const BASE = process.env.API_URL || 'http://localhost:4000/api';
let token;
const call = async (method, path, body, tok = token) => {
  const res = await fetch(BASE + path, { method, headers: { 'content-type': 'application/json', ...(tok ? { authorization: `Bearer ${tok}` } : {}) }, body: body ? JSON.stringify(body) : undefined });
  const text = await res.text();
  return { status: res.status, body: text ? JSON.parse(text) : null };
};
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

test('login rejects bad credentials and accepts the demo account', async () => {
  assert.equal((await call('POST', '/auth/login', { regId: 'VA22CSE1047', password: 'nope' }, null)).status, 401);
  const ok = await call('POST', '/auth/login', { regId: 'VA22CSE1047', password: 'veda@123' }, null);
  assert.equal(ok.status, 200);
  token = ok.body.token;
  assert.equal(ok.body.user.name, 'Aarav Krishnan');
  assert.equal((await call('GET', '/courses', null, null)).status, 401);
});

test('course list reflects seeded progress; locked units hide media URLs', async () => {
  const list = (await call('GET', '/courses')).body.courses;
  assert.deepEqual(list.map((c) => c.pct), [100, 46, 14, 0]); // shape check
  const c2 = (await call('GET', '/courses/c2')).body.course;
  assert.equal(c2.units[1].unlocked, true);
  assert.equal(c2.units[2].unlocked, false);
  assert.ok(c2.units[2].topics.every((t) => t.items.every((i) => i.src === null)));
  assert.equal((await call('GET', '/courses/does-not-exist')).status, 404);
});

test('progress sync: server clamps skipped time, locked units are refused, 90% completes the topic', async () => {
  assert.equal((await call('POST', '/topics/c2u3t1/progress', { watched: 5, position: 5 })).status, 403);
  const first = (await call('POST', '/topics/c2u2t3/progress', { watched: 0, position: 0 })).body;
  assert.equal(first.done, false);
  const jump = (await call('POST', '/topics/c2u2t3/progress', { watched: 10, position: 10 })).body; // claims the full clip instantly
  assert.ok(jump.watched <= 3.5, `expected clamp, got ${jump.watched}`);
  assert.equal(jump.done, false);
  let r = jump;
  for (let i = 0; i < 6 && !r.done; i++) { await sleep(1500); r = (await call('POST', '/topics/c2u2t3/progress', { watched: 10, position: 10 })).body; }
  assert.equal(r.done, true);
  assert.equal(r.justCompleted, true);
  const c2 = (await call('GET', '/courses/c2')).body.course;
  assert.equal(c2.units[1].pct, 100);
  assert.equal(c2.units[2].unlocked, true);
});

test('notes round-trip', async () => {
  const add = await call('POST', '/topics/c2u2t3/notes', { t: 4.2, text: 'hash collisions' });
  assert.equal(add.status, 201);
  const list = (await call('GET', '/topics/c2u2t3/notes')).body.notes;
  assert.ok(list.some((n) => n.text === 'hash collisions' && n.t === 4.2));
  assert.equal((await call('DELETE', `/notes/${add.body.note.id}`)).status, 204);
});

test('leaderboard masks other anonymous students server-side', async () => {
  const { rows } = (await call('GET', '/achievements/leaderboard')).body;
  assert.ok(rows.some((r) => r.hidden && /^Anonymous Scholar #/.test(r.name)));
  assert.ok(!JSON.stringify(rows).includes('Rohan Pillai'));
  assert.equal(rows.filter((r) => r.me).length, 1);
});

test('exam: answers never leak, submit is locked, violations auto-submit, grading is server-side', async () => {
  await call('DELETE', '/tests/t1/attempt');
  const started = (await call('POST', '/tests/t1/attempts', { camOk: true })).body.attempt;
  assert.ok(!JSON.stringify(started).includes('"answer"'));
  assert.equal(started.paper.length, 15);
  const again = (await call('POST', '/tests/t1/attempts', {})).body.attempt;
  assert.equal(again.id, started.id);
  assert.deepEqual(again.paper, started.paper); // stable shuffle
  assert.equal((await call('POST', `/attempts/${started.id}/submit`, { state: started.state })).status, 403); // locked for the first 60 s

  const bad = started.state.map((s) => ({ ...s, ans: 99 }));
  assert.equal((await call('PUT', `/attempts/${started.id}`, { state: bad, cur: 0 })).status, 400);
  // answer option 0 (the stored correct answer) on every question -> 15/15
  const perfect = started.state.map((s) => ({ ...s, ans: 0, seen: true }));
  assert.equal((await call('PUT', `/attempts/${started.id}`, { state: perfect, cur: 3 })).status, 200);

  assert.equal((await call('POST', `/attempts/${started.id}/violations`, { why: 'tab switched' })).body.violations, 1);
  await sleep(1700);
  assert.equal((await call('POST', `/attempts/${started.id}/violations`, { why: 'tab switched' })).body.violations, 2);
  await sleep(1700);
  const third = (await call('POST', `/attempts/${started.id}/violations`, { why: 'window lost focus' })).body;
  assert.equal(third.submitted, true);
  assert.equal(third.result.reason, 'violations');
  assert.equal(third.result.score, 15);
  assert.equal((await call('PUT', `/attempts/${started.id}`, { state: perfect, cur: 0 })).status, 409);
  const list = (await call('GET', '/tests')).body.tests;
  assert.equal(list.find((t) => t.id === 't1').status, 'completed');
  await call('DELETE', '/tests/t1/attempt');
});

test('faculty-only bank upload', async () => {
  assert.equal((await call('PUT', '/tests/t1/bank', { rows: [] })).status, 403);
  const fac = (await call('POST', '/auth/login', { regId: 'FAC1001', password: 'veda@123' }, null)).body.token;
  assert.equal((await call('PUT', '/tests/t1/bank', { rows: [['Q?', 'a', 'b', '', '', 'C']] }, fac)).status, 400);
  const ok = await call('PUT', '/tests/t1/bank', { rows: [['Which is LIFO?', 'Stack', 'Queue', 'Heap', 'Graph', 'A']] }, fac);
  assert.equal(ok.status, 200);
  assert.equal((await call('GET', '/tests')).body.tests.find((t) => t.id === 't1').questionCount, 1);
  assert.equal((await call('DELETE', '/tests/t1/bank', null, fac)).status, 200);
  assert.equal((await call('GET', '/tests')).body.tests.find((t) => t.id === 't1').questionCount, 15);
});

const login = async (regId) => (await call('POST', '/auth/login', { regId, password: 'veda@123' }, null)).body;

test('multi-role user switches role instantly; roles are validated server-side', async () => {
  const l = await login('HOD002');
  assert.deepEqual(l.user.roles, ['hod', 'faculty']);
  assert.equal(l.user.activeRole, 'hod');
  assert.equal((await call('POST', '/auth/switch-role', { role: 'admin' }, l.token)).status, 400);
  const sw = await call('POST', '/auth/switch-role', { role: 'faculty' }, l.token);
  assert.equal(sw.status, 200);
  assert.equal(sw.body.user.activeRole, 'faculty');
  assert.equal((await call('GET', '/auth/me', null, sw.body.token)).body.user.activeRole, 'faculty');
  // as faculty (not hod) the user directory is closed; as hod it is open
  assert.equal((await call('GET', '/users', null, sw.body.token)).status, 403);
  assert.equal((await call('GET', '/users', null, l.token)).status, 200);
});

test('HOD manages only assigned departments and cannot create staff above their level', async () => {
  const hod = (await login('HOD001')).token; // CSE + IT
  const list = (await call('GET', '/users?limit=200', null, hod)).body;
  assert.ok(list.rows.length > 0);
  assert.ok(list.rows.every((u) => u.depts.some((d) => ['CSE', 'IT'].includes(d))));
  const depts = (await call('GET', '/meta/departments', null, hod)).body.departments;
  const id = (c) => depts.find((d) => d.code === c).id;
  const mk = (over) => call('POST', '/users', { regId: 'T' + Date.now() % 1e6, name: 'Test Person', roles: ['student'], departmentIds: [id('CSE')], section: 'CSE-A', year: 2, ...over }, hod);
  const ok = await mk({});
  assert.equal(ok.status, 201);
  assert.ok(ok.body.temporaryPassword);
  assert.equal((await mk({ regId: 'T9' + Date.now() % 1e5, departmentIds: [id('ECE')] })).status, 403); // outside scope
  assert.equal((await mk({ regId: 'T8' + Date.now() % 1e5, roles: ['hod'] })).status, 403);           // role above HOD
  assert.equal((await mk({ regId: ok.body.user.regId })).status, 409);                                  // duplicate
  // new account can sign in; deactivation blocks it
  assert.equal((await call('POST', '/auth/login', { regId: ok.body.user.regId, password: ok.body.temporaryPassword }, null)).status, 200);
  assert.equal((await call('PATCH', `/users/${ok.body.user.id}/active`, { active: false }, hod)).status, 200);
  assert.equal((await call('POST', '/auth/login', { regId: ok.body.user.regId, password: ok.body.temporaryPassword }, null)).status, 403);
});

test('admin bulk provisioning reports per-row errors; settings drive unit unlocking', async () => {
  const admin = (await login('ADMIN01')).token;
  const stamp = Date.now() % 1e6;
  const rows = [
    { regId: `B${stamp}1`, name: 'Bulk One', roles: 'student', departments: 'CSE', section: 'CSE-A', year: 1 },
    { regId: `B${stamp}2`, name: 'Bulk Two', roles: 'hod,faculty', departments: 'ECE|EEE' },
    { regId: `B${stamp}1`, name: 'Dup', roles: 'student', departments: 'CSE' },
    { regId: `B${stamp}3`, name: 'Bad Dept', roles: 'student', departments: 'NOPE' },
  ];
  const r = (await call('POST', '/users/bulk', { rows }, admin)).body;
  assert.equal(r.created.length, 2);
  assert.equal(r.errors.length, 2);
  assert.ok(r.created[0].temporaryPassword);

  assert.equal((await call('GET', '/admin/settings', null, (await login('HOD001')).token)).status, 403);
  const s = (await call('GET', '/admin/settings', null, admin)).body.settings;
  assert.equal(s.videoThresholdPct, 90);
  assert.equal((await call('PUT', '/admin/settings', { videoThresholdPct: 101, unitUnlockPct: 90, attendanceThresholdPct: 75 }, admin)).status, 400, 'a percentage is 0 to 100');
  // lowering the unlock threshold to 70% opens unit 3 of DSA (unit 2 stands at 75% for the seeded student)
  assert.equal((await call('PUT', '/admin/settings', { videoThresholdPct: 90, unitUnlockPct: 70, attendanceThresholdPct: 75 }, admin)).status, 200);
  const stu = (await login('VA22CSE1047')).token;
  const c = (await call('GET', '/courses/c2', null, stu)).body.course;
  assert.equal(c.units[2].unlocked, true);
  await call('PUT', '/admin/settings', { videoThresholdPct: 90, unitUnlockPct: 90, attendanceThresholdPct: 75 }, admin);
});
