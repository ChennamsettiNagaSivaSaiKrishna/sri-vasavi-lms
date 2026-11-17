// Admin bulk tools: delete many users, change fields of many users at once, edit / hide / delete subjects one by one and in bulk.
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

test('bulk update of users: preview first, then apply; roles, departments, year, status and the text fields; permissions and scope', async () => {
  const admin = (await login('ADMIN01')), hod = (await login('HOD001')).token, fac = (await login('FAC1001')).token;
  const depts = (await call('GET', '/meta/departments', null, admin.token)).body.departments;
  const cse = depts.find((d) => d.code === 'CSE'), ece = depts.find((d) => d.code === 'ECE');
  const mk = async (tag, dept, year) => (await call('POST', '/users', { regId: `BU${tag}${stamp}`, name: `Bulk ${tag}`, roles: ['student'], departmentIds: [dept.id], year }, admin.token)).body.user;
  const [a, b, c] = [await mk('A', cse, 1), await mk('B', cse, 1), await mk('C', cse, 2)];
  const outsider = await mk('O', ece, 1);                       // an HOD of CSE / IT must not be able to touch an ECE student
  const find = async (u) => (await call('GET', `/users?q=${u.regId}`, null, admin.token)).body.rows.find((r) => r.id === u.id);
  const upd = (ids, changes, extra = {}, tok = admin.token) => call('POST', '/users/bulk-update', { ids, changes, ...extra }, tok);

  // preview: nothing is written
  let r = await upd([a.id, b.id, c.id], { year: 3 }, { dryRun: true });
  assert.equal(r.status, 200);
  assert.deepEqual(r.body.summary, { change: 3, unchanged: 0, skipped: 0 });
  assert.deepEqual(r.body.results[0].changes, [{ field: 'Year', from: 'Year 1', to: 'Year 3' }]);
  assert.equal((await find(a)).year, 1, 'a preview changes nothing');
  // apply
  r = await upd([a.id, b.id, c.id], { year: 3 });
  assert.deepEqual(r.body.summary, { change: 3, unchanged: 0, skipped: 0 });
  assert.equal((await find(a)).year, 3);
  // the same again: nobody changes
  assert.deepEqual((await upd([a.id, b.id], { year: 3 })).body.summary, { change: 0, unchanged: 2, skipped: 0 });
  // several fields at once: departments (add ECE), advisor, batch
  r = await upd([a.id, b.id], { departments: { mode: 'add', ids: [ece.id] }, advisor: 'Dr. Iyer', batch: '2022-26' });
  assert.deepEqual(r.body.summary, { change: 2, unchanged: 0, skipped: 0 });
  assert.deepEqual(r.body.results[0].changes.map((x) => x.field).sort(), ['Advisor', 'Batch', 'Departments']);
  const fa = await find(a);
  assert.deepEqual([...fa.depts].sort(), ['CSE', 'ECE']);
  // remove all departments / roles: refused per person, with the reason
  r = await upd([a.id], { departments: { mode: 'remove', ids: [cse.id, ece.id] } });
  assert.equal(r.body.results[0].status, 'skipped'); assert.match(r.body.results[0].reason, /at least one department/);
  r = await upd([a.id], { roles: { add: [], remove: ['student'] } });
  assert.equal(r.body.results[0].status, 'skipped'); assert.match(r.body.results[0].reason, /at least one role/);
  // add a role; year then applies only to students (a faculty-only person ignores it)
  r = await upd([b.id], { roles: { add: ['faculty'], remove: [] } });
  assert.equal(r.body.results[0].status, 'updated');
  assert.deepEqual([...(await find(b)).roles].sort(), ['faculty', 'student']);
  // deactivate and reactivate
  assert.equal((await upd([c.id], { active: false })).body.results[0].status, 'updated');
  assert.equal((await find(c)).active, false);
  assert.equal((await upd([c.id], { active: true })).body.results[0].status, 'updated');
  // yourself: no deactivating, no removing your own role
  const self = await upd([admin.user.id], { active: false });
  assert.match(self.body.results[0].reason, /own account/);
  assert.match((await upd([admin.user.id], { roles: { add: [], remove: ['admin'] } })).body.results[0].reason, /own active role/);
  // permissions and scope
  assert.equal((await upd([a.id], { year: 2 }, {}, fac)).status, 403, 'faculty cannot');
  const h = await upd([a.id, outsider.id], { year: 2 }, {}, hod);
  assert.equal(h.status, 200);
  assert.equal(h.body.results.find((x) => x.id === outsider.id).status, 'skipped', 'an HOD cannot change a student outside their departments');
  assert.match(h.body.results.find((x) => x.id === outsider.id).reason, /outside your departments/);
  assert.equal((await upd([a.id], { departments: { mode: 'add', ids: [ece.id + 100] } }, {}, hod)).status, 400);
  // validation
  assert.equal((await upd([], { year: 2 })).status, 400);
  assert.equal((await upd(Array.from({ length: 501 }, (_, i) => i + 1), { year: 2 })).status, 400);
  assert.equal((await upd([a.id], {})).status, 400);
  assert.equal((await upd([a.id], { year: 7 })).status, 400);
  assert.equal((await upd([a.id], { roles: { add: ['wizard'], remove: [] } })).status, 400);
  assert.equal((await upd([a.id], { active: 'yes' })).status, 400);
  assert.equal((await upd([a.id], { advisor: 'x'.repeat(200) })).status, 400);
});

