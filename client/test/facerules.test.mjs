// The face-check rules: turning the head into degrees, and turning one reading a second into episodes.
import test from 'node:test';
import assert from 'node:assert/strict';
import { yawDegrees, createTracker, statusOf, planFor, WARNING, WARNING_SHORT } from '../src/utils/faceRules.js';

const CFG = () => ({ none: { on: true, sec: 6 }, multi: { on: true, sec: 3 }, away: { on: true, sec: 6, deg: 40 } });
// key points of a face looking straight ahead: eyes 0.2 apart at y .4, nose between them and lower
const face = (noseX) => [{ x: 0.4, y: 0.4 }, { x: 0.6, y: 0.4 }, { x: noseX, y: 0.55 }, { x: 0.5, y: 0.65 }, { x: 0.3, y: 0.45 }, { x: 0.7, y: 0.45 }];

test('yaw: straight ahead is about 0, a nose pushed to one side is a turn, left and right are symmetrical', () => {
  assert.ok(Math.abs(yawDegrees(face(0.5))) < 1);
  const right = yawDegrees(face(0.5 + 0.1)), left = yawDegrees(face(0.5 - 0.1));      // 0.1 = half an eye distance
  assert.ok(right > 35 && right < 50, `half an eye distance is about 40 degrees, got ${right}`);
  assert.ok(Math.abs(right + left) < 1e-9);
  assert.ok(yawDegrees(face(0.5 + 0.02)) < 12, 'a small offset is a small turn');
  assert.ok(yawDegrees(face(0.5 + 0.4)) > 70, 'a nose far to the side is almost a profile');
});

test('yaw: a tilted head is not a turned head, and bad input gives null', () => {
  // the same straight face rotated 25 degrees about its centre
  const a = 25 * Math.PI / 180, rot = (p) => ({ x: 0.5 + (p.x - 0.5) * Math.cos(a) - (p.y - 0.5) * Math.sin(a), y: 0.5 + (p.x - 0.5) * Math.sin(a) + (p.y - 0.5) * Math.cos(a) });
  assert.ok(Math.abs(yawDegrees(face(0.5).map(rot))) < 14, 'a tilt is read as a small turn at most');
  assert.equal(yawDegrees(null), null); assert.equal(yawDegrees([]), null); assert.equal(yawDegrees([{ x: 0.5, y: 0.5 }, { x: 0.5, y: 0.5 }, { x: 0.5, y: 0.6 }]), null, 'both eyes on one spot');
});

// what counts (start / end); the quick warnings (warn / clear) are tested on their own below
const counted = (e) => e.type === 'start' || e.type === 'end';
const run = (tr, seq, t0 = 0) => seq.flatMap((s, i) => tr.push({ t: t0 + i * 1000, ...s }).map((e) => ({ ...e, at: i }))).filter(counted);
const ok = { faces: 1, yaw: 3 }, none = { faces: 0, yaw: null }, two = { faces: 2, yaw: 0 }, away = { faces: 1, yaw: 55 };

test('an episode counts only after it has lasted long enough, is announced once, and is reported with its length when it ends', () => {
  const tr = createTracker(CFG());
  const ev = run(tr, [ok, ok, ...Array(8).fill(none), ok, ok]);        // out of view from second 2 to second 9
  assert.deepEqual(ev.map((e) => [e.type, e.kind, e.at]), [['start', 'none', 8], ['end', 'none', 11]], 'the end is noticed two readings later, after the one that is forgiven');
  assert.equal(ev[1].sec, 7, 'its length is seconds 2 to 9, not counting the readings that ended it');
  assert.equal(tr.active(), null);
});

test('short episodes are ignored: a blink, a glance, someone walking past', () => {
  assert.deepEqual(run(createTracker(CFG()), [ok, none, none, ok, ok, ok]), [], 'two seconds without a face is under the limit');
  assert.deepEqual(run(createTracker(CFG()), [ok, two, two, ok, ok]), [], 'two seconds with a second person is under the limit');
  assert.deepEqual(run(createTracker(CFG()), [away, away, away, ok, ok, ok]), []);
});

test('each check has its own number of seconds', () => {
  assert.deepEqual(run(createTracker(CFG()), [two, two, two, two, ok, ok]).map((e) => [e.type, e.kind, e.at]), [['start', 'multi', 3], ['end', 'multi', 5]], 'more than one face counts after 3 s');
  assert.deepEqual(run(createTracker(CFG()), Array(5).fill(none).concat([ok, ok])), [], '5 s without a face is under 6 s');
  assert.equal(run(createTracker(CFG()), Array(7).fill(away).concat([ok, ok]))[0].kind, 'away', 'looking away counts once it has lasted 6 s');
  assert.deepEqual(run(createTracker(CFG()), Array(6).fill(away).concat([ok, ok])), [], 'readings 0 to 5 last 5 s: the forgiven reading after them does not make it count');
});

