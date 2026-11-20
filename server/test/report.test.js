// Quiz explanations, the "students can download their report" switch, the student's detailed report and the faculty's results sheet.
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

test('explanations: stored with a question, kept by the bulk upload (6 or 7 columns), shown to faculty, capped at 1000 characters', async () => {
  const fac = (await login('FAC1001')).token;
  const course = (await call('GET', '/author/courses', null, fac)).body.courses[0].id;
  const quiz = (await call('POST', '/author/tests', { courseId: course, title: `Explain ${Date.now()}`, durationSec: 600, minSubmitSec: 0, status: 'live' }, fac)).body;
  assert.ok(quiz.id);
  assert.equal((await call('POST', `/author/tests/${quiz.id}/questions`, { q: 'Pick B', options: ['x', 'y', 'z'], answer: 1, explanation: '  B is right because y.  ' }, fac)).status, 201);
  assert.equal((await call('POST', `/author/tests/${quiz.id}/questions`, { q: 'Pick A', options: ['x', 'y'], answer: 0 }, fac)).status, 201);
  assert.equal((await call('POST', `/author/tests/${quiz.id}/questions`, { q: 'Long', options: ['x', 'y'], answer: 0, explanation: 'e'.repeat(1001) }, fac)).status, 400);
  let bank = (await call('GET', `/author/tests/${quiz.id}/bank`, null, fac)).body.questions;
  assert.deepEqual(bank.map((q) => q.explanation), ['B is right because y.', '']);
  // bulk upload: 7 columns (with explanation) and 6 columns (without) in one file
  const rows = [['Q1', 'a', 'b', 'c', 'd', 'C', 'Because c.'], ['Q2', 'a', 'b', 'c', 'd', 'A'], ['Q3', 'a', 'b', '', '', 'B', '']];
  assert.equal((await call('PUT', `/tests/${quiz.id}/bank`, { rows }, fac)).status, 200);
  bank = (await call('GET', `/author/tests/${quiz.id}/bank`, null, fac)).body.questions;
  assert.deepEqual(bank.map((q) => [q.q, q.answer, q.explanation]), [['Q1', 2, 'Because c.'], ['Q2', 0, ''], ['Q3', 1, '']]);
  assert.equal((await call('PUT', `/tests/${quiz.id}/bank`, { rows: [['Q1', 'a', 'b', 'c', 'd', 'C', 'e'.repeat(1001)]] }, fac)).status, 400);
});