test('bulk delete of users: the impact is shown first; yourself and the last administrator are never deleted; permissions', async () => {
  const admin = (await login('ADMIN01')), fac = (await login('FAC1001')).token;
  const cse = (await call('GET', '/meta/departments', null, admin.token)).body.departments.find((d) => d.code === 'CSE');
  const people = [];
  for (let i = 0; i < 6; i++) people.push((await call('POST', '/users', { regId: `BD${i}${stamp}`, name: `Bulk delete ${i}`, roles: ['student'], departmentIds: [cse.id], year: 1 }, admin.token)).body.user);
  const ids = people.map((p) => p.id);
  const gone = async (p) => (await call('GET', `/users?q=${p.regId}`, null, admin.token)).body.rows.some((r) => r.id === p.id);
  // impact: yourself is skipped with the reason
  const imp = await call('POST', '/users/bulk-impact', { ids: [...ids, admin.user.id] }, admin.token);
  assert.equal(imp.status, 200);
  assert.equal(imp.body.deletable, 6); assert.equal(imp.body.students, 6); assert.equal(imp.body.staff, 0);
  assert.equal(imp.body.skipped.length, 1); assert.match(imp.body.skipped[0].reason, /own account/);
  assert.equal(imp.body.people.length, 6); assert.ok(imp.body.people[0].name);
  assert.ok('progress' in imp.body.counts && 'attempts' in imp.body.counts && 'certificates' in imp.body.counts && 'messages' in imp.body.counts && 'subjects' in imp.body.counts);
  assert.equal(await gone(people[0]), true, 'the impact view deletes nothing');
  // a faculty member who is a subject owner: the subject count shows it
  const facRow = (await call('GET', '/users?q=FAC1001', null, admin.token)).body.rows[0];
  assert.ok((await call('POST', '/users/bulk-impact', { ids: [facRow.id] }, admin.token)).body.counts.subjects >= 1, 'subjects they teach would become unassigned');
  assert.equal((await call('POST', '/users/bulk-impact', { ids }, fac)).status, 403);
  assert.equal((await call('POST', '/users/bulk-delete', { ids }, fac)).status, 403);
  // delete the six plus yourself plus an id that does not exist
  const del = await call('POST', '/users/bulk-delete', { ids: [...ids, admin.user.id, 99999999] }, admin.token);
  assert.equal(del.status, 200);
  assert.equal(del.body.deleted, 6); assert.equal(del.body.skipped, 2);
  assert.match(del.body.results.find((r) => r.id === admin.user.id).reason, /own account/);
  assert.match(del.body.results.find((r) => r.id === 99999999).reason, /Not found/);
  for (const p of people) assert.equal(await gone(p), false);
  // the same ids again: nothing left to delete, nothing breaks
  const again = await call('POST', '/users/bulk-delete', { ids }, admin.token);
  assert.equal(again.body.deleted, 0); assert.equal(again.body.skipped, 6);
  // the last administrator can never be removed: a second admin is created, then both are asked for from the first
  const second = (await call('POST', '/users', { regId: `BDADM${stamp}`, name: 'Second admin', roles: ['admin'], departmentIds: [cse.id] }, admin.token)).body.user;
  const adminsBefore = (await call('GET', '/users?role=admin', null, admin.token)).body.rows;
  assert.ok(adminsBefore.length >= 2);
  const everyAdmin = await call('POST', '/users/bulk-delete', { ids: adminsBefore.map((x) => x.id) }, admin.token);
  assert.ok((await call('GET', '/users?role=admin', null, admin.token)).body.rows.length >= 1, 'at least one administrator remains');
  assert.equal(everyAdmin.body.results.find((r) => r.id === admin.user.id).status, 'skipped');
  assert.equal((await call('POST', '/users/bulk-delete', { ids: [] }, admin.token)).status, 400);
  assert.equal((await call('POST', '/users/bulk-delete', { ids: Array.from({ length: 501 }, (_, i) => i + 1) }, admin.token)).status, 400);
  void second;
});

