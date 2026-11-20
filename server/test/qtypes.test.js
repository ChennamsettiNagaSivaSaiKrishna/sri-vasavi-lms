// Question types: multiple choice, true / false and typed answers. The admin switches types on, each quiz uses some of them, questions are checked
// against both, students answer them, and marking, the student report and the Results sheet agree.
// Same prerequisites as api.test.js (API running in development mode, freshly seeded database).
const test = require('node:test');
const assert = require('node:assert/strict');
const { right, norm } = require('../src/utils/answerMatch');

const BASE = process.env.API_URL || 'http://localhost:4000/api';
const call = async (method, p, body, tok) => {
  const res = await fetch(BASE + p, { method, headers: { 'content-type': 'application/json', ...(tok ? { authorization: `Bearer ${tok}` } : {}) }, body: body ? JSON.stringify(body) : undefined });
  const text = await res.text();
  let json = null; try { json = text ? JSON.parse(text) : null; } catch { /* not json */ }
  return { status: res.status, body: json };
};
const login = async (regId, pw = 'veda@123') => (await call('POST', '/auth/login', { regId, password: pw })).body;
const stamp = String(Date.now()).slice(-6);

test('typed answers: capital letters, spaces, a final full stop and numbers by value', () => {
  const b = { kind: 'typed', accepted: ['O(log n)', '0.5'], matchCase: false };
  assert.ok(right(b, 'o(LOG n)'));
  assert.ok(right(b, '  O(log   n).  '));
  assert.ok(right(b, '.50'));
  assert.ok(right(b, '0.500'));
  assert.ok(!right(b, 'O(n)'));
  assert.ok(!right(b, ''));
  assert.ok(!right(b, null));
  assert.ok(!right({ ...b, matchCase: true }, 'o(log n)'));
  assert.ok(right({ ...b, matchCase: true }, 'O(log n)'));
  assert.equal(norm(' A  b. '), 'a b');
  assert.ok(right({ kind: 'tf', answer: 1 }, 1) && !right({ kind: 'tf', answer: 1 }, 0));
});

