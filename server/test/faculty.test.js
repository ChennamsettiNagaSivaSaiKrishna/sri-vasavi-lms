// Milestone 3 integration tests. Same prerequisites as api.test.js (API running, freshly seeded database).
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
  const ct = res.headers.get('content-type') || '';
  return { status: res.status, body: ct.includes('json') ? await res.json() : Buffer.from(await res.arrayBuffer()), ct };
};
const db = require('../src/config/db');
const login = async (regId) => (await call('POST', '/auth/login', { regId, password: 'veda@123' })).body;

test('course studio: author a course, publish it, a student of another branch enrols and uses it', async () => {
  const fac = (await login('FAC1001')).token, stu = (await login('VA22IT2011')).token, other = (await login('HOD002')).token;
  const hod = (await login('HOD001')).token;
  const depts = (await call('GET', '/meta/departments', null, hod)).body.departments;
  const cse = depts.find((d) => d.code === 'CSE').id, ece = depts.find((d) => d.code === 'ECE').id;
  const facId = (await call('GET', `/subjects/faculty?departmentId=${cse}`, null, hod)).body.faculty.find((f) => f.regId === 'FAC1001').id;
  assert.equal((await call('POST', '/subjects', { title: 'Embedded Systems Lab', code: 'EC1', departmentId: cse }, fac)).status, 403); // faculty cannot create subjects
  assert.equal((await call('POST', '/subjects', { title: 'ECE subject', code: `EE${Date.now() % 1e5}`, departmentId: ece }, hod)).status, 403); // HOD001 heads CSE+IT only
  const created = await call('POST', '/subjects', { title: 'Embedded Systems Lab', code: `EC${Date.now() % 1e5}`, departmentId: cse, facultyId: facId }, hod);
  assert.equal(created.status, 201);
  const unassigned = (await call('POST', '/subjects', { title: 'Not Mine Subject', code: `NM${Date.now() % 1e5}`, departmentId: cse }, hod)).body.id;
  assert.equal((await call('POST', `/author/courses/${unassigned}/units`, { title: 'Nope' }, fac)).status, 403); // content only on assigned subjects
  assert.ok((await call('GET', '/author/courses', null, fac)).body.courses.every((c) => c.id !== unassigned));
  assert.equal((await call('PUT', `/subjects/${unassigned}/faculty`, { facultyId: facId }, hod)).status, 200);
  assert.equal((await call('POST', `/author/courses/${unassigned}/units`, { title: 'Now allowed' }, fac)).status, 201);
  const cid = created.body.id;
  assert.equal((await call('GET', `/author/courses/${cid}`, null, other)).status, 403);
  const u1 = (await call('POST', `/author/courses/${cid}/units`, { title: 'Unit One' }, fac)).body.id;
  const u2 = (await call('POST', `/author/courses/${cid}/units`, { title: 'Unit Two' }, fac)).body.id;
  assert.equal((await call('POST', `/author/units/${u1}/topics`, { type: 'video', title: 'Bad link', src: 'http://x', duration: 60 }, fac)).status, 400);
  const yt = await call('POST', `/author/units/${u1}/topics`, { type: 'video', title: 'Intro', src: 'https://www.youtube.com/watch?v=dQw4w9WgXcQ', duration: 212 }, fac);
  assert.equal(yt.status, 201);
  const note = (await call('POST', `/author/units/${u1}/topics`, { type: 'note', title: 'Read me', body: 'Plain text notes' }, fac)).body.id;
  const pdf = (await call('POST', `/author/units/${u1}/topics`, { type: 'material', title: 'Datasheet', pages: 4 }, fac)).body.id;
  const fake = await raw('PUT', `/author/topics/${pdf}/file`, Buffer.from('not a pdf at all'), 'application/pdf', fac, { 'x-file-name': 'a.pdf' });
  assert.equal(fake.status, 400);
  const real = Buffer.concat([Buffer.from('%PDF-1.4\n'), Buffer.alloc(300, 65)]);
  assert.equal((await raw('PUT', `/author/topics/${pdf}/file`, real, 'application/pdf', fac, { 'x-file-name': 'sheet.pdf' })).status, 200);
  assert.equal((await call('POST', `/author/units/${u2}/topics`, { type: 'note', title: 'Gate', body: 'Study this first' }, fac)).status, 201);
  assert.equal((await call('POST', `/author/units/${u2}/move`, { dir: -1 }, fac)).status, 200);
  const s = (await call('GET', `/author/courses/${cid}`, null, fac)).body;
  assert.deepEqual(s.units.map((u) => u.title), ['Unit Two', 'Unit One']);
  assert.equal(s.units[1].topics.length, 3);

  // not published yet: invisible in the catalogue, cannot be enrolled in, cannot be opened
  assert.equal((await call('GET', `/courses/${cid}`, null, stu)).status, 404);
  assert.ok(!(await call('GET', '/courses/catalog', null, stu)).body.courses.some((x) => x.id === cid));
  assert.equal((await call('POST', `/courses/${cid}/enrol`, {}, stu)).status, 404);
  assert.equal((await call('PUT', `/author/courses/${cid}/publish`, { published: true }, other)).status, 403);   // only the owner publishes
  assert.equal((await call('PUT', `/author/courses/${unassigned}/publish`, { published: true }, fac)).status, 400); // ...and only with content (it has a unit but no topic)
  assert.equal((await call('PUT', `/author/courses/${cid}/publish`, { published: true }, fac)).status, 200);
  const listed = (await call('GET', '/courses/catalog', null, stu)).body.courses.find((x) => x.id === cid); // the IT student sees a CSE subject
  assert.ok(listed); assert.equal(listed.enrolled, false);
  assert.equal((await raw('POST', `/courses/${cid}/enrol`, JSON.stringify({}), 'application/json', (await login('FAC1001')).token)).status, 403); // faculty do not enrol
  assert.equal((await call('POST', `/courses/${cid}/enrol`, {}, stu)).status, 200);
  assert.equal((await call('POST', `/courses/${cid}/enrol`, {}, stu)).status, 200); // idempotent
  assert.equal((await call('GET', '/courses/catalog', null, stu)).body.courses.find((x) => x.id === cid).enrolled, true);
  const c = (await call('GET', `/courses/${cid}`, null, stu)).body.course;
  assert.equal(c.units[0].unlocked, true);
  assert.equal(c.units[1].unlocked, false); // Unit Two is first and unfinished, so Unit One stays locked
  assert.equal((await raw('GET', `/topics/${pdf}/file`, undefined, 'application/json', stu)).status, 403); // locked unit: no download
  assert.equal((await call('DELETE', `/author/units/${u2}`, null, fac)).status, 200);
  assert.equal((await raw('GET', `/topics/${pdf}/file`, undefined, 'application/json', stu)).status, 200);
  assert.equal((await call('POST', `/topics/${note}/complete`, {}, stu)).status, 200);
  // the owner sees the scholars of the course (any department) with their progress; a different faculty member cannot
  const sc = (await call('GET', `/mentoring/courses/${cid}/scholars`, null, fac)).body;
  const mine = sc.scholars.find((x) => x.regId === 'VA22IT2011');
  assert.ok(mine); assert.equal(mine.done, 1); assert.ok(mine.progress > 0); assert.deepEqual(mine.depts, ['IT']);
  assert.equal(sc.summary.enrolled, 1);
  assert.equal((await call('GET', `/mentoring/courses/${cid}/scholars`, null, other)).status, 403);
  assert.equal((await call('GET', `/mentoring/courses/${cid}/scholars`, null, stu)).status, 403);
  // the owner can open one scholar's progress (only this course), although the student is not assigned to them
  const who = (await call('GET', '/users?q=VA22IT2011', null, (await login('ADMIN01')).token)).body.rows[0];
  const det = (await call('GET', `/mentoring/students/${who.id}`, null, fac)).body;
  assert.equal(det.student.assigned, false); assert.ok(det.courses.every((x) => x.mine) && det.courses.some((x) => x.id === cid)); // only the faculty's own courses are shown
  // unpublishing hides it from the catalogue but keeps the student's access
  assert.equal((await call('PUT', `/author/courses/${cid}/publish`, { published: false }, fac)).status, 200);
  assert.ok(!(await call('GET', '/courses/catalog', null, (await login('VA22ECE3005')).token)).body.courses.some((x) => x.id === cid));
  assert.equal((await call('GET', `/courses/${cid}`, null, stu)).status, 200);
  assert.equal((await call('DELETE', `/author/topics/${note}`, null, fac)).status, 200);
});