test('subjects: edit, move department, hide and show, bulk edit, impact, delete (admin only) with everything that goes with them', async () => {
  const admin = (await login('ADMIN01')).token, hod = (await login('HOD001')).token, fac = (await login('FAC1001')), stu = (await login('VA22CSE1047')).token;
  const depts = (await call('GET', '/meta/departments', null, admin)).body.departments;
  const cse = depts.find((d) => d.code === 'CSE'), ece = depts.find((d) => d.code === 'ECE');
  const mk = async (tag, dept, facultyId) => (await call('POST', '/subjects', { title: `Subject ${tag} ${stamp}`, code: `S${tag}${stamp}`, departmentId: dept.id, facultyId }, admin)).body.id;
  const s1 = await mk('A', cse, fac.user.id), s2 = await mk('B', cse, fac.user.id), s3 = await mk('C', cse, null);
  const row = async (id) => (await call('GET', '/subjects', null, admin)).body.subjects.find((s) => s.id === id);

  // edit one: title and code; a code that is taken is refused
  assert.equal((await call('PUT', `/subjects/${s1}`, { title: `Renamed A ${stamp}`, code: `RA${stamp}` }, admin)).status, 200);
  assert.equal((await row(s1)).title, `Renamed A ${stamp}`);
  assert.equal((await call('PUT', `/subjects/${s2}`, { code: `RA${stamp}` }, admin)).status, 409);
  assert.equal((await call('PUT', `/subjects/${s2}`, { title: 'x' }, admin)).status, 400);
  // the editor sends only what changed: a faculty member from another department cannot be assigned
  assert.equal((await call('PUT', `/subjects/${s3}`, { facultyId: fac.user.id }, admin)).status, 200);
  assert.equal((await row(s3)).facultyId, fac.user.id);
  assert.equal((await call('PUT', `/subjects/${s3}`, { facultyId: null }, admin)).status, 200);
  assert.equal((await row(s3)).facultyId, null);

  // moving to another department unassigns a faculty member who is not in it, and says so in the preview
  let r = await call('POST', '/subjects/bulk-update', { ids: [s2], changes: { departmentId: ece.id }, dryRun: true }, admin);
  assert.equal(r.status, 200);
  assert.deepEqual(r.body.results[0].changes.map((c) => c.field), ['Department', 'Faculty']);
  assert.equal((await row(s2)).departmentId, cse.id, 'a preview changes nothing');
  r = await call('POST', '/subjects/bulk-update', { ids: [s2], changes: { departmentId: ece.id } }, admin);
  assert.equal(r.body.results[0].status, 'updated');
  assert.equal((await row(s2)).departmentId, ece.id); assert.equal((await row(s2)).facultyId, null);

  // hide and show: a subject with no topics cannot be shown; with a topic it can
  r = await call('POST', '/subjects/bulk-update', { ids: [s1, s3], changes: { published: true } }, admin);
  assert.deepEqual(r.body.results.map((x) => x.status), ['skipped', 'skipped']);
  assert.match(r.body.results[0].reason, /at least one topic/);
  const unit = (await call('POST', `/author/courses/${s1}/units`, { title: 'Unit one' }, fac.token)).body.id;
  assert.ok((await call('POST', `/author/units/${unit}/topics`, { title: 'Topic one', type: 'note', body: 'Some notes for the topic.' }, fac.token)).body.id);
  assert.equal((await call('PUT', `/subjects/${s1}`, { published: true }, admin)).status, 200);
  assert.equal((await row(s1)).published, true);
  assert.equal((await call('POST', `/courses/${s1}/enrol`, {}, stu)).status, 200, 'a student enrols in the shown subject');
  // a quiz of the subject, so the impact has something to count
  const quiz = (await call('POST', '/author/tests', { courseId: s1, title: `Quiz ${stamp}`, durationSec: 600, minSubmitSec: 0, status: 'live' }, fac.token)).body;
  assert.ok(quiz.id);

  // hide instead: the subject leaves the catalogue, nobody loses anything
  assert.equal((await call('POST', '/subjects/bulk-update', { ids: [s1], changes: { published: false } }, admin)).body.results[0].status, 'updated');
  assert.equal((await row(s1)).published, false); assert.equal((await row(s1)).students, 1, 'the enrolment is kept');
  assert.equal((await call('POST', '/subjects/bulk-update', { ids: [s1], changes: { published: false } }, admin)).body.results[0].status, 'unchanged');
  await call('PUT', `/subjects/${s1}`, { published: true }, admin);

  // permissions and scope
  assert.equal((await call('POST', '/subjects/impact', { ids: [s1] }, hod)).status, 403, 'only the admin sees the delete impact');
  assert.equal((await call('POST', '/subjects/bulk-delete', { ids: [s1] }, hod)).status, 403);
  assert.equal((await call('DELETE', `/subjects/${s1}`, null, fac.token)).status, 403);
  assert.equal((await call('POST', '/subjects/bulk-update', { ids: [s2], changes: { published: false } }, hod)).body.results[0].status, 'skipped', 'an HOD of CSE / IT cannot change an ECE subject');
  assert.equal((await call('POST', '/subjects/bulk-update', { ids: [], changes: { published: false } }, admin)).status, 400);
  assert.equal((await call('POST', '/subjects/bulk-update', { ids: [s1], changes: {} }, admin)).status, 400);

  // impact, then delete
  const imp = (await call('POST', '/subjects/impact', { ids: [s1, s2] }, admin)).body;
  const i1 = imp.subjects.find((s) => s.id === s1);
  assert.equal(i1.enrolled, 1); assert.equal(i1.topics, 1); assert.equal(i1.items, 1); assert.equal(i1.quizzes, 1);
  assert.equal(imp.totals.enrolled, 1); assert.equal(imp.totals.quizzes, 1);
  const del = await call('POST', '/subjects/bulk-delete', { ids: [s1, s2, 'nosuchsubj'] }, admin);
  assert.equal(del.status, 200); assert.equal(del.body.deleted, 2); assert.equal(del.body.skipped, 1);
  assert.equal(await row(s1), undefined); assert.equal(await row(s2), undefined);
  assert.ok(!(await call('GET', '/author/tests', null, fac.token)).body.tests.some((t) => t.id === quiz.id), 'its quiz is gone with it');
  assert.ok(!(await call('GET', '/courses', null, stu)).body.courses.some((c) => c.id === s1), 'and so is the student\'s enrolment');
  // single delete
  assert.equal((await call('DELETE', `/subjects/${s3}`, null, admin)).status, 200);
  assert.equal(await row(s3), undefined);
  assert.equal((await call('DELETE', `/subjects/${s3}`, null, admin)).body.skipped, 1, 'deleting it again reports it as not found');
});

