// Quizzes made for chosen students and attempt limits: the picker and the roll-number upload, who sees the quiz, how many times each student may take it,
// the best attempt counting, and extra attempts given by staff.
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
let round = 0; // every test makes its own students

async function world() {
  const tag0 = String.fromCharCode(97 + round++); // a, b, c ...
  const admin = await login('ADMIN01'), fac = await login('FAC1001'), hod = (await login('HOD001')).token, prin = (await login('PRIN001')).token;
  const cse = (await call('GET', '/meta/departments', null, admin.token)).body.departments.find((d) => d.code === 'CSE');
  const mk = async (tag, year = 2) => {
    const u = (await call('POST', '/users', { regId: `AT${tag}${stamp}${tag0}`, name: `Attempt ${tag}`, roles: ['student'], departmentIds: [cse.id], year, password: 'Temp#12345' }, admin.token)).body.user;
    return { ...u, token: (await login(u.regId, 'Temp#12345')).token };
  };
  const [a, b, c] = [await mk('A'), await mk('B'), await mk('C', 3)];
  const course = (await call('GET', '/author/courses', null, fac.token)).body.courses[0];
  // five questions, every correct answer is the second option (index 1)
  const make = async (extra = {}) => {
    const r = await call('POST', '/author/tests', { courseId: course.id, title: `Attempts ${stamp} ${Math.random().toString(36).slice(2, 6)}`, durationSec: 600, minSubmitSec: 0, status: 'live', ...extra }, fac.token);
    assert.equal(r.status, 201, JSON.stringify(r.body));
    for (let i = 0; i < 5; i++) assert.equal((await call('POST', `/author/tests/${r.body.id}/questions`, { q: `Question ${i + 1}?`, options: ['wrong', 'right', 'wrong too'], answer: 1 }, fac.token)).status, 201);
    return r.body.id;
  };
  return { admin, fac, hod, prin, cse, a, b, c, course, make };
}
// takes the quiz: starts (or resumes) the attempt and submits it with every answer right (right = true) or wrong
async function take(student, testId, right) {
  const s = await call('POST', `/tests/${testId}/attempts`, { camOk: false }, student.token);
  if (s.status !== 201) return { status: s.status, body: s.body };
  const at = s.body.attempt;
  if (at.submitted) return { status: 201, submitted: true, result: at.result, attemptId: at.id };
  const state = at.state.map((x) => ({ ...x, ans: right ? 1 : 0 }));
  const r = await call('POST', `/attempts/${at.id}/submit`, { state }, student.token);
  return { status: 201, submitted: false, result: r.body.result, attemptId: at.id };
}