test('quiz authoring and reports', async () => {
  const fac = (await login('FAC1001')).token, stu = (await login('VA22CSE1047')).token;
  const q = await call('POST', '/author/tests', { courseId: 'c2', title: 'Unit 1 Quick Quiz', durationSec: 600, minSubmitSec: 30, status: 'upcoming' }, fac);
  assert.equal(q.status, 201);
  const qid = q.body.id;
  assert.equal((await call('POST', `/author/tests/${qid}/questions`, { q: 'Pick one', options: ['a', 'b'], answer: 5 }, fac)).status, 400);
  assert.equal((await call('POST', `/author/tests/${qid}/questions`, { q: 'Which is LIFO?', options: ['Stack', 'Queue'], answer: 0 }, fac)).status, 201);
  assert.equal((await call('GET', `/author/tests/${qid}/bank`, null, fac)).body.questions.length, 1);
  assert.equal((await call('GET', `/author/tests/${qid}/bank`, null, stu)).status, 403);
  assert.equal((await call('GET', '/author/tests', null, fac)).body.tests.find((t) => t.id === qid).marks, 1);

  assert.equal((await call('GET', '/attendance/c2/roster', null, fac)).status, 404); // manual attendance no longer exists
  const day = new Date().toISOString().slice(0, 10);
  const att = (await call('GET', `/reports/attendance?from=${day}&to=${day}`, null, fac)).body;
  assert.equal(att.columns[4], 'Days present');
  const hours = (await call('GET', '/reports/active-hours', null, fac)).body;
  assert.equal(hours.columns[3], 'Active hours');
  assert.ok(hours.rows.length >= 8);
  assert.equal((await call('GET', '/reports/quiz-results', null, fac)).status, 200);
});

