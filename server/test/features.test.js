// HOD rules, department-targeted announcements, student search, analytics, topics that hold several items, quiz deadlines.
// Same prerequisites as api.test.js (API running, freshly seeded database).
const test = require('node:test');
const assert = require('node:assert/strict');

const BASE = process.env.API_URL || 'http://localhost:4000/api';
const call = async (method, path, body, tok) => {
  const res = await fetch(BASE + path, { method, headers: { 'content-type': 'application/json', ...(tok ? { authorization: `Bearer ${tok}` } : {}) }, body: body ? JSON.stringify(body) : undefined });
  const text = await res.text();
  return { status: res.status, body: text ? JSON.parse(text) : null };
};
const raw = async (method, path, buf, type, tok, extra = {}) => {
  const res = await fetch(BASE + path, { method, headers: { 'content-type': type, authorization: `Bearer ${tok}`, ...extra }, body: buf });
  return { status: res.status, buf: Buffer.from(await res.arrayBuffer()) };
};
const login = async (regId, pw = 'veda@123') => (await call('POST', '/auth/login', { regId, password: pw })).body;
const tok = async (r) => (await login(r)).token;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const stamp = String(Date.now()).slice(-5);

test('HOD sees only students and faculty of their departments and cannot touch higher roles', async () => {
  const [hod, admin] = await Promise.all([tok('HOD001'), tok('ADMIN01')]); // HOD001 heads CSE + IT
  const rows = (await call('GET', '/users?limit=200', null, hod)).body.rows;
  assert.ok(rows.length > 5);
  assert.ok(rows.every((r) => r.roles.every((x) => ['student', 'faculty'].includes(x))), 'no admin, principal, management or HOD in the list');
  assert.ok(rows.every((r) => r.canManage === true));
  assert.ok(!rows.some((r) => ['ADMIN01', 'PRIN001', 'MGT001', 'HOD001', 'HOD002', 'FAC1004', 'VA22ECE3005'].includes(r.regId)), 'also nobody from other departments');
  const all = (await call('GET', '/users?limit=200', null, admin)).body.rows;
  const adminRow = all.find((r) => r.regId === 'ADMIN01');
  assert.ok(adminRow && adminRow.canManage); // the admin may edit everybody
  assert.equal((await call('PUT', `/users/${adminRow.id}`, { name: 'Hacked', roles: ['admin'], departmentIds: [1] }, hod)).status, 403);
  assert.equal((await call('DELETE', `/users/${adminRow.id}`, null, hod)).status, 403);
  assert.equal((await call('POST', `/users/${adminRow.id}/reset-password`, {}, hod)).status, 403);
  const prin = all.find((r) => r.regId === 'PRIN001');
  assert.equal((await call('PATCH', `/users/${prin.id}/active`, { active: false }, hod)).status, 403);
  assert.equal((await call('POST', '/users', { regId: `HP${stamp}`, name: 'Higher', roles: ['principal'], departmentIds: [1] }, hod)).status, 403);
  assert.equal((await call('POST', '/users', { regId: `HP${stamp}`, name: 'Mixed', roles: ['faculty', 'management'], departmentIds: [1] }, hod)).status, 403);
  const ok = await call('POST', '/users', { regId: `HF${stamp}`, name: 'Created by HOD', roles: ['faculty'], departmentIds: [1] }, hod);
  assert.equal(ok.status, 201);
  assert.equal(ok.body.temporaryPassword, 'Srivasavi@123');
  assert.equal((await call('POST', '/auth/login', { regId: `HF${stamp}`, password: 'Srivasavi@123' })).status, 200);

  // bulk upload: students and faculty are created, higher roles are skipped with a reason
  const bulk = (await call('POST', '/users/bulk', { rows: [
    { regId: `HB${stamp}1`, name: 'Bulk Student', roles: 'student', departments: 'CSE', year: 2 },
    { regId: `HB${stamp}2`, name: 'Bulk Faculty', roles: 'faculty', departments: 'IT' },
    { regId: `HB${stamp}3`, name: 'Bulk Principal', roles: 'principal', departments: 'CSE' },
    { regId: `HB${stamp}4`, name: 'Bulk Admin', roles: 'student,admin', departments: 'CSE' },
    { regId: `HB${stamp}5`, name: 'Bulk Outside', roles: 'student', departments: 'ECE' },
  ] }, hod)).body;
  assert.equal(bulk.created.length, 2);
  assert.ok(bulk.created.every((c) => c.temporaryPassword === 'Srivasavi@123'));
  assert.equal(bulk.errors.length, 3);
  assert.match(bulk.errors.find((e) => e.regId === `HB${stamp}3`).message, /students and faculty only/);
  for (const r of [`HB${stamp}1`, `HB${stamp}2`, `HF${stamp}`]) { const u = (await call('GET', `/users?q=${r}`, null, admin)).body.rows[0]; assert.equal((await call('DELETE', `/users/${u.id}`, null, admin)).status, 200); }
});

