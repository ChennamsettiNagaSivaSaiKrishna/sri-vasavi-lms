// Proctoring rules the admin controls: which proctoring choices faculty are offered per quiz (no proctoring / warnings only / full), the default for a new quiz, whether the camera is
// required, photos per attempt, the check-in interval and the on-device face checks. A quiz with warnings only or no proctoring keeps no face data and no photos; tab switches count in every mode.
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
  for (const k of ['examPingSeconds', 'proctorCaptures', 'proctorPhotoDays', 'proctorCameraRequired', 'proctorAllowOff', 'proctorAllowWarn', 'proctorAllowFull', 'proctorDefaultMode',
    'proctorFaceNone', 'proctorFaceNoneSec', 'proctorFaceNoneTell', 'proctorFaceMulti', 'proctorFaceMultiSec', 'proctorFaceMultiTell', 'proctorFaceAway', 'proctorFaceAwayDeg', 'proctorFaceAwaySec', 'proctorFaceAwayTell', 'proctorFacePhone', 'proctorFacePhoneConf', 'proctorFacePhoneSec', 'proctorFacePhoneTell']) assert.notEqual(before[k], undefined, k);
  assert.deepEqual([before.proctorFacePhone, before.proctorFacePhoneConf, before.proctorFacePhoneSec, before.proctorFacePhoneTell], [true, 45, 2, true]);
  assert.equal(before.proctorCaptures, 3); assert.equal(before.proctorCameraRequired, false);
  assert.deepEqual([before.proctorAllowOff, before.proctorAllowWarn, before.proctorAllowFull, before.proctorDefaultMode], [true, true, true, 'full']);
  assert.deepEqual([before.proctorFaceNoneSec, before.proctorFaceMultiSec, before.proctorFaceAwayDeg, before.proctorFaceAwaySec, before.proctorFaceAwayTell], [6, 3, 40, 6, false]);
  assert.equal((await call('PUT', '/admin/settings', { ...before, proctorCaptures: 11 }, adm.token)).status, 400, 'at most 10 photos');
  assert.equal((await call('PUT', '/admin/settings', { ...before, examPingSeconds: 2 }, adm.token)).status, 400, 'check-in no faster than 5 s');
  assert.equal((await call('PUT', '/admin/settings', { ...before, proctorPhotoDays: 400 }, adm.token)).status, 400);
  // the face checks keep to their limits
  for (const bad of [{ proctorFaceNoneSec: 2 }, { proctorFaceNoneSec: 31 }, { proctorFaceMultiSec: 1 }, { proctorFaceAwayDeg: 19 }, { proctorFaceAwayDeg: 71 }, { proctorFaceAwaySec: 2 }, { proctorFaceNoneSec: 6.5 }, { proctorFacePhoneConf: 24 }, { proctorFacePhoneConf: 81 }, { proctorFacePhoneSec: 0 }]) {
    assert.equal((await call('PUT', '/admin/settings', { ...before, ...bad }, adm.token)).status, 400, JSON.stringify(bad));
  }
  // at least one choice stays on, and the default must be one of the choices that are on
  assert.equal((await call('PUT', '/admin/settings', { ...before, proctorAllowOff: false, proctorAllowWarn: false, proctorAllowFull: false }, adm.token)).status, 400, 'nothing to pick');
  assert.equal((await call('PUT', '/admin/settings', { ...before, proctorAllowFull: false, proctorDefaultMode: 'full' }, adm.token)).status, 400, 'the default is switched off');
  assert.equal((await call('PUT', '/admin/settings', { ...before, proctorDefaultMode: 'sometimes' }, adm.token)).status, 400, 'an unknown default');
  try {
    assert.equal((await call('PUT', '/admin/settings', { ...before, proctorCaptures: 2, examPingSeconds: 9 }, adm.token)).status, 200, 'a partial save keeps the other values');
    const now = (await call('GET', '/admin/settings', null, adm.token)).body.settings;
    assert.equal(now.proctorCaptures, 2); assert.equal(now.examPingSeconds, 9); assert.equal(now.examAwaySeconds, before.examAwaySeconds); assert.equal(now.proctorFaceAwayDeg, 40);
    assert.equal((await call('PUT', '/admin/settings', { ...before, proctorAllowOff: false, proctorDefaultMode: 'warn' }, adm.token)).status, 200);
    const fp = (await call('GET', '/author/tests', null, (await login('FAC1001')).token)).body.proctor;
    assert.deepEqual({ perQuiz: fp.perQuiz, default: fp.default, modes: fp.modes, defaultMode: fp.defaultMode }, { perQuiz: true, default: true, modes: ['warn', 'full'], defaultMode: 'warn' });
    assert.deepEqual(fp.custom, { on: false, checks: false, screen: false, photos: false }, 'Customise stays off until the admin allows it');
  } finally { await call('PUT', '/admin/settings', before, adm.token); }
});

