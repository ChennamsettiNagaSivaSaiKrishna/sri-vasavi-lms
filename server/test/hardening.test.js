// Attack-surface tests: forged sign-in tokens, role walls, other people's exam attempts, hostile uploads, links to other websites,
// weak production settings and what an outsider can learn from the answers.
// Same prerequisites as api.test.js (API running in development mode, freshly seeded database; the test and the API read the same JWT_SECRET).
const test = require('node:test');
const assert = require('node:assert/strict');
const { spawnSync } = require('node:child_process');
const path = require('node:path');
const jwt = require('jsonwebtoken');
const env = require('../src/config/env');
const widgets = require('../src/services/widgetSchema');

const BASE = process.env.API_URL || 'http://localhost:4000/api';
const call = async (method, p, body, tok, headers = {}) => {
  const res = await fetch(BASE + p, { method, headers: { 'content-type': 'application/json', ...(tok ? { authorization: `Bearer ${tok}` } : {}), ...headers }, body: body ? JSON.stringify(body) : undefined });
  const text = await res.text();
  let json = null; try { json = text ? JSON.parse(text) : null; } catch { /* not json */ }
  return { status: res.status, body: json, text, headers: res.headers };
};
const raw = async (method, p, buf, type, tok, extra = {}) => {
  const res = await fetch(BASE + p, { method, headers: { 'content-type': type, authorization: `Bearer ${tok}`, ...extra }, body: buf });
  return { status: res.status, headers: res.headers, buf: Buffer.from(await res.arrayBuffer()) };
};
const login = async (regId, pw = 'veda@123') => (await call('POST', '/auth/login', { regId, password: pw })).body;
const b64 = (o) => Buffer.from(JSON.stringify(o)).toString('base64url');

test('forged, tampered and expired sign-in tokens are all refused', async () => {
  const good = (await login('ADMIN01')).token;
  assert.equal((await call('GET', '/auth/me', null, good)).status, 200);
  const p = jwt.decode(good);
  const claims = { sub: p.sub, tid: p.tid, roles: p.roles, role: p.role };

  // positive control: a correctly signed HS256 token is accepted, so the refusals below are about the forgery and not a different secret
  assert.equal((await call('GET', '/auth/me', null, jwt.sign(claims, env.jwtSecret, { algorithm: 'HS256', expiresIn: '1h' }))).status, 200, 'the test and the API must share JWT_SECRET');

  const forged = {
    'alg none': `${b64({ alg: 'none', typ: 'JWT' })}.${b64({ ...claims, iat: Math.floor(Date.now() / 1000), exp: Math.floor(Date.now() / 1000) + 3600 })}.`,
    'wrong secret': jwt.sign(claims, 'not-the-secret-not-the-secret-not-the-secret', { algorithm: 'HS256', expiresIn: '1h' }),
    'right secret, another algorithm (HS512)': jwt.sign(claims, env.jwtSecret, { algorithm: 'HS512', expiresIn: '1h' }),
    'expired': jwt.sign(claims, env.jwtSecret, { algorithm: 'HS256', expiresIn: -60 }),
    'role changed after signing': (() => { const [h, , s] = good.split('.'); return `${h}.${b64({ ...p, role: 'admin', roles: ['admin', 'principal'], sub: 1 })}.${s}`; })(),
    'garbage': 'not.a.token',
  };
  for (const [what, token] of Object.entries(forged)) assert.equal((await call('GET', '/auth/me', null, token)).status, 401, what);
  assert.equal((await call('GET', '/auth/me')).status, 401, 'no token');
  assert.equal((await call('GET', '/auth/me', null, '')).status, 401, 'empty token');
});

test('API answers are never cached and reveal nothing about the server or the request', async () => {
  const tok = (await login('VA22CSE1047')).token;
  const me = await call('GET', '/auth/me', null, tok);
  assert.match(me.headers.get('cache-control') || '', /no-store/);
  assert.equal(me.headers.get('x-powered-by'), null);
  assert.match(me.headers.get('x-content-type-options') || '', /nosniff/);
  const nope = await call('GET', '/definitely/not/a/route?x=<script>alert(1)</script>', null, tok);
  assert.equal(nope.status, 404);
  assert.equal(nope.body.error.message, 'Not found');
  assert.ok(!nope.text.includes('script') && !nope.text.includes('definitely'), 'the request is not echoed back');
  assert.equal((await call('GET', '/courses')).status, 401);
  const health = await call('GET', '/health?db=1');
  assert.equal(health.status, 200);
  assert.deepEqual(Object.keys(health.body).sort(), ['db', 'ok']);
  assert.equal(JSON.stringify((await call('POST', '/auth/login', { regId: 'NOBODY99', password: 'x-x-x-x-x-1' })).body), JSON.stringify((await call('POST', '/auth/login', { regId: 'VA22CSE1047', password: 'x-x-x-x-x-1' })).body), 'unknown ID and wrong password look the same');
});