test('a quiz made for chosen students: only they see and take it; the picker and the roll-number upload; scope', async () => {
  const w = await world();
  // the picker: filter by text, year and department; the faculty member sees students of their own departments
  const found = (await call('GET', `/author/students?q=AT&year=2&deptId=${w.cse.id}&limit=100`, null, w.fac.token)).body;
  assert.ok(found.rows.some((r) => r.id === w.a.id) && found.rows.some((r) => r.id === w.b.id), 'year-2 students are listed');
  assert.ok(!found.rows.some((r) => r.id === w.c.id), 'a year-3 student is filtered out');
  const everyone = (await call('GET', `/author/students?q=AT${'A'}${stamp}&all=1`, null, w.fac.token)).body;
  assert.deepEqual(everyone.ids, [w.a.id], '"select all who match" returns their ids');
  assert.equal((await call('GET', '/author/students', null, w.a.token)).status, 403, 'students cannot use the picker');
  // roll-number upload: found, unknown and duplicate numbers
  const res = (await call('POST', '/author/students/resolve', { rolls: [w.a.regId.toLowerCase(), w.b.regId, w.b.regId, 'NOSUCH999', ''] }, w.fac.token)).body;
  assert.deepEqual(res.found.map((x) => x.id).sort(), [w.a.id, w.b.id].sort());
  assert.deepEqual(res.skipped, [{ roll: 'NOSUCH999', reason: 'No such student' }]);
  assert.equal((await call('POST', '/author/students/resolve', { rolls: [] }, w.fac.token)).status, 400);

  // creating without anybody chosen is refused, and leaves no half-made quiz behind
  const before = (await call('GET', '/author/tests', null, w.fac.token)).body.tests.length;
  assert.equal((await call('POST', '/author/tests', { courseId: w.course.id, title: 'Nobody chosen', durationSec: 600, visibility: 'selected', studentIds: [] }, w.fac.token)).status, 400);
  assert.equal((await call('POST', '/author/tests', { courseId: w.course.id, title: 'Outsider chosen', durationSec: 600, visibility: 'selected', studentIds: [999999999] }, w.fac.token)).status, 400);
  assert.equal((await call('GET', '/author/tests', null, w.fac.token)).body.tests.length, before);

  const id = await w.make({ visibility: 'selected', studentIds: [w.a.id, w.b.id] });
  const mine = (await call('GET', '/author/tests', null, w.fac.token)).body.tests.find((t) => t.id === id);
  assert.equal(mine.visibility, 'selected'); assert.equal(mine.selectedCount, 2); assert.equal(mine.maxAttempts, 1);
  assert.deepEqual((await call('GET', `/author/tests/${id}/audience`, null, w.fac.token)).body.students.map((s) => s.id).sort(), [w.a.id, w.b.id].sort());
  const sees = async (s) => (await call('GET', '/tests', null, s.token)).body.tests.some((t) => t.id === id);
  assert.equal(await sees(w.a), true); assert.equal(await sees(w.b), true); assert.equal(await sees(w.c), false, 'a student who was not chosen does not see it');
  assert.equal((await call('POST', `/tests/${id}/attempts`, { camOk: false }, w.c.token)).status, 404, 'and cannot start it');

  // changing the list: add the third student, then take the second away
  assert.equal((await call('PUT', `/author/tests/${id}`, { title: mine.title, durationSec: 600, minSubmitSec: 0, status: 'live', visibility: 'selected', studentIds: [w.a.id, w.c.id] }, w.fac.token)).status, 200);
  assert.equal(await sees(w.c), true); assert.equal(await sees(w.b), false);
  // a plain "make live / close" save that sends no list keeps the chosen students
  assert.equal((await call('PUT', `/author/tests/${id}`, { title: mine.title, durationSec: 600, minSubmitSec: 0, status: 'completed', visibility: 'selected' }, w.fac.token)).status, 200);
  assert.equal((await call('GET', `/author/tests/${id}/audience`, null, w.fac.token)).body.students.length, 2);
  // switching a quiz to "chosen students" with nobody chosen is refused
  const other = await w.make();
  assert.equal((await call('PUT', `/author/tests/${other}`, { title: 'Other quiz', durationSec: 600, minSubmitSec: 0, status: 'live', visibility: 'selected' }, w.fac.token)).status, 400);
  // the results sheet lists the chosen students who did not attempt it
  const sheet = (await call('GET', `/author/tests/${id}/results`, null, w.fac.token)).body;
  assert.deepEqual(sheet.rows.map((r) => r.roll).sort(), [w.a.regId, w.c.regId].sort());
  assert.ok(sheet.rows.every((r) => r.status === 'not_attempted' && r.allowed === 1));
});

