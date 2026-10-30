// Departments, faculty <-> student assignment (HOD bulk upload), progress screens for faculty, cross-branch enrolment, account deletion.
// Same prerequisites as api.test.js (API running, freshly seeded database).
const test = require('node:test');
const assert = require('node:assert/strict');

const BASE = process.env.API_URL || 'http://localhost:4000/api';
const call = async (method, path, body, tok) => {
  const res = await fetch(BASE + path, { method, headers: { 'content-type': 'application/json', ...(tok ? { authorization: `Bearer ${tok}` } : {}) }, body: body ? JSON.stringify(body) : undefined });
  const text = await res.text();
  return { status: res.status, body: text ? JSON.parse(text) : null };
};
const login = async (regId, pw = 'veda@123') => (await call('POST', '/auth/login', { regId, password: pw })).body;
const stamp = String(Date.now()).slice(-5);
const deptId = async (tok, code) => (await call('GET', '/meta/departments', null, tok)).body.departments.find((d) => d.code === code).id;

test('departments: Admin, Principal and Management manage them; HOD and students cannot', async () => {
  const [admin, mgt, hod, stu] = await Promise.all(['ADMIN01', 'MGT001', 'HOD001', 'VA22CSE1047'].map(async (r) => (await login(r)).token));
  assert.equal((await call('GET', '/departments', null, stu)).status, 403);
  assert.equal((await call('POST', '/departments', { code: `X${stamp}`, name: 'Not allowed' }, hod)).status, 403);
  const made = await call('POST', '/departments', { code: `QA${stamp}`, name: 'QA Department' }, mgt);
  assert.equal(made.status, 201);
  assert.equal((await call('POST', '/departments', { code: `QA${stamp}`, name: 'Again' }, admin)).status, 409);
  assert.equal((await call('POST', '/departments', { code: 'a b', name: 'Bad code' }, admin)).status, 400);
  assert.equal((await call('PUT', `/departments/${made.body.id}`, { code: `QA${stamp}`, name: 'QA Department renamed' }, admin)).status, 200);
  const list = (await call('GET', '/departments', null, hod)).body.departments;
  assert.ok(list.find((d) => d.id === made.body.id && d.name === 'QA Department renamed'));
  assert.equal((await call('DELETE', `/departments/${made.body.id}`, null, hod)).status, 403);
  assert.equal((await call('DELETE', `/departments/${made.body.id}`, null, mgt)).status, 200);
  const refused = await call('DELETE', `/departments/${list.find((d) => d.code === 'CSE').id}`, null, admin); // CSE still has people and subjects
  assert.equal(refused.status, 409);
  assert.match(refused.body.error.message, /still has/);
});

test('there are no sections any more: the API has no such routes and users carry no section', async () => {
  const admin = (await login('ADMIN01')).token;
  assert.equal((await call('GET', '/sections', null, admin)).status, 404);
  assert.equal((await call('PUT', '/author/courses/c2/sections', { sections: ['CSE-B'] }, (await login('FAC1001')).token)).status, 404);
  const cse = await deptId(admin, 'CSE');
  const r = await call('POST', '/users', { regId: `NOS${stamp}`, name: 'No Section', roles: ['student'], departmentIds: [cse], section: 'CSE-B', year: 2 }, admin);
  assert.equal(r.status, 201);
  assert.equal(r.body.user.section, undefined);
  const row = (await call('GET', `/users?q=NOS${stamp}`, null, admin)).body.rows[0];
  assert.equal(row.section, undefined);
  assert.equal(row.courses, 0, 'a new student is enrolled in nothing until they enrol');
  const me = (await call('GET', '/auth/me', null, (await login('VA22CSE1047')).token)).body.user;
  assert.equal(me.section, undefined);
  assert.equal(me.departmentCode, 'CSE');
  assert.equal((await call('DELETE', `/users/${r.body.user.id}`, null, admin)).status, 200);
});

