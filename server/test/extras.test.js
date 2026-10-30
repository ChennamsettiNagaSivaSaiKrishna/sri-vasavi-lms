// Quiz marking and shuffling, remembered unit unlocks, certificate template, learning paths, topic feedback, exam integrity report.
// Same prerequisites as api.test.js (API running, freshly seeded database).
const test = require('node:test');
const assert = require('node:assert/strict');

const BASE = process.env.API_URL || 'http://localhost:4000/api';
const call = async (method, path, body, tok) => {
  const res = await fetch(BASE + path, { method, headers: { 'content-type': 'application/json', ...(tok ? { authorization: `Bearer ${tok}` } : {}) }, body: body ? JSON.stringify(body) : undefined });
  const text = await res.text();
  return { status: res.status, body: text ? JSON.parse(text) : null };
};
const tok = async (regId) => {
  const t = (await call('POST', '/auth/login', { regId, password: 'veda@123' })).body.token;
  return regId === 'ADMIN01' ? (await call('POST', '/auth/unlock-tools', { phrase: 'jujubi' }, t)).body.token : t; // the Admin's hidden tools (UI Builder, Certificate Template) need the access code
};
const stamp = String(Date.now()).slice(-5);
const db = require('../src/config/db');
test.after(() => db.pool.end()); // the file talks to the database directly in one test

async function quizWithFourAnswersA(fac, courseId, opts = {}) {
  const q = (await call('POST', '/author/tests', { courseId, title: `All A ${stamp}${opts.tag || ''}`, durationSec: 600, minSubmitSec: 0, status: 'live', ...opts.settings }, fac)).body.id;
  for (const text of ['First?', 'Second?', 'Third?', 'Fourth?']) assert.equal((await call('POST', `/author/tests/${q}/questions`, { q: text, options: ['right', 'wrong 1', 'wrong 2', 'wrong 3'], answer: 0 }, fac)).status, 201);
  return q;
}
const take = async (tk, testId, pick) => {
  const att = (await call('POST', `/tests/${testId}/attempts`, { camOk: true }, tk)).body.attempt;
  const state = att.state.map((s, i) => ({ ...s, seen: true, ans: pick(att.paper[i], i) }));
  const r = await call('POST', `/attempts/${att.id}/submit`, { state }, tk);
  return { att, result: r.body.result };
};

test('quiz marking: the A the faculty marked is the A students see (unless option shuffling is on), and marking is right either way', async () => {
  const [fac, a, b, c] = await Promise.all(['FAC1001', 'VA22CSE1047', 'VA22CSE1011', 'VA22CSE1033'].map(tok));
  // default: options keep the faculty's order, so choosing the first displayed option (A) four times = four correct answers
  const plain = await quizWithFourAnswersA(fac, 'c2', { tag: 'p' });
  const mine = (await call('GET', '/author/tests', null, fac)).body.tests.find((t) => t.id === plain);
  assert.equal(mine.shuffleOptions, 0); assert.equal(mine.shuffleQuestions, 1);
  // (the default for a new quiz is: questions shuffled, options not)
  assert.equal((await take(a, plain, (p) => p.opts[0])).result.score, 4);
  // with option shuffling on, the displayed A is a random option of the key, but picking the RIGHT option still earns every mark
  const shuffled = await quizWithFourAnswersA(fac, 'c2', { tag: 's', settings: { shuffleOptions: true } });
  const sb = await take(b, shuffled, (p) => p.opts[0]);                       // "always the first one shown": a different option for each question
  assert.ok(sb.att.paper.some((p) => p.opts[0] !== 0), 'options really are shuffled for this student');
  assert.equal(sb.result.score, sb.att.paper.filter((p) => p.opts[0] === 0).length);
  assert.equal((await take(c, shuffled, () => 0)).result.score, 4);            // the correct option, wherever it was shown
  // question order can be fixed too
  const fixed = await quizWithFourAnswersA(fac, 'c2', { tag: 'f', settings: { shuffleQuestions: false } });
  const fa = (await call('POST', `/tests/${fixed}/attempts`, { camOk: true }, a)).body.attempt;
  assert.deepEqual(fa.paper.map((p) => p.qi), [0, 1, 2, 3]);
});