test('report switch, the student report and the faculty results sheet', async () => {
  const fac = (await login('FAC1001')).token, other = (await login('FAC1002')).token, admin = (await login('ADMIN01')).token;
  const stu = (await login('VA22CSE1047')).token;
  // a course of FAC1001 that the demo student is enrolled in
  const mine = (await call('GET', '/author/courses', null, fac)).body.courses.map((c) => c.id);
  const enrolled = (await call('GET', '/courses', null, stu)).body.courses.map((c) => c.id);
  const course = mine.find((id) => enrolled.includes(id));
  assert.ok(course, 'the demo student is enrolled in a course of FAC1001');
  const stamp = Date.now();
  const base = { courseId: course, title: `Report ${stamp}`, durationSec: 900, minSubmitSec: 0, status: 'live', shuffleOptions: true };
  const quiz = (await call('POST', '/author/tests', base, fac)).body;
  const rows = [['Which is a stack operation?', 'push', 'enqueue', 'insert', 'append', 'A', 'push adds to the top of a stack.'], ['What is 2 + 2?', '3', '4', '5', '6', 'B', ''],
    ['Largest planet?', 'Earth', 'Mars', 'Jupiter', 'Venus', 'C', 'Jupiter is the largest planet.'], ['Opposite of hot?', 'cold', 'warm', 'wet', 'dry', 'A', '']];
  assert.equal((await call('PUT', `/tests/${quiz.id}/bank`, { rows }, fac)).status, 200);
  const keyIdx = [0, 1, 2, 0];

  // not submitted yet, and the switch is off by default
  const mineList = async () => (await call('GET', '/author/tests', null, fac)).body.tests.find((t) => t.id === quiz.id);
  assert.equal((await mineList()).allowReport, false, 'the report is off by default');
  assert.equal((await call('GET', `/tests/${quiz.id}/report`, null, stu)).status, 403, 'nothing to report before submitting');

  // the student answers 1 and 3 right, 2 and 4 wrong, then submits
  const started = (await call('POST', `/tests/${quiz.id}/attempts`, { camOk: true }, stu)).body.attempt;
  const wrongOf = (k) => (k + 1) % 4;
  const state = started.paper.map((p, i) => ({ ans: p.qi % 2 === 0 ? keyIdx[p.qi] : wrongOf(keyIdx[p.qi]), flag: false, seen: true }));
  const done = (await call('POST', `/attempts/${started.id}/submit`, { state }, stu)).body;
  assert.equal(done.result.score, 2);

  // switch off: still no report, and the student's list shows no button
  assert.equal((await call('GET', `/tests/${quiz.id}/report`, null, stu)).status, 403);
  const listed = async () => (await call('GET', '/tests', null, stu)).body.tests.find((t) => t.id === quiz.id);
  assert.equal((await listed()).allowReport, false);
  // switch on (an edit that leaves it out must not change it)
  const full = { ...base, windowLabel: 'x' };
  assert.equal((await call('PUT', `/author/tests/${quiz.id}`, { ...full, allowReport: true }, fac)).status, 200);
  assert.equal((await call('PUT', `/author/tests/${quiz.id}`, { ...full, title: `Report ${stamp} renamed` }, fac)).status, 200);
  assert.equal((await mineList()).allowReport, true, 'an edit that does not mention the switch leaves it alone');
  assert.equal((await listed()).allowReport, true, 'the student now gets the button');

  const rep = (await call('GET', `/tests/${quiz.id}/report`, null, stu)).body;
  assert.equal(rep.summary.score, 2); assert.equal(rep.summary.total, 4); assert.equal(rep.summary.percent, 50);
  assert.equal(rep.questions.length, 4);
  for (const q of rep.questions) {
    const text = q.options[q.correctIndex];
    const expect = { 'Which is a stack operation?': 'push', 'What is 2 + 2?': '4', 'Largest planet?': 'Jupiter', 'Opposite of hot?': 'cold' }[q.q];
    assert.equal(text, expect, 'the correct answer is found in the order this student saw the options');
    assert.equal(q.correct, q.yourIndex === q.correctIndex);
  }
  assert.equal(rep.questions.filter((q) => q.correct).length, 2);
  assert.equal(rep.questions.find((q) => q.q === 'Largest planet?').explanation, 'Jupiter is the largest planet.');
  assert.equal(rep.questions.find((q) => q.q === 'What is 2 + 2?').explanation, '');
  assert.ok(rep.student.roll && rep.student.name);
  // the exam itself never carried an explanation or the key (they only appear in the report)
  assert.ok(!JSON.stringify(started.bank || []).includes('explanation'), 'explanations are not sent during the exam');

  // the faculty sheet: who got what, plus enrolled students who did not attempt
  const res = await call('GET', `/author/tests/${quiz.id}/results`, null, fac);
  assert.equal(res.status, 200);
  const r = res.body;
  assert.equal(r.quiz.questionCount, 4);
  assert.deepEqual(r.questions.map((q) => q.key), keyIdx);
  const mineRow = r.rows.find((x) => x.status === 'submitted');
  assert.equal(mineRow.score, 2); assert.equal(mineRow.answered, 4); assert.equal(mineRow.skipped, 0);
  assert.equal(mineRow.answers.filter((a, i) => a === keyIdx[i]).length, 2, 'answers are by question, as the original option index');
  assert.equal(mineRow.ended, 'manual'); assert.ok(mineRow.seconds >= 0);
  assert.ok(r.summary.notAttempted >= 1, 'enrolled students who did not take it are listed');
  const na = r.rows.find((x) => x.status === 'not_attempted');
  assert.deepEqual(na.answers, [null, null, null, null]); assert.equal(na.score, null);
  assert.equal(r.summary.submitted, 1); assert.equal(r.summary.average, 2);
  assert.equal(r.questions.reduce((n, q) => n + q.correctPercent, 0), 200, 'percent correct per question adds up (2 of the 4 questions at 100%)');
  assert.equal((await call('GET', `/author/tests/${quiz.id}/results`, null, other)).status, 403, 'another faculty member cannot read it');
  assert.equal((await call('GET', `/author/tests/${quiz.id}/results`, null, stu)).status, 403, 'a student cannot read it');
  assert.equal((await call('GET', `/author/tests/${quiz.id}/results`, null, admin)).status, 200, 'the admin can');

  // switched off again: the report closes
  assert.equal((await call('PUT', `/author/tests/${quiz.id}`, { ...full, allowReport: false }, fac)).status, 200);
  assert.equal((await call('GET', `/tests/${quiz.id}/report`, null, stu)).status, 403);
});