test('HOD assigns students to faculty by bulk upload; scope, role and duplicate rules apply', async () => {
  const [admin, hod, fac, other] = await Promise.all(['ADMIN01', 'HOD001', 'FAC1001', 'FAC1003'].map(async (r) => (await login(r)).token)); // HOD001 heads CSE + IT
  const cse = await deptId(admin, 'CSE'), ece = await deptId(admin, 'ECE');
  const mk = async (tag, dep, roles = ['student']) => { const r = await call('POST', '/users', { regId: `AS${stamp}${tag}`, name: `Assign ${tag}`, roles, departmentIds: [dep] }, admin); assert.equal(r.status, 201); return r.body.user; };
  const s1 = await mk('A', cse), s2 = await mk('B', cse), eceStu = await mk('E', ece), notStudent = await mk('F', cse, ['faculty']);
  const f1 = (await call('GET', '/users?q=FAC1001', null, admin)).body.rows[0];

  assert.equal((await call('POST', '/mentoring/assign', { rows: [{ facultyId: 'FAC1001', studentId: s1.regId }] }, fac)).status, 403);                 // faculty cannot assign
  assert.equal((await call('POST', '/mentoring/assign', { rows: [{ facultyId: 'FAC1001', studentId: s1.regId }] }, (await login('VA22CSE1047')).token)).status, 403);
  assert.equal((await call('POST', '/mentoring/assign', { rows: [] }, hod)).status, 400);

  const before = (await call('GET', '/mentoring/faculty', null, hod)).body.faculty;
  assert.ok(before.some((f) => f.regId === 'FAC1001') && !before.some((f) => f.regId === 'FAC1004'), 'an HOD lists only the faculty of their own departments');
  const startCount = before.find((f) => f.regId === 'FAC1001').students;

  const res = (await call('POST', '/mentoring/assign', { rows: [
    { facultyId: 'fac1001', studentId: s1.regId.toLowerCase() },   // ok (case does not matter)
    { facultyId: 'FAC1001', studentId: s2.regId },                 // ok
    { facultyId: 'FAC1001', studentId: s2.regId },                 // duplicate inside the file
    { facultyId: 'FAC1001', studentId: 'NOSUCH999' },              // unknown student
    { facultyId: 'NOFAC', studentId: s1.regId },                   // unknown faculty
    { facultyId: 'FAC1001', studentId: notStudent.regId },         // not a student
    { facultyId: s1.regId, studentId: s2.regId },                  // not faculty
    { facultyId: 'FAC1001', studentId: eceStu.regId },             // student outside the HOD's departments
    { facultyId: 'FAC1004', studentId: s1.regId },                 // faculty outside the HOD's departments
    { facultyId: '', studentId: s1.regId },                        // missing id
  ] }, hod)).body;
  assert.equal(res.created, 2);
  assert.equal(res.errors.length, 8);
  assert.deepEqual(res.errors.map((e) => e.row), [4, 5, 6, 7, 8, 9, 10, 11]);
  assert.match(res.errors.find((e) => e.studentId === eceStu.regId).message, /outside your departments/);

  const again = (await call('POST', '/mentoring/assign', { rows: [{ facultyId: 'FAC1001', studentId: s1.regId }, { facultyId: 'FAC1001', studentId: s2.regId }] }, hod)).body;
  assert.equal(again.created, 0); assert.equal(again.existing, 2);
  assert.equal((await call('GET', '/mentoring/faculty', null, hod)).body.faculty.find((f) => f.regId === 'FAC1001').students, startCount + 2);
  assert.ok((await call('GET', `/mentoring/faculty/${f1.id}/students`, null, hod)).body.students.some((s) => s.regId === s1.regId));
  assert.equal((await call('GET', `/mentoring/faculty/${f1.id}/students`, null, fac)).status, 403);

  // the faculty member sees them with progress; another faculty member does not
  const mine = (await call('GET', '/mentoring/students', null, fac)).body.students;
  const row = mine.find((s) => s.regId === s1.regId);
  assert.ok(row); assert.equal(row.progress, 0); assert.equal(row.courses, 0);
  assert.ok(mine.some((s) => s.regId === 'VA22CSE1047'), 'seeded assignments are there too');
  assert.ok(!(await call('GET', '/mentoring/students', null, other)).body.students.some((s) => s.regId === s1.regId));
  assert.equal((await call('GET', `/mentoring/students/${s1.id}`, null, other)).status, 403);
  assert.equal((await call('GET', `/mentoring/students/${s1.id}`, null, (await login('VA22CSE1047')).token)).status, 403);
  const detail = (await call('GET', `/mentoring/students/${s1.id}`, null, fac)).body;
  assert.equal(detail.student.assigned, true); assert.equal(detail.courses.length, 0);

  // the student enrols in a course of another branch and the mentor sees the progress
  const first = (await login(s1.regId, 'Srivasavi@123')).token; // new accounts start on the default password and must replace it
  const stuTok = (await call('POST', '/auth/change-password', { currentPassword: 'Srivasavi@123', newPassword: 'Student-own-pass1' }, first)).body.token;
  assert.equal((await call('POST', '/courses/c2/enrol', {}, stuTok)).status, 200);
  const prog = (await call('GET', `/mentoring/students/${s1.id}`, null, fac)).body.courses;
  assert.equal(prog.length, 1); assert.equal(prog[0].id, 'c2'); assert.equal(prog[0].progress, 0);

  // removing an assignment
  assert.equal((await call('DELETE', `/mentoring/faculty/${f1.id}/students/${s2.id}`, null, hod)).status, 200);
  assert.ok(!(await call('GET', '/mentoring/students', null, fac)).body.students.some((s) => s.regId === s2.regId));
  for (const u of [s1, s2, eceStu, notStudent]) assert.equal((await call('DELETE', `/users/${u.id}`, null, admin)).status, 200); // assignments go with the person
});