test('a student reaches no staff or admin screen, whatever the address', async () => {
  const stu = (await login('VA22CSE1047')).token;
  const walls = [['GET', '/users'], ['POST', '/users', {}], ['POST', '/users/bulk', { rows: [] }], ['DELETE', '/users/1'], ['POST', '/users/1/reset-password', {}], ['PUT', '/users/1', {}], ['PATCH', '/users/1/active', { active: false }],
    ['GET', '/admin/settings'], ['PUT', '/admin/settings', {}], ['GET', '/admin/holidays'], ['GET', '/admin/proctor'], ['GET', '/admin/proctor/backup'], ['POST', '/admin/proctor/clear', {}],
    ['GET', '/admin/ui/registry'], ['PUT', '/admin/layouts/student', []], ['PUT', '/admin/certificate/template', {}], ['GET', '/admin/ui/submissions'], ['POST', '/auth/unlock-tools', { phrase: env.toolsPhrase || 'x' }],
    ['GET', '/author/courses'], ['POST', '/author/tests', {}], ['GET', '/author/tests'], ['GET', '/subjects'], ['POST', '/subjects', {}], ['GET', '/proctor/review'], ['GET', '/proctor/photos/1'],
    ['GET', '/reports/quiz-results'], ['GET', '/reports/attendance'], ['GET', '/mentoring/faculty'], ['POST', '/mentoring/assign', {}], ['GET', '/mentoring/students'], ['GET', '/departments']];
  for (const [m, p, b] of walls) {
    const r = await call(m, p, b, stu);
    assert.ok(r.status === 403, `${m} ${p} gave ${r.status}`);
  }
  // and no role is gained by asking for one
  assert.equal((await call('POST', '/auth/switch-role', { role: 'admin' }, stu)).status, 400);
  assert.equal((await call('PUT', '/profile', { roles: ['admin'], role: 'admin', departmentIds: [1, 2, 3] }, stu)).status < 500, true);
  assert.deepEqual((await call('GET', '/auth/me', null, stu)).body.user.roles, ['student']);
});

test('one student cannot read, change or submit another student\'s exam attempt, and the paper holds no answers', async () => {
  const a = (await login('VA22CSE1047')).token, b = (await login('VA22CSE1011')).token;
  await call('DELETE', '/tests/t1/attempt', null, a);
  const started = await call('POST', '/tests/t1/attempts', { camOk: true }, a);
  assert.ok([200, 201].includes(started.status), `start gave ${started.status}`);
  assert.ok(!/"(answer|correct|isCorrect|solution)"/i.test(started.text), 'the paper sent to the student carries no answers');
  const id = started.body.attempt.id;
  const state = started.body.attempt.state;
  assert.equal((await call('PUT', `/attempts/${id}`, { state, cur: 0 }, b)).status, 404);
  assert.equal((await call('POST', `/attempts/${id}/submit`, { state }, b)).status, 404);
  assert.equal((await call('POST', `/attempts/${id}/violations`, { why: 'x' }, b)).status, 404);
  assert.equal((await raw('POST', `/attempts/${id}/captures`, Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(400, 7)]), 'image/jpeg', b)).status, 404);
  // an answer that is not one of the listed options is refused, so a forged state cannot score
  const forged = state.map((s) => ({ ...s, ans: 999 }));
  assert.equal((await call('PUT', `/attempts/${id}`, { state: forged, cur: 0 }, a)).status, 400);
  await call('DELETE', '/tests/t1/attempt', null, a);
});