test('a unit that was opened stays open when the faculty adds a topic to the unit before it', async () => {
  const [fac, hod, stu] = await Promise.all(['FAC1001', 'HOD001', 'VA22IT2011'].map(tok));
  const cse = (await call('GET', '/meta/departments', null, hod)).body.departments.find((d) => d.code === 'CSE').id;
  const facId = (await call('GET', `/subjects/faculty?departmentId=${cse}`, null, hod)).body.faculty.find((f) => f.regId === 'FAC1001').id;
  const cid = (await call('POST', '/subjects', { title: 'Unlock memory', code: `UM${stamp}`, departmentId: cse, facultyId: facId }, hod)).body.id;
  const u1 = (await call('POST', `/author/courses/${cid}/units`, { title: 'One' }, fac)).body.id;
  const u2 = (await call('POST', `/author/courses/${cid}/units`, { title: 'Two' }, fac)).body.id;
  const t1 = (await call('POST', `/author/units/${u1}/topics`, { title: 'Only topic', type: 'note', body: 'text' }, fac)).body;
  const t2 = (await call('POST', `/author/units/${u2}/topics`, { title: 'Second unit topic', type: 'note', body: 'more text' }, fac)).body;
  await call('PUT', `/author/courses/${cid}/publish`, { published: true }, fac);
  await call('POST', `/courses/${cid}/enrol`, {}, stu);
  let c = (await call('GET', `/courses/${cid}`, null, stu)).body.course;
  assert.equal(c.units[1].unlocked, false);
  assert.equal((await call('POST', `/items/${t1.itemId}/complete`, {}, stu)).status, 200);
  c = (await call('GET', `/courses/${cid}`, null, stu)).body.course;
  assert.equal(c.units[0].pct, 100); assert.equal(c.units[1].unlocked, true); assert.equal(c.pct, 50);
  assert.equal((await call('POST', `/items/${t2.itemId}/complete`, {}, stu)).status, 200);      // the second unit really works
  // the faculty adds another topic to unit one: its percentage honestly drops...
  await call('POST', `/author/units/${u1}/topics`, { title: 'Late addition', type: 'note', body: 'new' }, fac);
  c = (await call('GET', `/courses/${cid}`, null, stu)).body.course;
  assert.equal(c.units[0].pct, 50);
  assert.equal(c.pct, 67);
  // ...but the unit the student had already reached does not close again
  assert.equal(c.units[1].unlocked, true);
  assert.equal((await call('POST', `/items/${t2.itemId}/progress`, { watched: 1, position: 1 }, stu)).status, 400); // a note, not a video: the guard was passed (no 403 unit_locked)
  // ...and the progress comes back as the student finishes the new topic
  const late = c.units[0].topics[1].items[0].id;
  assert.equal((await call('POST', `/items/${late}/complete`, {}, stu)).status, 200);
  c = (await call('GET', `/courses/${cid}`, null, stu)).body.course;
  assert.equal(c.units[0].pct, 100); assert.equal(c.pct, 100);
});

test('certificate template: everyone reads it, only the admin changes it, bad values are refused', async () => {
  const [admin, stu] = await Promise.all(['ADMIN01', 'VA22CSE1047'].map(tok));
  const def = (await call('GET', '/certificate/template', null, stu)).body;
  assert.equal(def.template.institution, 'SRI VASAVI ENGINEERING COLLEGE');
  assert.equal(def.template.paper, 'cream');
  assert.equal((await call('PUT', '/admin/certificate/template', { ...def.template, institution: 'Hacked' }, stu)).status, 403);
  const png = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==';
  const saved = await call('PUT', '/admin/certificate/template', { ...def.template, institution: 'SVEC TADEPALLIGUDEM', title: 'CERTIFICATE OF ACHIEVEMENT', paper: 'sky', border: 'ornate', accent: '#112233', secondLabel: 'Principal', secondName: 'Dr. K. Ramamurthy', logo: png, watermark: 'logo' }, admin);
  assert.equal(saved.status, 200);
  const now = (await call('GET', '/certificate/template', null, stu)).body.template;
  assert.equal(now.institution, 'SVEC TADEPALLIGUDEM'); assert.equal(now.border, 'ornate'); assert.equal(now.secondName, 'Dr. K. Ramamurthy'); assert.equal(now.logo, png);
  for (const bad of [{ accent: 'red' }, { paper: 'neon' }, { institution: '' }, { title: 'x'.repeat(61) }, { logo: 'data:text/html;base64,PGI+' }, { logo: 'http://evil/x.png' }, { watermark: 'logo', logo: '' }]) {
    assert.equal((await call('PUT', '/admin/certificate/template', { ...def.template, ...bad }, admin)).status, 400, JSON.stringify(bad).slice(0, 40));
  }
  assert.equal((await call('DELETE', '/admin/certificate/template', null, stu)).status, 403);
  assert.equal((await call('DELETE', '/admin/certificate/template', null, admin)).status, 200);
  assert.equal((await call('GET', '/certificate/template', null, stu)).body.template.institution, 'SRI VASAVI ENGINEERING COLLEGE');
});

