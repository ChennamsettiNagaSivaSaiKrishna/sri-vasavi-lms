// Deep checks of the course side: enrolment and the "My courses" list, the bulk outline upload, the layout editor (order, moves, renames), video lectures,
// verified watching, unit unlocking, topic / course completion, certificates, and what happens to students' progress when the faculty edits.
// Prerequisites: API running in development mode on a THROW-AWAY database (freshly seeded) and the same DB_NAME in this process (a few checks write the
// database directly to move time forward instead of waiting):  API_URL=http://localhost:4006/api DB_NAME=veda_imp node --test test/coursesdeep.test.js
const test = require('node:test');
const assert = require('node:assert/strict');
const db = require('../src/config/db');

const BASE = process.env.API_URL || 'http://localhost:4000/api';
const call = async (method, p, body, tok) => {
  const res = await fetch(BASE + p, { method, headers: { 'content-type': 'application/json', ...(tok ? { authorization: `Bearer ${tok}` } : {}) }, body: body ? JSON.stringify(body) : undefined });
  const text = await res.text();
  let json = null; try { json = text ? JSON.parse(text) : null; } catch { /* not json */ }
  return { status: res.status, body: json };
};
const login = async (regId, pw = 'veda@123') => (await call('POST', '/auth/login', { regId, password: pw })).body;
const stamp = String(Date.now()).slice(-6);
const YT = 'https://www.youtube.com/watch?v=dQw4w9WgXcQ';
let n = 0;

let ctx = null;
async function setup() {
  if (ctx) return ctx;
  const adm = await login('ADMIN01'), fac = await login('FAC1001'), fac2 = await login('FAC1002');
  ctx = { adm: adm.token, fac: fac.token, facId: fac.user.id, fac2: fac2.token, dept: fac.user.departments[0].id };
  return ctx;
}
// a fresh published course owned by FAC1001, built from a spec: [{ unit, topics: [{ title, video: seconds, note: 'text' }] }]
async function course(spec, { publish = true } = {}) {
  const c = await setup();
  const code = `DP${stamp}${++n}`.slice(0, 16);
  const made = await call('POST', '/subjects', { title: `Deep ${stamp} ${n}`, code, departmentId: c.dept, facultyId: c.facId }, c.adm);
  assert.equal(made.status, 201, JSON.stringify(made.body));
  const id = made.body.id, ids = { units: [], topics: [], items: [] };
  for (const u of spec) {
    const uid = (await call('POST', `/author/courses/${id}/units`, { title: u.unit }, c.fac)).body.id;
    ids.units.push(uid);
    for (const t of u.topics) {
      const body = { title: t.title };
      if (t.video) Object.assign(body, { type: 'video', src: YT, duration: t.video });
      const r = await call('POST', `/author/units/${uid}/topics`, body, c.fac);
      assert.equal(r.status, 201, JSON.stringify(r.body));
      ids.topics.push(r.body.id); ids.items.push(r.body.itemId || null);
      if (t.note) { const x = await call('POST', `/author/topics/${r.body.id}/items`, { kind: 'note', title: 'Notes', body: t.note }, c.fac); assert.equal(x.status, 201, JSON.stringify(x.body)); ids.items.push(x.body.id); }
    }
  }
  if (publish) assert.equal((await call('PUT', `/author/courses/${id}/publish`, { published: true }, c.fac)).status, 200);
  return { id, ...ids };
}
async function student(label, enrolIn = []) {
  const c = await setup();
  const regId = `S${label}${stamp}${++n}`.slice(0, 20);
  const u = (await call('POST', '/users', { regId, name: `Deep ${label}`, roles: ['student'], departmentIds: [c.dept], year: 1, password: 'Temp#12345' }, c.adm)).body.user;
  const tok = (await login(regId, 'Temp#12345')).token;
  for (const cid of enrolIn) assert.equal((await call('POST', `/courses/${cid}/enrol`, {}, tok)).status, 200);
  return { token: tok, id: u.id, regId };
}
const struct = async (cid) => (await call('GET', `/author/courses/${cid}`, null, (await setup()).fac)).body;
const shape = (s) => s.units.map((u) => [u.title, u.topics.map((t) => t.title)]);
const view = async (cid, tok) => { const b = (await call('GET', `/courses/${cid}`, null, tok)).body; return b && b.course ? b.course : b; };
const mine = async (tok) => (await call('GET', '/courses', null, tok)).body.courses;
const sync = (itemId, watched, position, tok) => call('POST', `/items/${itemId}/progress`, { watched, position: position ?? watched }, tok);
// pretend `sec` seconds passed since this student's last sync of the item (the server clamps verified watch time to elapsed real time)
const age = (studentId, itemId, sec) => db.query('UPDATE item_progress SET updated_at = NOW(3) - INTERVAL ? SECOND WHERE student_id = ? AND item_id = ?', [sec, studentId, itemId]);
// watch a video "properly": the first sync starts the clock, then time moves on between syncs
async function watchAll(stu, itemId, duration) {
  await sync(itemId, 1, 1, stu.token);
  let r;
  for (let i = 0; i < 40; i++) {
    await age(stu.id, itemId, 40);
    r = (await sync(itemId, duration, duration, stu.token)).body;
    if (r.done) return r;
  }
  return r;
}
const setSettings = async (patch) => {
  const c = await setup();
  const cur = (await call('GET', '/admin/settings', null, c.adm)).body.settings;
  const r = await call('PUT', '/admin/settings', { ...cur, ...patch }, c.adm);
  assert.equal(r.status, 200, JSON.stringify(r.body));
  return cur;
};

// the subjects made here are removed again (deleted, then deleted for good): later test files read the first page of the catalogue, which 30 leftover
// published subjects would fill
test.after(async () => {
  try {
    const c = await setup();
    const ids = (await db.query('SELECT id FROM courses WHERE title LIKE ? OR title = ? OR title = ?', [`Deep ${stamp} %`, `Empty ${stamp}`, `Dual ${stamp}`])).map((r) => r.id);
    if (ids.length) { await call('POST', '/subjects/bulk-delete', { ids }, c.adm); await call('POST', '/subjects/bulk-purge', { ids }, c.adm); }
  } finally { await db.pool.end(); }
});

// ------------------------------------------------------------------ enrolment and the lists
test('enrolment: only published subjects, idempotent, instant in My courses, unpublish keeps access, delete hides and restore brings back', async () => {
  const c = await setup();
  const draft = await course([{ unit: 'Unit 1', topics: [{ title: 'Topic A', video: 60 }] }], { publish: false });
  const stu = await student('enr');
  assert.equal((await call('POST', `/courses/${draft.id}/enrol`, {}, stu.token)).status, 404, 'a draft cannot be enrolled in');
  assert.equal((await call('POST', `/courses/nope123/enrol`, {}, stu.token)).status, 404);
  // publish needs a topic
  const empty = (await call('POST', '/subjects', { title: `Empty ${stamp}`, code: `EM${stamp}`.slice(0, 16), departmentId: c.dept, facultyId: c.facId }, c.adm)).body.id;
  assert.equal((await call('PUT', `/author/courses/${empty}/publish`, { published: true }, c.fac)).status, 400, 'an empty course cannot be published');

  assert.equal((await call('PUT', `/author/courses/${draft.id}/publish`, { published: true }, c.fac)).status, 200);
  const q = (word) => call('GET', `/courses/catalog?page=1&q=${encodeURIComponent(word)}&dept=`, null, stu.token);
  const listed = (await q(`Deep ${stamp}`)).body.courses.find((x) => x.id === draft.id);
  assert.ok(listed && listed.enrolled === false && listed.topics === 1);
  const before = (await mine(stu.token)).length;
  assert.equal((await call('POST', `/courses/${draft.id}/enrol`, {}, stu.token)).status, 200);
  assert.equal((await call('POST', `/courses/${draft.id}/enrol`, {}, stu.token)).status, 200, 'enrolling twice is harmless');
  const after = await mine(stu.token);
  assert.equal(after.length, before + 1, 'My courses shows it at once');
  assert.equal(after.filter((x) => x.id === draft.id).length, 1, 'and only once');
  assert.equal((await q(`Deep ${stamp}`)).body.courses.find((x) => x.id === draft.id).enrolled, true);
  assert.equal((await call('POST', `/courses/${draft.id}/enrol`, {}, c.fac)).status, 403, 'only students enrol');
  const rows = await db.query('SELECT COUNT(*) AS n FROM enrollments WHERE student_id = ? AND course_id = ?', [stu.id, draft.id]);
  assert.equal(Number(rows[0].n), 1);

  // unpublish: gone from the catalogue, kept for the enrolled
  assert.equal((await call('PUT', `/author/courses/${draft.id}/publish`, { published: false }, c.fac)).status, 200);
  assert.equal((await q(`Deep ${stamp}`)).body.courses.some((x) => x.id === draft.id), false);
  assert.equal((await view(draft.id, stu.token)).id, draft.id, 'an enrolled student still opens it');
  assert.ok((await mine(stu.token)).some((x) => x.id === draft.id));
  const other = await student('enr2');
  assert.equal((await call('POST', `/courses/${draft.id}/enrol`, {}, other.token)).status, 404, 'but nobody new can enrol');
  await call('PUT', `/author/courses/${draft.id}/publish`, { published: true }, c.fac);

  // delete (soft) hides it everywhere; restore brings it back with the enrolment. (A student's own list is remembered for 10 s, so the list is checked with
  // students who had not listed yet; the course page and the catalogue are checked at once.)
  const late1 = await student('late1', [draft.id]), late2 = await student('late2', [draft.id]);
  assert.equal((await call('POST', '/subjects/bulk-delete', { ids: [draft.id] }, c.adm)).status, 200);
  assert.equal((await mine(late1.token)).some((x) => x.id === draft.id), false, 'hidden from My courses');
  assert.equal((await call('GET', `/courses/${draft.id}`, null, stu.token)).status, 404);
  assert.equal((await q(`Deep ${stamp}`)).body.courses.some((x) => x.id === draft.id), false);
  assert.equal((await call('POST', '/subjects/bulk-restore', { ids: [draft.id] }, c.adm)).status, 200);
  assert.ok((await mine(late2.token)).some((x) => x.id === draft.id), 'back in My courses');
  assert.equal((await view(draft.id, stu.token)).id, draft.id);
  assert.equal((await q(`Deep ${stamp}`)).body.courses.find((x) => x.id === draft.id).enrolled, true);
});