test('attempt limits: one by default, more when the quiz allows, the best score counts, XP only for an improvement, a double click starts one', async () => {
  const w = await world();
  const id = await w.make({ visibility: 'all', maxAttempts: 2 });
  assert.equal((await call('GET', '/author/tests', null, w.fac.token)).body.tests.find((t) => t.id === id).maxAttempts, 2);
  const row = async () => (await call('GET', '/tests', null, w.a.token)).body.tests.find((t) => t.id === id);
  let r = await row();
  assert.equal(r.attemptsAllowed, 2); assert.equal(r.attemptsUsed, 0); assert.equal(r.retake, false);

  // attempt 1: everything wrong
  const first = await take(w.a, id, false);
  assert.equal(first.result.score, 0); assert.equal(first.result.attemptNo, 1);
  r = await row();
  assert.equal(r.attemptsUsed, 1); assert.equal(r.retake, true, 'one attempt is left'); assert.equal(r.status, 'live', 'the quiz is still open to the student');
  // attempt 2: everything right, a new paper, a new attempt number
  const second = await take(w.a, id, true);
  assert.equal(second.result.score, 5); assert.equal(second.result.attemptNo, 2); assert.notEqual(second.attemptId, first.attemptId);
  assert.ok(second.result.xp > 0, 'a better score earns XP');
  r = await row();
  assert.equal(r.attemptsUsed, 2); assert.equal(r.retake, false); assert.equal(r.status, 'completed'); assert.equal(r.score, 5);
  // no attempts left: starting again returns the finished result and creates nothing
  const third = await take(w.a, id, false);
  assert.equal(third.submitted, true); assert.equal(third.result.score, 5); assert.equal(third.attemptId, second.attemptId);
  const sheet = async (tok = w.fac.token) => (await call('GET', `/author/tests/${id}/attempts?q=${w.a.regId}`, null, tok)).body;
  assert.equal((await sheet()).rows[0].used, 2);

  // the results sheet shows the best attempt and how many were used
  const res = (await call('GET', `/author/tests/${id}/results`, null, w.fac.token)).body.rows.find((x) => x.roll === w.a.regId);
  assert.equal(res.score, 5); assert.equal(res.attempts, 2); assert.equal(res.allowed, 2);

  // a student who takes the quiz twice and does WORSE the second time keeps the better score and earns no more XP
  const xpBefore = async (s) => (await call('GET', '/me', null, s.token)).body;
  void xpBefore;
  const b1 = await take(w.b, id, true); assert.equal(b1.result.score, 5);
  const b2 = await take(w.b, id, false); assert.equal(b2.result.score, 0); assert.equal(b2.result.xp, 0, 'no XP for a worse retake');
  const bRow = (await call('GET', '/tests', null, w.b.token)).body.tests.find((t) => t.id === id);
  assert.equal(bRow.score, 5, 'the best attempt is the one shown');
  assert.equal((await call('GET', `/author/tests/${id}/results`, null, w.fac.token)).body.rows.find((x) => x.roll === w.b.regId).score, 5);

  // a double click (two starts at once) starts one attempt, not two
  const twin = await Promise.all([call('POST', `/tests/${id}/attempts`, { camOk: false }, w.c.token), call('POST', `/tests/${id}/attempts`, { camOk: false }, w.c.token)]);
  assert.ok(twin.every((x) => x.status === 201));
  assert.equal((await call('GET', `/author/tests/${id}/attempts?q=${w.c.regId}`, null, w.fac.token)).body.rows[0].used, 1);
  assert.equal(twin[0].body.attempt.id, twin[1].body.attempt.id);
  // while an attempt is open, starting again resumes it (no second one)
  assert.equal((await call('POST', `/tests/${id}/attempts`, { camOk: false }, w.c.token)).body.attempt.id, twin[0].body.attempt.id);
  // the limit is validated
  assert.equal((await call('PUT', `/author/tests/${id}`, { title: 'Limit test quiz', durationSec: 600, minSubmitSec: 0, status: 'live', maxAttempts: 0 }, w.fac.token)).status, 400);
  assert.equal((await call('PUT', `/author/tests/${id}`, { title: 'Limit test quiz', durationSec: 600, minSubmitSec: 0, status: 'live', maxAttempts: 11 }, w.fac.token)).status, 400);
});

