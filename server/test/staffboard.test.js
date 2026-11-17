// The staff leaderboard: real names, ranked by a chosen measure, scoped by role (faculty: own subjects, HOD: own departments, others: everyone).
// Same prerequisites as api.test.js (API running in development mode, freshly seeded database).
const test = require('node:test');
const assert = require('node:assert/strict');

const BASE = process.env.API_URL || 'http://localhost:4000/api';
const call = async (method, p, body, tok) => {
  const res = await fetch(BASE + p, { method, headers: { 'content-type': 'application/json', ...(tok ? { authorization: `Bearer ${tok}` } : {}) }, body: body ? JSON.stringify(body) : undefined });
  const text = await res.text();
  let json = null; try { json = text ? JSON.parse(text) : null; } catch { /* not json */ }
  return { status: res.status, body: json };
};
const login = async (regId, pw = 'veda@123') => (await call('POST', '/auth/login', { regId, password: pw })).body;
const board = (tok, qs = '') => call('GET', `/achievements/staff-board${qs}`, null, tok);

test('staff board: students and signed-out visitors are refused', async () => {
  assert.equal((await board(null)).status, 401);
  const stu = await login('VA22CSE1047');
  assert.equal((await board(stu.token)).status, 403);
});

test('staff board: admin sees every department, ranks by each measure, and the Top 10 / needs-attention lists', async () => {
  const adm = await login('ADMIN01');
  const all = await board(adm.token);
  assert.equal(all.status, 200, JSON.stringify(all.body));
  const b = all.body;
  assert.ok(b.rows.length > 5 && b.total >= b.rows.length);
  assert.ok(b.deptOptions.length > 1 && b.departments.length > 1, 'every department is listed and compared');
  assert.deepEqual(b.measures.map((m) => m.key), ['xp', 'quiz', 'attendance', 'progress', 'videos', 'streak', 'badges']);
  for (let i = 1; i < b.rows.length; i++) { if (b.rows[i].rank !== null) assert.ok(b.rows[i - 1].value >= b.rows[i].value, 'best first'); }
  assert.ok(b.rows.every((r) => r.name && r.regId && !/Anonymous/.test(r.name)), 'real names');
  assert.equal(b.rows[0].rank, 1);
  const tied = b.rows.filter((r, i) => i && r.value === b.rows[i - 1].value);
  for (const r of tied) assert.equal(r.rank, b.rows.find((x) => x.value === r.value).rank, 'a tie shares its rank');

  for (const by of ['quiz', 'attendance', 'progress', 'videos', 'streak', 'badges']) {
    const r = await board(adm.token, `?by=${by}`);
    assert.equal(r.status, 200, by); assert.equal(r.body.by, by);
  }
  assert.equal((await board(adm.token, '?by=nonsense')).body.by, 'xp', 'an unknown measure falls back to XP');

  const top = (await board(adm.token, '?show=top')).body;
  assert.ok(top.rows.length <= 10 && top.total === top.rows.length);
  const low = (await board(adm.token, '?show=attention&by=xp')).body;
  assert.ok(low.rows.length <= 10);
  for (let i = 1; i < low.rows.length; i++) assert.ok(low.rows[i - 1].value <= low.rows[i].value, 'worst first');

  const d = b.deptOptions.find((x) => x.code === b.departments[0].code);
  const one = (await board(adm.token, `?dept=${d.id}`)).body;
  assert.ok(one.rows.length && one.rows.every((r) => r.dept === d.code), 'the department filter');
  assert.equal(one.departments.length, b.departments.length, 'the comparison still shows every department');
  const yr = (await board(adm.token, '?year=1')).body;
  assert.ok(yr.rows.every((r) => r.year === 1), 'the year filter');
  assert.equal((await board(adm.token, '?dept=99999')).status, 400);
  assert.equal((await board(adm.token, '?course=nope')).status, 400);

  const page = (await board(adm.token, '?limit=3&offset=2')).body;
  assert.equal(page.rows.length, Math.min(3, Math.max(0, page.total - 2)));
  const c = b.departments[0];
  for (const k of ['students', 'xp', 'participation', 'score']) assert.equal(typeof c[k], 'number', k);
  assert.ok(c.score >= 0 && c.score <= 100);
});

test('staff board: principal and management see everyone; an HOD only their own departments', async () => {
  const adm = await login('ADMIN01'), hod = await login('HOD001'), pr = await login('PRIN001'), mg = await login('MGT001');
  const total = (await board(adm.token)).body.total;
  assert.equal((await board(pr.token)).body.total, total);
  assert.equal((await board(mg.token)).body.total, total);

  const h = await board(hod.token);
  assert.equal(h.status, 200);
  const codes = h.body.deptOptions.map((d) => d.code).sort();
  assert.deepEqual(codes, ['CSE', 'IT']);
  assert.ok(h.body.total < total && h.body.rows.every((r) => codes.includes(r.dept)), 'only their departments');
  assert.ok(h.body.departments.every((d) => codes.includes(d.code)));
  const ece = (await board(adm.token)).body.deptOptions.find((d) => d.code === 'ECE');
  assert.equal((await board(hod.token, `?dept=${ece.id}`)).status, 400, 'a department outside their own is refused');
});

test('staff board: faculty see only students of their own subjects, with no department comparison', async () => {
  const fac = await login('FAC1001'), adm = await login('ADMIN01');
  const f = await board(fac.token);
  assert.equal(f.status, 200);
  assert.deepEqual(f.body.departments, [], 'no comparison for faculty');
  const mine = f.body.courses.map((c) => c.id);
  const everyone = (await board(adm.token)).body;
  assert.ok(f.body.total <= everyone.total);
  const foreign = everyone.courses.find((c) => !mine.includes(c.id));
  if (foreign) assert.equal((await board(fac.token, `?course=${foreign.id}`)).status, 400, "another teacher's subject is refused");
  if (mine.length) {
    const one = await board(fac.token, `?course=${mine[0]}&by=quiz`);
    assert.equal(one.status, 200); assert.equal(one.body.by, 'quiz');
  }
});