test('My courses is never emptied by a short-lived answer: enrol then list, over and over, from several students at once', async () => {
  const cs = [];
  for (let i = 0; i < 3; i++) cs.push(await course([{ unit: 'Unit 1', topics: [{ title: `T${i}`, video: 60 }] }]));
  const students = await Promise.all(Array.from({ length: 8 }, (_, i) => student(`par${i}`)));
  await Promise.all(students.map(async (s) => {
    for (const c of cs) {
      assert.equal((await call('POST', `/courses/${c.id}/enrol`, {}, s.token)).status, 200);
      const now = await mine(s.token);
      assert.ok(now.some((x) => x.id === c.id), 'the course just enrolled in is listed straight away');
    }
    assert.equal((await mine(s.token)).length, 3);
  }));
});

// ------------------------------------------------------------------ the ordinary bulk upload
test('bulk upload: preview equals apply; every row rule; add / update / replace; nothing is deleted; permissions', async () => {
  const c = await setup();
  const k = await course([{ unit: 'Unit 1: Basics', topics: [{ title: 'Intro', video: 100, note: 'hello' }] }]);
  const stu = await student('imp', [k.id]);
  const post = (rows, apply, tok = c.fac) => call('POST', `/author/courses/${k.id}/import`, { rows, apply }, tok);
  const row = (o) => ({ action: 'add', id: '', unit: 'Unit 1: Basics', topic: '', video: '', duration: '', notes: '', ...o });

  // every rule, one row each; the message says why
  const rules = [
    [{ topic: 'Topic A', action: 'delete' }, /Action must be/],
    [{ topic: 'Topic B', video: YT }, /needs its duration/],
    [{ topic: 'Topic C', duration: '60' }, /needs a video link/],
    [{ topic: 'Topic D', video: YT, duration: 'abc' }, /Duration must be/],
    [{ topic: 'Topic E', video: 'http://insecure.example/v.mp4', duration: '60' }, /YouTube link or an https video/],
    [{ topic: 'Topic F', video: 'https://www.youtube.com/watch?v=short', duration: '60' }, /YouTube link or an https video/],
    [{ topic: 'Topic G', video: YT, duration: '3' }, /from 5 to 86400/],
    [{ topic: 'Topic H', video: YT, duration: '90000' }, /from 5 to 86400/],
    [{ topic: 'Topic I' }, /video or notes/],
    [{ topic: 'x', notes: 'n' }, /Topic must be 2-200/],
    [{ unit: 'u', topic: 'JJ', notes: 'n' }, /Unit must be 2-200/],
    [{ topic: 'K'.repeat(201), notes: 'n' }, /Topic must be 2-200/],
    [{ topic: 'Topic L', notes: 'x'.repeat(20001) }, /longer than 20000/],
    [{ action: 'update', topic: 'Does not exist', notes: 'n' }, /does not exist/],
    [{ action: 'replace', topic: 'Topic M', notes: 'n' }, /needs a video link/],
    [{ id: 'tzzzzzzzzzz', action: 'update', notes: 'n' }, /ID does not belong/],
  ];
  for (const [r, why] of rules) {
    const p = await post([row(r)], false);
    assert.equal(p.status, 200);
    assert.equal(p.body.rows[0].status, 'error', JSON.stringify(r));
    assert.match(p.body.rows[0].message, why, JSON.stringify(r));
  }
  // good formats for the duration, and the three video link shapes
  const good = [
    row({ topic: 'Seconds', video: YT, duration: '750' }), row({ topic: 'Minutes', video: 'https://youtu.be/dQw4w9WgXcQ', duration: '12:30' }),
    row({ topic: 'Hours', video: 'https://www.youtube.com/embed/dQw4w9WgXcQ', duration: '1:02:30' }), row({ topic: 'File', video: 'https://cdn.example.com/lecture.mp4', duration: '60' }),
    row({ topic: 'Only notes', notes: 'Some notes' }), row({ unit: 'Unit 2: New unit', topic: 'In a new unit', video: YT, duration: '30' }),
    row({ topic: 'Intro', notes: 'exists already' }), // add of an existing topic is skipped
    row({ topic: 'Seconds', video: YT, duration: '750' }), // listed twice in the file: the second is skipped
    row({ action: '', unit: '', topic: '' }), // a blank line is ignored
  ];
  const dry = (await post(good, false)).body;
  assert.deepEqual(dry.summary, { create: 6, update: 0, skip: 2, error: 0 }, JSON.stringify(dry.rows.map((r) => [r.line, r.status, r.message])));
  assert.equal((await struct(k.id)).units.length, 1, 'the preview changes nothing');
  const real = (await post(good, true)).body;
  assert.deepEqual(real.summary, dry.summary, 'the preview promised exactly what the upload did');
  const s1 = await struct(k.id);
  assert.deepEqual(shape(s1), [['Unit 1: Basics', ['Intro', 'Seconds', 'Minutes', 'Hours', 'File', 'Only notes']], ['Unit 2: New unit', ['In a new unit']]]);
  const dur = (t) => t.items.find((i) => i.kind === 'video').duration;
  assert.deepEqual(['Seconds', 'Minutes', 'Hours', 'File'].map((t) => dur(s1.units[0].topics.find((x) => x.title === t))), [750, 750, 3750, 60]);
  assert.equal((await post(good, true)).body.summary.create, 0, 'uploading the same file again adds nothing');

  // update keeps what is blank; replace overwrites and removes blank notes
  const intro = s1.units[0].topics[0];
  const upd = (await post([row({ action: 'update', id: intro.id, topic: 'Intro (updated)', duration: '200' })], true)).body;
  assert.equal(upd.summary.update, 1);
  const s2 = await struct(k.id);
  const it = s2.units[0].topics[0];
  assert.equal(it.title, 'Intro (updated)'); assert.equal(dur(it), 200, 'only the duration of the video that was there changed');
  assert.equal(it.items.find((i) => i.kind === 'note').body, 'hello', 'blank notes kept');
  assert.equal(it.items.find((i) => i.kind === 'video').src, YT);
  assert.equal((await post([row({ action: 'update', id: intro.id })], false)).body.rows[0].status, 'skip', 'nothing to change');
  const rep = (await post([row({ action: 'replace', topic: 'Intro (updated)', video: 'https://youtu.be/dQw4w9WgXcQ', duration: '300' })], true)).body;
  assert.equal(rep.summary.update, 1);
  const s3 = await struct(k.id);
  assert.equal(s3.units[0].topics[0].items.some((i) => i.kind === 'note'), false, 'a blank note in replace removes the note');
  assert.equal(dur(s3.units[0].topics[0]), 300);

  // the topics of one course cannot be reached with another course's id
  const k2 = await course([{ unit: 'Unit 1', topics: [{ title: 'Other', video: 60 }] }]);
  const foreign = (await call('POST', `/author/courses/${k.id}/import`, { rows: [row({ action: 'update', id: (await struct(k2.id)).units[0].topics[0].id, notes: 'x' })], apply: true }, c.fac)).body;
  assert.equal(foreign.rows[0].status, 'error');
  assert.equal((await post([], false)).status, 400, 'no rows'); assert.equal((await post('x', false)).status, 400);
  assert.equal((await post(Array.from({ length: 501 }, (_, i) => row({ topic: `T${i}`, notes: 'x' })), false)).status, 400, 'at most 500 rows');
  assert.equal((await post([row({ unitId: 5, topic: 'Zed', notes: 'n' })], false)).status, 400, 'unit ids belong to the layout editor only');
  assert.equal((await post([row({ topic: 'Zed', notes: 'n' })], true, c.fac2)).status, 403, 'another faculty member cannot upload into this subject');
  assert.equal((await post([row({ topic: 'Zed', notes: 'n' })], true, stu.token)).status, 403, 'a student cannot');
  assert.equal((await post([row({ topic: 'Zed', notes: 'n' })], true, c.adm)).status, 200, 'the admin can');
});

