// Achievement badges: the catalogue, levels (Bronze I ... Legendary III), progress, XP for each level, the "new" flag until the unlock has been shown.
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
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

test('badges: a new student starts with every badge at zero; finishing quizzes earns levels, pays XP, and the unlock shows once', async () => {
  const admin = await login('ADMIN01'), fac = await login('FAC1001');
  const cse = (await call('GET', '/meta/departments', null, admin.token)).body.departments.find((d) => d.code === 'CSE');
  const u = (await call('POST', '/users', { regId: `BG${stamp}`, name: 'Badge Student', roles: ['student'], departmentIds: [cse.id], year: 1, password: 'Temp#12345' }, admin.token)).body.user;
  const stu = { ...u, token: (await login(u.regId, 'Temp#12345')).token };
  const list = async () => (await call('GET', '/achievements', null, stu.token)).body;
  const badge = (o, key) => o.badges.find((b) => b.key === key);

  // the catalogue: 18 badges, 10 with the 18-level ladder and 8 one-time
  let ach = await list();
  assert.equal(ach.badges.length, 18);
  assert.equal(ach.badges.filter((b) => b.kind === 'tiered').length, 10); assert.equal(ach.badges.filter((b) => b.kind === 'once').length, 8);
  const ace0 = badge(ach, 'quiz_ace');
  assert.equal(ace0.level, 0); assert.equal(ace0.earned, false); assert.equal(ace0.next, 1); assert.equal(ace0.pct, 0); assert.equal(ace0.tier, null); assert.equal(ace0.nextName, 'Bronze I');
  assert.ok(ach.badges.filter((b) => b.key !== 'streak_keeper' && b.key !== 'first_steps').every((b) => !b.isNew), 'nothing to celebrate yet');
  const xp0 = ach.xp.breakdown.badges;

  // two quizzes, every answer right (5 questions each, so each counts as a perfect score)
  const course = (await call('GET', '/author/courses', null, fac.token)).body.courses[0];
  const mkQuiz = async (tag) => {
    const r = await call('POST', '/author/tests', { courseId: course.id, title: `Badge ${stamp} ${tag}`, durationSec: 600, minSubmitSec: 0, visibility: 'all', status: 'live' }, fac.token);
    assert.equal(r.status, 201, JSON.stringify(r.body));
    for (let i = 0; i < 5; i++) await call('POST', `/author/tests/${r.body.id}/questions`, { q: `Q${i}?`, options: ['no', 'yes'], answer: 1 }, fac.token);
    return r.body.id;
  };
  const take = async (id) => {
    const s = await call('POST', `/tests/${id}/attempts`, { camOk: true }, stu.token);
    assert.equal(s.status, 201, JSON.stringify(s.body));
    const at = s.body.attempt;
    const r = await call('POST', `/attempts/${at.id}/submit`, { state: at.state.map((x) => ({ ...x, ans: 1 })) }, stu.token);
    assert.equal(r.status, 200); assert.equal(r.body.result.score, 5);
  };
  const waitFor = async (fn) => { for (let i = 0; i < 20; i++) { const o = await list(); if (fn(o)) return o; await sleep(400); } return list(); };

  await take(await mkQuiz('one'));
  ach = await waitFor((o) => badge(o, 'quiz_starter').level >= 1);
  assert.equal(badge(ach, 'quiz_starter').level, 1); assert.equal(badge(ach, 'quiz_starter').kind, 'once');
  for (const k of ['quiz_ace', 'perfect_score', 'clean_proctor']) {
    const b = badge(ach, k);
    assert.equal(b.level, 1, k); assert.equal(b.tierName, 'Bronze'); assert.equal(b.stepName, 'I'); assert.equal(b.isNew, true, `${k} is new until it has been shown`);
  }
  assert.equal(badge(ach, 'quiz_ace').value, 1);
  // XP: 50 for the one-time badge and 25 for each of the three Bronze I levels
  assert.equal(ach.xp.breakdown.badges - xp0, 50 + 25 * 3);

  // the unlock has been watched: no longer new, nothing changes otherwise
  assert.equal((await call('POST', '/achievements/badges/seen', {}, stu.token)).status, 200);
  ach = await list();
  assert.ok(ach.badges.every((b) => !b.isNew)); assert.equal(badge(ach, 'quiz_ace').level, 1);

  // a second perfect quiz: the next level (Bronze II); the one-time badge does not pay again
  const before = ach.xp.breakdown.badges;
  await take(await mkQuiz('two'));
  ach = await waitFor((o) => badge(o, 'quiz_ace').level >= 2);
  const ace = badge(ach, 'quiz_ace');
  assert.equal(ace.level, 2); assert.equal(ace.tierName, 'Bronze'); assert.equal(ace.stepName, 'II'); assert.equal(ace.isNew, true);
  assert.equal(ace.next, 3, 'Bronze III is at 3 quizzes'); assert.equal(ace.nextName, 'Bronze III'); assert.equal(ace.pct, 0, 'just reached level 2: the glass towards level 3 is empty');
  assert.equal(ach.xp.breakdown.badges - before, 25 * 3, 'one more Bronze level for each of the three ladders');
  assert.equal(badge(ach, 'quiz_starter').level, 1);
});