test('question types: admin switches, the quiz choice, checks, taking it, marking, report and results', async () => {
  const admin = await login('ADMIN01'), fac = await login('FAC1001');
  const cur = (await call('GET', '/admin/settings', null, admin.token)).body.settings;
  try {
    // the admin cannot switch every type off; turning true / false and typed answers on
    assert.equal((await call('PUT', '/admin/settings', { ...cur, qtypeMcq: false, qtypeTf: false, qtypeTyped: false }, admin.token)).status, 400);
    assert.equal((await call('PUT', '/admin/settings', { ...cur, qtypeMcq: true, qtypeTf: true, qtypeTyped: true }, admin.token)).status, 200);
    const list = (await call('GET', '/author/tests', null, fac.token)).body;
    assert.deepEqual(list.questionTypes, ['mcq', 'tf', 'typed']);

    const cse = (await call('GET', '/meta/departments', null, admin.token)).body.departments.find((d) => d.code === 'CSE');
    const u = (await call('POST', '/users', { regId: `QT${stamp}`, name: `Qtypes ${stamp}`, roles: ['student'], departmentIds: [cse.id], year: 2, password: 'Temp#12345' }, admin.token)).body.user;
    const stu = (await login(u.regId, 'Temp#12345')).token;
    const course = (await call('GET', '/author/courses', null, fac.token)).body.courses[0];

    // a new quiz without a choice uses multiple choice only
    const plain = await call('POST', '/author/tests', { courseId: course.id, title: `Plain ${stamp}`, durationSec: 600, minSubmitSec: 0 }, fac.token);
    assert.equal(plain.status, 201);
    assert.deepEqual((await call('GET', '/author/tests', null, fac.token)).body.tests.find((t) => t.id === plain.body.id).questionTypes, ['mcq']);
    const made = (await call('GET', '/author/tests', null, fac.token)).body.tests.find((t) => t.id === plain.body.id).createdAt;
    assert.ok(Math.abs(made - Date.now()) < 5 * 60e3, `a new quiz knows when it was made (${made})`); // Sort: Recently created
    assert.equal((await call('POST', `/author/tests/${plain.body.id}/questions`, { kind: 'tf', q: 'Sky is blue?', answer: 0 }, fac.token)).status, 400, 'not a type of this quiz');

    const q = await call('POST', '/author/tests', { courseId: course.id, title: `Types ${stamp}`, durationSec: 600, minSubmitSec: 0, status: 'draft', visibility: 'selected', studentIds: [u.id], questionTypes: ['tf', 'typed'], shuffleQuestions: false }, fac.token);
    assert.equal(q.status, 201, JSON.stringify(q.body));
    const id = q.body.id;
    assert.equal((await call('POST', `/author/tests/${id}/questions`, { kind: 'mcq', q: 'Pick', options: ['a', 'b'], answer: 0 }, fac.token)).status, 400, 'mcq is not chosen for this quiz');
    assert.equal((await call('POST', `/author/tests/${id}/questions`, { kind: 'typed', q: 'No answers', accepted: [' ', ''] }, fac.token)).status, 400);
    assert.equal((await call('POST', `/author/tests/${id}/questions`, { kind: 'tf', q: 'A queue is FIFO.', answer: 'true' }, fac.token)).status, 201);
    assert.equal((await call('POST', `/author/tests/${id}/questions`, { kind: 'typed', q: 'Binary search time?', accepted: ['O(log n)', 'log n', 'log n'], explanation: 'Halves each step' }, fac.token)).status, 201);
    assert.equal((await call('POST', `/author/tests/${id}/questions`, { kind: 'typed', q: 'Half as a decimal?', accepted: ['0.5'] }, fac.token)).status, 201);
    const bank = (await call('GET', `/author/tests/${id}/bank`, null, fac.token)).body.questions;
    assert.deepEqual(bank.map((b) => b.kind), ['tf', 'typed', 'typed']);
    assert.deepEqual(bank[0].options, ['True', 'False']);
    assert.deepEqual(bank[1].accepted, ['O(log n)', 'log n'], 'duplicates are dropped');

    // a type in use cannot be taken off the quiz
    const r = await call('PUT', `/author/tests/${id}`, { ...(await call('GET', '/author/tests', null, fac.token)).body.tests.find((t) => t.id === id), minutes: undefined, questionTypes: ['tf'] }, fac.token);
    assert.equal(r.status, 400, JSON.stringify(r.body));
    assert.match(r.body.error.message || r.body.message || JSON.stringify(r.body), /Typed answer/);

    assert.equal((await call('POST', `/author/tests/${id}/publish`, {}, fac.token)).status, 200);
    // the student's paper: kinds, no accepted answers, True first
    const s = await call('POST', `/tests/${id}/attempts`, { camOk: false }, stu);
    assert.equal(s.status, 201, JSON.stringify(s.body));
    const at = s.body.attempt;
    const shown = at.paper.map((p) => at.bank[p.qi]);
    assert.deepEqual(shown.map((b) => b.kind), ['tf', 'typed', 'typed']);
    assert.deepEqual(at.paper[0].opts, [0, 1]);
    assert.ok(!JSON.stringify(at.bank).includes('log n') && !JSON.stringify(at.bank).includes('accepted'), 'accepted answers never reach the browser');
    // a number where text is expected, and text that is too long, are refused
    const bad1 = at.state.map((x, i) => ({ ...x, ans: i === 1 ? 3 : null }));
    assert.equal((await call('PUT', `/attempts/${at.id}`, { state: bad1, cur: 0 }, stu)).status, 400);
    const bad2 = at.state.map((x, i) => ({ ...x, ans: i === 1 ? 'x'.repeat(301) : null }));
    assert.equal((await call('PUT', `/attempts/${at.id}`, { state: bad2, cur: 0 }, stu)).status, 400);
    // True (right), "o(LOG N)." (right), "0.25" (wrong)
    const state = at.state.map((x, i) => ({ ...x, ans: [0, 'o(LOG N).', '0.25'][i] }));
    assert.equal((await call('PUT', `/attempts/${at.id}`, { state, cur: 1 }, stu)).status, 200);
    const done = await call('POST', `/attempts/${at.id}/submit`, { state }, stu);
    assert.equal(done.status, 200, JSON.stringify(done.body));
    assert.equal(done.body.result.score, 2);

    // results: the typed text, which were right, and the accepted answers in the question list
    const res = (await call('GET', `/author/tests/${id}/results`, null, fac.token)).body;
    const row = res.rows.find((x) => x.roll === u.regId);
    assert.deepEqual(row.answers, [0, 'o(LOG N).', '0.25']);
    assert.deepEqual(row.right, [true, true, false]);
    assert.deepEqual(res.questions.map((x) => x.kind), ['tf', 'typed', 'typed']);
    assert.deepEqual(res.questions[1].accepted, ['O(log n)', 'log n']);
    assert.equal(res.questions[1].correctPercent, 100);

    // after a submission the accepted answers are locked, the wording is not
    assert.equal((await call('PUT', `/author/tests/${id}/questions/${bank[1].id}`, { kind: 'typed', q: 'Binary search time?', accepted: ['O(log n)'] }, fac.token)).status, 409);
    assert.equal((await call('PUT', `/author/tests/${id}/questions/${bank[1].id}`, { kind: 'typed', q: 'Time of binary search?', accepted: ['O(log n)', 'log n'] }, fac.token)).status, 200);

    // uploading a file: rows of this quiz's types are saved, a row of another type is refused with its row number
    const draft = await call('POST', '/author/tests', { courseId: course.id, title: `Upload ${stamp}`, durationSec: 600, minSubmitSec: 0, questionTypes: ['mcq', 'typed'] }, fac.token);
    const ok = await call('PUT', `/tests/${draft.body.id}/bank`, { rows: [{ kind: 'mcq', q: 'LIFO?', options: ['Queue', 'Stack'], answer: 1 }, { kind: 'typed', q: '2+2?', accepted: ['4', 'four'] }, ['Old row?', 'x', 'y', '', '', 'B', '']] }, fac.token);
    assert.equal(ok.status, 200, JSON.stringify(ok.body));
    assert.equal(ok.body.questions, 3);
    const bad3 = await call('PUT', `/tests/${draft.body.id}/bank`, { rows: [{ kind: 'mcq', q: 'LIFO?', options: ['Queue', 'Stack'], answer: 1 }, { kind: 'tf', q: 'Yes?', answer: 0 }] }, fac.token);
    assert.equal(bad3.status, 400);
    assert.match(JSON.stringify(bad3.body), /Row 2/);

    // the admin switches typed answers off: no new typed question, but the quiz keeps its own
    assert.equal((await call('PUT', '/admin/settings', { ...cur, qtypeMcq: true, qtypeTf: true, qtypeTyped: false }, admin.token)).status, 200);
    assert.equal((await call('POST', `/author/tests/${draft.body.id}/questions`, { kind: 'typed', q: 'New?', accepted: ['x'] }, fac.token)).status, 400);
    assert.equal((await call('POST', `/author/tests/${draft.body.id}/questions`, { kind: 'mcq', q: 'New?', options: ['x', 'y'], answer: 0 }, fac.token)).status, 201);
    assert.equal((await call('GET', `/author/tests/${draft.body.id}/bank`, null, fac.token)).body.questions.filter((b) => b.kind === 'typed').length, 1);
  } finally {
    await call('PUT', '/admin/settings', { ...cur }, admin.token); // the switches as they were
  }
});