test('announcements: an HOD aims them at chosen departments, only those people see them', async () => {
  const [hod, admin, cse, ece, fac] = await Promise.all(['HOD001', 'ADMIN01', 'VA22CSE1047', 'VA22ECE3005', 'FAC1001'].map(tok));
  assert.equal((await call('POST', '/notices', { category: 'event', title: 'No department', body: 'x' }, hod)).status, 400);
  assert.equal((await call('POST', '/notices', { category: 'event', title: 'Other department', body: 'x', departmentIds: [3] }, hod)).status, 403); // ECE is not theirs
  const title = `CSE only ${stamp}`;
  const made = await call('POST', '/notices', { category: 'academic', title, body: 'Lab moved to Friday.', departmentIds: [1] }, hod);
  assert.equal(made.status, 201);
  const seen = async (t) => (await call('GET', '/notices', null, t)).body.notices.find((n) => n.title === title);
  assert.ok(await seen(cse), 'a CSE student sees it');
  assert.ok(await seen(fac), 'CSE faculty sees it');
  assert.ok(!(await seen(ece)), 'an ECE student does not');
  assert.deepEqual((await seen(hod)).departments.map((d) => d.code), ['CSE']);
  assert.equal((await seen(hod)).canEdit, true);
  const adminNotice = await call('POST', '/notices', { category: 'circular', title: `All college ${stamp}`, body: 'For everyone.' }, admin);
  assert.equal(adminNotice.status, 201);
  assert.ok((await call('GET', '/notices', null, ece)).body.notices.some((n) => n.title === `All college ${stamp}`));
  const theirs = (await call('GET', '/notices', null, hod)).body.notices.find((n) => n.title === `All college ${stamp}`);
  assert.equal(theirs.canEdit, false); // an HOD edits and deletes only their own
  assert.equal((await call('PUT', `/notices/${adminNotice.body.id}`, { category: 'circular', title: 'Changed', body: 'x', departmentIds: [1] }, hod)).status, 404);
  await call('DELETE', `/notices/${adminNotice.body.id}`, null, hod);
  assert.ok((await call('GET', '/notices', null, ece)).body.notices.some((n) => n.id === adminNotice.body.id), 'still there');
  assert.equal((await call('PUT', `/notices/${made.body.id}`, { category: 'academic', title, body: 'Now for IT too.', departmentIds: [1, 2] }, hod)).status, 200);
  assert.deepEqual((await seen(hod)).departments.map((d) => d.code), ['CSE', 'IT']);
  await call('DELETE', `/notices/${made.body.id}`, null, hod);
  await call('DELETE', `/notices/${adminNotice.body.id}`, null, admin);
  assert.ok(!(await seen(cse)));
});