test('deleted users: hidden and locked out but kept; the Deleted users list; restore brings them back as they were; delete for good is admin-only', async () => {
  const admin = (await login('ADMIN01')), hod = (await login('HOD001')).token, fac = (await login('FAC1001')).token;
  const depts = (await call('GET', '/meta/departments', null, admin.token)).body.departments;
  const cse = depts.find((d) => d.code === 'CSE'), ece = depts.find((d) => d.code === 'ECE');
  const mk = async (tag, roles, dept) => (await call('POST', '/users', { regId: `DU${tag}${stamp}`, name: `Deleted ${tag}`, roles, departmentIds: [dept.id], year: roles.includes('student') ? 1 : undefined, password: 'Temp#12345' }, admin.token)).body.user;
  const [a, b, teacher, outsider] = [await mk('A', ['student'], cse), await mk('B', ['student'], cse), await mk('T', ['faculty'], cse), await mk('O', ['student'], ece)];
  const live = async (u) => (await call('GET', `/users?q=${u.regId}`, null, admin.token)).body.rows.find((r) => r.id === u.id);
  const dead = async (u, tok = admin.token) => (await call('GET', `/users/deleted?q=${u.regId}`, null, tok)).body.rows.find((r) => r.id === u.id);
  // a subject taught by the faculty member
  const sid = (await call('POST', '/subjects', { title: `Taught ${stamp}`, code: `DT${stamp}`, departmentId: cse.id, facultyId: teacher.id }, admin.token)).body.id;
  // a deactivated student stays deactivated through a delete and a restore
  assert.equal((await call('PATCH', `/users/${b.id}/active`, { active: false }, admin.token)).status, 200);
  const session = await login(a.regId, 'Temp#12345');
  assert.ok(session.token, 'the new account signs in');

  // delete: gone from the people list, in the deleted list, cannot sign in, old token refused, nothing erased
  const del = await call('POST', '/users/bulk-delete', { ids: [a.id, b.id, teacher.id] }, admin.token);
  assert.equal(del.body.deleted, 3);
  for (const u of [a, b, teacher]) { assert.equal(await live(u), undefined); assert.ok(await dead(u), 'listed under Deleted users'); }
  const row = await dead(a);
  assert.ok(row.deletedAt > 0 && row.deletedBy, 'who deleted them and when');
  assert.deepEqual(row.roles, ['student']);
  assert.equal((await call('POST', '/auth/login', { regId: a.regId, password: 'Temp#12345' })).status, 401, 'a deleted person cannot sign in');
  await new Promise((r) => setTimeout(r, 5200)); // the server re-reads revoked sessions every few seconds
  assert.equal((await call('GET', '/auth/me', null, session.token)).status, 401, 'their open session ended');
  assert.equal((await call('PUT', `/users/${a.id}`, { name: 'x', roles: ['student'], departmentIds: [cse.id] }, admin.token)).status, 404, 'a deleted person cannot be edited');
  assert.equal((await call('PATCH', `/users/${a.id}/active`, { active: true }, admin.token)).status, 404);
  assert.equal((await call('POST', '/users', { regId: a.regId, name: 'Again', roles: ['student'], departmentIds: [cse.id], year: 1 }, admin.token)).status, 409, 'the ID stays reserved');
  const subject = (await call('GET', '/subjects', null, admin.token)).body.subjects.find((s) => s.id === sid);
  assert.equal(subject.facultyId, null, 'the subject they taught is unassigned');

  // permissions and scope: the list follows the same rules as the people list
  assert.equal((await call('GET', '/users/deleted', null, fac)).status, 403);
  assert.equal(await dead(outsider, hod), undefined);
  await call('POST', '/users/bulk-delete', { ids: [outsider.id] }, admin.token);
  assert.equal(await dead(outsider, hod), undefined, 'an HOD never sees a deleted student of another department');
  const hr = await call('POST', '/users/bulk-restore', { ids: [outsider.id, a.id] }, hod);
  assert.equal(hr.body.results.find((r) => r.id === outsider.id).status, 'skipped');
  assert.equal(hr.body.results.find((r) => r.id === a.id).status, 'restored', 'an HOD restores a student of their own department');

  // restore: back in the people list, the same as before (b was deactivated, the teacher gets the subject back), can sign in again
  assert.equal((await call('POST', '/users/bulk-restore', { ids: [b.id, teacher.id, 99999999] }, admin.token)).body.done, 2);
  assert.equal((await live(a)).active, true); assert.equal((await live(b)).active, false, 'a deactivated person comes back deactivated');
  assert.equal((await live(teacher)).active, true);
  assert.equal(await dead(a), undefined);
  assert.equal((await call('GET', '/subjects', null, admin.token)).body.subjects.find((s) => s.id === sid).facultyId, teacher.id, 'the subject is handed back');
  assert.ok((await login(a.regId, 'Temp#12345')).token, 'a restored person signs in with the same password');
  assert.equal((await call('POST', `/users/${a.id}/restore`, null, admin.token)).status, 404, 'restoring somebody who is not deleted is refused');

  // deleting for good: admin only, and only from the Deleted users list
  assert.equal((await call('DELETE', `/users/${a.id}/purge`, null, admin.token)).status, 404, 'a live person cannot be purged');
  await call('POST', '/users/bulk-delete', { ids: [a.id] }, admin.token);
  assert.equal((await call('DELETE', `/users/${a.id}/purge`, null, hod)).status, 403);
  assert.equal((await call('POST', '/users/bulk-purge', { ids: [a.id] }, hod)).status, 403);
  assert.equal((await call('POST', '/users/bulk-purge', { ids: [a.id, outsider.id] }, admin.token)).body.done, 2);
  assert.equal(await dead(a), undefined); assert.equal(await live(a), undefined);
  assert.equal((await call('POST', '/users', { regId: a.regId, name: 'Again', roles: ['student'], departmentIds: [cse.id], year: 1 }, admin.token)).status, 201, 'the ID is free again');
});