test('learning paths: staff build them, students enrol in one click, finishing every course earns the path certificate', async () => {
  const [fac, stu, other, hod] = await Promise.all(['FAC1001', 'VA22IT2011', 'VA22CSE1047', 'HOD001'].map(tok));
  assert.equal((await call('POST', '/paths', { title: 'Nope', courseIds: ['c1'] }, stu)).status, 403);
  assert.equal((await call('POST', '/paths', { title: 'x', courseIds: ['c1'] }, fac)).status, 400);                  // title too short
  assert.equal((await call('POST', '/paths', { title: 'Empty path', courseIds: [] }, fac)).status, 400);
  assert.equal((await call('POST', '/paths', { title: 'Unknown course path', courseIds: ['nope'] }, fac)).status, 400);
  const made = await call('POST', '/paths', { title: `Core CS starter ${stamp}`, description: 'Maths then data structures.', courseIds: ['c1', 'c2'], published: false }, fac);
  assert.equal(made.status, 201);
  const P = made.body.id;
  assert.ok(!(await call('GET', '/paths', null, stu)).body.paths.some((p) => p.id === P), 'a draft path is invisible to students');
  assert.equal((await call('POST', `/paths/${P}/enrol`, {}, stu)).status, 404);
  assert.equal((await call('PUT', `/paths/${P}`, { title: 'Hijack', courseIds: ['c1'] }, hod)).status, 403);          // another builder's path
  assert.equal((await call('PUT', `/paths/${P}`, { title: `Core CS starter ${stamp}`, description: 'Maths then data structures.', courseIds: ['c1', 'c2'], published: true }, fac)).status, 200);
  const listed = (await call('GET', '/paths', null, fac)).body.paths.find((p) => p.id === P);
  assert.deepEqual(listed.courses.map((c) => c.id), ['c1', 'c2']);

  // the IT student is already in c1 and c2 (seeded); a fresh student enrols in both with one click
  const sp = (await call('GET', '/paths', null, other)).body.paths.find((p) => p.id === P);
  assert.equal(sp.enrolledAll, true); assert.equal(sp.certificate, false);
  assert.equal((await call('GET', `/paths/${P}/certificate`, null, other)).status, 403);                               // not finished yet
  // finish every topic of both courses (straight in the database: the point here is the path logic)
  const me = (await call('GET', '/auth/me', null, other)).body.user.id;
  await db.query("INSERT IGNORE INTO topic_progress (student_id, topic_id, course_id, watched_sec, resume_sec, done) SELECT ?, t.id, t.course_id, 0, 0, 1 FROM topics t WHERE t.course_id IN ('c1','c2')", [me]);
  await db.query("UPDATE topic_progress SET done = 1 WHERE student_id = ? AND course_id IN ('c1','c2')", [me]);
  const done = (await call('GET', '/paths', null, other)).body.paths.find((p) => p.id === P);
  assert.equal(done.progress, 100); assert.equal(done.certificate, true);
  const cert = (await call('GET', `/paths/${P}/certificate`, null, other)).body.certificate;
  assert.equal(cert.kind, 'path'); assert.match(cert.id, /^VA-PATH-/); assert.equal(cert.course, `Core CS starter ${stamp}`);
  assert.ok((await call('GET', '/achievements', null, other)).status === 200);
  assert.equal((await call('DELETE', `/paths/${P}`, null, hod)).status, 403);
  assert.equal((await call('DELETE', `/paths/${P}`, null, fac)).status, 200);
  assert.ok(!(await call('GET', '/paths', null, other)).body.paths.some((p) => p.id === P));
  assert.ok(stu);
});