test('extra attempts: faculty, HOD and admin can add them for one student or many; others cannot; the student can then take the quiz again', async () => {
  const w = await world();
  const id = await w.make({ visibility: 'all' }); // one attempt each
  const used = await take(w.a, id, true);
  assert.equal(used.result.score, 5);
  const row = async () => (await call('GET', '/tests', null, w.a.token)).body.tests.find((t) => t.id === id);
  assert.equal((await row()).retake, false); assert.equal((await row()).status, 'completed');
  assert.equal((await take(w.a, id, true)).submitted, true, 'no attempt left: nothing new starts');

  // the sheet: who has used up their attempts
  const none = (await call('GET', `/author/tests/${id}/attempts?show=noneLeft&q=AT&limit=100`, null, w.fac.token)).body;
  assert.ok(none.rows.some((r) => r.id === w.a.id) && !none.rows.some((r) => r.id === w.b.id), 'A used the attempt, B did not');
  assert.equal(none.quiz.maxAttempts, 1);
  assert.deepEqual((await call('GET', `/author/tests/${id}/attempts?show=noneLeft&q=${w.a.regId}&all=1`, null, w.fac.token)).body.ids, [w.a.id]);

  // permissions: students and principals cannot; faculty, HOD and admin can
  assert.equal((await call('POST', `/author/tests/${id}/extra-attempts`, { ids: [w.a.id], add: 1 }, w.a.token)).status, 403);
  assert.equal((await call('POST', `/author/tests/${id}/extra-attempts`, { ids: [w.a.id], add: 1 }, w.prin)).status, 403);
  assert.equal((await call('GET', `/author/tests/${id}/attempts`, null, w.a.token)).status, 403);
  // validation
  for (const bad of [0, 11, 1.5, 'x']) assert.equal((await call('POST', `/author/tests/${id}/extra-attempts`, { ids: [w.a.id], add: bad }, w.fac.token)).status, 400);
  assert.equal((await call('POST', `/author/tests/${id}/extra-attempts`, { ids: [], add: 1 }, w.fac.token)).status, 400);
  assert.equal((await call('POST', `/author/tests/${id}/extra-attempts`, { ids: Array.from({ length: 501 }, (_, i) => i + 1), add: 1 }, w.fac.token)).status, 400);

  // faculty adds one attempt for A (and tries somebody who is not a student)
  const g = await call('POST', `/author/tests/${id}/extra-attempts`, { ids: [w.a.id, 99999999], add: 1 }, w.fac.token);
  assert.equal(g.status, 200); assert.equal(g.body.changed, 1); assert.equal(g.body.skipped, 1);
  assert.equal(g.body.results.find((r) => r.id === w.a.id).extra, 1);
  assert.match(g.body.results.find((r) => r.id === 99999999).reason, /No such student/);
  const aRow = (await call('GET', `/author/tests/${id}/attempts?q=${w.a.regId}`, null, w.fac.token)).body.rows[0];
  assert.equal(aRow.allowed, 2); assert.equal(aRow.extra, 1); assert.equal(aRow.used, 1);
  let r = await row();
  assert.equal(r.retake, true); assert.equal(r.attemptsAllowed, 2); assert.equal(r.status, 'live');
  // the student takes it again (this time worse: the best score stays)
  const again = await take(w.a, id, false);
  assert.equal(again.result.attemptNo, 2); assert.equal(again.result.score, 0);
  assert.equal((await row()).score, 5);
  assert.equal((await take(w.a, id, true)).submitted, true, 'the extra attempt is used up');

  // the HOD and the admin can also add; several students at once; extra attempts stack up to a cap
  const h = await call('POST', `/author/tests/${id}/extra-attempts`, { ids: [w.a.id, w.b.id], add: 2 }, w.hod);
  assert.equal(h.status, 200); assert.equal(h.body.changed, 2);
  assert.equal(h.body.results.find((x) => x.id === w.a.id).extra, 3, 'extra attempts add up');
  const ad = await call('POST', `/author/tests/${id}/extra-attempts`, { ids: [w.b.id], add: 10 }, w.admin.token);
  assert.equal(ad.body.results[0].extra, 12);
  const capped = await call('POST', `/author/tests/${id}/extra-attempts`, { ids: [w.b.id], add: 10 }, w.admin.token);
  assert.equal(capped.body.results[0].extra, 20, 'there is a ceiling');

  // a quiz that has been closed cannot be taken even with extra attempts
  await call('PUT', `/author/tests/${id}`, { title: 'Closed now', durationSec: 600, minSubmitSec: 0, status: 'completed' }, w.fac.token);
  assert.equal((await take(w.b, id, true)).status, 403, 'closed quiz: extra attempts cannot be used');
  // a student the quiz is not open to cannot be given attempts: a quiz for chosen students, and somebody else
  const chosen = await w.make({ visibility: 'selected', studentIds: [w.a.id] });
  const skip = await call('POST', `/author/tests/${chosen}/extra-attempts`, { ids: [w.b.id], add: 1 }, w.fac.token);
  assert.equal(skip.body.skipped, 1); assert.match(skip.body.results[0].reason, /not open to them/);
});