test('an upload is stored by what it contains, and is only ever sent back as that, sandboxed', async () => {
  const admin = (await login('ADMIN01')).token;
  assert.equal((await raw('POST', '/ui/upload', Buffer.from('<html><script>alert(1)</script></html>'), 'application/octet-stream', admin, { 'x-file-name': 'evil.pdf' })).status, 400, 'a web page is refused even when it is called .pdf');
  const html = Buffer.from('%PDF-1.4\n<html><script>alert(1)</script></html>');
  const up = await raw('POST', '/ui/upload', html, 'application/octet-stream', admin, { 'x-file-name': encodeURIComponent('evil.html') });
  assert.equal(up.status, 201);
  const saved = JSON.parse(up.buf.toString());
  assert.match(saved.path, /^uploads\/[0-9a-f]{12}-evil\.pdf$/, 'the typed .html is replaced by the real type');
  assert.equal((await raw('POST', '/ui/upload', html, 'application/octet-stream', admin, { 'x-file-name': '%E0%A4%A' })).status, 201, 'a malformed name header is not an error');
  // the file is only readable with the admin access code
  assert.equal((await raw('GET', `/admin/ui/files/${saved.path.slice('uploads/'.length)}`, undefined, 'application/json', admin)).status, 403);
  const unlocked = (await call('POST', '/auth/unlock-tools', { phrase: env.toolsPhrase }, admin)).body;
  assert.equal(unlocked.unlocked, true);
  const served = await raw('GET', `/admin/ui/files/${saved.path.slice('uploads/'.length)}`, undefined, 'application/json', unlocked.token);
  assert.equal(served.status, 200);
  assert.equal(served.headers.get('content-type'), 'application/pdf');
  assert.match(served.headers.get('content-security-policy') || '', /sandbox/);
  assert.equal((await raw('GET', '/admin/ui/files/..%2F..%2Fpackage.json', undefined, 'application/json', unlocked.token)).status < 500, true);
  await call('DELETE', '/auth/unlock-tools', null, unlocked.token);
});

test('page buttons and images cannot point at another website through //host, javascript: or data:', () => {
  const button = (href) => [{ type: 'button', props: { label: 'Go', action: 'link', href } }];
  for (const bad of ['//evil.example/x', '///evil.example', 'javascript:alert(1)', 'data:text/html,<script>1</script>', 'http://plain.example', '/\\evil.example', 'mailto:a@b.c']) {
    assert.throws(() => widgets.layout(button(bad)), /link/i, bad);
  }
  for (const ok of ['/courses', '/', '/profile?tab=2', 'https://example.com/path?q=1']) assert.doesNotThrow(() => widgets.layout(button(ok)), ok);
  assert.throws(() => widgets.layout([{ type: 'image', props: { url: '//evil.example/a.png' } }]), /Image URL/);
  // rich text keeps its formatting but loses anything that can run
  const rich = widgets.clean('<p onclick="x()">Hi <b>there</b></p><script>alert(1)</script><img src=x onerror=alert(1)><a href="javascript:alert(1)">z</a><iframe src="https://evil.example"></iframe>', 5000);
  assert.ok(!/script|onerror|onclick|javascript|iframe|<img/i.test(rich), rich);
  assert.match(rich, /<b>there<\/b>/);
});

test('production refuses a weak or placeholder secret, and keeps the admin tools locked until the host sets its own access code', () => {
  const run = (extra) => spawnSync(process.execPath, ['-e', "const e = require('./src/config/env'); console.log(JSON.stringify(e.toolsPhrase))"], {
    cwd: path.join(__dirname, '..'), encoding: 'utf8', env: { ...process.env, NODE_ENV: 'production', HIDDEN_TABS_PHRASE: '', ...extra },
  });
  for (const weak of ['short', 'dev-only-secret-change-me', 'replace-with-a-long-random-string', 'x'.repeat(31)]) {
    const r = run({ JWT_SECRET: weak });
    assert.notEqual(r.status, 0, `${weak} must be refused`);
    assert.match(r.stderr, /JWT_SECRET/);
  }
  const ok = run({ JWT_SECRET: 'a-long-random-value-that-is-at-least-32-chars' });
  assert.equal(ok.status, 0, ok.stderr);
  assert.equal(ok.stdout.trim(), '""', 'no built-in access code in production');
  const own = run({ JWT_SECRET: 'a-long-random-value-that-is-at-least-32-chars', HIDDEN_TABS_PHRASE: 'my own phrase' });
  assert.equal(own.stdout.trim(), '"my own phrase"');
});