test('topic feedback: students rate a topic, faculty see it anonymously, leadership see the weakest topics', async () => {
  const [fac, a, b, c, hod, other] = await Promise.all(['FAC1001', 'VA22CSE1047', 'VA22CSE1011', 'VA22CSE1033', 'HOD001', 'FAC1002'].map(tok));
  const topic = 'c2u1t1';
  assert.equal((await call('POST', `/topics/${topic}/feedback`, { rating: 0 }, a)).status, 400);
  assert.equal((await call('POST', `/topics/${topic}/feedback`, { rating: 6 }, a)).status, 400);
  assert.equal((await call('POST', '/topics/nope/feedback', { rating: 3 }, a)).status, 404);
  assert.equal((await call('POST', `/topics/${topic}/feedback`, { rating: 3 }, fac)).status, 403);                  // faculty do not rate
  assert.equal((await call('POST', `/topics/${topic}/feedback`, { rating: 2, confused: 'The <b>recursion</b> part was fast' }, a)).status, 200);
  await call('POST', `/topics/${topic}/feedback`, { rating: 1, confused: 'Lost me at pointers' }, b);
  await call('POST', `/topics/${topic}/feedback`, { rating: 5 }, c);
  await call('POST', `/topics/${topic}/feedback`, { rating: 4, confused: 'Fine now' }, a);                          // changing your mind updates the answer
  const mine = (await call('GET', '/courses/c2', null, a)).body.course.units[0].topics[0];
  assert.deepEqual(mine.feedback, { rating: 4, confused: 'Fine now' });
  const fb = (await call('GET', '/mentoring/courses/c2/feedback', null, fac)).body;
  const t = fb.topics.find((x) => x.id === topic);
  assert.equal(t.responses, 3); assert.equal(t.avg, 3.3); assert.deepEqual(t.dist, [1, 0, 0, 1, 1]); assert.equal(t.low, 33);
  assert.ok(t.comments.some((x) => x.text === 'Lost me at pointers'));
  assert.ok(JSON.stringify(fb).indexOf('VA22CSE1011') === -1, 'no names or roll numbers in the feedback');
  assert.equal((await call('GET', '/mentoring/courses/c2/feedback', null, other)).status, 403);                      // not their subject
  assert.equal((await call('GET', '/mentoring/courses/c2/feedback', null, a)).status, 403);
  const scope = (await call('GET', '/insights/feedback', null, hod)).body;
  assert.equal(scope.topics[0].id, topic); assert.equal(scope.topics[0].responses, 3);
  assert.ok(scope.subjects.some((s) => s.id === 'c2'));
  const rep = (await call('GET', '/insights/report/feedback', null, hod)).body;
  assert.equal(rep.columns.length, rep.rows[0].length);
  assert.equal((await call('GET', '/insights/feedback', null, a)).status, 403);
});

test('exam integrity report: violations, camera, answer timing and copied wrong answers are put side by side', async () => {
  const [fac, a, b, c, other] = await Promise.all(['FAC1001', 'VA22CSE1047', 'VA22CSE1011', 'VA22CSE1033', 'FAC1002'].map(tok));
  const q = (await call('POST', '/author/tests', { courseId: 'c2', title: `Integrity ${stamp}`, durationSec: 1200, minSubmitSec: 0, status: 'live' }, fac)).body.id;
  for (let i = 1; i <= 6; i++) await call('POST', `/author/tests/${q}/questions`, { q: `Question ${i}?`, options: ['right', 'wrong x', 'wrong y'], answer: 0 }, fac);
  const wrongX = (p) => p.opts.find((o) => o === 1);                    // everybody picks option "wrong x" (original index 1)
  const A = await take(a, q, (p) => wrongX(p)), B = await take(b, q, (p) => wrongX(p)), C = await take(c, q, (p) => p.opts.find((o) => o === 0));
  assert.equal(A.result.score, 0); assert.equal(C.result.score, 6);
  // one more attempt with a focus-loss violation, started by student D
  const d = await tok('VA22IT2011');
  const D = (await call('POST', `/tests/${q}/attempts`, { camOk: false }, d)).body.attempt;
  await call('POST', `/attempts/${D.id}/violations`, { why: 'window lost focus' }, d);
  await call('POST', `/attempts/${D.id}/submit`, { state: D.state.map((s) => ({ ...s, seen: true, ans: 0 })) }, d);

  assert.equal((await call('GET', `/proctor/integrity/${q}`, null, other)).status, 403);                          // someone else's quiz
  assert.equal((await call('GET', `/proctor/integrity/${q}`, null, a)).status, 403);
  assert.equal((await call('GET', '/proctor/integrity/nope', null, fac)).status, 404);
  const rep = (await call('GET', `/proctor/integrity/${q}`, null, fac)).body;
  assert.equal(rep.summary.attempts, 4);
  assert.equal(rep.summary.similarPairs, 1);
  const row = (roll) => rep.rows.find((r) => r.roll === roll);
  assert.ok(row('VA22CSE1047').flags.some((f) => /same wrong answers as VA22CSE1011/.test(f)));
  assert.ok(row('VA22CSE1011').flags.some((f) => /same wrong answers as VA22CSE1047/.test(f)));
  assert.ok(!row('VA22CSE1033').flags.some((f) => /same wrong answers/.test(f)));
  const dd = row('VA22IT2011');
  assert.equal(dd.violations, 1); assert.equal(dd.camOk, false);
  assert.ok(dd.flags.some((f) => /focus-loss/.test(f)) && dd.flags.some((f) => /camera/.test(f)));
  assert.ok(['Medium', 'High'].includes(dd.risk));
  assert.deepEqual(rep.pairs.map((p) => [p.a.roll, p.b.roll].sort()), [['VA22CSE1011', 'VA22CSE1047']]);
  assert.ok(rep.rows[0].points >= rep.rows[rep.rows.length - 1].points, 'sorted by risk');
  assert.ok(rep.summary.needsReview >= 2);
});