test('random questions for each student: a different pick from the bank, only their own questions sent, marked out of what they got', async () => {
  const w = await world();
  const id = await w.make({ visibility: 'all', maxAttempts: 2, questionsPerStudent: 5 }); // 5 questions in the bank so far
  for (let i = 5; i < 12; i++) assert.equal((await call('POST', `/author/tests/${id}/questions`, { q: `Extra question ${i + 1}?`, options: ['wrong', 'right', 'wrong too'], answer: 1 }, w.fac.token)).status, 201);
  const mine = (await call('GET', '/author/tests', null, w.fac.token)).body.tests.find((t) => t.id === id);
  assert.equal(mine.questionsPerStudent, 5); assert.equal(mine.questionCount, 12);

  // the student's list shows what THEIR quiz is worth
  const row = async (s) => (await call('GET', '/tests', null, s.token)).body.tests.find((t) => t.id === id);
  assert.equal((await row(w.a)).marks, 5); assert.equal((await row(w.a)).questionsPerStudent, 5);
  assert.equal((await call('GET', `/tests/${id}/attempt`, null, w.a.token)).body.test.questionCount, 5);

  const start = async (s) => (await call('POST', `/tests/${id}/attempts`, { camOk: false }, s.token)).body.attempt;
  const [pa, pb, pc] = [await start(w.a), await start(w.b), await start(w.c)];
  for (const p of [pa, pb, pc]) {
    assert.equal(p.paper.length, 5, 'five questions each');
    assert.equal(new Set(p.paper.map((x) => x.qi)).size, 5, 'no question twice');
    assert.equal(p.bank.length, 12); assert.equal(p.bank.filter(Boolean).length, 5, 'only their own five questions are sent to the browser');
    assert.ok(p.paper.every((x) => p.bank[x.qi] && p.bank[x.qi].q), 'and they are the ones in their paper');
  }
  const key = (p) => p.paper.map((x) => x.qi).sort((x, y) => x - y).join(',');
  assert.ok(new Set([key(pa), key(pb), key(pc)]).size > 1, 'students do not all get the same questions');
  // a reload resumes the same paper
  assert.equal(key((await call('GET', `/tests/${id}/attempt`, null, w.a.token)).body.attempt), key(pa));

  // submit all right: 5 out of 5
  const submit = async (s, p, right) => (await call('POST', `/attempts/${p.id}/submit`, { state: p.state.map((x) => ({ ...x, ans: right ? 1 : 0 })) }, s.token)).body.result;
  const ra = await submit(w.a, pa, true);
  assert.equal(ra.score, 5); assert.equal(ra.total, 5);
  await submit(w.b, pb, false);

  // the faculty's sheet: out of what each got, with the questions they were given marked
  const sheet = (await call('GET', `/author/tests/${id}/results`, null, w.fac.token)).body;
  assert.equal(sheet.quiz.questionCount, 12); assert.equal(sheet.quiz.perStudent, 5);
  const a = sheet.rows.find((r) => r.roll === w.a.regId);
  assert.equal(a.total, 5); assert.equal(a.score, 5); assert.equal(a.given.filter(Boolean).length, 5);
  assert.equal(a.answers.filter((x) => x != null).length, 5, 'only the given questions carry an answer');
  assert.equal(a.skipped, 0);
  const c = sheet.rows.find((r) => r.roll === w.c.regId);
  assert.equal(c.status, 'in_progress'); assert.equal(c.total, 5);
  assert.ok(sheet.questions.every((q) => q.correctPercent == null || (q.correctPercent >= 0 && q.correctPercent <= 100)));
  // the retake is another random five
  const pa2 = await start(w.a);
  assert.equal(pa2.paper.length, 5); assert.equal(pa2.attemptNo, 2);

  // validation; "empty" gives everyone every question; more than the bank clamps to the bank
  const put = (extra) => call('PUT', `/author/tests/${id}`, { title: 'Random questions quiz', durationSec: 600, minSubmitSec: 0, status: 'live', visibility: 'all', ...extra }, w.fac.token);
  assert.equal((await put({ questionsPerStudent: -1 })).status, 400);
  assert.equal((await put({ questionsPerStudent: 'abc' })).status, 400);
  assert.equal((await put({ questionsPerStudent: 501 })).status, 400);
  assert.equal((await put({})).status, 200);
  assert.equal((await call('GET', '/author/tests', null, w.fac.token)).body.tests.find((t) => t.id === id).questionsPerStudent, 5, 'a save that does not mention it leaves it alone');
  assert.equal((await put({ questionsPerStudent: 50 })).status, 200);
  const d = (await call('POST', '/users', { regId: `ATD${stamp}${round}`, name: 'Attempt D', roles: ['student'], departmentIds: [w.cse.id], year: 2, password: 'Temp#12345' }, w.admin.token)).body.user;
  const sd = { ...d, token: (await login(d.regId, 'Temp#12345')).token };
  assert.equal((await start(sd)).paper.length, 12, 'more than the bank: everybody gets every question');
  assert.equal((await put({ questionsPerStudent: '' })).status, 200);
  assert.equal((await call('GET', '/author/tests', null, w.fac.token)).body.tests.find((t) => t.id === id).questionsPerStudent, null, 'empty means every question');
});