// ------------------------------------------------------------------ the layout editor (order, moves, renames)
const layoutOf = (s, mutate) => {
  const units = s.units.map((u) => ({ id: u.id, title: u.title, topics: u.topics.map((t) => ({ id: t.id, title: t.title })) }));
  if (mutate) mutate(units);
  const rows = units.flatMap((u) => u.topics.map((t) => ({ action: t.id ? 'update' : 'add', id: t.id || '', unitId: u.id ?? '', unit: u.title, topic: t.title, video: t.video || '', duration: t.duration || '', notes: t.notes || '' })));
  return { units: units.map((u) => ({ id: u.id ?? null, title: u.title })), rows };
};
const lay = async (cid, l, apply, tok) => call('POST', `/author/courses/${cid}/import`, { rows: l.rows, units: l.units, layout: true, apply }, tok || (await setup()).fac);
const positions = async (cid) => ({
  units: (await db.query('SELECT position FROM units WHERE course_id = ? ORDER BY position', [cid])).map((r) => r.position),
  topics: (await db.query('SELECT unit_id AS u, position FROM topics WHERE course_id = ? ORDER BY unit_id, position', [cid])).reduce((m, r) => { (m[r.u] ||= []).push(r.position); return m; }, {}),
});
const contiguous = (a) => a.every((p, i) => p === i);

test('layout editor: reorder, move between units, rename, add, empty a unit; positions stay 0..n-1; the student sees it at once; progress is kept', async () => {
  const k = await course([
    { unit: 'Unit 1', topics: [{ title: 'A1', video: 60 }, { title: 'A2', video: 60 }, { title: 'A3', video: 60 }] },
    { unit: 'Unit 2', topics: [{ title: 'B1', video: 60 }, { title: 'B2', video: 60 }] },
    { unit: 'Unit 3', topics: [{ title: 'C1', video: 60, note: 'c1 notes' }] },
  ]);
  const stu = await student('lay', [k.id]);
  // the student finishes A1 (watching all of it) and reads nothing else
  const s0 = await struct(k.id);
  const a1 = s0.units[0].topics[0];
  const r0 = await watchAll(stu, a1.items[0].id, 60);
  assert.equal(r0.done, true); assert.equal(r0.topicDone, true);
  const before = await view(k.id, stu.token);
  const pct0 = before.pct;
  assert.ok(pct0 > 0);

  // 1. the layout as it is: nothing changes, and students are not told the content was "updated"
  const same = layoutOf(s0);
  const dry0 = (await lay(k.id, same, false)).body;
  assert.equal(dry0.applied, false); assert.equal(dry0.summary.error, 0); assert.deepEqual(dry0.layout, { units: 3, newUnits: 0, renamed: 0, unitsMoved: 0, topicsMoved: 0, topicsReordered: 0 });
  const app0 = (await lay(k.id, same, true)).body;
  assert.equal(app0.applied, true); assert.equal(app0.summary.skip, 6);
  assert.deepEqual(shape(await struct(k.id)), shape(s0));
  assert.equal((await mine(stu.token)).find((x) => x.id === k.id).updatedItems, 0, 'unchanged content is not flagged as updated');

  // 2. reverse the topics of Unit 1 (dry run first: nothing moves)
  const rev = layoutOf(s0, (u) => u[0].topics.reverse());
  const dry1 = (await lay(k.id, rev, false)).body;
  assert.equal(dry1.layout.topicsReordered, 2, 'reversing three: the middle one stays'); assert.deepEqual(shape(await struct(k.id)), shape(s0), 'a dry run changes nothing');
  assert.equal((await lay(k.id, rev, true)).body.applied, true);
  assert.deepEqual(shape(await struct(k.id))[0], ['Unit 1', ['A3', 'A2', 'A1']]);
  assert.deepEqual((await view(k.id, stu.token)).units[0].topics.map((t) => t.title), ['A3', 'A2', 'A1'], 'the student sees the new order at once');
  let pos = await positions(k.id);
  assert.ok(contiguous(pos.units) && Object.values(pos.topics).every(contiguous), JSON.stringify(pos));
  assert.equal((await view(k.id, stu.token)).units[0].topics.find((t) => t.title === 'A1').done, true, 'A1 is still done after it moved');

  // 3. move A2 into Unit 2 first, swap Unit 1 and Unit 3, rename Unit 2
  const s1 = await struct(k.id);
  const big = layoutOf(s1, (u) => {
    const a2 = u[0].topics.splice(u[0].topics.findIndex((t) => t.title === 'A2'), 1)[0];
    u[1].topics.unshift(a2);
    [u[0], u[2]] = [u[2], u[0]];
    u[1].title = 'Unit 2 renamed';
  });
  const dry2 = (await lay(k.id, big, false)).body;
  assert.equal(dry2.summary.error, 0, JSON.stringify(dry2.rows));
  assert.equal(dry2.layout.renamed, 1); assert.equal(dry2.layout.topicsMoved, 1);
  assert.equal((await lay(k.id, big, true)).body.applied, true);
  const s2 = await struct(k.id);
  assert.deepEqual(shape(s2), [['Unit 3', ['C1']], ['Unit 2 renamed', ['A2', 'B1', 'B2']], ['Unit 1', ['A3', 'A1']]]);
  pos = await positions(k.id);
  assert.ok(contiguous(pos.units) && Object.values(pos.topics).every(contiguous), JSON.stringify(pos));
  const v = await view(k.id, stu.token);
  assert.deepEqual(v.units.map((u) => u.title), ['Unit 3', 'Unit 2 renamed', 'Unit 1']);
  assert.equal(v.units[2].topics.find((t) => t.title === 'A1').done, true, 'progress moved with the topic');
  assert.equal(v.pct, pct0, 'the course percentage did not change');
  assert.equal(s2.units[0].topics[0].items.find((i) => i.kind === 'note').body, 'c1 notes', 'content moved with the topic');
  // its item still takes progress in the new place (the student is unlocked: units they opened stay open)
  assert.equal((await sync(s2.units[2].topics[0].items[0].id, 5, 5, stu.token)).status, 200);

  // 4. new unit, new topics (with video and notes), a topic renamed, one unit emptied (kept, not deleted)
  const s3 = await struct(k.id);
  const ed = layoutOf(s3, (u) => {
    u.push({ id: null, title: 'Unit 4 new', topics: [{ id: null, title: 'N1', video: YT, duration: '90', notes: 'new notes' }, { id: null, title: 'N2', notes: 'only notes' }] });
    u[1].topics.find((t) => t.title === 'B1').title = 'B1 renamed';
    u[0].topics.push(...u[2].topics.splice(0)); // Unit 1 is emptied into Unit 3
  });
  const out = (await lay(k.id, ed, true)).body;
  assert.equal(out.applied, true, JSON.stringify(out));
  assert.equal(out.layout.newUnits, 1); assert.equal(out.summary.create, 2);
  const s4 = await struct(k.id);
  assert.deepEqual(shape(s4), [['Unit 3', ['C1', 'A3', 'A1']], ['Unit 2 renamed', ['A2', 'B1 renamed', 'B2']], ['Unit 1', []], ['Unit 4 new', ['N1', 'N2']]]);
  const n1 = s4.units[3].topics[0];
  assert.equal(n1.items.find((i) => i.kind === 'video').duration, 90); assert.equal(n1.items.find((i) => i.kind === 'note').body, 'new notes');
  pos = await positions(k.id);
  assert.ok(contiguous(pos.units) && Object.values(pos.topics).every(contiguous), JSON.stringify(pos));
  assert.equal((await view(k.id, stu.token)).units.length, 4, 'the student sees the new unit');
  assert.equal(await (async () => (await view(k.id, stu.token)).units[2].topics.length)(), 0, 'and the empty one');
});