test('certificate template: free-form elements are validated, saved and reset', async () => {
  const [admin, stu] = await Promise.all(['ADMIN01', 'VA22CSE1047'].map(tok));
  const base = (await call('GET', '/certificate/template', null, stu)).body.template;
  assert.equal(base.elements, null, 'the default design has no free-form elements (the fixed layout is converted by the client)');
  const png = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==';
  const text = { id: 't1', type: 'text', x: 100, y: 200, w: 1400, h: 80, text: '{name} - {course}', font: 'Great Vibes', size: 60, weight: 700, color: '#112233', align: 'center', shrink: true, only: 'course' };
  const els = [text, { id: 'r1', type: 'rect', x: 40, y: 40, w: 1520, h: 1050, fill: '', stroke: '#c99434', strokeW: 12 }, { id: 'i1', type: 'image', x: 700, y: 60, w: 200, h: 100, src: png }, { id: 'l1', type: 'line', x: 400, y: 900, w: 300, h: 2, stroke: '#b9ad9a', strokeW: 2 }];
  const ok = await call('PUT', '/admin/certificate/template', { ...base, canvas: { bg1: '#ffffff', bg2: '#eeeeee', angle: 90 }, elements: els }, admin);
  assert.equal(ok.status, 200);
  const got = (await call('GET', '/certificate/template', null, stu)).body.template;
  assert.equal(got.elements.length, 4); assert.equal(got.elements[0].font, 'Great Vibes'); assert.equal(got.elements[0].only, 'course'); assert.equal(got.elements[0].shrink, true); assert.equal(got.canvas.angle, 90);
  const bad = [
    [{ ...text, type: 'script' }], [{ ...text, color: 'red' }], [{ ...text, text: 'x'.repeat(401) }], [{ ...text, font: 'Comic Sans' }].map((e) => ({ ...e, text: 'ok' })).slice(0, 0).concat([{ id: 'x', type: 'image', x: 0, y: 0, w: 10, h: 10, src: 'http://evil/x.png' }]),
    Array.from({ length: 61 }, (_, i) => ({ ...text, id: 'n' + i })), Array.from({ length: 5 }, (_, i) => ({ id: 'im' + i, type: 'image', x: 0, y: 0, w: 10, h: 10, src: png })),
  ];
  for (const elements of bad) assert.equal((await call('PUT', '/admin/certificate/template', { ...base, elements }, admin)).status, 400);
  assert.equal((await call('PUT', '/admin/certificate/template', { ...base, elements: els }, stu)).status, 403);
  // an unknown font falls back instead of breaking the certificate; coordinates are clamped
  const odd = await call('PUT', '/admin/certificate/template', { ...base, elements: [{ ...text, font: 'Comic Sans', x: 99999, w: 999999 }] }, admin);
  assert.equal(odd.status, 200); assert.equal(odd.body.template.elements[0].font, 'Plus Jakarta Sans'); assert.equal(odd.body.template.elements[0].x, 2200); assert.equal(odd.body.template.elements[0].w, 2400);
  assert.equal((await call('DELETE', '/admin/certificate/template', null, admin)).status, 200);
  assert.equal((await call('GET', '/certificate/template', null, stu)).body.template.elements, null);
});