test('badges: staff have none; the page does not break for them', async () => {
  const fac = await login('FAC1001');
  const r = await call('GET', '/achievements', null, fac.token);
  assert.equal(r.status, 200); assert.deepEqual(r.body.badges, []);
});

test('badges on the leaderboard: a student shows up to 5 earned badges next to their name; everybody sees them; anonymous students show none; the list is everybody, a page at a time', async () => {
  const admin = await login('ADMIN01'), fac = await login('FAC1001');
  const cse = (await call('GET', '/meta/departments', null, admin.token)).body.departments.find((d) => d.code === 'CSE');
  const mkStudent = async (tag) => { const u = (await call('POST', '/users', { regId: `SC${tag}${stamp}`, name: `Show ${tag}`, roles: ['student'], departmentIds: [cse.id], year: 1, password: 'Temp#12345' }, admin.token)).body.user; return { ...u, token: (await login(u.regId, 'Temp#12345')).token }; };
  const a = await mkStudent('A'), b = await mkStudent('B');
  const course = (await call('GET', '/author/courses', null, fac.token)).body.courses[0];
  const mkQuiz = async (tag) => {
    const r = await call('POST', '/author/tests', { courseId: course.id, title: `Showcase ${stamp} ${tag}`, durationSec: 600, minSubmitSec: 0, visibility: 'all', status: 'live' }, fac.token);
    for (let i = 0; i < 5; i++) await call('POST', `/author/tests/${r.body.id}/questions`, { q: `Q${i}?`, options: ['no', 'yes'], answer: 1 }, fac.token);
    return r.body.id;
  };
  const take = async (s, id) => { const st = await call('POST', `/tests/${id}/attempts`, { camOk: true }, s.token); const at = st.body.attempt; await call('POST', `/attempts/${at.id}/submit`, { state: at.state.map((x) => ({ ...x, ans: 1 })) }, s.token); };
  const ach = async (s) => (await call('GET', '/achievements', null, s.token)).body;
  const board = async (s, q = '') => (await call('GET', `/achievements/leaderboard${q}`, null, s.token)).body;
  const waitFor = async (s, key) => { for (let i = 0; i < 25; i++) { const o = await ach(s); if (o.badges.find((x) => x.key === key).level >= 1) return o; await sleep(400); } return ach(s); };

  // A finishes a quiz and earns Quiz Starter, Quiz Ace, Perfect Score and Clean Proctor
  await take(a, await mkQuiz('one'));
  await waitFor(a, 'quiz_starter');
  const put = (s, keys) => call('PUT', '/achievements/showcase', { keys }, s.token);
  // only earned badges, at most 5, no repeats, only real badges, only students
  assert.equal((await put(a, ['streak_keeper'])).status, 403, 'not earned yet');
  assert.equal((await put(a, ['nonsense'])).status, 400);
  assert.equal((await put(a, ['quiz_ace', 'quiz_ace'])).status, 400);
  assert.equal((await put(a, 'quiz_ace')).status, 400);
  assert.equal((await put(a, ['quiz_starter', 'quiz_ace', 'perfect_score', 'clean_proctor', 'quiz_ace', 'x'])).status, 400, 'more than 5');
  assert.equal((await call('PUT', '/achievements/showcase', { keys: [] }, fac.token)).status, 403, 'staff have no badges');
  // a valid choice, in the order given
  assert.equal((await put(a, ['perfect_score', 'quiz_starter', 'quiz_ace'])).status, 200);
  let mine = await ach(a);
  assert.deepEqual(mine.badges.filter((x) => x.pos).sort((p, q) => p.pos - q.pos).map((x) => x.key), ['perfect_score', 'quiz_starter', 'quiz_ace']);

  // B (another student of the department) sees A's badges next to A's name, in order, and A's rank
  let lb = await board(b, '?limit=100');
  const rowA = lb.rows.find((r) => r.name === 'Show A');
  assert.ok(rowA, 'A is on the list');
  assert.deepEqual(rowA.badges.map((x) => x.key), ['perfect_score', 'quiz_starter', 'quiz_ace']);
  assert.equal(rowA.badges[0].kind, 'tiered'); assert.equal(rowA.badges[0].tierName, 'Bronze'); assert.equal(rowA.badges[1].tierName, null);
  assert.equal(rowA.me, false); assert.equal(lb.me.name, 'Show B'); assert.deepEqual(lb.me.badges, []);
  assert.ok(lb.total >= 3 && lb.rows.length <= lb.total);
  // changing the choice replaces it; an empty list shows none
  assert.equal((await put(a, ['quiz_ace'])).status, 200);
  assert.deepEqual((await board(b, '?limit=100')).rows.find((r) => r.name === 'Show A').badges.map((x) => x.key), ['quiz_ace']);
  assert.equal((await put(a, [])).status, 200);
  assert.deepEqual((await board(b, '?limit=100')).rows.find((r) => r.name === 'Show A').badges, []);
  assert.equal((await put(a, ['quiz_ace', 'perfect_score'])).status, 200);

  // anonymous mode: others see neither the name nor the badges; A still sees their own
  assert.equal((await call('PUT', '/profile/anonymous', { anonymous: true }, a.token)).status, 200);
  await sleep(100);
  const seen = await board(b, '?limit=100');
  assert.ok(!seen.rows.some((r) => r.name === 'Show A'), 'the name is not sent to others');
  const anonRows = seen.rows.filter((r) => r.hidden); assert.ok(anonRows.length >= 1 && anonRows.every((r) => r.badges.length === 0), 'hidden rows carry no badges');
  const own = await board(a, '?limit=100');
  assert.deepEqual(own.me.badges.map((x) => x.key), ['quiz_ace', 'perfect_score']); assert.equal(own.me.anon, true);
  assert.equal((await call('PUT', '/profile/anonymous', { anonymous: false }, a.token)).status, 200);

  // paging: pages do not overlap, ranks never go down, the size is capped, and my rank is returned wherever I am
  const p1 = await board(b, '?limit=2&offset=0'), p2 = await board(b, '?limit=2&offset=2');
  assert.equal(p1.rows.length, 2); assert.equal(p1.offset, 0); assert.equal(p2.offset, 2); assert.equal(p1.total, p2.total);
  const ranks = [...p1.rows, ...p2.rows].map((r) => r.rank);
  assert.deepEqual(ranks, [...ranks].sort((x, y) => x - y)); assert.equal(p1.rows[0].rank, 1);
  assert.ok(p1.rows.every((r) => !p2.rows.some((q) => q.name === r.name && q.xp === r.xp && q.rank === r.rank && r.name.startsWith('Show'))), 'no student on two pages');
  assert.ok((await board(b, '?limit=100000')).rows.length <= 100, 'a page is at most 100 rows');
  assert.ok(Number.isInteger(p2.me.rank) && p2.me.rank >= 1);
});