test('layout editor: all or nothing; every unit and every topic must be listed; units must be real and different; faculty only', async () => {
  const c = await setup();
  const k = await course([{ unit: 'Unit 1', topics: [{ title: 'A1', video: 60 }, { title: 'A2', video: 60 }] }, { unit: 'Unit 2', topics: [{ title: 'B1', video: 60 }] }]);
  const s0 = await struct(k.id), snap = JSON.stringify(shape(s0));
  const base = layoutOf(s0);
  const unchanged = async () => assert.equal(JSON.stringify(shape(await struct(k.id))), snap, 'nothing was changed');

  // a row with a problem blocks the whole layout, even when other rows are fine
  const bad = layoutOf(s0, (u) => { u[0].topics.reverse(); u[1].topics.push({ id: null, title: 'Broken', video: 'http://nope', duration: '60' }); });
  const r1 = (await lay(k.id, bad, true)).body;
  assert.equal(r1.applied, false); assert.equal(r1.blocked, true); assert.ok(r1.summary.error >= 1);
  assert.match(r1.rows.find((r) => r.status === 'error').message, /YouTube link or an https video/);
  await unchanged();
  // a topic listed twice
  const dup = layoutOf(s0); dup.rows.push({ ...dup.rows[0] });
  assert.equal((await lay(k.id, dup, true)).body.blocked, true); await unchanged();
  // a topic missing from the list is refused (nothing is dropped by leaving it out)
  const miss = layoutOf(s0, (u) => { u[0].topics.pop(); });
  const r2 = await lay(k.id, miss, true); assert.equal(r2.status, 400); assert.match(r2.body.error.message, /must list every topic/); await unchanged();
  // a unit missing from the list
  const noUnit = { ...base, units: base.units.slice(0, 1) };
  const r3 = await lay(k.id, noUnit, true); assert.equal(r3.status, 400); assert.match(r3.body.error.message, /every unit/); await unchanged();
  // a unit of another course; the same unit twice; no units at all
  const k2 = await course([{ unit: 'Other', topics: [{ title: 'Z1', video: 60 }] }]);
  const foreignUnit = (await struct(k2.id)).units[0].id;
  assert.equal((await lay(k.id, { ...base, units: [...base.units, { id: foreignUnit, title: 'Other' }] }, true)).status, 400);
  assert.equal((await lay(k.id, { ...base, units: [...base.units, base.units[0]] }, true)).status, 400);
  assert.equal((await lay(k.id, { ...base, units: [] }, true)).status, 400);
  // names: too short, same name twice (any capitals), a row that points at a unit that is not in the layout
  assert.equal((await lay(k.id, { ...base, units: [{ ...base.units[0], title: 'x' }, base.units[1]] }, true)).status, 400);
  assert.equal((await lay(k.id, { ...base, units: [{ ...base.units[0], title: 'SAME' }, { ...base.units[1], title: 'same' }] }, true)).status, 400);
  const ghost = { ...base, rows: base.rows.map((r, i) => (i === 0 ? { ...r, unitId: '', unit: 'Ghost unit' } : r)) };
  assert.equal((await lay(k.id, ghost, true)).body.blocked, true); await unchanged();
  const wrongUnit = { ...base, rows: base.rows.map((r, i) => (i === 0 ? { ...r, unitId: foreignUnit } : r)) };
  assert.equal((await lay(k.id, wrongUnit, true)).body.blocked, true); await unchanged();
  // permissions
  assert.equal((await lay(k.id, base, true, c.fac2)).status, 403);
  const stu = await student('layperm', [k.id]);
  assert.equal((await lay(k.id, base, true, stu.token)).status, 403);
  assert.equal((await lay(k.id, base, true, c.adm)).status, 200, 'the admin may');
  await unchanged();
});

test('layout editor: a big reorder (60 topics reversed, units reversed) never trips the unique positions; running it twice is the same as once', async () => {
  const spec = [0, 1, 2, 3].map((u) => ({ unit: `Unit ${u + 1}`, topics: Array.from({ length: 15 }, (_, i) => ({ title: `T${u + 1}.${i + 1}`, video: 60 })) }));
  const k = await course(spec);
  const s0 = await struct(k.id);
  const l = layoutOf(s0, (u) => { u.reverse(); u.forEach((x) => x.topics.reverse()); });
  const dry = (await lay(k.id, l, false)).body;
  assert.equal(dry.summary.error, 0); assert.equal(dry.layout.topicsReordered, 56, 'the middle topic of each odd-length unit stays where it is');
  assert.equal((await lay(k.id, l, true)).body.applied, true);
  const s1 = await struct(k.id);
  assert.deepEqual(shape(s1), shape(s0).reverse().map(([t, ts]) => [t, [...ts].reverse()]));
  const pos = await positions(k.id);
  assert.ok(contiguous(pos.units) && Object.values(pos.topics).every(contiguous));
  const again = (await lay(k.id, layoutOf(s1), true)).body;
  assert.equal(again.applied, true); assert.equal(again.layout.topicsReordered, 0);
  assert.deepEqual(shape(await struct(k.id)), shape(s1));
});

test('layout editor and unit unlocking: the unlock rule follows the new order, units a student has opened stay open', async () => {
  const k = await course([{ unit: 'Unit 1', topics: [{ title: 'Topic A', video: 60 }] }, { unit: 'Unit 2', topics: [{ title: 'Topic B', video: 60 }] }]);
  const fresh = await student('unl1', [k.id]);   // has never opened the course page
  const opened = await student('unl2', [k.id]);
  const s0 = await struct(k.id);
  const [itemA, itemB] = [s0.units[0].topics[0].items[0].id, s0.units[1].topics[0].items[0].id];
  assert.equal((await sync(itemB, 5, 5, fresh.token)).status, 403, 'unit 2 is locked until unit 1 reaches 90%');
  assert.equal((await sync(itemB, 5, 5, fresh.token)).body.error.code, 'unit_locked');
  await watchAll(opened, itemA, 60);
  await view(k.id, opened.token);           // opening the course page remembers which units are open
  assert.equal((await sync(itemB, 5, 5, opened.token)).status, 200, 'finished unit 1: unit 2 is open');
  // swap the units
  assert.equal((await lay(k.id, layoutOf(s0, (u) => u.reverse()), true)).body.applied, true);
  assert.equal((await sync(itemB, 5, 5, fresh.token)).status, 200, 'B is now the first unit: always open');
  assert.equal((await sync(itemA, 5, 5, fresh.token)).body.error.code, 'unit_locked', 'A is now behind B');
  assert.equal((await sync(itemA, 10, 10, opened.token)).status, 200, 'the student who had opened A keeps it open');
});

