// A video finishes when the verified watch time reaches the mandatory share (90%) of the duration the FACULTY entered. If that duration is longer than the real
// video, students watch all of it and can never finish. Correcting the duration completes everyone who has already watched enough.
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
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

test('a video shorter than the entered duration cannot finish; correcting the duration finishes it for those who watched enough', async () => {
  const fac = (await login('FAC1001')).token, stu = (await login('VA22CSE1047')).token;
  const mine = (await call('GET', '/author/courses', null, fac)).body.courses.map((c) => c.id);
  const enrolled = (await call('GET', '/courses', null, stu)).body.courses.map((c) => c.id);
  const course = mine.find((id) => enrolled.includes(id));
  assert.ok(course);
  const unit = (await call('GET', `/author/courses/${course}`, null, fac)).body.units[0].id;       // the first unit is always open to the student
  // the faculty enters 40 s, but the real video is only about 20 s long
  const made = (await call('POST', `/author/units/${unit}/topics`, { title: `Short video ${Date.now()}`, type: 'video', src: 'https://www.youtube.com/watch?v=aqz-KE-bpKQ', duration: 40 }, fac)).body;
  assert.ok(made.itemId);
  const sync = async (watched) => (await call('POST', `/items/${made.itemId}/progress`, { watched, position: watched }, stu)).body;
  let r = await sync(3);
  await wait(2300); r = await sync(20);
  await wait(2600); r = await sync(20);
  await wait(2600); r = await sync(20);
  assert.equal(r.threshold, 36, 'the server needs 90% of the 40 s the faculty entered');
  assert.ok(r.watched >= 18 && r.watched <= 20, `the student has watched all 20 s of the real video (${r.watched})`);
  assert.equal(r.done, false, 'but it can never reach 36 s, so it does not finish');

  // the faculty corrects the duration to the real length: the student, who already watched enough, is completed at once
  const full = { kind: 'video', title: 'Short video', src: 'https://www.youtube.com/watch?v=aqz-KE-bpKQ', duration: 20 };
  assert.equal((await call('PUT', `/author/items/${made.itemId}`, full, fac)).status, 200);
  const view = (await call('GET', `/courses/${course}`, null, stu)).body;
  const find = (c) => c.units.flatMap((u) => u.topics).flatMap((t) => t.items).find((i) => i.id === made.itemId);
  const item = find(view.course || view);
  assert.equal(item.done, true, 'the video is now done without replaying it');
  // raising the duration again later does not take a finished video away from the student
  assert.equal((await call('PUT', `/author/items/${made.itemId}`, { ...full, duration: 600 }, fac)).status, 200);
  assert.equal(find((await call('GET', `/courses/${course}`, null, stu)).body.course || (await call('GET', `/courses/${course}`, null, stu)).body).done, true);
});
