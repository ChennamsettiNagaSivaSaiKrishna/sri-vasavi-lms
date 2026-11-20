// The clay tiles on the staff quiz card and the side panel they open: taking now / submitted (ranked: score, then less time taken, then the earlier submission) / not started.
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
const stamp = String(Date.now()).slice(-6);

async function start(student, testId) {
  const s = await call('POST', `/tests/${testId}/attempts`, { camOk: false }, student.token);
  assert.equal(s.status, 201, JSON.stringify(s.body));
  return s.body.attempt;
}
async function take(student, testId, right) {
  const at = await start(student, testId);
  const r = await call('POST', `/attempts/${at.id}/submit`, { state: at.state.map((x, i) => ({ ...x, ans: i < right ? 1 : 0 })) }, student.token);
  assert.equal(r.status, 200, JSON.stringify(r.body));
}

test('quiz people: counts, the three lists, ranking with ties, search, and who may see them', async () => {
  const admin = await login('ADMIN01'), fac = await login('FAC1001');
  const cse = (await call('GET', '/meta/departments', null, admin.token)).body.departments.find((d) => d.code === 'CSE');
  const mk = async (tag) => {
    const u = (await call('POST', '/users', { regId: `QP${tag}${stamp}`, name: `Quizpeople ${tag}${stamp}`, roles: ['student'], departmentIds: [cse.id], year: 2, password: 'Temp#12345' }, admin.token)).body.user;
    return { ...u, token: (await login(u.regId, 'Temp#12345')).token };
  };
  const [a, b, c, d, e] = [await mk('A'), await mk('B'), await mk('C'), await mk('D'), await mk('E')];
  const course = (await call('GET', '/author/courses', null, fac.token)).body.courses[0];
  const q = await call('POST', '/author/tests', { courseId: course.id, title: `People ${stamp}`, durationSec: 600, minSubmitSec: 0, status: 'live', visibility: 'selected', studentIds: [a.id, b.id, c.id, d.id, e.id] }, fac.token);
  assert.equal(q.status, 201, JSON.stringify(q.body));
  const id = q.body.id;
  for (let i = 0; i < 4; i++) assert.equal((await call('POST', `/author/tests/${id}/questions`, { q: `Q${i}?`, options: ['no', 'yes'], answer: 1 }, fac.token)).status, 201);

  // a and b score 3 (a first), c scores 1, d is writing now, e has not started
  await take(a, id, 3); await take(b, id, 3); await take(c, id, 1);
  const open = await start(d, id);
  assert.equal((await call('POST', `/attempts/${open.id}/ping`, {}, d.token)).status, 200);

  const counts = await call('GET', '/author/tests/counts', null, fac.token);
  assert.equal(counts.status, 200, JSON.stringify(counts.body));
  assert.deepEqual(counts.body.counts[id], { now: 1, done: 3, not: 1 });

  const done = (await call('GET', `/author/tests/${id}/people?group=done`, null, fac.token)).body;
  assert.deepEqual(done.counts, { now: 1, done: 3, not: 1 });
  assert.equal(done.total, 3);
  // the same score: less time taken first, then the earlier submission; every place has one student
  const tied = done.rows.slice(0, 2);
  assert.deepEqual(tied.map((r) => r.id).sort(), [a.id, b.id].sort());
  assert.ok(tied[0].secs < tied[1].secs || (tied[0].secs === tied[1].secs && tied[0].submittedAt <= tied[1].submittedAt), JSON.stringify(tied));
  assert.deepEqual(done.rows.map((r) => [r.place, r.score]), [[1, 3], [2, 3], [3, 1]]);
  assert.equal(done.rows[2].id, c.id);
  assert.ok(done.rows.every((r) => r.name && r.regId && r.total === 4 && r.reason === 'manual' && r.submittedAt));

  // a search finds one student and keeps the real place
  const one = (await call('GET', `/author/tests/${id}/people?group=done&q=${encodeURIComponent(c.regId)}`, null, fac.token)).body;
  assert.deepEqual(one.rows.map((r) => [r.id, r.place]), [[c.id, 3]]);

  const now = (await call('GET', `/author/tests/${id}/people?group=now`, null, fac.token)).body;
  assert.deepEqual(now.rows.map((r) => r.id), [d.id]);
  assert.ok(now.rows[0].endsAt > now.rows[0].startedAt);

  const not = (await call('GET', `/author/tests/${id}/people?group=not`, null, fac.token)).body;
  assert.deepEqual(not.rows.map((r) => r.id), [e.id]);
  assert.equal(not.rows[0].leftAt, null);

  // paging
  const p2 = (await call('GET', `/author/tests/${id}/people?group=done&limit=2&offset=2`, null, fac.token)).body;
  assert.deepEqual(p2.rows.map((r) => r.id), [c.id]);

  // students cannot see it; the admin can
  assert.equal((await call('GET', `/author/tests/${id}/people?group=done`, null, a.token)).status, 403);
  assert.equal((await call('GET', '/author/tests/counts', null, a.token)).status, 403);
  assert.equal((await call('GET', `/author/tests/${id}/people?group=done`, null, admin.token)).status, 200);
  assert.equal((await call('GET', '/author/tests/nosuch/people', null, fac.token)).status, 404);
});
