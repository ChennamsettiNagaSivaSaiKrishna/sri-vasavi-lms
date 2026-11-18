// Proctoring rules the admin controls: the per-quiz switch, whether the camera is required, photos per attempt, and the check-in interval.
// Same prerequisites as api.test.js (API running in development mode, freshly seeded database). Every setting changed here is put back at the end.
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
const jpeg = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(900, 7)]);

test('proctoring settings: the admin sets them, limits are enforced, faculty see only what is allowed', async () => {
  const adm = await login('ADMIN01');
  const before = (await call('GET', '/admin/settings', null, adm.token)).body.settings;
  for (const k of ['examPingSeconds', 'proctorCaptures', 'proctorPhotoDays', 'proctorCameraRequired', 'proctorPerQuiz', 'proctorDefault']) assert.notEqual(before[k], undefined, k);
  assert.equal(before.proctorCaptures, 3); assert.equal(before.proctorPerQuiz, true); assert.equal(before.proctorCameraRequired, false);
  assert.equal((await call('PUT', '/admin/settings', { ...before, proctorCaptures: 11 }, adm.token)).status, 400, 'at most 10 photos');
  assert.equal((await call('PUT', '/admin/settings', { ...before, examPingSeconds: 2 }, adm.token)).status, 400, 'check-in no faster than 5 s');
  assert.equal((await call('PUT', '/admin/settings', { ...before, proctorPhotoDays: 400 }, adm.token)).status, 400);
  try {
    assert.equal((await call('PUT', '/admin/settings', { ...before, proctorCaptures: 2, examPingSeconds: 9 }, adm.token)).status, 200, 'a partial save keeps the other values');
    const now = (await call('GET', '/admin/settings', null, adm.token)).body.settings;
    assert.equal(now.proctorCaptures, 2); assert.equal(now.examPingSeconds, 9); assert.equal(now.examAwaySeconds, before.examAwaySeconds);
    const fac = await login('FAC1001');
    assert.deepEqual((await call('GET', '/author/tests', null, fac.token)).body.proctor, { perQuiz: true, default: true });
  } finally { await call('PUT', '/admin/settings', before, adm.token); }
});

test('proctoring: a faculty member can switch it off per quiz; with the admin switch off every quiz follows the default; camera and photo rules apply', async () => {
  const adm = await login('ADMIN01'), fac = await login('FAC1001');
  const settings = (await call('GET', '/admin/settings', null, adm.token)).body.settings;
  const put = (patch) => call('PUT', '/admin/settings', { ...settings, ...patch }, adm.token); // the other parameters are sent as they are
  const cse = (await call('GET', '/meta/departments', null, adm.token)).body.departments.find((d) => d.code === 'CSE');
  const u = (await call('POST', '/users', { regId: `PX${stamp}`, name: 'Proctor Student', roles: ['student'], departmentIds: [cse.id], year: 1, password: 'Temp#12345' }, adm.token)).body.user;
  const stu = { token: (await login(u.regId, 'Temp#12345')).token };
  const course = (await call('GET', '/author/courses', null, fac.token)).body.courses[0];
  const mk = async (tag, extra = {}) => {
    const r = await call('POST', '/author/tests', { courseId: course.id, title: `Proctor ${stamp} ${tag}`, durationSec: 600, minSubmitSec: 0, visibility: 'all', status: 'live', ...extra }, fac.token);
    assert.equal(r.status, 201, JSON.stringify(r.body));
    await call('POST', `/author/tests/${r.body.id}/questions`, { q: 'Q?', options: ['no', 'yes'], answer: 1 }, fac.token);
    return r.body.id;
  };
  const info = async (id) => (await call('GET', `/tests/${id}/attempt`, null, stu.token)).body.test;
  const listed = async (id) => (await call('GET', '/author/tests', null, fac.token)).body.tests.find((t) => t.id === id);
  try {
    // faculty may choose: a new quiz is proctored unless they switch it off
    const on = await mk('on'), off = await mk('off', { proctored: false });
    assert.equal((await listed(on)).proctored, true); assert.equal((await listed(off)).proctored, false);
    assert.equal((await info(on)).proctor.on, true); assert.equal((await info(off)).proctor.on, false);
    assert.equal((await call('PUT', `/author/tests/${off}`, { title: `Proctor ${stamp} off`, durationSec: 600, proctored: true }, fac.token)).status, 200);
    assert.equal((await listed(off)).proctored, true, 'faculty can switch it back on');

    // the admin takes the choice away: every quiz follows the default
    await put({ proctorPerQuiz: false, proctorDefault: false });
    assert.equal((await call('GET', '/author/tests', null, fac.token)).body.proctor.perQuiz, false);
    assert.equal((await info(on)).proctor.on, false, 'default off: even a quiz made as proctored is plain');
    const forced = await mk('forced', { proctored: true });
    assert.equal((await info(forced)).proctor.on, false, 'faculty cannot override the default');
    await put({ proctorPerQuiz: true, proctorDefault: true });
    assert.equal((await info(on)).proctor.on, true);

    // camera: optional by default, required when the admin says so (a plain quiz never needs it)
    assert.equal((await call('POST', `/tests/${on}/attempts`, { camOk: false }, stu.token)).status, 201, 'optional: can begin without the camera');
    await put({ proctorCameraRequired: true });
    assert.equal((await info(on)).proctor.cameraRequired, true);
    const req = await mk('req');
    const refused = await call('POST', `/tests/${req}/attempts`, { camOk: false }, stu.token);
    assert.equal(refused.status, 403); assert.equal(refused.body.error.code, 'camera_required');
    assert.equal((await call('POST', `/tests/${req}/attempts`, { camOk: true }, stu.token)).status, 201);
    const plain = await mk('plain', { proctored: false });
    assert.equal((await call('POST', `/tests/${plain}/attempts`, { camOk: false }, stu.token)).status, 201, 'a plain quiz needs no camera');

    // photos: the admin's cap, none for a plain quiz
    const send = async (attemptId) => (await fetch(`${BASE}/attempts/${attemptId}/captures`, { method: 'POST', headers: { 'content-type': 'image/jpeg', authorization: `Bearer ${stu.token}`, 'x-reason': 'No face detected' }, body: jpeg })).json();
    const aReq = (await call('GET', `/tests/${req}/attempt`, null, stu.token)).body.attempt.id;
    await put({ proctorCaptures: 2 });
    assert.equal((await send(aReq)).stored, true); assert.equal((await send(aReq)).stored, true);
    const third = await send(aReq); assert.equal(third.stored, false); assert.equal(third.limit, 2);
    const aPlain = (await call('GET', `/tests/${plain}/attempt`, null, stu.token)).body.attempt.id;
    assert.equal((await send(aPlain)).stored, false, 'no photos for a plain quiz');
    await put({ proctorCaptures: 0 });
    const aOn = (await call('GET', `/tests/${on}/attempt`, null, stu.token)).body.attempt.id;
    assert.equal((await send(aOn)).stored, false, '0 = no photos at all');
    assert.equal((await call('GET', `/tests/${on}/attempt`, null, stu.token)).body.test.proctor.maxCaptures, 0);
  } finally { await call('PUT', '/admin/settings', settings, adm.token); }
});