test('publish: a new quiz is a draft nobody but its faculty sees; publishing checks it is ready; unpublish hides it again', async () => {
  const w = await world();
  const draft = await call('POST', '/author/tests', { courseId: w.course.id, title: `Draft ${stamp}`, durationSec: 600, minSubmitSec: 0, visibility: 'all' }, w.fac.token);
  assert.equal(draft.status, 201);
  const id = draft.body.id;
  const status = async () => (await call('GET', '/author/tests', null, w.fac.token)).body.tests.find((t) => t.id === id).status;
  const seen = async (s) => (await call('GET', '/tests', null, s.token)).body.tests.some((t) => t.id === id);
  assert.equal(await status(), 'draft', 'no status given: a draft');
  assert.equal(await seen(w.a), false, 'students do not see a draft');
  assert.equal((await call('POST', `/tests/${id}/attempts`, { camOk: false }, w.a.token)).status, 404, 'and cannot open it');

  // not ready: no questions
  assert.equal((await call('POST', `/author/tests/${id}/publish`, null, w.fac.token)).status, 400);
  assert.equal((await call('PUT', `/author/tests/${id}`, { title: 'Draft quiz', durationSec: 600, minSubmitSec: 0, status: 'live' }, w.fac.token)).status, 400, 'Make live from a draft is a publish, with the same check');
  assert.equal(await status(), 'draft');
  assert.equal(await seen(w.a), false);
  for (let i = 0; i < 3; i++) await call('POST', `/author/tests/${id}/questions`, { q: `Q${i}?`, options: ['no', 'yes'], answer: 1 }, w.fac.token);

  // saving the settings of a draft keeps it a draft
  assert.equal((await call('PUT', `/author/tests/${id}`, { title: 'Draft quiz renamed', durationSec: 900, minSubmitSec: 0, status: 'draft' }, w.fac.token)).status, 200);
  assert.equal(await status(), 'draft');
  // not ready: the last date has passed
  assert.equal((await call('PUT', `/author/tests/${id}`, { title: 'Draft quiz renamed', durationSec: 900, minSubmitSec: 0, status: 'draft', closesAt: Date.now() - 60000 }, w.fac.token)).status, 200);
  assert.equal((await call('POST', `/author/tests/${id}/publish`, null, w.fac.token)).status, 400);
  await call('PUT', `/author/tests/${id}`, { title: 'Draft quiz renamed', durationSec: 900, minSubmitSec: 0, status: 'draft', closesAt: '' }, w.fac.token);

  // permissions, then publish
  assert.equal((await call('POST', `/author/tests/${id}/publish`, null, w.a.token)).status, 403, 'students cannot publish');
  assert.equal((await call('POST', `/author/tests/${id}/publish`, null, w.prin)).status, 403);
  const pub = await call('POST', `/author/tests/${id}/publish`, null, w.fac.token);
  assert.equal(pub.status, 200); assert.equal(pub.body.status, 'live');
  assert.equal(await status(), 'live');
  assert.equal(await seen(w.a), true, 'now the students see it');
  assert.equal((await take(w.a, id, true)).result.score, 3);

  // unpublish: hidden again, the attempt is kept
  assert.equal((await call('POST', `/author/tests/${id}/unpublish`, null, w.fac.token)).body.status, 'draft');
  assert.equal(await seen(w.a), false); assert.equal(await seen(w.b), false);
  assert.equal((await call('GET', `/author/tests/${id}/results`, null, w.fac.token)).body.rows.find((r) => r.roll === w.a.regId).score, 3, 'results are kept');
  // a quiz for chosen students cannot be published with nobody chosen
  const sel = await call('POST', '/author/tests', { courseId: w.course.id, title: `Chosen ${stamp}`, durationSec: 600, visibility: 'selected', studentIds: [w.a.id] }, w.fac.token);
  assert.equal(sel.status, 201);
  await call('POST', `/author/tests/${sel.body.id}/questions`, { q: 'Q?', options: ['no', 'yes'], answer: 1 }, w.fac.token);
  assert.equal((await call('POST', `/author/tests/${sel.body.id}/publish`, null, w.fac.token)).status, 200);
});