test('a new password may not be one that is written in the documentation or that everybody tries first', async () => {
  const admin = (await login('ADMIN01')).token;
  const stamp = String(Date.now()).slice(-6);
  const cse = (await call('GET', '/meta/departments', null, admin)).body.departments.find((d) => d.code === 'CSE').id;
  const made = await call('POST', '/users', { regId: `PWD${stamp}`, name: 'Password Policy', roles: ['student'], departmentIds: [cse], year: 2 }, admin);
  assert.equal(made.status, 201);
  const first = (await login(made.body.user.regId, made.body.temporaryPassword)).token;
  for (const weak of ['veda@123', 'Password123', 'QWERTY123', 'Srivasavi@123']) {
    const r = await call('POST', '/auth/change-password', { currentPassword: made.body.temporaryPassword, newPassword: weak }, first);
    assert.equal(r.status, 400, weak);
  }
  assert.equal((await call('POST', '/auth/change-password', { currentPassword: made.body.temporaryPassword, newPassword: 'Okay-Pass-91x' }, first)).status, 200);
});

test('global parameter: forcing a new password at first sign-in can be switched off for accounts created from then on', async () => {
  const admin = (await login('ADMIN01')).token;
  const stamp = String(Date.now()).slice(-6);
  const cse = (await call('GET', '/meta/departments', null, admin)).body.departments.find((d) => d.code === 'CSE').id;
  const cur = (await call('GET', '/admin/settings', null, admin)).body;
  assert.equal(cur.settings.forcePasswordChange, true, 'on by default');
  const put = (on) => call('PUT', '/admin/settings', { ...cur.settings, forcePasswordChange: on }, admin);
  const make = async (tag) => { const r = await call('POST', '/users', { regId: `FPC${stamp}${tag}`, name: `Force ${tag}`, roles: ['student'], departmentIds: [cse], year: 2 }, admin); assert.equal(r.status, 201); return r.body; };
  try {
    const before = await make('A');                                   // created while the switch is on
    assert.equal((await put(false)).status, 200);
    assert.equal((await call('GET', '/admin/settings', null, admin)).body.settings.forcePasswordChange, false);
    const during = await make('B');                                   // created while it is off
    const b = await login(during.user.regId, during.temporaryPassword);
    assert.equal(b.user.mustChangePassword, false);
    assert.equal((await call('GET', '/courses', null, b.token)).status, 200, 'works straight away');
    const a = await login(before.user.regId, before.temporaryPassword);
    assert.equal(a.user.mustChangePassword, true, 'an account that already existed is not affected');
    assert.equal((await call('GET', '/courses', null, a.token)).status, 403);
    await put(true);                                                  // on again: new accounts are forced once more
    const after = await make('C');
    assert.equal((await login(after.user.regId, after.temporaryPassword)).user.mustChangePassword, true);
    assert.equal((await call('PUT', '/admin/settings', { ...cur.settings, forcePasswordChange: 'yes' }, admin)).status, 200, 'anything but true counts as off');
  } finally { await put(true); }
});

test('quiz visibility: "enrolled" shows it only to students of the course, "all" to every student of the college', async () => {
  const fac = (await login('FAC1001')).token, admin = (await login('ADMIN01')).token;
  const stamp = String(Date.now()).slice(-6);
  const cse = (await call('GET', '/meta/departments', null, admin)).body.departments.find((d) => d.code === 'CSE').id;
  const made = await call('POST', '/users', { regId: `VIS${stamp}`, name: 'Visibility Student', roles: ['student'], departmentIds: [cse], year: 1 }, admin);
  assert.equal(made.status, 201);
  const li = await login(made.body.user.regId, made.body.temporaryPassword);
  const stu = li.user.mustChangePassword ? (await call('POST', '/auth/change-password', { currentPassword: made.body.temporaryPassword, newPassword: 'Visible-pass-71x' }, li.token)).body.token : li.token;
  const course = (await call('GET', '/author/courses', null, fac)).body.courses[0].id;
  const body = { courseId: course, title: `Visibility ${stamp}`, durationSec: 600, minSubmitSec: 0, status: 'live' };
  const quiz = (await call('POST', '/author/tests', body, fac)).body;
  assert.ok(quiz.id);
  await call('POST', `/author/tests/${quiz.id}/questions`, { q: 'Pick one', options: ['right', 'wrong'], answer: 0 }, fac);
  const sees = async () => ((await call('GET', '/tests', null, stu)).body.tests || []).some((t) => t.id === quiz.id);
  const mine = async () => (await call('GET', '/author/tests', null, fac)).body.tests.find((t) => t.id === quiz.id);
  assert.equal((await mine()).visibility, 'enrolled', 'enrolled is the default');
  assert.equal(await sees(), false, 'not enrolled, so not listed');
  assert.equal((await call('POST', `/tests/${quiz.id}/attempts`, { camOk: true }, stu)).status, 404, 'and cannot be opened by its address either');
  assert.equal((await call('PUT', `/author/tests/${quiz.id}`, { ...body, visibility: 'all' }, fac)).status, 200);
  assert.equal(await sees(), true, 'visible to all students');
  const started = await call('POST', `/tests/${quiz.id}/attempts`, { camOk: true }, stu);
  assert.ok([200, 201].includes(started.status), `start gave ${started.status}`);
  assert.equal((await call('PUT', `/author/tests/${quiz.id}`, { ...body, title: `Visibility ${stamp} renamed` }, fac)).status, 200);
  assert.equal((await mine()).visibility, 'all', 'an edit that does not mention visibility leaves it alone');
  assert.equal((await call('PUT', `/author/tests/${quiz.id}`, { ...body, visibility: 'enrolled' }, fac)).status, 200);
  assert.equal(await sees(), false, 'back to enrolled students only');
});