test('proctoring modes per quiz: the admin decides which choices faculty get; a quiz keeps its choice; camera and photo rules follow the mode', async () => {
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
    // faculty may choose among the three: a new quiz follows the default unless they pick
    const full = await mk('full'), off = await mk('off', { proctorMode: 'off' }), warn = await mk('warn', { proctorMode: 'warn' }), legacy = await mk('legacy', { proctored: false });
    assert.deepEqual(['full', 'off', 'warn', 'off'], [await listed(full), await listed(off), await listed(warn), await listed(legacy)].map((t) => t.proctorMode));
    assert.deepEqual([true, false, true, false], [await listed(full), await listed(off), await listed(warn), await listed(legacy)].map((t) => t.proctored));
    assert.deepEqual([(await info(full)).proctor.mode, (await info(warn)).proctor.mode, (await info(off)).proctor.mode], ['full', 'warn', 'off']);
    assert.deepEqual([(await info(full)).proctor.on, (await info(warn)).proctor.on, (await info(off)).proctor.on], [true, true, false]);
    assert.deepEqual([(await info(full)).proctor.save, (await info(warn)).proctor.save, (await info(off)).proctor.save], [true, false, false], 'only full proctoring saves anything');
    assert.deepEqual((await info(warn)).proctor.face, { none: { on: true, sec: 6, tell: true }, multi: { on: true, sec: 3, tell: true }, away: { on: true, deg: 40, sec: 6, tell: false }, phone: { on: true, conf: 45, sec: 2, tell: true } });
    assert.equal((await call('POST', '/author/tests', { courseId: course.id, title: `Proctor ${stamp} bad`, durationSec: 600, proctorMode: 'sometimes' }, fac.token)).status, 400, 'an unknown choice');
    assert.equal((await call('PUT', `/author/tests/${off}`, { title: `Proctor ${stamp} off`, durationSec: 600, proctorMode: 'full' }, fac.token)).status, 200);
    assert.equal((await listed(off)).proctorMode, 'full', 'faculty can change it');
    assert.equal((await call('PUT', `/author/tests/${off}`, { title: `Proctor ${stamp} off`, durationSec: 600, proctored: false }, fac.token)).status, 200);
    assert.equal((await listed(off)).proctorMode, 'off', 'the older true / false still works');

    // a new quiz starts with the admin's default
    assert.equal((await put({ proctorDefaultMode: 'warn' })).status, 200);
    assert.equal((await listed(await mk('default'))).proctorMode, 'warn');

    // the admin offers only full proctoring: the others disappear for NEW choices; quizzes that have them keep them
    assert.equal((await put({ proctorAllowOff: false, proctorAllowWarn: false, proctorAllowFull: true, proctorDefaultMode: 'full' })).status, 200);
    const p = (await call('GET', '/author/tests', null, fac.token)).body.proctor;
    assert.deepEqual([p.modes, p.defaultMode, p.perQuiz], [['full'], 'full', false]);
    assert.equal((await call('POST', '/author/tests', { courseId: course.id, title: `Proctor ${stamp} nope`, durationSec: 600, proctorMode: 'off' }, fac.token)).status, 400, 'not offered');
    assert.equal((await call('POST', '/author/tests', { courseId: course.id, title: `Proctor ${stamp} nope2`, durationSec: 600, proctored: false }, fac.token)).status, 400, 'the older false is "off" too');
    assert.equal((await listed(await mk('only-full'))).proctorMode, 'full', 'nothing chosen follows the default');
    assert.equal((await info(warn)).proctor.mode, 'warn', 'a quiz made with warnings only keeps working');
    assert.equal((await call('PUT', `/author/tests/${warn}`, { title: `Proctor ${stamp} warn renamed`, durationSec: 600, proctorMode: 'warn' }, fac.token)).status, 200, 'saving it with the same choice is fine');
    assert.equal((await call('PUT', `/author/tests/${warn}`, { title: `Proctor ${stamp} warn renamed`, durationSec: 600, proctorMode: 'off' }, fac.token)).status, 400, 'but it cannot be changed to a choice that is not offered');
    assert.equal((await listed(warn)).proctorMode, 'warn');
    await put({});

    // camera: optional by default, required when the admin says so (a quiz with no proctoring never needs it)
    assert.equal((await call('POST', `/tests/${full}/attempts`, { camOk: false }, stu.token)).status, 201, 'optional: can begin without the camera');
    await put({ proctorCameraRequired: true });
    assert.equal((await info(full)).proctor.cameraRequired, true);
    const req = await mk('req'), reqWarn = await mk('reqwarn', { proctorMode: 'warn' });
    for (const q of [req, reqWarn]) { const refused = await call('POST', `/tests/${q}/attempts`, { camOk: false }, stu.token); assert.equal(refused.status, 403); assert.equal(refused.body.error.code, 'camera_required'); }
    assert.equal((await call('POST', `/tests/${req}/attempts`, { camOk: true }, stu.token)).status, 201);
    assert.equal((await call('POST', `/tests/${reqWarn}/attempts`, { camOk: true }, stu.token)).status, 201);
    const plain = await mk('plain', { proctorMode: 'off' });
    assert.equal((await call('POST', `/tests/${plain}/attempts`, { camOk: false }, stu.token)).status, 201, 'a quiz with no proctoring needs no camera');

    // photos: the admin's cap; none unless the quiz is fully proctored
    const send = async (attemptId) => (await fetch(`${BASE}/attempts/${attemptId}/captures`, { method: 'POST', headers: { 'content-type': 'image/jpeg', authorization: `Bearer ${stu.token}`, 'x-reason': 'No face detected' }, body: jpeg })).json();
    const aReq = (await call('GET', `/tests/${req}/attempt`, null, stu.token)).body.attempt.id;
    await put({ proctorCaptures: 2 });
    assert.equal((await send(aReq)).stored, true); assert.equal((await send(aReq)).stored, true);
    const third = await send(aReq); assert.equal(third.stored, false); assert.equal(third.limit, 2);
    const aPlain = (await call('GET', `/tests/${plain}/attempt`, null, stu.token)).body.attempt.id;
    assert.equal((await send(aPlain)).stored, false, 'no photos with no proctoring');
    const aWarn = (await call('GET', `/tests/${reqWarn}/attempt`, null, stu.token)).body.attempt.id;
    assert.equal((await send(aWarn)).stored, false, 'no photos with warnings only');
    await put({ proctorCaptures: 0 });
    const aFull = (await call('GET', `/tests/${full}/attempt`, null, stu.token)).body.attempt.id;
    assert.equal((await send(aFull)).stored, false, '0 = no photos at all');
    assert.equal((await call('GET', `/tests/${full}/attempt`, null, stu.token)).body.test.proctor.maxCaptures, 0);
  } finally { await call('PUT', '/admin/settings', settings, adm.token); }
});