test('deleted subjects: hidden everywhere but kept; the Deleted subjects list; restore brings them back as they were; delete for good is admin-only', async () => {
  const admin = (await login('ADMIN01')).token, hod = (await login('HOD001')).token, stu = (await login('VA22CSE1047')).token;
  const mine = (await call('GET', '/courses', null, stu)).body;
  const course = (mine.courses || mine).find((c) => c.id);
  assert.ok(course, 'the demo student is enrolled in a subject');
  const cid = course.id;
  const subjectRow = async () => (await call('GET', '/subjects', null, admin)).body.subjects.find((s) => s.id === cid);
  const deletedRow = async () => (await call('GET', '/subjects/deleted', null, admin)).body.subjects.find((s) => s.id === cid);
  const studentSees = async () => ((await call('GET', '/courses', null, stu)).body.courses || []).some((c) => c.id === cid);
  const before = await subjectRow();
  assert.ok(before); assert.equal(await studentSees(), true); assert.equal(await deletedRow(), undefined);
  const quizzes = async () => (await call('GET', '/author/tests', null, admin)).body.tests.filter((t) => t.courseId === cid);
  const quizzesBefore = (await quizzes()).length;

  // delete (admin): hidden from the subject list, the student's courses, the course page, the catalogue and the quiz lists
  const del = await call('POST', '/subjects/bulk-delete', { ids: [cid] }, admin);
  assert.equal(del.body.deleted, 1);
  assert.equal(await subjectRow(), undefined);
  await new Promise((r) => setTimeout(r, 10500)); // a student's course list is cached for 10 seconds
  assert.equal(await studentSees(), false);
  assert.equal((await call('GET', `/courses/${cid}`, null, stu)).status, 404, 'its course page is gone');
  const cat = (await call('GET', '/courses/catalog?limit=100', null, stu)).body;
  assert.ok(!(cat.rows || cat.courses || []).some((c) => c.id === cid), 'and so is its catalogue entry');
  assert.equal((await quizzes()).length, 0, 'its quizzes are hidden too');
  // ... but nothing was erased: it is in the Deleted subjects list with what a restore brings back
  const d = await deletedRow();
  assert.ok(d && d.deletedAt > 0 && d.deletedBy, 'who deleted it, and when');
  assert.ok(d.enrolled >= 1, 'its enrolments are kept');
  assert.equal(d.quizzes, quizzesBefore);
  // a second delete finds nothing; edits cannot touch a deleted subject; its code stays taken
  assert.equal((await call('POST', '/subjects/bulk-delete', { ids: [cid] }, admin)).body.skipped, 1);
  assert.equal((await call('PUT', `/subjects/${cid}`, { title: 'Edited while deleted' }, admin)).status, 404);
  assert.equal((await call('POST', '/subjects', { title: 'Code reuse', code: before.code, departmentId: before.departmentId }, admin)).status, 409);

  // permissions: only the admin sees the list and restores / purges
  assert.equal((await call('GET', '/subjects/deleted', null, hod)).status, 403);
  assert.equal((await call('POST', '/subjects/bulk-restore', { ids: [cid] }, hod)).status, 403);
  assert.equal((await call('POST', '/subjects/bulk-purge', { ids: [cid] }, hod)).status, 403);
  assert.equal((await call('POST', '/subjects/bulk-restore', { ids: [] }, admin)).status, 400);
  assert.match((await call('POST', '/subjects/bulk-restore', { ids: ['nosuchsubj'] }, admin)).body.results[0].reason, /not in the deleted list/);

  // restore: everything is back as it was (published, assigned, enrolled, with its quizzes)
  const rs = await call('POST', '/subjects/bulk-restore', { ids: [cid] }, admin);
  assert.equal(rs.body.done, 1);
  const after = await subjectRow();
  assert.deepEqual([after.published, after.facultyId, after.students, after.topics], [before.published, before.facultyId, before.students, before.topics]);
  await new Promise((r) => setTimeout(r, 10500));
  assert.equal(await studentSees(), true);
  assert.equal((await call('GET', `/courses/${cid}`, null, stu)).status, 200);
  assert.equal((await quizzes()).length, quizzesBefore);
  assert.equal(await deletedRow(), undefined);

  // delete for good: only from the Deleted subjects list, and it really goes
  const temp = (await call('POST', '/subjects', { title: `Purge me ${stamp}`, code: `PG${stamp}`, departmentId: before.departmentId, facultyId: null }, admin)).body.id;
  assert.equal((await call('POST', '/subjects/bulk-purge', { ids: [temp] }, admin)).body.skipped, 1, 'a live subject cannot be purged');
  await call('POST', '/subjects/bulk-delete', { ids: [temp] }, admin);
  assert.equal((await call('POST', '/subjects/bulk-purge', { ids: [temp] }, admin)).body.done, 1);
  assert.equal((await call('GET', '/subjects/deleted', null, admin)).body.subjects.some((s) => s.id === temp), false);
  assert.equal((await call('POST', '/subjects', { title: `Purge me ${stamp}`, code: `PG${stamp}`, departmentId: before.departmentId }, admin)).status, 201, 'the code is free again');
});