test('who may manage a quiz: the faculty member who published it, the HOD of its department and the admin; nobody else', async () => {
  const owner = (await login('FAC1001')).token, other = (await login('FAC1002')).token, hod = (await login('HOD001')).token, otherHod = (await login('HOD002')).token;
  const admin = (await login('ADMIN01')).token, stu = (await login('VA22CSE1047')).token;
  const course = (await call('GET', '/author/courses', null, owner)).body.courses[0].id;
  const body = { courseId: course, title: `Who manages ${String(Date.now()).slice(-6)}`, durationSec: 600, minSubmitSec: 0, status: 'upcoming' };
  const quiz = (await call('POST', '/author/tests', body, owner)).body;
  assert.ok(quiz.id);
  const q = { q: 'Pick one', options: ['right', 'wrong'], answer: 0 };
  const listed = async (tok) => ((await call('GET', '/author/tests', null, tok)).body.tests || []).some((t) => t.id === quiz.id);
  // allowed: publisher, department HOD, admin: settings, questions, bank
  for (const [who, tok] of [['publisher', owner], ['HOD of the department', hod], ['admin', admin]]) {
    assert.equal((await call('PUT', `/author/tests/${quiz.id}`, { ...body, title: `${body.title} by ${who}` }, tok)).status, 200, `${who} edits the settings`);
    assert.equal((await call('POST', `/author/tests/${quiz.id}/questions`, q, tok)).status, 201, `${who} adds a question`);
    assert.equal((await call('GET', `/author/tests/${quiz.id}/bank`, null, tok)).status, 200, `${who} reads the bank`);
    assert.equal(await listed(tok), true, `${who} sees it in the list`);
  }
  // refused: another faculty member, an HOD of another department, a student
  for (const [who, tok] of [['another faculty member', other], ['an HOD of another department', otherHod], ['a student', stu]]) {
    assert.equal((await call('PUT', `/author/tests/${quiz.id}`, body, tok)).status, 403, `${who} cannot edit`);
    assert.equal((await call('POST', `/author/tests/${quiz.id}/questions`, q, tok)).status, 403, `${who} cannot add questions`);
    assert.equal((await call('GET', `/author/tests/${quiz.id}/bank`, null, tok)).status, 403, `${who} cannot read the bank`);
    assert.equal((await raw('PUT', `/tests/${quiz.id}/bank`, JSON.stringify({ rows: [['q', 'a', 'b', 'c', 'd', 'A']] }), 'application/json', tok)).status, 403, `${who} cannot replace the bank`);
  }
  assert.equal(await listed(other), false, 'another faculty member does not see it');
  assert.equal(await listed(otherHod), false, 'an HOD of another department does not see it');
  assert.equal((await call('POST', '/author/tests', body, hod)).status, 403, 'an HOD manages quizzes, faculty and the admin publish them');
});