test('Customise for this quiz: off until the admin allows it, kept inside the admin limits, and the exam runs with the quiz\'s own rules', async () => {
  const adm = await login('ADMIN01'), fac = await login('FAC1001');
  const settings = (await call('GET', '/admin/settings', null, adm.token)).body.settings;
  const put = (patch) => call('PUT', '/admin/settings', { ...settings, ...patch }, adm.token);
  assert.deepEqual([settings.proctorCustomOn, settings.proctorCustomChecks, settings.proctorCustomScreen, settings.proctorCustomPhotos], [false, true, true, true], 'off by default; every part allowed once it is on');
  const cse = (await call('GET', '/meta/departments', null, adm.token)).body.departments.find((d) => d.code === 'CSE');
  const u = (await call('POST', '/users', { regId: `PC${stamp}`, name: 'Customise Student', roles: ['student'], departmentIds: [cse.id], year: 1, password: 'Temp#12345' }, adm.token)).body.user;
  const stu = { token: (await login(u.regId, 'Temp#12345')).token };
  const course = (await call('GET', '/author/courses', null, fac.token)).body.courses[0];
  const base = { courseId: course.id, title: `Custom ${stamp}`, durationSec: 600, minSubmitSec: 0, visibility: 'all', status: 'live', proctorMode: 'full' };
  const listed = async (id) => (await call('GET', '/author/tests', null, fac.token)).body.tests.find((t) => t.id === id);
  const rules = async (id) => (await call('GET', `/tests/${id}/attempt`, null, stu.token)).body.test.proctor;
  const own = { none: { sec: 4 }, phone: { on: 0 }, fs: 2, copy: 0, photos: 1 };
  try {
    await put({ proctorCaptures: 3 });
    // while the admin has not allowed it: whatever is sent is ignored, and faculty are told nothing is allowed
    const r = await call('POST', '/author/tests', { ...base, proctorCustom: own }, fac.token);
    assert.equal(r.status, 201);
    const id = r.body.id;
    await call('POST', `/author/tests/${id}/questions`, { q: 'Q?', options: ['no', 'yes'], answer: 1 }, fac.token);
    assert.deepEqual([(await listed(id)).proctorCustom, (await listed(id)).customised], [{}, 0]);
    assert.deepEqual((await call('GET', '/author/tests', null, fac.token)).body.proctor.custom, { on: false, checks: false, screen: false, photos: false });
    assert.equal((await rules(id)).fullscreen, 1, 'Global Parameters');

    // allowed: the faculty's own values, inside the admin's limits
    assert.equal((await put({ proctorCustomOn: true })).status, 200);
    const p = (await call('GET', '/author/tests', null, fac.token)).body.proctor;
    assert.deepEqual([p.custom.on, p.globals.maxCaptures, p.globals.face.none.sec, p.secLimits.none], [true, 3, 6, [3, 30]], 'the form gets the defaults and the ranges');
    for (const bad of [{ photos: 4 }, { photos: -1 }, { none: { sec: 2 } }, { phone: { sec: 31 } }, { fs: 3 }, { copy: 'x' }, { away: { on: 'yes' } }, 'all']) {
      assert.equal((await call('PUT', `/author/tests/${id}`, { ...base, proctorCustom: bad }, fac.token)).status, 400, JSON.stringify(bad));
    }
    assert.equal((await call('PUT', `/author/tests/${id}`, { ...base, proctorCustom: own }, fac.token)).status, 200);
    let t = await listed(id);
    assert.deepEqual([t.proctorCustom, t.customised], [own, 5]);
    let pr = await rules(id);
    assert.deepEqual([pr.face.none.sec, pr.face.none.on, pr.face.phone.on, pr.face.multi.sec, pr.fullscreen, pr.blockCopy, pr.maxCaptures], [4, true, false, 3, 2, 0, 1], 'the exam runs with the quiz\'s rules');
    assert.equal((await call('PUT', `/author/tests/${id}`, { ...base, title: `Custom ${stamp} renamed` }, fac.token)).status, 200);
    assert.deepEqual((await listed(id)).proctorCustom, own, 'a save without it leaves it as it is');

    // photos: the quiz's own lower number
    const attemptId = (await call('POST', `/tests/${id}/attempts`, { camOk: true }, stu.token)).body.attempt.id;
    const send = async () => (await fetch(`${BASE}/attempts/${attemptId}/captures`, { method: 'POST', headers: { 'content-type': 'image/jpeg', authorization: `Bearer ${stu.token}`, 'x-reason': 'No face detected' }, body: jpeg })).json();
    assert.equal((await send()).stored, true);
    const second = await send(); assert.equal(second.stored, false); assert.equal(second.limit, 1);
    // a switched-off check is not recorded for this quiz
    assert.equal((await call('POST', `/attempts/${attemptId}/events`, { kind: 'face_phone', detail: '3s' }, stu.token)).body.logged, false);

    // the admin takes back the screen rules: those go back to Global Parameters, the rest stays; the stored value is kept
    assert.equal((await put({ proctorCustomOn: true, proctorCustomScreen: false })).status, 200);
    pr = await rules(id);
    assert.deepEqual([pr.fullscreen, pr.blockCopy, pr.face.none.sec, pr.maxCaptures], [1, 1, 4, 1]);
    t = await listed(id);
    assert.deepEqual([t.proctorCustom.fs, t.customised], [2, 3]);
    assert.equal((await call('PUT', `/author/tests/${id}`, { ...base, proctorCustom: { none: { sec: 5 } } }, fac.token)).status, 200);
    assert.deepEqual((await listed(id)).proctorCustom, { none: { sec: 5 }, fs: 2, copy: 0 }, 'parts that are not allowed keep what the quiz had');
    // the admin switches it off: everything follows Global Parameters again
    assert.equal((await put({ proctorCustomOn: false })).status, 200);
    pr = await rules(id);
    assert.deepEqual([pr.face.none.sec, pr.face.phone.on, pr.fullscreen, pr.blockCopy, pr.maxCaptures], [6, true, 1, 1, 3]);
    assert.equal((await listed(id)).customised, 0);
  } finally { await call('PUT', '/admin/settings', settings, adm.token); }
});