test('audience of an "All students" quiz: one department and/or one year, enforced for lists, attempts and the results sheet', async () => {
  const fac = (await login('FAC1001')).token, admin = (await login('ADMIN01')).token;
  const depts = (await call('GET', '/meta/departments', null, admin)).body.departments;
  const cse = depts.find((d) => d.code === 'CSE'), other = depts.find((d) => d.code !== 'CSE');
  const stamp = String(Date.now()).slice(-6);
  const mk = async (tag, dept, year) => {
    const made = await call('POST', '/users', { regId: `AUD${tag}${stamp}`, name: `Aud ${tag}`, roles: ['student'], departmentIds: [dept.id], year }, admin);
    assert.equal(made.status, 201);
    const li = await login(made.body.user.regId, made.body.temporaryPassword);
    return li.user.mustChangePassword ? (await call('POST', '/auth/change-password', { currentPassword: made.body.temporaryPassword, newPassword: 'Audience-pass-71x' }, li.token)).body.token : li.token;
  };
  const cse1 = await mk('A', cse, 1), cse2 = await mk('B', cse, 2), other1 = await mk('C', other, 1);
  const course = (await call('GET', '/author/courses', null, fac)).body.courses[0].id;
  const base = { courseId: course, title: `Audience ${stamp}`, durationSec: 600, minSubmitSec: 0, status: 'live' };
  const quiz = (await call('POST', '/author/tests', { ...base, visibility: 'all', targetDepartmentId: cse.id, targetYear: 1 }, fac)).body;
  assert.ok(quiz.id);
  await call('POST', `/author/tests/${quiz.id}/questions`, { q: 'Pick A', options: ['right', 'wrong'], answer: 0 }, fac);
  const sees = async (tok) => ((await call('GET', '/tests', null, tok)).body.tests || []).some((t) => t.id === quiz.id);
  const mine = async () => (await call('GET', '/author/tests', null, fac)).body.tests.find((t) => t.id === quiz.id);
  const put = (extra) => call('PUT', `/author/tests/${quiz.id}`, { ...base, ...extra }, fac);
  assert.deepEqual([await sees(cse1), await sees(cse2), await sees(other1)], [true, false, false], 'CSE year 1 only');
  assert.equal((await call('POST', `/tests/${quiz.id}/attempts`, { camOk: true }, cse2)).status, 404, 'a CSE year 2 student cannot open it by its address either');
  assert.equal((await call('POST', `/tests/${quiz.id}/attempts`, { camOk: true }, other1)).status, 404);
  const m = await mine();
  assert.equal(m.targetDepartmentId, cse.id); assert.equal(m.targetYear, 1);
  // the faculty sheet lists the students it was open to, not the others
  const res = (await call('GET', `/author/tests/${quiz.id}/results`, null, fac)).body;
  const names = res.rows.map((r) => r.name);
  assert.ok(names.includes('Aud A') && !names.includes('Aud B') && !names.includes('Aud C'), 'not attempted rows follow the audience');
  assert.ok(res.rows.filter((r) => r.name === 'Aud A').every((r) => r.status === 'not_attempted'));
  // the whole department, any year
  assert.equal((await put({ visibility: 'all', targetDepartmentId: cse.id, targetYear: '' })).status, 200);
  assert.deepEqual([await sees(cse1), await sees(cse2), await sees(other1)], [true, true, false]);
  // one year of every department
  assert.equal((await put({ visibility: 'all', targetDepartmentId: '', targetYear: 1 })).status, 200);
  assert.deepEqual([await sees(cse1), await sees(cse2), await sees(other1)], [true, false, true]);
  // everyone
  assert.equal((await put({ visibility: 'all', targetDepartmentId: '', targetYear: '' })).status, 200);
  assert.deepEqual([await sees(cse1), await sees(cse2), await sees(other1)], [true, true, true]);
  // an edit that does not mention the audience leaves it alone
  assert.equal((await put({ visibility: 'all', targetDepartmentId: cse.id, targetYear: 2 })).status, 200);
  const { visibility: _v, ...noVis } = base;
  assert.equal((await call('PUT', `/author/tests/${quiz.id}`, { ...noVis, title: `Audience ${stamp} renamed` }, fac)).status, 200);
  const kept = await mine();
  assert.equal(kept.visibility, 'all'); assert.equal(kept.targetDepartmentId, cse.id); assert.equal(kept.targetYear, 2);
  assert.deepEqual([await sees(cse1), await sees(cse2), await sees(other1)], [false, true, false]);
  // back to enrolled students only: the department and year are cleared
  assert.equal((await put({ visibility: 'enrolled' })).status, 200);
  const back = await mine();
  assert.equal(back.targetDepartmentId, null); assert.equal(back.targetYear, null);
  assert.deepEqual([await sees(cse1), await sees(cse2), await sees(other1)], [false, false, false], 'not enrolled, so none of them');
  // only real departments and years 1-4
  assert.equal((await put({ visibility: 'all', targetDepartmentId: 987654 })).status, 400);
  assert.equal((await put({ visibility: 'all', targetDepartmentId: 'abc' })).status, 400);
  assert.equal((await put({ visibility: 'all', targetYear: 7 })).status, 400);
  assert.equal((await put({ visibility: 'all', targetYear: 0.5 })).status, 400);
});