test('proctoring events: fullscreen exits and copy tries are recorded (proctored quizzes only, capped) and show in the integrity report', async () => {
  const adm = await login('ADMIN01'), fac = await login('FAC1001');
  const settings = (await call('GET', '/admin/settings', null, adm.token)).body.settings;
  assert.equal(settings.proctorFullscreen, 1); assert.equal(settings.proctorBlockCopy, 1);
  assert.equal((await call('PUT', '/admin/settings', { ...settings, proctorFullscreen: 3 }, adm.token)).status, 400, 'fullscreen is 0, 1 or 2');
  const cse = (await call('GET', '/meta/departments', null, adm.token)).body.departments.find((d) => d.code === 'CSE');
  const u = (await call('POST', '/users', { regId: `PE${stamp}`, name: 'Event Student', roles: ['student'], departmentIds: [cse.id], year: 1, password: 'Temp#12345' }, adm.token)).body.user;
  const stu = { token: (await login(u.regId, 'Temp#12345')).token };
  const course = (await call('GET', '/author/courses', null, fac.token)).body.courses[0];
  const mk = async (tag, extra = {}) => {
    const r = await call('POST', '/author/tests', { courseId: course.id, title: `Events ${stamp} ${tag}`, durationSec: 600, minSubmitSec: 0, visibility: 'all', status: 'live', ...extra }, fac.token);
    await call('POST', `/author/tests/${r.body.id}/questions`, { q: 'Q?', options: ['no', 'yes'], answer: 1 }, fac.token);
    return r.body.id;
  };
  const begin = async (id) => (await call('POST', `/tests/${id}/attempts`, { camOk: true }, stu.token)).body.attempt;
  const ev = (a, kind) => call('POST', `/attempts/${a.id}/events`, { kind, detail: 'x' }, stu.token);
  const proctored = await mk('p'), plain = await mk('plain', { proctored: false });
  const ap = await begin(proctored), apl = await begin(plain);
  assert.equal((await call('GET', `/tests/${proctored}/attempt`, null, stu.token)).body.test.proctor.fullscreen, 1);
  assert.equal((await ev(ap, 'sneeze')).status, 400, 'only known kinds');
  assert.equal((await ev(ap, 'fullscreen_exit')).body.logged, true);
  assert.equal((await ev(apl, 'fullscreen_exit')).body.logged, false, 'a plain quiz records nothing');
  for (let i = 0; i < 4; i++) await ev(ap, 'copy_attempt');
  let last; for (let i = 0; i < 45; i++) last = (await ev(ap, 'copy_attempt')).body.logged;
  assert.equal(last, false, 'capped at 40 events an attempt');
  await call('POST', `/attempts/${ap.id}/submit`, { state: ap.state }, stu.token);
  const rep = (await call('GET', `/proctor/integrity/${proctored}`, null, fac.token)).body;
  const row = rep.rows.find((a) => a.roll === u.regId);
  assert.ok(row.flags.some((f) => /left fullscreen 1 time/.test(f)), JSON.stringify(row.flags));
  assert.ok(row.flags.some((f) => /copy, paste/.test(f)));
});