test('every search finds the typed words anywhere: roll number, name, email, phone, department, role (116 finds sai116, ok116ok and 116lkg)', async () => {
  const admin = await login('ADMIN01'), fac = await login('FAC1001');
  const cse = (await call('GET', '/meta/departments', null, admin.token)).body.departments.find((d) => d.code === 'CSE');
  const n = stamp.slice(-3); // three digits that only these people have
  const mk = async (regId, name, extra = {}) => { const r = await call('POST', '/users', { regId, name, roles: ['student'], departmentIds: [cse.id], year: 2, ...extra }, admin.token); assert.equal(r.status, 201, JSON.stringify(r.body)); return r.body.user; };
  const a = await mk(`SAI${n}Z`, 'Search Alpha', { email: `alpha.${n}@example.com` });
  const b = await mk(`OK${n}OK`, 'Search Beta');
  const c = await mk(`${n}LKG`, 'Search Gamma', { phone: '9876501234' });
  const mid = await mk(`MID${n}`, `Mohan ${n} Rao`);
  const letters = stamp.split('').map((d) => String.fromCharCode(65 + Number(d))).join('');
  const outsider = await mk(`NO${letters}`, 'Nobody Special'); // no digits in it
  const ids = async (path, tok = admin.token) => (await call('GET', path, null, tok)).body;

  // the people list: the digits sit at the start, in the middle and at the end of the roll numbers, and inside a name
  let rows = (await ids(`/users?q=${n}&limit=100`)).rows.map((r) => r.regId);
  for (const u of [a, b, c, mid]) assert.ok(rows.includes(u.regId), `${u.regId} is found by ${n}`);
  assert.ok(!rows.includes(outsider.regId), 'and not somebody without those digits');
  // email, phone, department and role are searched too; several words must all match
  assert.ok((await ids(`/users?q=alpha.${n}%40example`)).rows.some((r) => r.id === a.id), 'by email');
  assert.ok((await ids('/users?q=76501234')).rows.some((r) => r.id === c.id), 'by phone');
  assert.ok((await ids(`/users?q=${encodeURIComponent(`search cse`)}&limit=100`)).rows.some((r) => r.id === b.id), 'by name and department together');
  assert.ok(!(await ids(`/users?q=${encodeURIComponent(`search ece`)}&limit=100`)).rows.some((r) => r.id === b.id), 'every word must match');
  assert.ok((await ids(`/users?q=${encodeURIComponent(`${n} student`)}&limit=100`)).rows.some((r) => r.id === a.id), 'by role');
  assert.ok((await ids(`/users?q=${encodeURIComponent(`  GAMMA   search `)}`)).rows.some((r) => r.id === c.id), 'any order, any case, extra spaces');
  // typed % and _ are ordinary characters
  assert.equal((await ids('/users?q=%25')).total, 0, 'a % matches nothing but a %');
  assert.equal((await ids('/users?q=_')).total, 0);

  // the quiz student picker, the attempts sheet and the mentoring type-ahead
  assert.ok((await ids(`/author/students?q=${n}&limit=100`, fac.token)).rows.some((r) => r.id === mid.id), 'the picker finds a number inside a name');
  assert.ok((await ids(`/mentoring/search?q=${n}`, admin.token)).students.some((r) => r.id === b.id), 'the type-ahead finds a number inside a roll number');
  // a faculty member choosing students cannot search by email or phone: that would let them work a number out digit by digit
  assert.equal((await ids(`/author/students?q=alpha.${n}%40example`, fac.token)).total, 0, 'the picker does not search emails');
  assert.equal((await ids('/author/students?q=76501234', fac.token)).total, 0, 'or phone numbers');
  assert.ok((await ids(`/mentoring/search?q=alpha.${n}`, admin.token)).students.some((r) => r.id === a.id), 'the assigners (who see contact details anyway) can');
  const test = await call('POST', '/author/tests', { courseId: (await ids('/author/courses', fac.token)).courses[0].id, title: `Search ${stamp}`, durationSec: 600, visibility: 'selected', studentIds: [a.id, b.id, c.id] }, fac.token);
  assert.equal(test.status, 201);
  assert.deepEqual((await ids(`/author/tests/${test.body.id}/attempts?q=${n}`, fac.token)).rows.map((r) => r.id).sort(), [a.id, b.id, c.id].sort(), 'the attempts sheet finds them anywhere in the roll number');

  // the Deleted users tab searches the same way
  assert.equal((await call('DELETE', `/users/${mid.id}`, null, admin.token)).status, 200);
  assert.ok((await ids(`/users/deleted?q=${n}`)).rows.some((r) => r.id === mid.id), 'deleted people are found by what is in their name too');
});