test('proctoring photos: 3 max per attempt, faculty review, admin backup and clear', async () => {
  const stu = (await login('VA22CSE1047')).token, fac = (await login('FAC1001')).token, admin = (await login('ADMIN01')).token;
  await call('DELETE', '/tests/t1/attempt', null, stu);
  const att = (await call('POST', '/tests/t1/attempts', { camOk: true }, stu)).body.attempt;
  const jpg = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(900, 7)]);
  assert.equal((await raw('POST', `/attempts/${att.id}/captures`, Buffer.from('nope'), 'image/jpeg', stu)).status, 400);
  for (let i = 1; i <= 3; i++) assert.equal((await raw('POST', `/attempts/${att.id}/captures`, jpg, 'image/jpeg', stu, { 'x-reason': 'No face detected' })).body.n, i);
  assert.equal((await raw('POST', `/attempts/${att.id}/captures`, jpg, 'image/jpeg', stu)).body.stored, false);
  assert.equal((await raw('POST', `/attempts/${att.id}/captures`, jpg, 'image/jpeg', fac)).status, 403);

  const mine = (await call('GET', '/proctor/review', null, fac)).body.attempts.find((a) => a.attemptId === att.id);
  assert.equal(mine.captures.length, 3);
  assert.equal((await raw('GET', `/proctor/photos/${mine.captures[0].id}`, undefined, 'application/json', fac)).status, 200);
  assert.equal((await call('GET', '/admin/proctor', null, fac)).status, 403);
  assert.ok((await call('GET', '/admin/proctor', null, admin)).body.photos >= 3);
  const zip = await raw('GET', '/admin/proctor/backup', undefined, 'application/json', admin);
  assert.equal(zip.status, 200);
  assert.ok(zip.ct.includes('zip'));
  assert.equal(zip.body.subarray(0, 2).toString(), 'PK');
  assert.ok((await call('POST', '/admin/proctor/clear', { olderThanDays: 0 }, admin)).body.deleted >= 3);
  assert.equal((await call('GET', '/admin/proctor', null, admin)).body.photos, 0);
  await call('DELETE', '/tests/t1/attempt', null, stu);
});