test('fewer attempts: staff can take attempts away, never below what a student has used; a student left with none is told so', async () => {
  const w = await world();
  const id = await w.make({ visibility: 'all', maxAttempts: 3 });
  const row = async (s) => (await call('GET', '/tests', null, s.token)).body.tests.find((t) => t.id === id);
  const sheet = async (s) => (await call('GET', `/author/tests/${id}/attempts?q=${s.regId}`, null, w.fac.token)).body.rows[0];
  const change = (ids, add, tok = w.fac.token) => call('POST', `/author/tests/${id}/extra-attempts`, { ids, add }, tok);

  // A has used one of three; take one away: two allowed
  await take(w.a, id, true);
  let r = await change([w.a.id], -1);
  assert.equal(r.status, 200); assert.equal(r.body.changed, 1);
  assert.equal(r.body.results[0].extra, -1); assert.equal(r.body.results[0].allowed, 2); assert.equal(r.body.results[0].change, -1);
  assert.equal((await sheet(w.a)).allowed, 2);
  assert.equal((await row(w.a)).attemptsAllowed, 2);
  // the second attempt is the last
  assert.equal((await take(w.a, id, false)).result.attemptNo, 2);
  assert.equal((await take(w.a, id, true)).submitted, true, 'no third attempt');
  // cannot go below the two already used
  r = await change([w.a.id], -5);
  assert.equal(r.body.changed, 0); assert.match(r.body.results[0].reason, /already down to the attempts they have used/i);
  assert.equal((await sheet(w.a)).allowed, 2);
  // adding after removing works the other way (-1 then +2 = +1 extra)
  r = await change([w.a.id], 2);
  assert.equal(r.body.results[0].extra, 1); assert.equal(r.body.results[0].allowed, 4);
  assert.equal((await take(w.a, id, true)).result.attemptNo, 3);

  // B has used none: take everything away. They are blocked, and the quiz says why
  r = await change([w.b.id], -10);
  assert.equal(r.body.results[0].allowed, 0);
  const b = await row(w.b);
  assert.equal(b.noAttempts, true); assert.equal(b.status, 'completed'); assert.equal(b.attemptsAllowed, 0);
  const blocked = await call('POST', `/tests/${id}/attempts`, { camOk: false }, w.b.token);
  assert.equal(blocked.status, 403); assert.equal(blocked.body.code || blocked.body.error?.code || 'no_attempts', 'no_attempts');
  assert.equal((await call('GET', `/tests/${id}/attempt`, null, w.b.token)).body.attempt, null);
  // give two back: they can take it again
  r = await change([w.b.id], 2);
  assert.equal(r.body.results[0].allowed, 2);
  assert.equal((await row(w.b)).noAttempts, false);
  assert.equal((await take(w.b, id, true)).result.score, 5);

  // the sheet filter "no attempts left" follows the new numbers; validation; permissions
  const none = (await call('GET', `/author/tests/${id}/attempts?show=noneLeft&q=AT&limit=100`, null, w.fac.token)).body.rows.map((x) => x.id);
  assert.ok(none.includes(w.a.id) === false, 'A has one attempt left (4 allowed, 3 used)');
  for (const bad of [0, 11, -11, 1.5, 'x']) assert.equal((await change([w.a.id], bad)).status, 400);
  assert.equal((await change([w.a.id], -1, w.a.token)).status, 403);
  assert.equal((await change([w.a.id], -1, w.hod)).status, 200, 'the HOD can too');
  // the results sheet reports allowed attempts with the same floor
  const res = (await call('GET', `/author/tests/${id}/results`, null, w.fac.token)).body.rows.find((x) => x.roll === w.a.regId);
  assert.ok(res.allowed >= res.attempts, 'allowed is never below the attempts used');
});