// ------------------------------------------------------------------ video lectures, verified watching and completion
test('video lectures: verified watching cannot be rushed, the threshold is the admin\'s, resume follows the student, only YouTube / https files', async () => {
  const k = await course([{ unit: 'Unit 1', topics: [{ title: 'Lecture', video: 100 }] }]);
  const stu = await student('vid', [k.id]);
  const item = (await struct(k.id)).units[0].topics[0].items[0].id;
  // a tampered client claims the whole video at once: the server gives at most a few seconds
  let r = (await sync(item, 100, 100, stu.token)).body;
  assert.ok(r.watched <= 3 && r.done === false, `first report is capped (${r.watched})`);
  assert.equal(r.threshold, 90, '90% of 100 s');
  r = (await sync(item, 100, 100, stu.token)).body;
  assert.ok(r.watched < 10 && r.done === false, `a second report straight after still cannot jump (${r.watched})`);
  // watched time never goes backwards, and resume follows the player (also a rewind)
  await age(stu.id, item, 30);
  r = (await sync(item, 30, 30, stu.token)).body; assert.ok(r.watched >= 29 && r.watched <= 30, `${r.watched}`); assert.equal(r.resume, 30);
  r = (await sync(item, 5, 5, stu.token)).body; assert.ok(r.watched >= 29, 'rewinding keeps what was watched'); assert.equal(r.resume, 5, 'but resume follows the player');
  r = (await sync(item, 500, 500, stu.token)).body; assert.ok(r.watched <= 100 && r.resume <= 100, 'never above the video length');
  const row = (await db.query('SELECT watched_sec AS w, resume_sec AS p, done FROM item_progress WHERE student_id = ? AND item_id = ?', [stu.id, item]))[0];
  assert.ok(Number(row.w) <= 100 && Number(row.p) <= 100);
  // finishing exactly at the threshold: 89 s is not enough, 90 s is
  const k2 = await course([{ unit: 'Unit 1', topics: [{ title: 'Lecture', video: 100 }] }]);
  const s2 = await student('vid2', [k2.id]);
  const it2 = (await struct(k2.id)).units[0].topics[0].items[0].id;
  await sync(it2, 1, 1, s2.token);
  await age(s2.id, it2, 60); assert.equal((await sync(it2, 89, 89, s2.token)).body.done, false, '89 s of 100 is not enough');
  await age(s2.id, it2, 5);
  r = (await sync(it2, 90, 90, s2.token)).body;
  assert.equal(r.done, true); assert.equal(r.justCompleted, true); assert.equal(r.topicDone, true); assert.equal(r.courseComplete, true);
  r = (await sync(it2, 90, 90, s2.token)).body; assert.equal(r.justCompleted, false, 'completion is reported once');
  assert.equal((await view(k2.id, s2.token)).pct, 100);
  const cert = await call('GET', `/courses/${k2.id}/certificate`, null, s2.token);
  assert.equal(cert.status, 200); assert.ok(cert.body.certificate, 'a finished course has its certificate');

  // the admin's threshold decides (50-100%)
  const was = await setSettings({ videoThresholdPct: 60 });
  try {
    const k3 = await course([{ unit: 'Unit 1', topics: [{ title: 'Lecture', video: 100 }] }]);
    const s3 = await student('vid3', [k3.id]);
    const it3 = (await struct(k3.id)).units[0].topics[0].items[0].id;
    const t = (await sync(it3, 1, 1, s3.token)).body.threshold; assert.equal(t, 60);
    await age(s3.id, it3, 100); assert.equal((await sync(it3, 60, 60, s3.token)).body.done, true, 'at 60% it finishes');
  } finally { await setSettings({ videoThresholdPct: was.videoThresholdPct }); }
  assert.equal((await call('PUT', '/admin/settings', { ...(await call('GET', '/admin/settings', null, (await setup()).adm)).body.settings, videoThresholdPct: 101 }, (await setup()).adm)).status, 400, 'above 100% is refused');

  // video links
  const c = await setup(), u = (await struct(k.id)).units[0].id;
  const add = (src, duration = 60) => call('POST', `/author/units/${u}/topics`, { title: `Link ${++n}`, type: 'video', src, duration }, c.fac);
  for (const ok of ['https://www.youtube.com/watch?v=dQw4w9WgXcQ', 'https://youtu.be/dQw4w9WgXcQ', 'https://www.youtube.com/embed/dQw4w9WgXcQ', 'https://www.youtube.com/shorts/dQw4w9WgXcQ', 'https://m.youtube.com/watch?v=dQw4w9WgXcQ', 'https://x.example.com/a.webm', 'https://x.example.com/a.m3u8?t=1']) assert.equal((await add(ok)).status, 201, ok);
  for (const no of ['http://www.youtube.com/watch?v=dQw4w9WgXcQ', 'https://www.youtube.com/watch?v=short', 'https://evil.example.com/watch?v=dQw4w9WgXcQ', 'javascript:alert(1)', 'https://x.example.com/a.exe', '']) assert.equal((await add(no)).status, 400, no);
  assert.equal((await add(YT, 4)).status, 400); assert.equal((await add(YT, 5)).status, 201); assert.equal((await add(YT, 86400)).status, 201); assert.equal((await add(YT, 86401)).status, 400); assert.equal((await add(YT, 12.5)).status, 400);
});

test('progress: access rules, non-video items, topics with several items, course completion, percentages and certificates', async () => {
  const k = await course([
    { unit: 'Unit 1', topics: [{ title: 'Both', video: 60, note: 'read me' }, { title: 'Only video', video: 60 }] },
    { unit: 'Unit 2', topics: [{ title: 'Second unit', video: 60 }] },
  ]);
  const c = await setup();
  const outsider = await student('prog0');
  const stu = await student('prog1', [k.id]);
  const s0 = await struct(k.id);
  const both = s0.units[0].topics[0], only = s0.units[0].topics[1], second = s0.units[1].topics[0];
  const [bothVideo, bothNote] = [both.items.find((i) => i.kind === 'video').id, both.items.find((i) => i.kind === 'note').id];

  assert.equal((await sync(bothVideo, 5, 5, outsider.token)).body.error.code, 'not_enrolled');
  assert.equal((await call('POST', `/items/${bothNote}/complete`, {}, outsider.token)).status, 403);
  assert.equal((await call('GET', `/courses/${k.id}`, null, outsider.token)).status, 404);
  assert.equal((await call('POST', '/items/nosuchitem1/progress', { watched: 1, position: 1 }, stu.token)).status, 404);
  assert.equal((await call('POST', '/items/' + bothVideo + '/progress', {}, null)).status, 401);

  // a note is confirmed by the student; a video cannot be "completed" by hand; the topic finishes only when ALL its items are done
  assert.equal((await sync(bothNote, 5, 5, stu.token)).status, 400, 'not a video');
  assert.equal((await call('POST', `/items/${bothVideo}/complete`, {}, stu.token)).status, 400, 'videos complete by watching');
  let r = (await watchAll(stu, bothVideo, 60));
  assert.equal(r.done, true); assert.equal(r.topicDone, false, 'the note is still open');
  assert.equal((await view(k.id, stu.token)).units[0].topics[0].done, false);
  r = (await call('POST', `/items/${bothNote}/complete`, {}, stu.token)).body;
  assert.equal(r.done, true); assert.equal(r.topicDone, true); assert.equal(r.courseComplete, false);
  let v = await view(k.id, stu.token);
  assert.equal(v.units[0].topics[0].done, true);
  assert.equal(v.pct, 33, '1 of 3 topics');
  assert.equal(v.units[1].unlocked, false, 'unit 2 needs 90% of unit 1 (1 of 2 topics is 50%)');
  assert.equal((await sync(second.items[0].id, 5, 5, stu.token)).body.error.code, 'unit_locked');
  const certEarly = await call('GET', `/courses/${k.id}/certificate`, null, stu.token);
  assert.ok(certEarly.status >= 400, 'no certificate before the course is finished');

  // finishing the rest unlocks unit 2 and completes the course
  r = await watchAll(stu, only.items[0].id, 60); assert.equal(r.topicDone, true);
  v = await view(k.id, stu.token); assert.equal(v.units[1].unlocked, true); assert.equal(v.pct, 67);
  r = await watchAll(stu, second.items[0].id, 60);
  assert.equal(r.courseComplete, true);
  v = await view(k.id, stu.token); assert.equal(v.pct, 100);
  assert.equal((await mine(stu.token)).find((x) => x.id === k.id).pct, 100, 'the list agrees at once');
  const cert = await call('GET', `/courses/${k.id}/certificate`, null, stu.token); assert.equal(cert.status, 200);
  const again = await call('GET', `/courses/${k.id}/certificate`, null, stu.token);
  assert.equal(again.body.certificate.code || again.body.certificate.id, cert.body.certificate.code || cert.body.certificate.id, 'asking again gives the same certificate');

  // topics with no content are left out of the percentages
  const empty = (await call('POST', `/author/units/${s0.units[1].id}/topics`, { title: 'Empty topic' }, c.fac)).body.id;
  assert.ok(empty);
  assert.equal((await view(k.id, stu.token)).pct, 100, 'an empty topic does not lower a finished course');
  // adding content to a finished course lowers the percentage but never un-finishes what was done, and the certificate stays
  const added = (await call('POST', `/author/topics/${empty}/items`, { kind: 'video', title: 'More', src: YT, duration: 60 }, c.fac)).body;
  v = await view(k.id, stu.token);
  assert.equal(v.pct, 75, '3 of 4 topics');
  assert.equal(v.units[0].topics[0].done, true);
  assert.equal(v.units[1].unlocked, true, 'an opened unit stays open');
  // NOTE (current behaviour, reported to the owner): the download is locked again until the new topic is finished, although the certificate was earned
  assert.equal((await call('GET', `/courses/${k.id}/certificate`, null, stu.token)).status, 403);
  assert.ok(added.id);
});