test('questions: edit in place, change the order, and the lock once students have submitted', async () => {
  const fac = (await login('FAC1001')).token, other = (await login('FAC1002')).token, stu = (await login('VA22CSE1047')).token;
  const mine = (await call('GET', '/author/courses', null, fac)).body.courses.map((c) => c.id);
  const enrolled = (await call('GET', '/courses', null, stu)).body.courses.map((c) => c.id);
  const course = mine.find((id) => enrolled.includes(id));
  const quiz = (await call('POST', '/author/tests', { courseId: course, title: `Order ${Date.now()}`, durationSec: 600, minSubmitSec: 0, status: 'live' }, fac)).body;
  for (const [q, answer] of [['First', 0], ['Second', 1], ['Third', 0]]) await call('POST', `/author/tests/${quiz.id}/questions`, { q, options: ['a', 'b', 'c'], answer }, fac);
  const bank = async () => (await call('GET', `/author/tests/${quiz.id}/bank`, null, fac)).body;
  let b = await bank();
  assert.equal(b.submitted, 0);
  const [q1, q2, q3] = b.questions.map((q) => q.id);

  // edit keeps the place; any change is allowed before anyone submits
  assert.equal((await call('PUT', `/author/tests/${quiz.id}/questions/${q2}`, { q: 'Second, fixed', options: ['a', 'b'], answer: 0, explanation: 'why' }, fac)).status, 200);
  b = await bank();
  assert.deepEqual(b.questions.map((q) => [q.q, q.options.length, q.answer, q.explanation]), [['First', 3, 0, ''], ['Second, fixed', 2, 0, 'why'], ['Third', 3, 0, '']]);
  assert.equal((await call('PUT', `/author/tests/${quiz.id}/questions/${q2}`, { q: '', options: ['a', 'b'], answer: 0 }, fac)).status, 400, 'the same checks as a new question');
  assert.equal((await call('PUT', `/author/tests/${quiz.id}/questions/999999`, { q: 'x', options: ['a', 'b'], answer: 0 }, fac)).status, 404);
  assert.equal((await call('PUT', `/author/tests/${quiz.id}/questions/${q2}`, { q: 'x', options: ['a', 'b'], answer: 0 }, other)).status, 403, 'only the quiz\'s own staff');

  // the order: every question once
  assert.equal((await call('PUT', `/author/tests/${quiz.id}/questions/order`, { ids: [q3, q1, q2] }, fac)).status, 200);
  assert.deepEqual((await bank()).questions.map((q) => q.id), [q3, q1, q2]);
  for (const ids of [[q3, q1], [q3, q1, q1], [q3, q1, 123456], 'x']) assert.equal((await call('PUT', `/author/tests/${quiz.id}/questions/order`, { ids }, fac)).status, 400, JSON.stringify(ids));
  assert.equal((await call('PUT', `/author/tests/${quiz.id}/questions/order`, { ids: [q1, q2, q3] }, other)).status, 403);
  // the student sees the new order
  const started = (await call('POST', `/tests/${quiz.id}/attempts`, { camOk: true }, stu)).body.attempt;
  assert.ok(started && started.paper.length === 3);
  const state = started.paper.map(() => ({ ans: 0, flag: false, seen: true }));
  assert.equal((await call('POST', `/attempts/${started.id}/submit`, { state }, stu)).status, 200);

  // submitted: the wording can still be fixed; the order, the answer, the options count and Delete are locked
  b = await bank();
  assert.equal(b.submitted, 1);
  assert.equal((await call('PUT', `/author/tests/${quiz.id}/questions/${q3}`, { q: 'Third (typo fixed)', options: ['a', 'b', 'c (fixed)'], answer: 0, explanation: 'added' }, fac)).status, 200, 'wording only');
  assert.equal((await call('PUT', `/author/tests/${quiz.id}/questions/${q3}`, { q: 'Third', options: ['a', 'b', 'c'], answer: 2 }, fac)).status, 409, 'the correct answer is locked');
  assert.equal((await call('PUT', `/author/tests/${quiz.id}/questions/${q3}`, { q: 'Third', options: ['a', 'b'], answer: 0 }, fac)).status, 409, 'the number of options is locked');
  assert.equal((await call('PUT', `/author/tests/${quiz.id}/questions/order`, { ids: [q1, q2, q3] }, fac)).status, 409, 'the order is locked');
  assert.equal((await call('DELETE', `/author/tests/${quiz.id}/questions/${q1}`, null, fac)).status, 409, 'Delete is locked');
  b = await bank();
  assert.deepEqual(b.questions.map((q) => [q.id, q.q]), [[q3, 'Third (typo fixed)'], [q1, 'First'], [q2, 'Second, fixed']], 'nothing else changed');
  assert.equal(b.questions[0].answer, 0);
  // adding at the end is still allowed (it does not move any question)
  assert.equal((await call('POST', `/author/tests/${quiz.id}/questions`, { q: 'Fourth', options: ['a', 'b'], answer: 1 }, fac)).status, 201);
});

