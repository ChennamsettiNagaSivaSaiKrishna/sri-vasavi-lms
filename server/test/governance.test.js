// Milestone 4/5 integration tests (analytics, messaging, documents, notices, admin-built dashboards).
const test = require('node:test');
const assert = require('node:assert/strict');

const BASE = process.env.API_URL || 'http://localhost:4000/api';
const call = async (method, path, body, tok) => {
  const res = await fetch(BASE + path, { method, headers: { 'content-type': 'application/json', ...(tok ? { authorization: `Bearer ${tok}` } : {}) }, body: body ? JSON.stringify(body) : undefined });
  const text = await res.text();
  return { status: res.status, body: text ? JSON.parse(text) : null };
};
const raw = async (method, path, buf, tok, extra = {}) => {
  const res = await fetch(BASE + path, { method, headers: { 'content-type': 'application/octet-stream', ...(tok ? { authorization: `Bearer ${tok}` } : {}), ...extra }, body: buf });
  const ct = res.headers.get('content-type') || '';
  return { status: res.status, body: ct.includes('json') ? await res.json() : Buffer.from(await res.arrayBuffer()) };
};
const login = async (regId) => (await call('POST', '/auth/login', { regId, password: 'veda@123' })).body;
const T = {};
test.before(async () => { for (const r of ['MGT001', 'PRIN001', 'HOD001', 'FAC1001', 'VA22CSE1047', 'ADMIN01']) T[r] = (await login(r)).token; T.ADMIN01 = (await call('POST', '/auth/unlock-tools', { phrase: 'jujubi' }, T.ADMIN01)).body.token; // the Admin's hidden tools need the access code
});

test('analytics: college-wide for management/principal, scoped for HOD, closed to students', async () => {
  const all = (await call('GET', '/analytics/overview', null, T.MGT001)).body;
  assert.ok(all.kpis.students >= 8);
  assert.ok(all.departments.length === 8);
  const prin = (await call('GET', '/analytics/overview', null, T.PRIN001)).body;
  assert.equal(prin.kpis.students, all.kpis.students);
  const hod = (await call('GET', '/analytics/overview', null, T.HOD001)).body;
  assert.deepEqual(hod.departments.map((d) => d.code).sort(), ['CSE', 'IT']);
  assert.equal((await call('GET', '/analytics/overview', null, T.VA22CSE1047)).status, 403);
  assert.equal((await call('GET', '/analytics/overview', null, T.FAC1001)).status, 403);
});

test('directory filters by marks % and attendance %', async () => {
  const hi = (await call('GET', '/users?role=student&marksMin=50&limit=100', null, T.HOD001)).body;
  assert.ok(hi.rows.some((u) => u.regId === 'VA22CSE1047' && u.marks >= 50));
  const none = (await call('GET', '/users?role=student&marksMin=99.5&limit=100', null, T.HOD001)).body;
  assert.ok(none.rows.every((u) => u.regId !== 'VA22CSE1047'));
});

test('messaging: scoped audiences, unread counts, documents', async () => {
  const depts = (await call('GET', '/meta/departments', null, T.HOD001)).body.departments;
  const cse = depts.find((d) => d.code === 'CSE').id, ece = depts.find((d) => d.code === 'ECE').id;
  assert.equal((await call('POST', '/messages', { subject: 'x', body: 'y', groups: [{ role: 'student' }] }, T.VA22CSE1047)).status, 403);
  assert.equal((await call('POST', '/messages', { subject: 'Hello', body: 'Body', groups: [{ role: 'student', deptId: ece }] }, T.HOD001)).status, 403); // outside HOD scope
  assert.equal((await call('POST', '/messages', { subject: 'Hello', body: 'Body', groups: [{ role: 'principal' }] }, T.HOD001)).status, 403);       // cannot reach upwards

  const before = (await call('GET', '/messages/unread', null, T.VA22CSE1047)).body.unread;
  const sent = await call('POST', '/messages', { category: 'directive', subject: 'Mid-term schedule', body: 'Exams start on Monday.', groups: [{ role: 'student', deptId: cse, section: 'CSE-B' }] }, T.PRIN001);
  assert.equal(sent.status, 201);
  const id = sent.body.id;
  assert.equal((await raw('PUT', `/messages/${id}/file`, Buffer.from('not a document'), T.PRIN001, { 'x-file-name': 'a.pdf' })).status, 400);
  const pdf = Buffer.concat([Buffer.from('%PDF-1.4\n'), Buffer.alloc(200, 66)]);
  assert.equal((await raw('PUT', `/messages/${id}/file`, pdf, T.PRIN001, { 'x-file-name': 'schedule.pdf' })).status, 200);
  assert.equal((await raw('PUT', `/messages/${id}/file`, pdf, T.MGT001, { 'x-file-name': 'x.pdf' })).status, 403); // only the sender attaches

  assert.equal((await call('GET', '/messages/unread', null, T.VA22CSE1047)).body.unread, before + 1);
  const inbox = (await call('GET', '/messages/inbox', null, T.VA22CSE1047)).body.messages;
  assert.ok(inbox.find((m) => m.id === id && m.category === 'directive' && !m.isRead && m.fileName === 'schedule.pdf'));
  assert.equal((await call('GET', `/messages/${id}`, null, T.VA22CSE1047)).body.message.body, 'Exams start on Monday.');
  assert.equal((await call('GET', '/messages/unread', null, T.VA22CSE1047)).body.unread, before);
  assert.equal((await raw('GET', `/messages/${id}/file`, undefined, T.VA22CSE1047)).status, 200);
  assert.equal((await call('GET', `/messages/${id}`, null, T.FAC1001)).status, 404); // not in the audience
  assert.ok((await call('GET', '/messages/sent', null, T.PRIN001)).body.messages.find((m) => m.id === id).readCount >= 1);

  // individual message by ID, management cannot send a memo (falls back to a plain message)
  const one = await call('POST', '/messages', { category: 'memo', subject: 'Personal note', body: 'See me.', regIds: ['VA22CSE1047'] }, T.MGT001);
  assert.equal(one.status, 201);
  assert.equal((await call('GET', '/messages/inbox', null, T.VA22CSE1047)).body.messages.find((m) => m.id === one.body.id).category, 'message');
});