test('proctoring events: fullscreen exits, copy tries and face episodes are kept for fully proctored quizzes only (capped); tab switches count in every mode; the integrity report shows them', async () => {
  const adm = await login('ADMIN01'), fac = await login('FAC1001');
  const settings = (await call('GET', '/admin/settings', null, adm.token)).body.settings;
  assert.equal(settings.proctorFullscreen, 1); assert.equal(settings.proctorBlockCopy, 1);
  assert.equal((await call('PUT', '/admin/settings', { ...settings, proctorFullscreen: 3 }, adm.token)).status, 400, 'fullscreen is 0, 1 or 2');
  const cse = (await call('GET', '/meta/departments', null, adm.token)).body.departments.find((d) => d.code === 'CSE');
  const mkStudent = async (tag) => { const u = (await call('POST', '/users', { regId: `${tag}${stamp}`, name: `${tag} Student`, roles: ['student'], departmentIds: [cse.id], year: 1, password: 'Temp#12345' }, adm.token)).body.user; return { u, token: (await login(u.regId, 'Temp#12345')).token }; };
  const stu = await mkStudent('PE');
  const course = (await call('GET', '/author/courses', null, fac.token)).body.courses[0];
  const mk = async (tag, extra = {}) => {
    const r = await call('POST', '/author/tests', { courseId: course.id, title: `Events ${stamp} ${tag}`, durationSec: 600, minSubmitSec: 0, visibility: 'all', status: 'live', ...extra }, fac.token);
    await call('POST', `/author/tests/${r.body.id}/questions`, { q: 'Q?', options: ['no', 'yes'], answer: 1 }, fac.token);
    return r.body.id;
  };
  const begin = async (id, s = stu) => (await call('POST', `/tests/${id}/attempts`, { camOk: true }, s.token)).body.attempt;
  const ev = (a, kind, detail = 'x', s = stu) => call('POST', `/attempts/${a.id}/events`, { kind, detail }, s.token);
  const full = await mk('full'), plain = await mk('plain', { proctorMode: 'off' }), warn = await mk('warn', { proctorMode: 'warn' });
  const ap = await begin(full), apl = await begin(plain), apw = await begin(warn);
  assert.equal((await call('GET', `/tests/${full}/attempt`, null, stu.token)).body.test.proctor.fullscreen, 1);
  assert.equal((await ev(ap, 'sneeze')).status, 400, 'only known kinds');
  assert.equal((await ev(ap, 'fullscreen_exit')).body.logged, true);
  for (const a of [apl, apw]) for (const k of ['fullscreen_exit', 'copy_attempt', 'face_none', 'face_multi', 'face_away', 'face_weak']) assert.equal((await ev(a, k, '9s')).body.logged, false, `${k}: nothing is kept without full proctoring`);
  for (let i = 0; i < 4; i++) await ev(ap, 'copy_attempt');
  let last; for (let i = 0; i < 45; i++) last = (await ev(ap, 'copy_attempt')).body.logged;
  assert.equal(last, false, 'capped at 40 events an attempt');

  // the face checks: one event per episode with its length; a check that is switched off keeps nothing; the weak-check note is said once
  assert.equal((await ev(ap, 'face_multi', '11s')).body.logged, true); assert.equal((await ev(ap, 'face_multi', '11s')).body.logged, true);
  assert.equal((await ev(ap, 'face_none', '9s')).body.logged, true); assert.equal((await ev(ap, 'face_away', '7s')).body.logged, true); assert.equal((await ev(ap, 'face_away', '4s')).body.logged, true);
  assert.equal((await ev(ap, 'face_weak', '')).body.logged, true); assert.equal((await ev(ap, 'face_weak', '')).body.logged, false, 'said once');
  assert.equal((await ev(ap, 'face_phone', '8s')).body.logged, true, 'a phone in view');
  assert.equal((await ev(ap, 'face_weak', 'phone')).body.logged, true, 'the phone check is a separate note'); assert.equal((await ev(ap, 'face_weak', 'phone')).body.logged, false);
  assert.equal((await call('PUT', '/admin/settings', { ...settings, proctorFacePhone: false }, adm.token)).status, 200);
  assert.equal((await ev(ap, 'face_phone', '5s')).body.logged, false, 'the phone check is switched off');
  assert.equal((await call('PUT', '/admin/settings', settings, adm.token)).status, 200);
  assert.equal((await call('PUT', '/admin/settings', { ...settings, proctorFaceAway: false }, adm.token)).status, 200);
  assert.equal((await ev(ap, 'face_away', '8s')).body.logged, false, 'looking away is switched off');
  assert.equal((await call('PUT', '/admin/settings', settings, adm.token)).status, 200);
  const many = await mkStudent('PF'); const am = await begin(full, many); let n = 0;
  for (let i = 0; i < 65; i++) if ((await ev(am, 'face_none', '5s', many)).body.logged) n++;
  assert.equal(n, 60, 'face episodes are capped at 60 an attempt');
  assert.equal((await ev(am, 'copy_attempt', 'x', many)).body.logged, true, 'and they do not use up the room for the other events');

  // tab switches count in EVERY mode: three end the exam, whatever the proctoring choice
  for (const [id, a] of [[plain, apl], [warn, apw]]) {
    const v1 = await call('POST', `/attempts/${a.id}/violations`, { why: 'tab switched' }, stu.token);
    assert.equal(v1.body.violations, 1, `violation counted in ${id}`);
  }
  await call('POST', `/attempts/${ap.id}/submit`, { state: ap.state }, stu.token);
  const rep = (await call('GET', `/proctor/integrity/${full}`, null, fac.token)).body;
  assert.equal(rep.test.proctorMode, 'full');
  const row = rep.rows.find((a) => a.roll === stu.u.regId);
  assert.ok(row.flags.some((f) => /left fullscreen 1 time/.test(f)), JSON.stringify(row.flags));
  assert.ok(row.flags.some((f) => /copy, paste/.test(f)));
  assert.ok(row.flags.some((f) => /a second face was in view 2 times \(22 s in total\)/.test(f)), JSON.stringify(row.flags));
  assert.ok(row.flags.some((f) => /face out of view once \(9 s in total\)/.test(f)));
  assert.ok(row.flags.some((f) => /looked away from the screen 2 times \(11 s in total\)/.test(f)));
  assert.ok(row.flags.some((f) => /face check could not run/.test(f)));
  assert.ok(row.flags.some((f) => /a phone was in view once \(8 s in total\)/.test(f)), JSON.stringify(row.flags));
  assert.ok(row.flags.some((f) => /phone check could not run/.test(f)));
  assert.deepEqual(row.face, { none: { n: 1, sec: 9 }, multi: { n: 2, sec: 22 }, away: { n: 2, sec: 11 }, phone: { n: 1, sec: 8 }, weak: true, weakPhone: true });
  assert.equal(row.risk, 'High');

  // the timeline of one attempt: owner and admin may open it, another faculty member and students may not
  const tl = await call('GET', `/proctor/attempts/${row.attemptId}`, null, fac.token);
  assert.equal(tl.status, 200); assert.ok(tl.body.events.some((e) => e.kind === 'face_multi' && e.detail === '11s')); assert.ok(tl.body.events.every((e) => e.sec >= 0));
  assert.equal((await call('GET', `/proctor/attempts/${row.attemptId}`, null, adm.token)).status, 200);
  assert.equal((await call('GET', `/proctor/attempts/${row.attemptId}`, null, (await login('FAC1002')).token)).status, 403);
  assert.equal((await call('GET', `/proctor/attempts/${row.attemptId}`, null, stu.token)).status, 403);
  assert.equal((await call('GET', '/proctor/attempts/999999999', null, fac.token)).status, 404);
});