test('attendance is automatic: present after the admin-set minutes online', async () => {
  const stu = await login('VA22CSE1047'), admin = (await login('ADMIN01')).token;
  assert.equal((await call('POST', '/presence/ping', {}, admin)).status, 403); // only students send heartbeats
  const set = (m) => call('PUT', '/admin/settings', { videoThresholdPct: 90, unitUnlockPct: 90, attendanceThresholdPct: 75, attendanceMinMinutes: m }, admin);
  assert.equal((await set(0)).status, 400);
  assert.equal((await set(1)).status, 200);
  await db.query('UPDATE activity_days SET present = 0, online_sec = 0, last_ping = NULL WHERE student_id = ? AND day = CURDATE()', [stu.user.id]);
  const first = (await call('POST', '/presence/ping', {}, stu.token)).body;
  assert.equal(first.present, false);
  assert.equal(first.needSec, 60);
  await db.query('UPDATE activity_days SET last_ping = NOW() - INTERVAL 100 SECOND WHERE student_id = ? AND day = CURDATE()', [stu.user.id]);
  const second = (await call('POST', '/presence/ping', {}, stu.token)).body;
  assert.equal(second.present, true);
  assert.ok((await call('GET', '/auth/me', null, stu.token)).body.user.attendance > 0);
  await set(10);
});