test('notice board: everyone reads, only management/principal/admin publish, pinned first', async () => {
  assert.equal((await call('POST', '/notices', { category: 'event', title: 'Annual Day', body: 'Friday' }, T.VA22CSE1047)).status, 403);
  assert.equal((await call('POST', '/notices', { category: 'nope', title: 'Annual Day', body: 'Friday' }, T.MGT001)).status, 400);
  const a = await call('POST', '/notices', { category: 'event', title: 'Annual Day', body: 'Friday 5 PM in the auditorium', pinned: false }, T.MGT001);
  const b = await call('POST', '/notices', { category: 'circular', title: 'Holiday circular', body: 'College closed on Monday', pinned: true }, T.PRIN001);
  assert.equal(a.status, 201);
  const list = (await call('GET', '/notices', null, T.VA22CSE1047)).body;
  assert.equal(list.canPost, false);
  assert.equal(list.notices[0].id, b.body.id); // pinned first
  assert.equal((await call('GET', '/notices?category=event', null, T.VA22CSE1047)).body.notices.every((n) => n.category === 'event'), true);
  assert.equal((await call('DELETE', `/notices/${a.body.id}`, null, T.VA22CSE1047)).status, 403);
  assert.equal((await call('DELETE', `/notices/${a.body.id}`, null, T.MGT001)).status, 200);
});

test('admin-built dashboards: validate, save per role, served to that role, reset', async () => {
  const widgets = [
    { id: 'a', type: 'heading', width: 'full', props: { text: 'Principal overview' } },
    { id: 'b', type: 'metric', width: 'third', props: { label: 'Students', source: 'students' } },
    { id: 'c', type: 'table', width: 'full', props: { title: 'Departments', source: 'departments' } },
    { id: 'd', type: 'model3d', width: 'half', props: { model: 'gears', caption: 'Mechanical' } },
  ];
  assert.equal((await call('PUT', '/admin/layouts/principal', { widgets }, T.PRIN001)).status, 403);
  assert.equal((await call('PUT', '/admin/layouts/principal', { widgets: [{ type: 'script', props: {} }] }, T.ADMIN01)).status, 400);
  assert.equal((await call('PUT', '/admin/layouts/principal', { widgets: [{ type: 'metric', props: { source: 'passwords' } }] }, T.ADMIN01)).status, 400);
  assert.equal((await call('PUT', '/admin/layouts/principal', { widgets }, T.ADMIN01)).status, 200);
  const mine = (await call('GET', '/layout/mine', null, T.PRIN001)).body.widgets;
  assert.deepEqual(mine.map((w) => w.type), ['heading', 'metric', 'table', 'model3d']);
  assert.equal((await call('GET', '/layout/mine', null, T.MGT001)).body.widgets, null); // other roles unaffected
  assert.equal((await call('DELETE', '/admin/layouts/principal', null, T.ADMIN01)).status, 200);
  assert.equal((await call('GET', '/layout/mine', null, T.PRIN001)).body.widgets, null);
});

test('faculty can message their assigned students and the scholars of their own subjects only', async () => {
  const opts = (await call('GET', '/messages/options', null, T.FAC1001)).body;
  assert.equal(opts.canSend, true);
  assert.deepEqual(opts.roles, ['student']);
  assert.ok(opts.assigned >= 5 && opts.courses.some((c) => c.id === 'c2' && c.students >= 8));
  assert.equal((await call('POST', '/messages', { subject: 'Hi', body: 'Body', groups: [{ role: 'hod' }] }, T.FAC1001)).status, 403);
  assert.equal((await call('POST', '/messages', { subject: 'Hi', body: 'Body', groups: [{ role: 'student', courseId: 'not-mine' }] }, T.FAC1001)).status, 403);
  const it = (await call('POST', '/auth/login', { regId: 'VA22IT2011', password: 'veda@123' })).body.token; // IT student: enrolled in c2, assigned to FAC1002 (not FAC1001)
  const unread = async (tok) => (await call('GET', '/messages/unread', null, tok)).body.unread;
  const before = await unread(T.VA22CSE1047), beforeIt = await unread(it);
  const sent = await call('POST', '/messages', { subject: 'Assignment reminder', body: 'Submit by Friday.', groups: [{ role: 'student', scope: 'assigned' }] }, T.FAC1001);
  assert.equal(sent.status, 201);
  assert.equal(await unread(T.VA22CSE1047), before + 1);   // assigned to FAC1001
  assert.equal(await unread(it), beforeIt);                // not assigned to FAC1001
  assert.equal((await call('POST', '/messages', { subject: 'Course note', body: 'About the next unit.', groups: [{ role: 'student', courseId: 'c2' }] }, T.FAC1001)).status, 201);
  assert.equal(await unread(it), beforeIt + 1);            // enrolled in c2, a subject FAC1001 owns, whatever the department
  assert.equal((await call('POST', '/messages', { subject: 'Hi', body: 'Body', regIds: ['VA22IT2011'] }, T.FAC1001)).status, 201); // enrolled in their subject, so reachable by ID too
  assert.equal((await call('POST', '/messages', { subject: 'Hi', body: 'Body', regIds: ['PRIN001'] }, T.FAC1001)).status, 403);
});