test('faculty edits and students\' progress: changing a duration, deleting an item or a topic, renaming; the student always sees the current course', async () => {
  const c = await setup();
  const k = await course([{ unit: 'Unit 1', topics: [{ title: 'T1', video: 100 }, { title: 'T2', video: 60, note: 'n2' }, { title: 'T3', video: 60 }] }]);
  const stu = await student('edit', [k.id]), stu2 = await student('edit2', [k.id]);
  const s0 = await struct(k.id);
  const [t1, t2, t3] = s0.units[0].topics;
  const v1 = t1.items[0].id;
  // student 1 has watched 80 s of 100 (not enough); student 2 nothing
  await sync(v1, 1, 1, stu.token); await age(stu.id, v1, 100); await sync(v1, 80, 80, stu.token);
  assert.equal((await view(k.id, stu.token)).units[0].topics[0].items[0].done, false);
  // the faculty corrects the length to 85 s: 90% is 77 s, the student has watched 80 s, so it completes at once and the topic with it
  assert.equal((await call('PUT', `/author/items/${v1}`, { kind: 'video', title: 'T1', src: YT, duration: 85 }, c.fac)).status, 200);
  let v = await view(k.id, stu.token);
  assert.equal(v.units[0].topics[0].done, true); assert.equal(v.pct, 33);
  assert.equal((await view(k.id, stu2.token)).units[0].topics[0].done, false, 'the other student is not touched');
  assert.equal((await mine(stu.token)).find((x) => x.id === k.id).updatedItems, 0, 'completing a video by the correction is not an "updated" video');

  // delete an item: the topic can finish with what is left; deleting a topic removes its progress and closes the gap
  const noteId = t2.items.find((i) => i.kind === 'note').id;
  await watchAll(stu, t2.items.find((i) => i.kind === 'video').id, 60);
  assert.equal((await view(k.id, stu.token)).units[0].topics[1].done, false, 'the note is open');
  // a video the student has finished, then changed by the faculty later, is flagged UPDATED for that student
  await new Promise((r) => setTimeout(r, 1100));
  assert.equal((await call('PUT', `/author/items/${t2.items.find((i) => i.kind === 'video').id}`, { kind: 'video', title: 'T2', src: 'https://youtu.be/dQw4w9WgXcQ', duration: 60 }, c.fac)).status, 200);
  const flagged = (await view(k.id, stu.token)).units[0].topics.find((t) => t.title === 'T2').items.find((i) => i.kind === 'video');
  assert.equal(flagged.isUpdated, true, 'a finished video the faculty changed afterwards is flagged');
  assert.equal((await call('DELETE', `/author/items/${noteId}`, null, c.fac)).status, 200);
  const items = (await struct(k.id)).units[0].topics[1].items; assert.equal(items.length, 1); assert.equal(items[0].position, 0, 'positions close up');
  assert.equal((await db.query('SELECT COUNT(*) AS n FROM item_progress WHERE item_id = ?', [noteId]))[0].n, 0);
  assert.equal((await call('DELETE', `/author/topics/${t3.id}`, null, c.fac)).status, 200);
  const pos = await positions(k.id);
  assert.ok(Object.values(pos.topics).every(contiguous), `positions close up: ${JSON.stringify(pos)}`);
  v = await view(k.id, stu.token);
  assert.deepEqual(v.units[0].topics.map((t) => t.title), ['T1', 'T2']);
  assert.equal((await db.query('SELECT COUNT(*) AS n FROM topic_progress WHERE topic_id = ?', [t3.id]))[0].n, 0);
  // renaming a topic or unit shows at once and keeps progress
  assert.equal((await call('PUT', `/author/topics/${t1.id}`, { title: 'T1 renamed' }, c.fac)).status, 200);
  assert.equal((await call('PUT', `/author/units/${s0.units[0].id}`, { title: 'Unit one' }, c.fac)).status, 200);
  v = await view(k.id, stu.token);
  assert.equal(v.units[0].title, 'Unit one'); assert.equal(v.units[0].topics[0].title, 'T1 renamed'); assert.equal(v.units[0].topics[0].done, true);
  // moving topics and items one step (the Studio arrows) also shows at once
  assert.equal((await call('POST', `/author/topics/${t2.id}/move`, { dir: -1 }, c.fac)).status, 200);
  assert.deepEqual((await view(k.id, stu.token)).units[0].topics.map((t) => t.title), ['T2', 'T1 renamed']);
  // an unpublished or deleted unit takes its progress with it
  assert.equal((await call('DELETE', `/author/units/${s0.units[0].id}`, null, c.fac)).status, 200);
  assert.equal((await db.query('SELECT COUNT(*) AS n FROM item_progress WHERE course_id = ? AND student_id = ?', [k.id, stu.id]))[0].n, 0);
  assert.equal((await view(k.id, stu.token)).units.length, 0, 'the course page shows it at once (the My courses cards catch up within 10 s)');
});

test('a student who is also faculty (like a real account) enrols in a course they own and sees it', async () => {
  const c = await setup();
  const regId = `DR${stamp}${++n}`.slice(0, 20);
  const u = (await call('POST', '/users', { regId, name: 'Dual Role', roles: ['student', 'faculty'], departmentIds: [c.dept], year: 1, password: 'Temp#12345' }, c.adm)).body.user;
  const sw = async (role, tok) => (await call('POST', '/auth/switch-role', { role }, tok)).body.token;
  const first = (await login(regId, 'Temp#12345')).token;
  const fac = await sw('faculty', first);
  const code = `DU${stamp}${n}`.slice(0, 16);
  const cid = (await call('POST', '/subjects', { title: `Dual ${stamp}`, code, departmentId: c.dept, facultyId: u.id }, c.adm)).body.id;
  const uid = (await call('POST', `/author/courses/${cid}/units`, { title: 'Unit 1' }, fac)).body.id;
  await call('POST', `/author/units/${uid}/topics`, { title: 'Topic T', type: 'video', src: YT, duration: 60 }, fac);
  assert.equal((await call('PUT', `/author/courses/${cid}/publish`, { published: true }, fac)).status, 200);
  const stu = await sw('student', fac);
  assert.equal((await call('POST', `/courses/${cid}/enrol`, {}, stu)).status, 200);
  assert.ok((await mine(stu)).some((x) => x.id === cid));
  assert.equal((await view(cid, stu)).units[0].topics.length, 1);
});

// ------------------------------------------------------------------ the cache must never keep "nothing" or a short list
test('cache: an empty answer is never remembered, a refused answer is not stored, a good answer is kept and shared', async () => {
  const cache = require('../src/config/cache');
  const key = `t:${stamp}:${++n}`;
  let calls = 0;
  assert.equal(await cache.wrap(key, 30, async () => { calls++; return null; }), null);
  assert.equal(await cache.wrap(key, 30, async () => { calls++; return undefined; }), undefined);
  assert.equal(calls, 2, 'null / undefined are asked again every time');
  assert.equal(await cache.wrap(key, 30, async () => { calls++; return 0; }), 0, 'zero is a real answer');
  assert.equal(await cache.wrap(key, 30, async () => { calls++; return 99; }), 0); assert.equal(calls, 3, 'and is kept');
  const k2 = `t:${stamp}:${++n}`;
  assert.deepEqual(await cache.wrap(k2, 30, async () => ({ short: true }), (v) => !v.short), { short: true }, 'the caller still gets the answer');
  assert.deepEqual(await cache.wrap(k2, 30, async () => ({ full: true }), (v) => !v.short), { full: true }, 'but the short one was not stored');
  assert.deepEqual(await cache.wrap(k2, 30, async () => ({ other: 1 }), (v) => !v.short), { full: true }, 'the full one is kept');
  // concurrent misses still share one load
  const k3 = `t:${stamp}:${++n}`; let loads = 0;
  const all = await Promise.all(Array.from({ length: 20 }, () => cache.wrap(k3, 30, async () => { loads++; await new Promise((r) => setTimeout(r, 30)); return 7; })));
  assert.equal(loads, 1); assert.ok(all.every((x) => x === 7));
  await cache.del(key, k2, k3);
});