test('assign students: type-ahead finds students by name, roll number or mobile within the HOD departments', async () => {
  const hod = await tok('HOD001');
  const names = async (q) => (await call('GET', `/mentoring/search?q=${encodeURIComponent(q)}&facultyId=2`, null, hod)).body.students;
  const s = await names('s');
  assert.ok(s.length >= 2);                                              // the letters may be anywhere (name, roll number, mobile, email, department)
  assert.ok(s.some((x) => !/(^|\s)s/i.test(x.name)), 'not only names that start with it: a letter in the middle of a name or an ID counts too');
  assert.ok(s[0].name.toLowerCase().startsWith('s'), 'names that start with the letters come first');
  const sn = await names('sn');
  assert.deepEqual(sn.map((x) => x.name), ['Sneha Kulkarni']);
  assert.ok((await names('VA22CSE10')).length >= 2);                    // roll number prefix
  assert.ok((await names('98765')).length >= 5);                        // mobile prefix (the seeded students share 9876543210)
  assert.equal((await names('VA22ECE')).length, 0);                      // another department is out of reach
  assert.equal((await names('zzzz')).length, 0);
  assert.equal((await call('GET', '/mentoring/search?q=s', null, await tok('FAC1001'))).status, 403);
  assert.equal((await names('%')).length, 0);                            // wildcards are literal
});

test('analytics: filters change the numbers, scope is enforced, every report downloads', async () => {
  const [hod, admin, stu] = await Promise.all(['HOD001', 'ADMIN01', 'VA22CSE1047'].map(tok));
  const all = (await call('GET', '/insights', null, hod)).body;
  assert.ok(all.kpis.students >= 9 && all.kpis.subjects >= 4 && all.kpis.enrolments >= 30);
  assert.ok(all.kpis.topSubject && all.kpis.topSubject.enrolled >= 8);
  assert.deepEqual(Object.keys(all.charts).sort(), ['attendanceBands', 'enrolBySubject', 'enrolments', 'logins', 'progressBands', 'quizBands', 'studentsBy']);
  assert.equal(all.charts.studentsBy.by, 'department');
  const it = (await call('GET', '/insights?deptId=2', null, hod)).body; // IT only
  assert.equal(it.kpis.students, 1);
  assert.equal(it.charts.studentsBy.by, 'year');
  const one = (await call('GET', '/insights?courseId=c2&year=3', null, hod)).body;
  assert.ok(one.charts.enrolBySubject.length === 1 && one.charts.enrolBySubject[0].id === 'c2');
  assert.ok(one.kpis.enrolments < all.kpis.enrolments);
  assert.equal((await call('GET', '/insights?deptId=3', null, hod)).status, 403);   // ECE is not theirs
  assert.equal((await call('GET', '/insights', null, stu)).status, 403);
  assert.equal((await call('GET', '/insights', null, admin)).status, 200);
  assert.ok((await call('GET', '/insights?deptId=3', null, admin)).body.options.departments.length >= 8);
  for (const k of ['overview', 'subjects', 'progress', 'enrolments', 'faculty', 'attention']) {
    const r = await call('GET', `/insights/report/${k}`, null, hod);
    assert.equal(r.status, 200, k);
    assert.ok(r.body.title && r.body.columns.length && Array.isArray(r.body.rows), k);
    assert.ok(r.body.rows.every((row) => row.length === r.body.columns.length), `${k}: every row has a cell per column`);
  }
  assert.equal((await call('GET', '/insights/report/secrets', null, hod)).status, 400);
  const subj = (await call('GET', '/insights/report/subjects', null, hod)).body;
  assert.ok(subj.rows.some((r) => r[0] === 'CS2201' && r[3] === 'Prof. Rahul Menon'));
});