test('deleting a user: refused for yourself and out-of-scope people; ends their token and unassigns their subjects', async () => {
  const [admin, hod] = await Promise.all(['ADMIN01', 'HOD001'].map(async (r) => (await login(r)).token));
  const cse = await deptId(admin, 'CSE');
  const adminId = (await call('GET', '/users?q=ADMIN01', null, admin)).body.rows[0].id;
  assert.equal((await call('DELETE', `/users/${adminId}`, null, admin)).status, 400);   // yourself
  assert.equal((await call('DELETE', `/users/${adminId}`, null, hod)).status, 403);     // an HOD cannot manage admins

  const f = await call('POST', '/users', { regId: `DEL${stamp}`, name: 'To Be Deleted', roles: ['faculty'], departmentIds: [cse] }, admin);
  assert.equal(f.status, 201);
  const tok = (await login(f.body.user.regId, f.body.temporaryPassword)).token;
  const subj = await call('POST', '/subjects', { title: 'Orphan subject', code: `OR${stamp}`, departmentId: cse, facultyId: f.body.user.id }, hod);
  assert.equal(subj.status, 201);
  assert.equal((await call('GET', '/auth/me', null, tok)).status, 200);

  assert.equal((await call('DELETE', `/users/${f.body.user.id}`, null, hod)).status, 200); // HOD of CSE may delete CSE faculty
  assert.equal((await call('GET', '/auth/me', null, tok)).status, 401);                    // the open session ends at once
  assert.equal((await call('POST', '/auth/login', { regId: f.body.user.regId, password: f.body.temporaryPassword })).status, 401);
  assert.equal((await call('GET', `/users?q=DEL${stamp}`, null, admin)).body.total, 0);
  const subjects = (await call('GET', '/subjects', null, admin)).body.subjects;
  assert.equal(subjects.find((s) => s.id === subj.body.id).facultyId, null);
  assert.equal((await call('DELETE', '/users/99999999', null, admin)).status, 404);
});