test('bulk course outline: preview, add / update / replace rules, progress kept, NEW badge', async () => {
  const fac = (await login('FAC1001')).token, other = (await login('FAC1002')).token;
  const mine = (await call('GET', '/author/courses', null, fac)).body.courses[0];
  const url = (n) => `https://www.youtube.com/watch?v=abcdefghij${n}`;
  const stamp = String(Date.now()).slice(-5);
  const U = `Bulk unit ${stamp}`;
  const post = (rows, apply, tok = fac) => call('POST', `/author/courses/${mine.id}/import`, { rows, apply }, tok);
  const rows = [
    { action: '', unit: U, topic: 'Alpha', video: url(1), duration: '12:30', notes: 'first notes' },
    { action: 'add', unit: U, topic: 'Beta', video: url(2), duration: '600' },
    { action: 'add', unit: U, topic: 'alpha', video: url(3), duration: '60' },          // same topic again: skipped
    { action: 'update', unit: U, topic: 'Nope', video: url(4), duration: '60' },        // nothing to update: error
    { action: 'add', unit: U, topic: 'Gamma', video: 'http://evil.example/x', duration: '60' }, // not an allowed link: error
    { action: 'add', unit: U, topic: 'Delta', video: url(5), duration: 'abc' },          // bad duration: error
  ];
  assert.equal((await post(rows, false, other)).status, 403, 'another faculty member cannot import into this course');
  const before = (await call('GET', `/author/courses/${mine.id}`, null, fac)).body.units.length;
  const prev = await post(rows, false);
  assert.equal(prev.status, 200);
  assert.deepEqual(prev.body.summary, { create: 2, update: 0, skip: 1, error: 3 });
  assert.equal((await call('GET', `/author/courses/${mine.id}`, null, fac)).body.units.length, before, 'a preview writes nothing');
  const done = await post(rows, true);
  assert.deepEqual(done.body.summary, { create: 2, update: 0, skip: 1, error: 3 });
  const struct = async () => (await call('GET', `/author/courses/${mine.id}`, null, fac)).body.units.find((u) => u.title === U);
  let unit = await struct();
  assert.deepEqual(unit.topics.map((t) => t.title), ['Alpha', 'Beta']);
  const alpha = unit.topics[0];
  assert.equal(alpha.items.find((i) => i.kind === 'video').duration, 750);
  assert.equal(alpha.items.find((i) => i.kind === 'note').body, 'first notes');
  const videoId = alpha.items.find((i) => i.kind === 'video').id;
  // update by ID: blank cells keep what is there
  assert.equal((await post([{ action: 'update', id: alpha.id, unit: U, topic: 'Alpha renamed', duration: '900' }], true)).body.summary.update, 1);
  unit = await struct();
  const a2 = unit.topics[0];
  assert.equal(a2.title, 'Alpha renamed');
  assert.equal(a2.items.find((i) => i.kind === 'video').id, videoId, 'same item, so student progress is kept');
  assert.equal(a2.items.find((i) => i.kind === 'video').duration, 900);
  assert.equal(a2.items.find((i) => i.kind === 'video').src, url(1));
  assert.equal(a2.items.find((i) => i.kind === 'note').body, 'first notes');
  // replace: overwrites, blank notes remove the notes
  assert.equal((await post([{ action: 'replace', unit: U, topic: 'Alpha renamed', video: url(7), duration: '300' }], true)).body.summary.update, 1);
  const a3 = (await struct()).topics[0];
  assert.equal(a3.items.find((i) => i.kind === 'video').src, url(7));
  assert.equal(a3.items.find((i) => i.kind === 'note'), undefined);
  assert.equal((await post([{ action: 'replace', unit: U, topic: 'Beta' }], false)).body.summary.error, 1, 'replace needs a video');
  assert.equal((await post([{ action: 'add', unit: U, topic: 'Beta', video: url(9), duration: '60' }], true)).body.summary.skip, 1, 'add never overwrites');
  assert.equal((await struct()).topics.length, 2, 'nothing was deleted');
  assert.equal((await post(Array.from({ length: 501 }, () => ({ unit: U, topic: 'x', video: url(1), duration: '60' })), false)).status, 400);
});