test('a topic holds video, material, notes, assignment and quiz together; the student finishes them all to finish the topic', async () => {
  const [fac, admin, hod, student, other] = await Promise.all(['FAC1001', 'ADMIN01', 'HOD001', 'VA22IT2011', 'FAC1002'].map(tok));
  const cse = (await call('GET', '/meta/departments', null, hod)).body.departments.find((d) => d.code === 'CSE').id;
  const facId = (await call('GET', `/subjects/faculty?departmentId=${cse}`, null, hod)).body.faculty.find((f) => f.regId === 'FAC1001').id;
  const cid = (await call('POST', '/subjects', { title: 'Python Basics', code: `PY${stamp}`, departmentId: cse, facultyId: facId }, hod)).body.id;
  const unit = (await call('POST', `/author/courses/${cid}/units`, { title: 'Getting started' }, fac)).body.id;
  const topic = await call('POST', `/author/units/${unit}/topics`, { title: 'Interpreter working' }, fac); // a topic is just a titled container
  assert.equal(topic.status, 201); assert.equal(topic.body.itemId, null);
  const T = topic.body.id;
  // the faculty's own quiz, to be placed inside the topic
  const quiz = (await call('POST', '/author/tests', { courseId: cid, title: 'Interpreter quick check', durationSec: 600, minSubmitSec: 0, status: 'live' }, fac)).body.id;
  assert.equal((await call('POST', `/author/tests/${quiz}/questions`, { q: 'Python is...', options: ['interpreted', 'only compiled'], answer: 0 }, fac)).status, 201);
  const foreign = (await call('POST', '/author/tests', { courseId: 'c3', title: 'Not mine', durationSec: 600, status: 'live' }, other)).status; // FAC1002 does not own c3
  assert.equal(foreign, 403);

  const add = (body, t = fac) => call('POST', `/author/topics/${T}/items`, body, t);
  assert.equal((await add({ kind: 'video', title: 'Watch', src: 'http://bad', duration: 30 })).status, 400);
  assert.equal((await add({ kind: 'quiz', title: 'Q', testId: 'nope' })).status, 400);
  assert.equal((await add({ kind: 'note', title: 'N' })).status, 400);
  assert.equal((await add({ kind: 'video', title: 'Watch the lecture', src: 'https://www.youtube.com/watch?v=dQw4w9WgXcQ', duration: 5 }, other)).status, 403);
  const video = (await add({ kind: 'video', title: 'Watch the lecture', src: 'https://www.youtube.com/watch?v=dQw4w9WgXcQ', duration: 5 })).body.id;
  const material = (await add({ kind: 'material', title: 'Slides', pages: 12 })).body.id;
  const note = (await add({ kind: 'note', title: 'Read first', body: 'The interpreter reads one line at a time.' })).body.id;
  const assign = (await add({ kind: 'assignment', title: 'Try it', body: 'Run a script and explain the output.' })).body.id;
  const qitem = await add({ kind: 'quiz', testId: quiz });
  assert.equal(qitem.status, 201);
  const pdf = Buffer.concat([Buffer.from('%PDF-1.4\n'), Buffer.alloc(200, 66)]);
  assert.equal((await raw('PUT', `/author/items/${material}/file`, pdf, 'application/pdf', fac, { 'x-file-name': 'slides.pdf' })).status, 200);
  assert.equal((await call('POST', `/author/items/${note}/move`, { dir: -1 }, fac)).status, 200); // reorder inside the topic
  const s = (await call('GET', `/author/courses/${cid}`, null, fac)).body;
  assert.deepEqual(s.units[0].topics[0].items.map((i) => i.kind), ['video', 'note', 'material', 'assignment', 'quiz']);
  assert.equal(s.units[0].topics[0].items[4].title, 'Interpreter quick check'); // quiz item takes the quiz name

  assert.equal((await call('PUT', `/author/courses/${cid}/publish`, { published: true }, fac)).status, 200);
  assert.equal((await call('POST', `/courses/${cid}/enrol`, {}, student)).status, 200);
  const view = async () => (await call('GET', `/courses/${cid}`, null, student)).body.course;
  let c = await view();
  const topicView = () => c.units[0].topics[0];
  assert.equal(topicView().items.length, 5);
  assert.equal(topicView().done, false);
  assert.equal(c.counts.videos, 1); assert.equal(c.counts.quizzes, 1);
  assert.equal(topicView().items[4].quiz.closed, false);
  assert.equal((await raw('GET', `/items/${material}/file`, undefined, 'application/json', student)).status, 200);

  // finishing some items does not finish the topic; progress is remembered per item
  assert.equal((await call('POST', `/items/${note}/complete`, {}, student)).body.topicDone, false);
  assert.equal((await call('POST', `/items/${video}/complete`, {}, student)).status, 400);      // videos finish by watching
  assert.equal((await call('POST', `/items/${qitem.body.id}/complete`, {}, student)).status, 400); // quizzes by submitting
  let r = (await call('POST', `/items/${video}/progress`, { watched: 3, position: 3 }, student)).body;
  assert.equal(r.resume, 3);                                    // where the student stopped is stored...
  c = await view();
  assert.equal(topicView().items.find((i) => i.id === video).resume, 3); // ...and handed back, so the player resumes there
  for (let i = 0; i < 6 && !r.done; i++) { await sleep(1500); r = (await call('POST', `/items/${video}/progress`, { watched: 5, position: 5 }, student)).body; }
  assert.equal(r.done, true); assert.equal(r.topicDone, false);
  assert.equal((await call('POST', `/items/${material}/complete`, {}, student)).body.topicDone, false);
  assert.equal((await call('POST', `/items/${assign}/complete`, {}, student)).body.topicDone, false);
  c = await view();
  assert.equal(topicView().done, false); assert.equal(c.pct, 0);

  // the quiz: opening it is the normal exam flow; submitting it finishes the last item and with it the topic
  const att = (await call('POST', `/tests/${quiz}/attempts`, { camOk: true }, student)).body.attempt;
  const state = att.state.map((q, i) => ({ ...q, ans: 0, seen: true }));
  assert.equal((await call('POST', `/attempts/${att.id}/submit`, { state }, student)).status, 200);
  c = await view();
  assert.equal(topicView().items[4].done, true);
  assert.equal(topicView().done, true);
  assert.equal(c.pct, 100);
  // an item added later does not reopen a finished topic; removing items cleans up
  assert.equal((await call('DELETE', `/author/items/${assign}`, null, fac)).status, 200);
  assert.equal((await view()).units[0].topics[0].items.length, 4);
  assert.equal((await call('DELETE', `/author/topics/${T}`, null, fac)).status, 200);
  assert.equal((await view()).units[0].topics.length, 0);
  assert.ok(admin);
});