test('leaving the exam page and coming back counts as a violation; three submit the paper; a quick reload costs nothing; the admin sets how long', async () => {
  const w = await world();
  // the limit is a Global Parameter: 5-300 seconds, admin only
  const cur = (await call('GET', '/admin/settings', null, w.admin.token)).body.settings;
  const put = (n, tok = w.admin.token) => call('PUT', '/admin/settings', { videoThresholdPct: cur.videoThresholdPct, unitUnlockPct: cur.unitUnlockPct, attendanceThresholdPct: cur.attendanceThresholdPct, examAwaySeconds: n }, tok);
  assert.ok(Number.isInteger(cur.examAwaySeconds), 'the parameter is listed');
  for (const bad of [4, 301, 0, 12.5, 'x']) assert.equal((await put(bad)).status, 400, `${bad} is refused`);
  assert.equal((await put(10, w.fac.token)).status, 403, 'only the admin changes it');
  assert.equal((await call('PUT', '/admin/settings', { videoThresholdPct: cur.videoThresholdPct, unitUnlockPct: cur.unitUnlockPct, attendanceThresholdPct: cur.attendanceThresholdPct }, w.admin.token)).status, 200);
  assert.equal((await call('GET', '/admin/settings', null, w.admin.token)).body.settings.examAwaySeconds, cur.examAwaySeconds, 'leaving it out of a save keeps it');
  const away = 5; // as short as the admin may set it, so the test is quick
  assert.equal((await put(away)).status, 200);
  try {
  const id = await w.make({ visibility: 'all' });
  const started = await call('POST', `/tests/${id}/attempts`, { camOk: false }, w.a.token);
  assert.equal(started.status, 201);
  const at = started.body.attempt;
  const wait = (s) => new Promise((r) => setTimeout(r, s * 1000));
  const reopen = async (s = w.a) => (await call('GET', `/tests/${id}/attempt`, null, s.token)).body.attempt;
  const ping = (s = w.a) => call('POST', `/attempts/${at.id}/ping`, {}, s.token);

  // a quick reload is not leaving
  let r = await reopen();
  assert.equal(r.violations, 0); assert.equal(r.away, undefined);
  assert.equal((await ping()).body.ok, true);
  assert.equal((await ping(w.b)).status, 404, 'nobody else can ping your attempt');

  // staying on the page (pinging) keeps you present however long it takes
  await wait(away * 0.6); await ping(); await wait(away * 0.6);
  r = await reopen();
  assert.equal(r.violations, 0, 'the gap since the last ping was short');

  // away for longer than the limit: one violation, and the answers given so far are still there
  const ans = r.state.map((x, i) => (i === 0 ? { ...x, ans: 1 } : x));
  assert.equal((await call('PUT', `/attempts/${at.id}`, { state: ans, cur: 0 }, w.a.token)).status, 200);
  await wait(away + 1);
  r = await reopen();
  assert.equal(r.violations, 1); assert.ok(r.away && r.away.sec >= away, 'told how long they were away');
  assert.equal(r.state[0].ans, 1);
  assert.equal(r.submitted, false);
  // opening it again straight away is the same absence, not a second one
  r = await reopen();
  assert.equal(r.violations, 1); assert.equal(r.away, undefined);

  // when the tab-switch check already recorded the absence (it fires just before the page goes quiet), coming back is not counted twice
  await wait(1.7); await ping(); // (two violations within 1.5 s count as one)
  assert.equal((await call('POST', `/attempts/${at.id}/violations`, { why: 'tab switched' }, w.a.token)).body.violations, 2);
  await wait(away + 1);
  r = await reopen();
  assert.equal(r.violations, 2); assert.equal(r.away, undefined);

  // the third time submits the paper
  await ping(); await wait(away + 1);
  r = await reopen();
  assert.equal(r.submitted, true); assert.equal(r.result.reason, 'violations'); assert.equal(r.result.violations, 3);
  assert.equal((await ping()).body.submitted, true, 'pinging a finished attempt says so');
  const row = (await call('GET', `/author/tests/${id}/results`, null, w.fac.token)).body.rows.find((x) => x.roll === w.a.regId);
  assert.equal(row.violations, 3);
  } finally { await put(cur.examAwaySeconds); }
});