test('My courses: a list that came out shorter than the student\'s enrolments is shown but not remembered; a complete one is remembered', async () => {
  const k1 = await course([{ unit: 'Unit 1', topics: [{ title: 'Topic one', video: 60 }] }]), k2 = await course([{ unit: 'Unit 1', topics: [{ title: 'Topic two', video: 60 }] }]);
  const stu = await student('inc', [k1.id, k2.id]);
  const Course = require('../src/models/Course'), svc = require('../src/services/courseService'), cache = require('../src/config/cache');
  const real = Course.catalog, user = { id: stu.id, tenantId: 1 };
  await cache.del(`courses:${stu.id}`);
  Course.catalog = async (id) => (id === k2.id ? null : real(id)); // one outline "could not be read at that moment"
  try {
    const short = await svc.listCourses(user);
    assert.equal(short.length, 1);
    assert.equal(JSON.stringify(short).includes('incomplete'), false, 'nothing extra reaches the browser');
  } finally { Course.catalog = real; }
  const full = await svc.listCourses(user);
  assert.equal(full.length, 2, 'the very next request rebuilds it: the short answer was not remembered');
  let reads = 0; Course.catalog = async (id) => { reads++; return real(id); };
  try { await svc.listCourses(user); await svc.listCourses(user); } finally { Course.catalog = real; }
  assert.equal(reads, 0, 'a complete list is served from memory');
  // and "course not found" is no longer remembered for the 5 minutes of the outline cache
  assert.equal(await real('nosuchcourse'), null);
  assert.equal(await cache.get('catalog:nosuchcourse'), undefined);
});

// ------------------------------------------------------------------ the editor's own logic (the browser module) talking to the real server
test('the browser editor logic and the server agree: what the editor shows is what the server saves', async () => {
  const E = await import('../../client/src/utils/outlineEditor.js');
  const k = await course([
    { unit: 'Unit 1', topics: [{ title: 'Alpha', video: 100, note: 'alpha notes' }, { title: 'Beta', video: 60 }, { title: 'Gamma', video: 60 }] },
    { unit: 'Unit 2', topics: [{ title: 'Delta', video: 60 }] },
  ]);
  const stu = await student('edag', [k.id]);
  const s0 = await struct(k.id);
  await watchAll(stu, s0.units[0].topics[0].items.find((i) => i.kind === 'video').id, 100);
  await call('POST', `/items/${s0.units[0].topics[0].items.find((i) => i.kind === 'note').id}/complete`, {}, stu.token); // Alpha is finished
  let m = E.fromCourse(s0.units);
  const key = (t) => m.units.flatMap((u) => u.topics).find((x) => x.title === t).key;
  m = E.shiftTopic(m, key('Alpha'), 1);                         // Alpha below Beta
  m = E.shiftTopic(m, key('Gamma'), 1);                         // Gamma into Unit 2 (the start)
  m = E.moveTopic(m, key('Beta'), m.units[1].key, null);        // Beta to the end of Unit 2
  m = E.addUnit(m, 'Unit 3 extra');
  m = E.addTopic(m, m.units[2].key, 'Extra topic'); m = E.setTopic(m, key('Extra topic'), { video: 'https://youtu.be/dQw4w9WgXcQ', dur: '1:30', notes: 'extra' });
  m = E.setTopic(m, key('Delta'), { title: 'Delta renamed', dur: '75' });
  m = E.setUnitTitle(m, m.units[0].key, 'Unit One');
  m = E.shiftUnit(m, m.units[1].key, -1);                       // Unit 2 above Unit One
  assert.equal(E.problems(m).length, 0); assert.equal(E.unitProblems(m).length, 0);
  const shown = m.units.map((u) => [u.title, u.topics.map((t) => t.title)]);
  const { rows } = E.toRows(m);
  const dry = await lay(k.id, { rows, units: E.toLayoutUnits(m) }, false);
  assert.equal(dry.body.summary.error, 0, JSON.stringify(dry.body.rows));
  const real = await lay(k.id, { rows, units: E.toLayoutUnits(m) }, true);
  assert.equal(real.body.applied, true);
  const s1 = await struct(k.id);
  assert.deepEqual(shape(s1), shown, 'the server saved exactly the order the editor showed');
  const delta = s1.units.flatMap((u) => u.topics).find((t) => t.title === 'Delta renamed');
  assert.equal(delta.items.find((i) => i.kind === 'video').duration, 75);
  assert.equal(delta.items.find((i) => i.kind === 'video').src, YT, 'a duration-only change left the video link alone');
  // the finished topic is still finished and nothing is flagged "updated" for the student by the move itself
  const v = await view(k.id, stu.token);
  assert.equal(v.units.flatMap((u) => u.topics).find((t) => t.title === 'Alpha').done, true);
  assert.equal(v.units.flatMap((u) => u.topics).flatMap((t) => t.items).filter((i) => i.isUpdated).length, 0);
  // the second time round the editor starts from what the server now has, and an untouched editor changes nothing
  const again = E.fromCourse(s1.units);
  const r = await lay(k.id, { rows: E.toRows(again).rows, units: E.toLayoutUnits(again) }, true);
  assert.equal(r.body.applied, true); assert.deepEqual(r.body.layout, { units: 3, newUnits: 0, renamed: 0, unitsMoved: 0, topicsMoved: 0, topicsReordered: 0 });
  assert.deepEqual(shape(await struct(k.id)), shown);
});

// ------------------------------------------------------------------ the percentage parameters run from 0 to 100
test('percentage parameters: 0 to 100 are accepted, outside is refused; 0% opens every unit and completes a video at once; 100% asks for everything', async () => {
  const c = await setup();
  const was = (await call('GET', '/admin/settings', null, c.adm)).body.settings;
  const put = (patch) => call('PUT', '/admin/settings', { ...was, ...patch }, c.adm);
  try {
    for (const k of ['videoThresholdPct', 'unitUnlockPct', 'attendanceThresholdPct']) {
      assert.equal((await put({ [k]: 0 })).status, 200, `${k} = 0`);
      assert.equal((await call('GET', '/admin/settings', null, c.adm)).body.settings[k], 0);
      assert.equal((await put({ [k]: 100 })).status, 200, `${k} = 100`);
      for (const bad of [-1, 101, 50.5, '50x', null]) assert.equal((await put({ [k]: bad })).status, 400, `${k} = ${bad}`);
      assert.equal((await put({ [k]: was[k] })).status, 200);
    }
    assert.equal((await call('GET', '/admin/settings', null, c.adm)).body.limits.unit_unlock_pct[0], 0, 'the sliders start at 0');

    // 0% unlock: every unit is open from the start; 0% video: a video counts as soon as it is played
    assert.equal((await put({ unitUnlockPct: 0, videoThresholdPct: 0 })).status, 200);
    const k = await course([{ unit: 'Unit 1', topics: [{ title: 'First topic', video: 60 }] }, { unit: 'Unit 2', topics: [{ title: 'Second topic', video: 60 }] }, { unit: 'Unit 3', topics: [{ title: 'Third topic', video: 60 }] }]);
    const stu = await student('pct0', [k.id]);
    const s0 = await struct(k.id), item = (i) => s0.units[i].topics[0].items[0].id;
    assert.ok((await view(k.id, stu.token)).units.every((u) => u.unlocked), 'every unit is open');
    let r = (await sync(item(2), 1, 1, stu.token)); assert.equal(r.status, 200, 'the last unit can be started first');
    assert.equal(r.body.threshold, 0); assert.equal(r.body.done, true, 'the first report completes the video'); assert.equal(r.body.justCompleted, true); assert.equal(r.body.topicDone, true);
    assert.equal((await sync(item(2), 1, 1, stu.token)).body.justCompleted, false, 'only once');
    for (const i of [0, 1]) assert.equal((await sync(item(i), 1, 1, stu.token)).body.done, true);
    assert.equal((await view(k.id, stu.token)).pct, 100);
    assert.equal((await call('GET', `/courses/${k.id}/certificate`, null, stu.token)).status, 200);
    // a student already part-way when the admin lowers the bar to 0% finishes on the next report
    assert.equal((await put({ unitUnlockPct: was.unitUnlockPct, videoThresholdPct: was.videoThresholdPct })).status, 200);
    const k2 = await course([{ unit: 'Unit 1', topics: [{ title: 'Only topic', video: 100 }] }]);
    const s2 = await student('pct0b', [k2.id]);
    const it2 = (await struct(k2.id)).units[0].topics[0].items[0].id;
    assert.equal((await sync(it2, 5, 5, s2.token)).body.done, false);
    assert.equal((await put({ videoThresholdPct: 0 })).status, 200);
    assert.equal((await sync(it2, 6, 6, s2.token)).body.done, true, 'lowering the bar completes it on the next report');

    // 100%: the unit must be completely done to open the next, and the whole video must be watched
    assert.equal((await put({ unitUnlockPct: 100, videoThresholdPct: 100 })).status, 200);
    const k3 = await course([{ unit: 'Unit 1', topics: [{ title: 'Topic one', video: 60 }, { title: 'Topic two', video: 60 }] }, { unit: 'Unit 2', topics: [{ title: 'Topic three', video: 60 }] }]);
    const s3 = await student('pct100', [k3.id]);
    const st3 = await struct(k3.id);
    const [a, b, nxt] = [st3.units[0].topics[0].items[0].id, st3.units[0].topics[1].items[0].id, st3.units[1].topics[0].items[0].id];
    r = (await sync(a, 1, 1, s3.token)).body; assert.equal(r.threshold, 60, '100% of 60 s');
    await age(s3.id, a, 30); assert.equal((await sync(a, 59, 59, s3.token)).body.done, false, '59 of 60 s is not enough at 100%');
    await age(s3.id, a, 5); assert.equal((await sync(a, 60, 60, s3.token)).body.done, true);
    assert.equal((await sync(nxt, 1, 1, s3.token)).body.error.code, 'unit_locked', 'one of two topics is 50%');
    assert.equal((await view(k3.id, s3.token)).units[1].unlocked, false);
    await watchAll(s3, b, 60);
    assert.equal((await view(k3.id, s3.token)).units[1].unlocked, true, 'a finished unit opens the next');
    assert.equal((await sync(nxt, 1, 1, s3.token)).status, 200);
  } finally { await put({}); }
});