test('one stray reading does not break an episode, two do; a different problem ends the first and starts its own', () => {
  const tr = createTracker(CFG());
  const ev = run(tr, [none, none, none, ok, none, none, none, none, ok, ok]);                // one "ok" in the middle is a blink
  assert.deepEqual(ev.map((e) => [e.type, e.kind]), [['start', 'none'], ['end', 'none']]);
  const broken = run(createTracker(CFG()), [none, none, none, ok, ok, none, none, none, none, none, none, none, ok, ok]);
  assert.deepEqual(broken.map((e) => [e.type, e.kind, e.at]), [['start', 'none', 11], ['end', 'none', 13]], 'two good readings in a row end the first; the second one starts again');
  const sw = run(createTracker(CFG()), [...Array(7).fill(none), two, two, two, two, ok, ok]);
  assert.deepEqual(sw.map((e) => [e.type, e.kind]), [['start', 'none'], ['end', 'none'], ['start', 'multi'], ['end', 'multi']]);
});

test('a check that is switched off never fires; flush closes an open episode; reset forgets it', () => {
  const cfg = CFG(); cfg.away.on = false; cfg.multi.on = false;
  assert.deepEqual(run(createTracker(cfg), [...Array(10).fill(away), ...Array(10).fill(two)]), []);
  const tr = createTracker(CFG());
  assert.deepEqual(run(tr, Array(8).fill(none)).map((e) => e.type), ['start']);
  assert.equal(tr.active(), 'none');
  assert.deepEqual(tr.flush().map((e) => [e.type, e.kind, e.sec]), [['end', 'none', 7]]);
  assert.deepEqual(tr.flush(), [], 'closed once');
  run(tr, Array(8).fill(none)); tr.reset(); assert.equal(tr.active(), null); assert.deepEqual(tr.flush(), []);
});

test('the turn angle is the admin\'s: the same reading is looking away at 30 degrees and fine at 60', () => {
  const at = (deg) => { const c = CFG(); c.away.deg = deg; return run(createTracker(c), Array(7).fill({ faces: 1, yaw: 45 })).length; };
  assert.equal(at(30), 1); assert.equal(at(60), 0);
  assert.equal(statusOf({ faces: 1, yaw: 45 }, { away: { on: true, deg: 40 } }).text, 'Looking away');
  assert.equal(statusOf({ faces: 1, yaw: -45 }, { away: { on: true, deg: 40 } }).text, 'Looking away', 'either side');
  assert.equal(statusOf({ faces: 1, yaw: 45 }, { away: { on: false, deg: 40 } }).text, 'Face verified', 'switched off');
});

test('status lines, and what each proctoring mode does with an episode', () => {
  const cfg = { away: { on: true, deg: 40 } };
  assert.deepEqual([statusOf({ faces: 0 }, cfg), statusOf({ faces: 2 }, cfg), statusOf({ faces: 1, yaw: 0 }, cfg)].map((s) => s.text), ['No face detected', '2 faces in view', 'Face verified']);
  assert.deepEqual(planFor('warn', false), { warn: true, record: false, photo: false }, 'warnings only: always warn, keep nothing');
  assert.deepEqual(planFor('full', true), { warn: true, record: true, photo: true });
  assert.deepEqual(planFor('full', false), { warn: false, record: true, photo: true }, 'full: the warning follows the admin\'s switch');
  assert.deepEqual(planFor('off', true), { warn: false, record: false, photo: false });
  for (const w of Object.values(WARNING)) assert.doesNotMatch(w, /record|saved|photo|report|log/i, 'the wording never claims anything is kept');
  // the camera tag (design D): one short tag for every warning, short enough for two lines under the phone's camera picture
  assert.deepEqual(Object.keys(WARNING_SHORT).sort(), Object.keys(WARNING).sort());
  for (const w of Object.values(WARNING_SHORT)) assert.ok(w.length <= 20 && !/record|saved|photo/i.test(w), w);
});