test('badges: NEW, UPDATED and Resume flags; unread notices count', async () => {
  const { compose } = require('../src/services/courseService');
  const now = Date.now(), day = 86400000;
  const cat = { id: 'c', units: [{ id: 1, title: 'U', topics: [{ id: 't1', title: 'A', items: [
    { id: 'fresh', kind: 'video', createdAt: now - day },
    { id: 'old', kind: 'video', createdAt: now - 30 * day },
    { id: 'changed', kind: 'note', createdAt: now - 30 * day, updatedAt: now - day },
    { id: 'half', kind: 'video', createdAt: now - 30 * day },
  ] }] }] };
  const prog = { items: new Map([['changed', { done: true, at: now - 10 * day }], ['half', { done: false, watched: 40, resume: 40 }], ['old', { done: true, at: now - 20 * day }]]), topics: new Set() };
  const c = compose(cat, prog, {});
  const it = (id) => c.units[0].topics[0].items.find((i) => i.id === id);
  assert.equal(it('fresh').isNew, true);
  assert.equal(it('old').isNew, false);
  assert.equal(it('changed').isUpdated, true, 'finished, then changed');
  assert.equal(it('old').isUpdated, false);
  assert.equal(it('half').isResume, true);
  assert.equal(c.units[0].topics[0].isResume, true);
  assert.equal(c.newItems, 1);
  assert.equal(c.inProgress, true);
  // unread notices: starts at zero, counts what others publish afterwards, and clears once the board is opened
  const admin = (await login('ADMIN01')).token, stu = (await login('VA22CSE1047')).token;
  await call('POST', '/notices/seen', {}, stu); await call('POST', '/notices/seen', {}, admin); // start from a known point, whatever earlier tests published
  assert.equal((await call('GET', '/notices/unread', null, stu)).body.unread, 0);
  await new Promise((r) => setTimeout(r, 1100));
  assert.equal((await call('POST', '/notices', { title: `Unread test ${now}`, body: 'hello', category: 'circular', departmentIds: [] }, admin)).status, 201);
  assert.equal((await call('GET', '/notices/unread', null, stu)).body.unread, 1);
  assert.equal((await call('GET', '/notices/unread', null, admin)).body.unread, 0, 'your own notice is not unread for you');
  await call('POST', '/notices/seen', {}, stu);
  assert.equal((await call('GET', '/notices/unread', null, stu)).body.unread, 0);
});


test('badges: only the admin changes them, every value is checked, everyone receives the look, reset restores defaults', async () => {
  const admin = (await login('ADMIN01')).token, stu = (await login('VA22CSE1047')).token, fac = (await login('FAC1001')).token;
  assert.equal((await call('GET', '/admin/badges', null, fac)).status, 403);
  assert.equal((await call('PUT', '/admin/badges', { badges: {} }, stu)).status, 403);
  const got = await call('GET', '/admin/badges', null, admin);
  assert.equal(got.status, 200);
  const b = got.body.badges;
  assert.equal(b.new.style, 'clay');
  const next = { ...b, new: { ...b.new, style: 'sticker', color: '#123abc', color2: '#abcdef', icon: 'flame', weight: 'solid', holder: 'seal', anim: 'draw', rotate: -5, showIcon: true } };
  const saved = await call('PUT', '/admin/badges', { badges: next }, admin);
  assert.equal(saved.status, 200);
  assert.deepEqual(saved.body.badges.new, next.new);
  const seen = (await call('GET', '/ui/config', null, stu)).body.badges;
  assert.equal(seen.new.style, 'sticker', 'students receive the saved look');
  assert.equal(seen.live.style, 'clay', 'badges not changed keep their look');
  const badOnes = [
    { new: { ...next.new, style: 'evil"><script>' } },
    { new: { ...next.new, color: 'red; background:url(x)' } },
    { new: { ...next.new, icon: '<img src=x>' } },
    { new: { ...next.new, anim: 'spin-forever' } },
    { new: { ...next.new, rotate: 90 } },
    { new: { ...next.new, rotate: 2.5 } },
    { new: { ...next.new, icon: '🔥' } },
    { new: { ...next.new, weight: 'heavy' } },
    { new: { ...next.new, holder: 'star' } },
  ];
  for (const badges of badOnes) assert.equal((await call('PUT', '/admin/badges', { badges }, admin)).status, 400, JSON.stringify(badges.new));
  assert.equal((await call('DELETE', '/admin/badges', null, admin)).body.badges.new.style, 'clay');
  assert.equal((await call('GET', '/ui/config', null, stu)).body.badges.new.style, 'clay');
  const { merge } = require('../src/services/badgeService');
  assert.equal(merge({ new: { icon: '✦', style: 'sticker' } }).new.icon, 'sparkle', 'an emoji saved before the drawn icons falls back to the default icon');
  assert.equal(merge({ new: { icon: '✦', style: 'sticker' } }).new.style, 'sticker', 'the valid fields are kept');
});

test.after(() => require('../src/config/db').pool.end()); // the badge test loads the course service, which opens the database pool