// ------------------------------------------------------------------ the photo backup
test('photo storage: the admin sees real files not just records; the backup zip is organised, lists every record, and says so when files are gone', async () => {
  const fs = require('node:fs'), path = require('node:path');
  const { unzipSync, strFromU8 } = require('fflate');
  const env = require('../src/config/env'), db = require('../src/config/db');
  const adm = await login('ADMIN01'), fac = await login('FAC1001');
  const settings = (await call('GET', '/admin/settings', null, adm.token)).body.settings;
  const cse = (await call('GET', '/meta/departments', null, adm.token)).body.departments.find((d) => d.code === 'CSE');
  const u = (await call('POST', '/users', { regId: `BK${stamp}`, name: 'Backup Student', roles: ['student'], departmentIds: [cse.id], year: 1, password: 'Temp#12345' }, adm.token)).body.user;
  const stu = { token: (await login(u.regId, 'Temp#12345')).token };
  const course = (await call('GET', '/author/courses', null, fac.token)).body.courses[0];
  const quiz = (await call('POST', '/author/tests', { courseId: course.id, title: `Backup ${stamp}`, durationSec: 600, minSubmitSec: 0, visibility: 'all', status: 'live', proctorMode: 'full' }, fac.token)).body.id;
  await call('POST', `/author/tests/${quiz}/questions`, { q: 'Q?', options: ['no', 'yes'], answer: 1 }, fac.token);
  const stats = async () => (await call('GET', '/admin/proctor', null, adm.token)).body;
  const backup = async () => { const r = await fetch(`${BASE}/admin/proctor/backup`, { headers: { authorization: `Bearer ${adm.token}` } }); return { status: r.status, type: r.headers.get('content-type'), buf: Buffer.from(await r.arrayBuffer()) }; };
  try {
    await call('PUT', '/admin/settings', { ...settings, proctorCaptures: 3 }, adm.token);
    const before = await stats();
    assert.equal((await call('GET', '/admin/proctor', null, stu.token)).status, 403, 'admin only');
    const a = (await call('POST', `/tests/${quiz}/attempts`, { camOk: true }, stu.token)).body.attempt;
    const send = async (reason) => (await fetch(`${BASE}/attempts/${a.id}/captures`, { method: 'POST', headers: { 'content-type': 'image/jpeg', authorization: `Bearer ${stu.token}`, 'x-reason': reason }, body: jpeg })).json();
    assert.equal((await send('No face detected')).stored, true); assert.equal((await send('Multiple faces')).stored, true);

    // both files are there: records and files agree
    let s = await stats();
    assert.deepEqual([s.photos - before.photos, s.found - before.found, s.missing - before.missing], [2, 2, 0]);
    let z = await backup(); assert.equal(z.status, 200); assert.equal(z.type, 'application/zip');
    let files = unzipSync(new Uint8Array(z.buf)), names = Object.keys(files);
    const dir = `photos/Backup-${stamp}/BK${stamp}_Backup-Student/`;
    assert.ok(names.includes(`${dir}01_no-face-detected.jpg`) && names.includes(`${dir}02_multiple-faces.jpg`), names.filter((n) => n.includes(stamp)).join(', '));
    assert.ok(names.includes('manifest.csv') && names.includes('README.txt'));
    let lines = strFromU8(files['manifest.csv']).split('\n').filter((l) => l.includes(`BK${stamp}`));
    assert.equal(lines.length, 2); assert.ok(lines.every((l) => l.includes('"ok"')));
    assert.match(strFromU8(files['README.txt']), /photo records: \d+ photos included/);

    // one file is lost (the server disk was cleared): it is counted missing, left out of the zip, and still listed
    fs.rmSync(path.join(env.storageDir, 'proctor', String(a.id), '1.jpg'));
    s = await stats();
    assert.deepEqual([s.photos - before.photos, s.found - before.found, s.missing - before.missing], [2, 1, 1]);
    z = await backup(); assert.equal(z.status, 200);
    files = unzipSync(new Uint8Array(z.buf)); names = Object.keys(files);
    assert.ok(!names.includes(`${dir}01_no-face-detected.jpg`) && names.includes(`${dir}02_multiple-faces.jpg`), 'only the file that exists is added');
    lines = strFromU8(files['manifest.csv']).split('\n').filter((l) => l.includes(`BK${stamp}`));
    assert.equal(lines.length, 2, 'every record is listed');
    assert.ok(lines.some((l) => l.startsWith('"","missing"') && l.includes('No face detected')) && lines.some((l) => l.includes('"ok"') && l.includes('Multiple faces')), lines.join(' | '));
    assert.match(strFromU8(files['README.txt']), /missing/);
    // the faculty review says the same thing as the admin card: the picture is not there
    const rev = (await call('GET', `/proctor/review?testId=${quiz}`, null, fac.token)).body.attempts[0];
    const [one, two] = rev.captures;
    assert.equal((await fetch(`${BASE}/proctor/photos/${one.id}`, { headers: { authorization: `Bearer ${fac.token}` } })).status, 404, 'the missing file answers 404');
    assert.equal((await fetch(`${BASE}/proctor/photos/${two.id}`, { headers: { authorization: `Bearer ${fac.token}` } })).status, 200);

    // nothing to back up at all: a clear refusal, not a zip with only a csv
    const svc = require('../src/services/proctorService');
    await assert.rejects(() => svc.backup({ setHeader() {}, destroy() {} }, 999999), (e) => e.status === 409 && e.code === 'no_photo_files' && /no proctoring photos/.test(e.message));
  } finally {
    await call('PUT', '/admin/settings', settings, adm.token);
    await db.pool.end();
  }
});