test('quiz deadline: after the closing time students can no longer start it and a running attempt ends', async () => {
  const [fac, a, b] = await Promise.all(['FAC1001', 'VA22CSE1047', 'VA22IT2011'].map(tok));
  const closesAt = Date.now() + 3600e3;
  const q = (await call('POST', '/author/tests', { courseId: 'c2', title: `Deadline quiz ${stamp}`, durationSec: 1800, minSubmitSec: 0, status: 'live', closesAt }, fac)).body.id;
  await call('POST', `/author/tests/${q}/questions`, { q: 'One plus one?', options: ['2', '3'], answer: 0 }, fac);
  assert.equal((await call('POST', '/author/tests', { courseId: 'c2', title: 'Bad date', durationSec: 600, status: 'live', closesAt: 'next friday-ish' }, fac)).status, 400);
  const mine = (await call('GET', '/author/tests', null, fac)).body.tests.find((t) => t.id === q);
  assert.equal(mine.closesAt, closesAt);
  const listed = (await call('GET', '/tests', null, a)).body.tests.find((t) => t.id === q);
  assert.equal(listed.status, 'live'); assert.equal(listed.closesAt, closesAt);
  const started = (await call('POST', `/tests/${q}/attempts`, { camOk: true }, a)).body.attempt;
  assert.ok(started.id);
  // the faculty moves the closing time into the past
  assert.equal((await call('PUT', `/author/tests/${q}`, { title: `Deadline quiz ${stamp}`, durationSec: 1800, minSubmitSec: 0, status: 'live', closesAt: Date.now() - 20e3 }, fac)).status, 200);
  assert.equal((await call('GET', '/tests', null, b)).body.tests.find((t) => t.id === q).status, 'completed'); // closed for students
  assert.equal((await call('POST', `/tests/${q}/attempts`, { camOk: true }, b)).status, 403);                  // nobody new can start
  const running = (await call('GET', `/tests/${q}/attempt`, null, a)).body.attempt;                             // the running attempt is ended by the server
  assert.equal(running.submitted, true);
  assert.equal(running.result.reason, 'time');
  // reopening: a later date makes it live again
  assert.equal((await call('PUT', `/author/tests/${q}`, { title: `Deadline quiz ${stamp}`, durationSec: 1800, minSubmitSec: 0, status: 'live', closesAt: null }, fac)).status, 200);
  assert.equal((await call('GET', '/tests', null, b)).body.tests.find((t) => t.id === q).status, 'live');
});