test('attendance is counted from the day the account was created, over real college days (a day nobody attended still counts)', async () => {
  const admin = (await login('ADMIN01')).token;
  const settings = (workingDays, mins = 1) => call('PUT', '/admin/settings', { videoThresholdPct: 90, unitUnlockPct: 90, attendanceThresholdPct: 75, attendanceMinMinutes: mins, workingDays }, admin);
  const waitFor = async (fn, ms = 6000) => { const end = Date.now() + ms; let v; while (Date.now() < end) { v = await fn(); if (v) return v; await new Promise((r) => setTimeout(r, 150)); } return v; };
  const figure = async (id) => (await db.one('SELECT attendance FROM students WHERE id = ?', [id])).attendance;
  assert.equal((await settings(4)).status, 400, 'the working week is 5, 6 or 7 days');
  assert.equal((await settings(7)).status, 200); // every day is a college day, so the test does not depend on the weekday it runs on
  const stamp = String(Date.now()).slice(-6);
  const mk = async (regId, roles, backDays) => {
    const made = await call('POST', '/users', { regId, name: 'Calendar ' + regId, roles, departmentIds: [1], year: 2 }, admin);
    assert.equal(made.status, 201, JSON.stringify(made.body));
    const id = (await db.one('SELECT id FROM students WHERE reg_id = ?', [regId])).id;
    await db.query('UPDATE students SET created_at = NOW() - INTERVAL ? DAY WHERE id = ?', [backDays, id]);
    return id;
  };
  // accounts made by the admin start on the default password and may only change it: do that first, as a person would
  const passwords = new Map();
  const sign = async (regId) => {
    if (passwords.has(regId)) return (await call('POST', '/auth/login', { regId, password: passwords.get(regId) })).body.token;
    const t = (await call('POST', '/auth/login', { regId, password: 'Srivasavi@123' })).body.token;
    const changed = await call('POST', '/auth/change-password', { currentPassword: 'Srivasavi@123', newPassword: 'Veda@12345' }, t);
    assert.equal(changed.status, 200, JSON.stringify(changed.body));
    passwords.set(regId, 'Veda@12345');
    return changed.body.token;
  };
  const present = async (tok, id) => {
    await call('POST', '/presence/ping', {}, tok);
    await db.query('UPDATE activity_days SET last_ping = NOW() - INTERVAL 100 SECOND WHERE student_id = ? AND day = CURDATE()', [id]);
    return (await call('POST', '/presence/ping', {}, tok)).body;
  };

  // created 3 days ago, never came, then shows up today: 1 present of (3 missed days + today) = 25 %, not 100 %
  const old = await mk('CA' + stamp, ['student'], 3);
  assert.equal(await figure(old), null, 'no figure until a college day is counted');
  await waitFor(async () => (await db.one("SELECT COUNT(*) n FROM college_days WHERE day = CURDATE() - INTERVAL 3 DAY")).n > 0); // calendar follows the working-week setting
  assert.equal((await present(await sign('CA' + stamp), old)).present, true);
  assert.equal(Number(await figure(old)), 25);

  // created today and present today: 100 %. Created today and not present yet: still no figure (nothing counted against them)
  const fresh = await mk('CB' + stamp, ['student'], 0), idle = await mk('CC' + stamp, ['student'], 0);
  assert.equal((await present(await sign('CB' + stamp), fresh)).present, true);
  assert.equal(Number(await figure(fresh)), 100);
  assert.equal(await figure(idle), null);

  // a declared holiday is not a college day: yesterday off => 1 present of (2 missed days + today)
  const yesterday = new Date(Date.now() - 864e5).toISOString().slice(0, 10);
  assert.equal((await call('POST', '/admin/holidays', { day: yesterday, label: 'Test holiday' }, admin)).status, 201);
  assert.equal(Number(await waitFor(async () => { const v = await figure(old); return Number(v) === 33.33 ? v : null; })), 33.33);
  assert.equal((await call('POST', '/admin/holidays', { day: 'tomorrow' }, admin)).status, 400);
  assert.ok((await call('GET', '/admin/holidays', null, admin)).body.holidays.some((h) => h.day === yesterday));
  assert.equal((await call('DELETE', '/admin/holidays/' + yesterday, null, admin)).status, 200);
  assert.equal(Number(await waitFor(async () => { const v = await figure(old); return Number(v) === 25 ? v : null; })), 25);
  const stu = (await login('VA22CSE1047')).token;
  assert.equal((await call('POST', '/admin/holidays', { day: yesterday }, stu)).status, 403);

  // attendance and the guardian's number belong to students only
  const staff = await mk('CD' + stamp, ['faculty'], 5);
  assert.equal(await figure(staff), null, 'staff never get an attendance figure');
  assert.equal((await db.one('SELECT guardian_phone g FROM student_profiles WHERE student_id = ?', [staff])).g, '');
  assert.equal((await db.one('SELECT guardian_phone g FROM student_profiles WHERE student_id = ?', [old])).g, '0000000000');
  const body = { email: 'x@y.com', phone: '9876543210', emergencyName: 'Parent', emergencyPhone: '9876543211', bio: '' };
  const ft = await sign('CD' + stamp);
  const fp = await call('PUT', '/profile', body, ft);
  assert.equal(fp.status, 200, 'staff need no guardian number: ' + JSON.stringify(fp.body));
  assert.equal(fp.body.user.guardianPhone, '');
  assert.equal((await call('PUT', '/profile', { ...body, guardianPhone: '9876543299' }, ft)).body.user.guardianPhone, '', 'a guardian number sent for staff is ignored');
  assert.equal((await call('PUT', '/profile/alerts', { sms: true, email: true, threshold: 80 }, ft)).status, 403, 'attendance alerts are for students');
  const st = await sign('CA' + stamp);
  assert.equal((await call('PUT', '/profile', body, st)).status, 400, 'a student must give the guardian number');
  assert.equal((await call('PUT', '/profile', { ...body, guardianPhone: '9876543299' }, st)).status, 200);
  assert.equal((await call('PUT', '/profile/alerts', { sms: true, email: false, threshold: 80 }, st)).status, 200);
  assert.equal((await settings(6, 10)).status, 200);
});

// closing the pool here (not at the end of one test) means a failing assertion cannot leave the process hanging
test.after(() => db.pool.end());