// ------------------------------------------------------------------ what faculty see
test('faculty progress: partial watching, a finished video with its note left, the class funnel, per-topic counts, and one student topic by topic', async () => {
  const c = await setup();
  const k = await course([
    { unit: 'Unit A', topics: [{ title: 'Topic one', video: 100, note: 'Read this' }, { title: 'Topic two', video: 100 }] },
    { unit: 'Unit B', topics: [{ title: 'Topic three', video: 100 }] },
  ]);
  const st = await struct(k.id);
  const v1 = st.units[0].topics[0].items.find((i) => i.kind === 'video').id, n1 = st.units[0].topics[0].items.find((i) => i.kind === 'note').id, v2 = st.units[0].topics[1].items[0].id;
  const none = await student('sc0', [k.id]), part = await student('sc1', [k.id]), vidOnly = await student('sc2', [k.id]), ahead = await student('sc3', [k.id]);

  await sync(v1, 1, 1, part.token); await age(part.id, v1, 40); assert.equal((await sync(v1, 50, 50, part.token)).body.done, false); // half-way through one video
  await watchAll(vidOnly, v1, 100);                                                                                              // video done, note not opened
  await watchAll(ahead, v1, 100); assert.equal((await call('POST', `/items/${n1}/complete`, {}, ahead.token)).status, 200);
  await watchAll(ahead, v2, 100);

  const sc = (await call('GET', `/mentoring/courses/${k.id}/scholars`, null, c.fac)).body;
  const by = (s) => sc.scholars.find((x) => x.id === s.id);
  assert.equal(sc.summary.enrolled, 4); assert.equal(sc.summary.started, 3); assert.equal(sc.summary.notStarted, 1); assert.equal(sc.course.topics, 3);
  // never opened: nothing at all
  assert.equal(by(none).last, null); assert.equal(by(none).now, null); assert.equal(by(none).watched, 0); assert.equal(by(none).done, 0);
  // half-way through a video: shows real progress and recent activity, although no topic is finished
  assert.equal(by(part).done, 0); assert.equal(by(part).watched, 17); assert.equal(by(part).days, 0); assert.ok(by(part).last); assert.equal(by(part).now.topic, 'Topic one'); assert.equal(by(part).waiting, 1);
  // video done, note left: a third of the video time, no topic finished, one topic waiting
  assert.equal(by(vidOnly).done, 0); assert.equal(by(vidOnly).watched, 33); assert.equal(by(vidOnly).waiting, 1);
  // two topics finished
  assert.equal(by(ahead).done, 2); assert.equal(by(ahead).progress, 67); assert.equal(by(ahead).watched, 67); assert.equal(by(ahead).waiting, 0);
  assert.equal(sc.summary.completed, 0); assert.equal(sc.summary.avgTopics, 0.5);
  // the class funnel and recency
  assert.deepEqual(sc.funnel.map((f) => f.n), [4, 3, 1, 1, 1, 0]);
  assert.deepEqual(sc.activity, { today: 3, week: 0, older: 0, never: 1 });
  // per topic: finished, part-way, not started
  const t1 = sc.units[0].topics[0];
  assert.deepEqual([t1.finished, t1.inProgress, t1.notStarted], [1, 2, 1]);
  assert.equal(t1.classWatched, 63);                                  // (50 + 100 + 100) of 4 x 100 seconds
  assert.deepEqual([sc.units[0].topics[1].finished, sc.units[1].topics[0].reach], [1, 0]);
  assert.equal(sc.drop.fewer >= 1, true);

  // one student, topic by topic
  const d = (await call('GET', `/mentoring/courses/${k.id}/scholars/${vidOnly.id}`, null, c.fac)).body;
  assert.equal(d.summary.finished, 0); assert.equal(d.summary.waiting, 1); assert.equal(d.summary.watched, 33); assert.equal(d.summary.total, 3); assert.equal(d.summary.now.topic, 'Topic one');
  const row = d.units[0].topics[0];
  assert.equal(row.state, 'progress');
  assert.deepEqual(row.items.map((i) => [i.kind, i.done]), [['video', true], ['note', false]]);
  assert.equal(row.items[0].watched, 100); assert.ok(row.items[0].needSec > 0);
  assert.equal(d.units[0].topics[1].state, 'none'); assert.equal(d.units[1].unlocked, false);
  const e = (await call('GET', `/mentoring/courses/${k.id}/scholars/${ahead.id}`, null, c.fac)).body;
  assert.equal(e.summary.finished, 2); assert.equal(e.units[0].finished, 2); assert.equal(e.units[1].unlocked, true); assert.equal(e.units[0].topics[0].state, 'finished');
  // the same numbers on the older per-student screen
  const old = (await call('GET', `/mentoring/students/${vidOnly.id}`, null, c.fac)).body.courses.find((x) => x.id === k.id);
  assert.equal(old.watched, 33); assert.equal(old.total, 3); assert.ok(old.last);

  // who may look: the owner and an admin; not another faculty member, not a student, not for people outside the course
  assert.equal((await call('GET', `/mentoring/courses/${k.id}/scholars`, null, c.fac2)).status, 403);
  assert.equal((await call('GET', `/mentoring/courses/${k.id}/scholars/${vidOnly.id}`, null, c.fac2)).status, 403);
  assert.equal((await call('GET', `/mentoring/courses/${k.id}/scholars/${vidOnly.id}`, null, part.token)).status, 403);
  assert.equal((await call('GET', `/mentoring/courses/${k.id}/scholars/${vidOnly.id}`, null, c.adm)).status, 200);
  const outsider = await student('sc4', []);
  assert.equal((await call('GET', `/mentoring/courses/${k.id}/scholars/${outsider.id}`, null, c.fac)).status, 404, 'not enrolled');
  assert.equal((await call('GET', `/mentoring/courses/${k.id}/scholars/999999999`, null, c.fac)).status, 404);
  assert.equal((await call('GET', '/mentoring/courses/nosuchcourse/scholars/1', null, c.fac)).status, 404);

  // a student who has been deleted is no longer part of the class
  assert.equal((await call('DELETE', `/users/${none.id}`, null, c.adm)).status, 200);
  assert.equal((await call('GET', `/mentoring/courses/${k.id}/scholars`, null, c.fac)).body.summary.enrolled, 3);
});