test('the phone check: its own tracker, its own seconds, the same forgiving rules, and truthful words', () => {
  const tr = createTracker({ phone: { on: true, sec: 4 } }, (s) => (s.phone ? 'phone' : null));
  const seq = [false, true, false, true, true, true, true, true, false, false].map((phone, i) => ({ t: i * 1000, phone }));
  const ev = seq.flatMap((s, i) => tr.push(s).map((e) => ({ ...e, at: i }))).filter(counted);
  assert.deepEqual(ev.map((e) => [e.type, e.kind, e.at]), [['start', 'phone', 5], ['end', 'phone', 9]], 'a one-reading gap (index 2) is forgiven; it counts after 4 s');
  assert.equal(ev[1].sec, 6, 'seen from second 1 to second 7');
  const off = createTracker({ phone: { on: false, sec: 4 } }, (s) => (s.phone ? 'phone' : null));
  assert.deepEqual(Array.from({ length: 10 }, (_, i) => off.push({ t: i * 1000, phone: true })).flat(), [], 'switched off: never');
  const faces = createTracker({ none: { on: true, sec: 3 }, multi: { on: true, sec: 3 }, away: { on: true, sec: 3, deg: 40 } });
  assert.deepEqual(Array.from({ length: 6 }, (_, i) => faces.push({ t: i * 1000, faces: 1, yaw: 0, phone: true })).flat(), [], 'the face tracker ignores phones');
  assert.doesNotMatch(WARNING.phone, /record|saved|photo|report|log/i);
  assert.deepEqual(planFor('warn', false), { warn: true, record: false, photo: false });
});

// readings every `step` ms, with every event (warn / clear included)
const all = (tr, seq, step) => seq.flatMap((s, i) => tr.push({ t: i * step, ...s }).map((e) => [e.type, e.kind, i]));

test('the student is warned within about 1.5 s, long before the problem counts; the warning clears when it ends early', () => {
  const tr = createTracker(CFG(), null, { warnSec: 1.5 });
  // two looks a second: no face from reading 1 to reading 6 (3 s), well under the 6 s that count
  const ev = all(tr, [ok, none, none, none, none, none, none, ok, ok], 500);
  assert.deepEqual(ev, [['warn', 'none', 4], ['clear', 'none', 8]], 'warned 1.5 s after the face went; nothing counts, so nothing is reported');
  const long = all(createTracker(CFG(), null, { warnSec: 1.5 }), [ok, ...Array(14).fill(none), ok, ok], 500);
  assert.deepEqual(long.map((e) => e[0]), ['warn', 'start', 'end'], 'a long one: warned first, then it counts, then it is reported');
  assert.deepEqual(long[0], ['warn', 'none', 4]); assert.deepEqual(long[1], ['start', 'none', 13]);
});

test('nothing fires late: a forgiven stray reading never warns or counts after the problem has gone', () => {
  const ph = () => createTracker({ phone: { on: true, sec: 4 } }, (s) => (s.phone ? 'phone' : null), { warnSec: 1 });
  // a phone held up for about 3 s, looked at every 2 s: before this fix it "counted" at 6 s, after the phone was already put away
  assert.deepEqual(all(ph(), [{ phone: false }, { phone: true }, { phone: true }, { phone: false }, { phone: false }], 2000), [['warn', 'phone', 2], ['clear', 'phone', 4]]);
  // one sighting, then nothing: no warning at all (one look is not enough unless the detector is very sure)
  assert.deepEqual(all(ph(), [{ phone: true }, { phone: false }, { phone: false }], 2000), []);
});

test('a phone the detector is very sure of is warned about at once; while the problem is not showing the warning is hidden', () => {
  const tr = createTracker({ phone: { on: true, sec: 2 } }, (s) => (s.phone ? 'phone' : null), { warnSec: 1, instant: (s) => s.score >= 0.7 });
  assert.deepEqual(tr.push({ t: 0, phone: true, score: 0.9 }), [{ type: 'warn', kind: 'phone' }]);
  assert.equal(tr.active(), 'phone'); assert.equal(tr.counted(), false);
  tr.push({ t: 1000, phone: false, score: 0 });
  assert.equal(tr.active(), null, 'the forgiven reading hides the warning straight away');
  assert.deepEqual(tr.push({ t: 2000, phone: true, score: 0.5 }).map((e) => e.type), ['start'], 'back in view: it has now lasted 2 s and counts');
  assert.equal(tr.active(), 'phone'); assert.equal(tr.counted(), true);
  const weak = createTracker({ phone: { on: true, sec: 2 } }, (s) => (s.phone ? 'phone' : null), { warnSec: 1, instant: (s) => s.score >= 0.7 });
  assert.deepEqual(weak.push({ t: 0, phone: true, score: 0.5 }), [], 'not sure enough for an immediate warning');
  assert.deepEqual(weak.push({ t: 1000, phone: true, score: 0.5 }), [{ type: 'warn', kind: 'phone' }], 'seen again a second later: warned');
});

test('a check shorter than the quick warning time warns when it counts', () => {
  const tr = createTracker({ phone: { on: true, sec: 1 } }, (s) => (s.phone ? 'phone' : null), { warnSec: 1.5 });
  assert.deepEqual(all(tr, [{ phone: true }, { phone: true }], 1000), [['warn', 'phone', 1], ['start', 'phone', 1]]);
});