test('delete a quiz: Deleted tab, students lose it at once (a running attempt can finish), restore as a draft, delete forever', async () => {
  const fac = (await login('FAC1001')).token, other = (await login('FAC1002')).token, admin = (await login('ADMIN01')).token, stu = (await login('VA22CSE1047')).token;
  const mine = (await call('GET', '/author/courses', null, fac)).body.courses.map((c) => c.id);
  const enrolled = (await call('GET', '/courses', null, stu)).body.courses.map((c) => c.id);
  const course = mine.find((id) => enrolled.includes(id));
  const quiz = (await call('POST', '/author/tests', { courseId: course, title: `Delete ${Date.now()}`, durationSec: 600, minSubmitSec: 0, status: 'live', maxAttempts: 2 }, fac)).body;
  for (const [q, answer] of [['One', 0], ['Two', 1]]) await call('POST', `/author/tests/${quiz.id}/questions`, { q, options: ['a', 'b'], answer }, fac);
  const lists = async (tok) => (await call('GET', '/author/tests', null, tok)).body;
  const studentSees = async () => (await call('GET', '/tests', null, stu)).body.tests.some((t) => t.id === quiz.id);
  assert.ok(await studentSees());
  const started = (await call('POST', `/tests/${quiz.id}/attempts`, { camOk: true }, stu)).body.attempt;
  assert.ok(started);

  // only the quiz's own staff may delete it
  assert.equal((await call('DELETE', `/author/tests/${quiz.id}`, null, other)).status, 403);
  assert.equal((await call('DELETE', `/author/tests/${quiz.id}/forever`, null, fac)).status, 404, 'delete forever only from Deleted');
  assert.equal((await call('DELETE', `/author/tests/${quiz.id}`, null, fac)).status, 200);
  let l = await lists(fac);
  assert.ok(!l.tests.some((t) => t.id === quiz.id), 'gone from the quiz list');
  const gone = l.deleted.find((t) => t.id === quiz.id);
  assert.ok(gone && gone.deletedAt > 0 && gone.deletedBy && gone.attempts === 1, 'in Deleted, with when, who and the attempts it keeps');
  assert.ok((await lists(admin)).deleted.some((t) => t.id === quiz.id), 'the admin sees it in Deleted too');
  assert.ok(!(await lists(other)).deleted.some((t) => t.id === quiz.id), 'another faculty member does not');

  // students: gone at once, no new attempt, no report; the attempt already running can still be submitted
  assert.equal(await studentSees(), false);
  assert.equal((await call('POST', `/tests/${quiz.id}/attempts`, { camOk: true }, stu)).status, 404);
  assert.equal((await call('POST', `/attempts/${started.id}/submit`, { state: started.paper.map(() => ({ ans: 0, flag: false, seen: true })) }, stu)).status, 200, 'a running attempt can finish');
  assert.notEqual((await call('GET', `/tests/${quiz.id}/report`, null, stu)).status, 200);
  // while deleted it cannot be edited, published or have questions changed
  assert.equal((await call('GET', `/author/tests/${quiz.id}/bank`, null, fac)).status, 404);
  assert.equal((await call('POST', `/author/tests/${quiz.id}/publish`, null, fac)).status, 404);
  assert.equal((await call('DELETE', `/author/tests/${quiz.id}`, null, fac)).status, 404, 'already deleted');

  // restore: back as a draft with its questions and attempts
  assert.equal((await call('POST', `/author/tests/${quiz.id}/restore`, null, other)).status, 403);
  assert.equal((await call('POST', `/author/tests/${quiz.id}/restore`, null, fac)).status, 200);
  l = await lists(fac);
  const back = l.tests.find((t) => t.id === quiz.id);
  assert.ok(back && back.status === 'draft' && back.questionCount === 2 && back.submitted === 1, 'a draft, with its questions and the submitted attempt');
  assert.ok(!l.deleted.some((t) => t.id === quiz.id));
  assert.equal(await studentSees(), false, 'a draft: students still do not see it');
  assert.equal((await call('POST', `/author/tests/${quiz.id}/restore`, null, fac)).status, 404, 'not in Deleted any more');

  // delete forever: everything goes; the admin can do it too
  assert.equal((await call('DELETE', `/author/tests/${quiz.id}`, null, fac)).status, 200);
  assert.equal((await call('DELETE', `/author/tests/${quiz.id}/forever`, null, other)).status, 403);
  assert.equal((await call('DELETE', `/author/tests/${quiz.id}/forever`, null, admin)).status, 200);
  l = await lists(fac);
  assert.ok(!l.tests.some((t) => t.id === quiz.id) && !l.deleted.some((t) => t.id === quiz.id));
  assert.equal((await call('POST', `/author/tests/${quiz.id}/restore`, null, fac)).status, 404);
  assert.equal((await call('GET', `/tests/${quiz.id}/report`, null, stu)).status === 200, false);
});

test.after(() => { /* the API is a separate process; nothing to close here */ });