test('the admin sets the day attendance starts counting, for one student and for many; nobody else can', async () => {
  const admin = await login('ADMIN01'), hod = (await login('HOD001')).token;
  const cse = (await call('GET', '/meta/departments', null, admin.token)).body.departments.find((d) => d.code === 'CSE');
  const day = (n) => new Date(Date.now() - n * 86400000).toISOString().slice(0, 10);
  const s0 = (await call('GET', '/admin/settings', null, admin.token)).body.settings;
  const putSettings = (workingDays) => call('PUT', '/admin/settings', { videoThresholdPct: s0.videoThresholdPct, unitUnlockPct: s0.unitUnlockPct, attendanceThresholdPct: s0.attendanceThresholdPct, attendanceMinMinutes: s0.attendanceMinMinutes, workingDays }, admin.token);
  assert.equal((await putSettings(7)).status, 200); // every day is a college day, so the test does not depend on the weekday it runs on
  try {
    const mk = async (tag, extra = {}) => { const r = await call('POST', '/users', { regId: `AF${tag}${stamp}`, name: `Start ${tag}`, roles: ['student'], departmentIds: [cse.id], year: 1, ...extra }, admin.token); assert.equal(r.status, 201, JSON.stringify(r.body)); return r.body.user; };
    const row = async (u) => (await call('GET', `/users?q=${u.regId}`, null, admin.token)).body.rows.find((r) => r.id === u.id);
    const a = await mk('A'), b = await mk('B'), c = await mk('C');
    const edit = (u, extra, tok = admin.token) => call('PUT', `/users/${u.id}`, { name: u.name, roles: ['student'], departmentIds: [cse.id], year: 1, email: u.email, phone: u.phone === '0000000000' ? '' : u.phone, ...extra }, tok);

    // a new student has no college day behind them yet: no figure
    let r = await row(a);
    assert.equal(r.attendance, null); assert.equal(r.attendanceFrom, null); assert.match(r.joined, /^\d{4}-\d{2}-\d{2}$/);
    // the admin moves the start back: every college day since then, with no visit, counts against them
    assert.equal((await edit(a, { attendanceFrom: day(6) })).status, 200);
    r = await row(a);
    assert.equal(r.attendanceFrom, day(6)); assert.equal(r.attendance, 0, 'six days absent');
    // empty = back to the day the account was created
    assert.equal((await edit(a, { attendanceFrom: '' })).status, 200);
    r = await row(a);
    assert.equal(r.attendanceFrom, null); assert.equal(r.attendance, null);
    // an edit that does not mention it leaves it alone
    await edit(b, { attendanceFrom: day(3) });
    assert.equal((await edit(b, { name: 'Start B renamed' })).status, 200);
    assert.equal((await row(b)).attendanceFrom, day(3));
    // bad dates, and nobody but the admin
    for (const bad of ['2026-02-30', 'tomorrow', '1999-12-31', '2999-01-01']) assert.equal((await edit(a, { attendanceFrom: bad })).status, 400, bad);
    assert.equal((await edit(a, { attendanceFrom: day(5) }, hod)).status, 403, 'an HOD cannot');
    assert.equal((await edit(a, {}, hod)).status, 200, 'but can still edit the person');
    assert.equal((await row(a)).attendanceFrom, null);
    // creating a student with a start day
    const d = await mk('D', { attendanceFrom: day(4) });
    assert.equal((await row(d)).attendanceFrom, day(4)); assert.equal((await row(d)).attendance, 0);

    // many at once: preview, apply, reset; staff in the selection are left alone; HODs cannot
    const fac = (await call('GET', '/users?q=FAC1001', null, admin.token)).body.rows[0];
    const bulk = (ids, changes, extra = {}, tok = admin.token) => call('POST', '/users/bulk-update', { ids, changes, ...extra }, tok);
    let p = await bulk([a.id, c.id, fac.id], { attendanceFrom: day(8) }, { dryRun: true });
    assert.equal(p.status, 200);
    assert.deepEqual(p.body.summary, { change: 2, unchanged: 1, skipped: 0 });
    assert.equal(p.body.results.find((x) => x.id === a.id).changes[0].field, 'Attendance counted from');
    assert.equal((await row(c)).attendanceFrom, null, 'a preview writes nothing');
    p = await bulk([a.id, c.id, fac.id], { attendanceFrom: day(8) });
    assert.deepEqual(p.body.summary, { change: 2, unchanged: 1, skipped: 0 });
    assert.equal((await row(a)).attendanceFrom, day(8)); assert.equal((await row(c)).attendance, 0);
    assert.equal((await row(a)).attendance, 0);
    assert.equal((await bulk([a.id], { attendanceFrom: day(8) })).body.summary.unchanged, 1, 'the same day again changes nothing');
    assert.equal((await bulk([a.id, c.id], { attendanceFrom: null })).body.summary.change, 2, 'null puts them back to the day the account was created');
    assert.equal((await row(c)).attendanceFrom, null);
    assert.equal((await bulk([a.id], { attendanceFrom: day(2) }, {}, hod)).status, 403);
    assert.equal((await bulk([a.id], { attendanceFrom: 'soon' })).status, 400);
  } finally { await putSettings(s0.workingDays); }
});

