// The faculty's and the admin's Home (/home/today): who may open it, what it returns, and the "never signed in" filter it links to.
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
const needShape = (n) => n.key && n.title && typeof n.sub === 'string' && n.action && n.to && n.to.startsWith('/') && ['', 'warn', 'bad'].includes(n.tone);

test('home: signed-out visitors, students and HODs are refused', async () => {
  assert.equal((await call('GET', '/home/today')).status, 401);
  const stu = await login('VA22CSE1047');
  assert.equal((await call('GET', '/home/today', null, stu.token)).status, 403);
  const hod = await login('HOD001');
  assert.equal((await call('GET', '/home/today', null, hod.token)).status, 403);
});

test('home: the admin gets the numbers, what needs them and the departments', async () => {
  const adm = await login('ADMIN01');
  const r = await call('GET', '/home/today', null, adm.token);
  assert.equal(r.status, 200, JSON.stringify(r.body));
  const d = r.body;
  assert.equal(d.role, 'admin');
  for (const k of ['signedIn', 'students', 'live', 'closingToday', 'unread']) assert.equal(typeof d.kpis[k], 'number', k);
  assert.ok(d.kpis.closingToday <= d.kpis.live);
  assert.ok(d.needs.every(needShape), JSON.stringify(d.needs));
  assert.equal(new Set(d.needs.map((n) => n.key)).size, d.needs.length, 'nothing twice');
  assert.ok(d.departments.length >= 1 && d.departments.length <= 6);
  assert.ok(d.departments.every((x) => x.code && typeof x.students === 'number'));
  for (let i = 1; i < d.departments.length; i++) assert.ok(d.departments[i - 1].students >= d.departments[i].students, 'largest first');
  assert.equal(typeof d.attendanceLimit, 'number');
  const backup = d.needs.find((n) => n.key === 'backup');
  if (backup) assert.equal(backup.download, '/admin/proctor/backup');
});

test('home: "never signed in" counts the people the Users list shows for ?signin=never, and signing in takes a person off it', async () => {
  const adm = await login('ADMIN01');
  const list = await call('GET', '/users?signin=never&limit=200', null, adm.token);
  assert.equal(list.status, 200);
  const home = (await call('GET', '/home/today', null, adm.token)).body;
  const item = home.needs.find((n) => n.key === 'never');
  // Home is kept for 60 s, so its number may be a little older than the list (people sign in, others are added): both must agree that there are some
  if (list.body.total) assert.ok(item && /^\d+ (person has|people have) never signed in$/.test(item.title) && item.to === '/users?signin=never', JSON.stringify(item));
  assert.ok(list.body.rows.every((u) => u.active), 'only active people');
  // these accounts signed in above
  for (const reg of ['ADMIN01', 'VA22CSE1047', 'HOD001']) {
    const one = await call('GET', `/users?signin=never&q=${reg}`, null, adm.token);
    assert.equal(one.body.total, 0, `${reg} has signed in`);
  }
});

test('home: faculty get what needs them, their live quizzes and their courses', async () => {
  const fac = await login('FAC1001');
  const r = await call('GET', '/home/today', null, fac.token);
  assert.equal(r.status, 200, JSON.stringify(r.body));
  const d = r.body;
  assert.equal(d.role, 'faculty');
  assert.ok(d.needs.every(needShape), JSON.stringify(d.needs));
  assert.ok(d.live.length <= 4 && d.liveTotal >= d.live.length);
  for (const q of d.live) {
    assert.ok(q.id && q.title);
    assert.ok(q.of >= q.submitted + q.taking && q.notStarted === q.of - q.submitted - q.taking, JSON.stringify(q));
  }
  assert.ok(d.courses.length <= 5 && d.coursesTotal >= d.courses.length);
  assert.ok(d.courses.every((c) => c.id && c.progress >= 0 && c.progress <= 100));
  // a quiz closing within a day is the one "closing" item that links to it
  for (const n of d.needs.filter((x) => x.key.startsWith('closing:'))) assert.match(n.to, /^\/quizzes\?q=/);
  for (const n of d.needs.filter((x) => x.key.startsWith('quiet:'))) assert.match(n.to, /^\/students\?course=.+&show=quiet$/);
});

test('home: a study PDF added without its file shows up for its faculty at once, and goes when it is removed', async (t) => {
  const fac = await login('FAC1001');
  const courses = (await call('GET', '/author/courses', null, fac.token)).body.courses || [];
  if (!courses.length) { t.skip('FAC1001 has no course in this seed'); return; }
  const count = async () => { const p = (await call('GET', '/home/today', null, fac.token)).body.needs.find((n) => n.key === 'pdf'); return p ? Number(p.title.split(' ')[0]) : 0; };
  const before = await count();
  const c = (await call('GET', `/author/courses/${courses[0].id}`, null, fac.token)).body;
  const topic = c.units.flatMap((u) => u.topics)[0];
  if (!topic) { t.skip('no topic to add to'); return; }
  const add = await call('POST', `/author/topics/${topic.id}/items`, { kind: 'material', title: 'Home test PDF' }, fac.token);
  assert.ok(add.status < 300, JSON.stringify(add.body));
  try {
    const d = (await call('GET', '/home/today', null, fac.token)).body;
    const pdf = d.needs.find((n) => n.key === 'pdf');
    assert.ok(pdf, JSON.stringify(d.needs));
    assert.match(pdf.title, /study PDFs? (has|have) no file yet/);
    assert.match(pdf.to, /^\/studio\//);
    assert.equal(Number(pdf.title.split(' ')[0]), before + 1, 'counted at once: adding an item redraws Home');
  } finally {
    const items = (await call('GET', `/author/courses/${courses[0].id}`, null, fac.token)).body.units.flatMap((u) => u.topics).flatMap((x) => x.items);
    const mine = items.find((i) => i.title === 'Home test PDF');
    if (mine) await call('DELETE', `/author/items/${mine.id}`, null, fac.token);
  }
  assert.equal(await count(), before, 'gone again once removed');
});