test('college holidays can be uploaded in bulk: single days, breaks, several date styles, per-row problems', async () => {
  const admin = (await login('ADMIN01')).token, fac = (await login('FAC1001')).token;
  const serial = (y, m, d) => (Date.UTC(y, m - 1, d) - Date.UTC(1899, 11, 30)) / 86400000; // how Excel stores a date
  for (const d of ['2031-03-03', '2031-03-04', '2031-03-05', '2031-03-06', '2031-03-20', '2031-03-25']) await call('DELETE', `/admin/holidays/${d}`, null, admin); // leftovers of an earlier failed run
  const rows = [
    { day: '2031-03-03', label: 'Founders day' },
    { day: '04/03/2031', to: '06-03-2031', label: 'Exam break' },       // day first, a three-day break
    { day: serial(2031, 3, 20), label: 'From Excel' },
    { day: '25.03.2031' },
    { day: 'nonsense', label: 'bad' },
    { day: '2031-03-10', to: '2031-03-01' },                           // ends before it starts
    { day: '2031-04-01', to: '2031-06-30' },                           // longer than a month
    {},
    { day: '2031-03-03', label: 'Founders day (again)' },              // the same day twice in the sheet: one day
  ];
  const r = await call('POST', '/admin/holidays/bulk', { rows }, admin);
  assert.equal(r.status, 201, JSON.stringify(r.body));
  assert.equal(r.body.days, 6, '3 Mar, 4-6 Mar, 20 Mar, 25 Mar');
  assert.equal(r.body.added, 6); assert.equal(r.body.updated, 0);
  assert.deepEqual(r.body.errors.map((e) => e.row), [6, 7, 8, 9], 'the sheet row numbers (row 1 is the heading)');
  assert.match(r.body.errors[0].message, /not a date/); assert.match(r.body.errors[1].message, /before/); assert.match(r.body.errors[2].message, /31 days/);
  const list = (await call('GET', '/admin/holidays', null, admin)).body.holidays;
  const get = (d) => list.find((h) => h.day === d);
  assert.equal(get('2031-03-03').label, 'Founders day (again)'); assert.equal(get('2031-03-05').label, 'Exam break'); assert.equal(get('2031-03-20').label, 'From Excel'); assert.ok(get('2031-03-25'));
  // uploading the same sheet again updates, adds nothing
  const again = (await call('POST', '/admin/holidays/bulk', { rows: rows.slice(0, 4) }, admin)).body;
  assert.equal(again.added, 0); assert.equal(again.updated, 6);
  // only the admin, and sensible sizes
  assert.equal((await call('POST', '/admin/holidays/bulk', { rows }, fac)).status, 403);
  assert.equal((await call('POST', '/admin/holidays/bulk', { rows: [] }, admin)).status, 400);
  assert.equal((await call('POST', '/admin/holidays/bulk', { rows: Array.from({ length: 501 }, () => ({ day: '2031-05-01' })) }, admin)).status, 400);
  for (const d of ['2031-03-03', '2031-03-04', '2031-03-05', '2031-03-06', '2031-03-20', '2031-03-25']) await call('DELETE', `/admin/holidays/${d}`, null, admin);
  assert.ok(!(await call('GET', '/admin/holidays', null, admin)).body.holidays.some((h) => h.day.startsWith('2031-03')));
});

test('bulk creating users can carry the day attendance starts counting (admin only; day-first and Excel dates)', async () => {
  const admin = await login('ADMIN01'), hod = (await login('HOD001')).token;
  const iso = (n) => new Date(Date.now() - n * 86400000).toISOString().slice(0, 10);
  const dayFirst = (n) => iso(n).split('-').reverse().join('/');
  const serial = (n) => { const [y, m, d] = iso(n).split('-').map(Number); return (Date.UTC(y, m - 1, d) - Date.UTC(1899, 11, 30)) / 86400000; };
  const s0 = (await call('GET', '/admin/settings', null, admin.token)).body.settings;
  const putSettings = (workingDays) => call('PUT', '/admin/settings', { videoThresholdPct: s0.videoThresholdPct, unitUnlockPct: s0.unitUnlockPct, attendanceThresholdPct: s0.attendanceThresholdPct, attendanceMinMinutes: s0.attendanceMinMinutes, workingDays }, admin.token);
  assert.equal((await putSettings(7)).status, 200);
  try {
    const id = (tag) => `BC${tag}${stamp}`;
    const row = (tag, extra = {}) => ({ regId: id(tag), name: `Bulk Start ${tag}`, roles: 'student', departments: 'CSE', year: 1, ...extra });
    const rows = [row('A', { attendanceFrom: dayFirst(6) }), row('B', { attendanceFrom: serial(5) }), row('C', { attendanceFrom: '' }), row('D', { attendanceFrom: 'nonsense' }), row('E', { attendanceFrom: iso(4) }), { ...row('F', { attendanceFrom: dayFirst(3) }), roles: 'faculty' }];
    const r = await call('POST', '/users/bulk', { rows }, admin.token);
    assert.equal(r.status, 200, JSON.stringify(r.body));
    assert.deepEqual(r.body.created.map((c) => c.regId).sort(), [id('A'), id('B'), id('C'), id('E'), id('F')].sort());
    assert.deepEqual(r.body.errors.map((e) => e.regId), [id('D')]); assert.match(r.body.errors[0].message, /not a date/);
    const find = async (tag) => (await call('GET', `/users?q=${id(tag)}`, null, admin.token)).body.rows.find((x) => x.regId === id(tag));
    assert.equal((await find('A')).attendanceFrom, iso(6)); assert.equal((await find('A')).attendance, 0, 'six college days with nobody there');
    assert.equal((await find('B')).attendanceFrom, iso(5), 'an Excel date');
    assert.equal((await find('C')).attendanceFrom, null); assert.equal((await find('C')).attendance, null, 'no column value: counted from the day the account is created');
    assert.equal((await find('E')).attendanceFrom, iso(4), 'a plain 2026-11-12 style date');
    assert.equal((await find('F')).attendanceFrom, null, 'staff have no attendance, so the date is ignored');
    // an HOD cannot use the column; their rows without a date are created as before
    const h = await call('POST', '/users/bulk', { rows: [row('G', { attendanceFrom: dayFirst(2) }), row('H')] }, hod);
    assert.equal(h.status, 200);
    assert.deepEqual(h.body.created.map((c) => c.regId), [id('H')]);
    assert.deepEqual(h.body.errors.map((e) => e.regId), [id('G')]); assert.match(h.body.errors[0].message, /Only the administrator/);
  } finally { await putSettings(s0.workingDays); }
});
