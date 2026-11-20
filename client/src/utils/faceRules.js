// The rules behind the on-device face checks, kept free of the camera and of React so they can be tested on their own.
//   yawDegrees()      how far the head is turned, from the six key points the face detector returns
//   createTracker()   turns readings (how many faces, how far turned; or a phone) into episodes: "no face", "more than one face", "looking away", "phone".
//                     The student is warned within a second or two; an episode counts only once it has lasted the admin's number of seconds, and is then
//                     reported once with how long it lasted. A single stray reading (a blink, one blurry frame) does not break an episode.

// BlazeFace key points, in this order: right eye, left eye, nose tip, mouth, right ear, left ear (x and y between 0 and 1)
// The nose sticks out of the face by about half the distance between the eyes, so a nose offset of `r` eye-distances from the middle of the eyes means a turn of atan(r / 0.55).
const NOSE_DEPTH = 0.55;
export function yawDegrees(kps) {
  if (!Array.isArray(kps) || kps.length < 3) return null;
  const [re, le, no] = kps;
  if (!re || !le || !no) return null;
  const ex = le.x - re.x, ey = le.y - re.y, eye = Math.hypot(ex, ey);
  if (!(eye > 0)) return null;
  const mx = (re.x + le.x) / 2, my = (re.y + le.y) / 2;
  const along = ((no.x - mx) * ex + (no.y - my) * ey) / (eye * eye); // the nose's offset along the line between the eyes (so a tilted head is not read as a turn)
  return (Math.atan(along / NOSE_DEPTH) * 180) / Math.PI;
}

// config: { none: { on, sec }, multi: { on, sec }, away: { on, sec, deg } }   (the admin's Global Parameters)
// classify: optional; turns a reading into a kind (or null) for a different check, e.g. createTracker({ phone: { on, sec } }, (s) => (s.phone ? 'phone' : null))
// opts: { warnSec, instant }  the student is WARNED quickly, after warnSec seconds of the same problem (or at once when instant(reading) says the reading is
//   certain), so they can fix it straight away; the episode only COUNTS (is recorded, photographed) once it has lasted the admin's seconds.
// Events: 'warn' (tell the student now), 'start' (it counts), 'end' (it counted and is over: report it with its length), 'clear' (it was warned about but ended
// before it counted: nothing to report). Only a reading that shows the problem can warn or count: a forgiven stray reading never does, so nothing fires late,
// after the problem has already gone.
export function createTracker(config, classify, opts = {}) {
  const warnSec = opts.warnSec ?? 1.5, instant = opts.instant || (() => false);
  let cur = null; // { kind, since, last, warned, fired, strays }
  const kindOf = classify ? (s) => { const k = classify(s); return k && config[k] && config[k].on ? k : null; } : (s) => {
    if (s.faces === 0) return config.none.on ? 'none' : null;
    if (s.faces >= 2) return config.multi.on ? 'multi' : null;
    if (config.away.on && s.yaw != null && Math.abs(s.yaw) > config.away.deg) return 'away';
    return null;
  };
  const secs = (k) => config[k].sec;
  const end = (out) => {
    if (cur && cur.fired) out.push({ type: 'end', kind: cur.kind, sec: Math.max(secs(cur.kind), Math.round((cur.last - cur.since) / 1000)) });
    else if (cur && cur.warned) out.push({ type: 'clear', kind: cur.kind });
    cur = null;
  };

  return {
    // one reading: { t (ms), faces (how many), yaw (degrees or null) } or what classify reads; returns what just happened
    push(s) {
      const out = [], k = kindOf(s);
      if (cur && k === cur.kind) { cur.last = s.t; cur.strays = 0; }
      else if (cur && k === null && cur.strays < 1) cur.strays++;   // one odd reading in a row is forgiven (a blink), but it fires nothing
      else end(out);
      if (!cur && k) cur = { kind: k, since: s.t, last: s.t, warned: false, fired: false, strays: 0 };
      if (cur && k === cur.kind) {
        const lasted = (s.t - cur.since) / 1000;
        if (!cur.warned && (lasted >= Math.min(warnSec, secs(k)) || instant(s))) { cur.warned = true; out.push({ type: 'warn', kind: k }); }
        if (!cur.fired && lasted >= secs(k)) { cur.fired = true; out.push({ type: 'start', kind: k }); }
      }
      return out;
    },
    // the problem the student is being warned about right now (it is showing in this reading), or null
    active: () => (cur && cur.warned && cur.strays === 0 ? cur.kind : null),
    // the episode going on has lasted long enough to count
    counted: () => !!(cur && cur.fired),
    // the exam is ending: close an episode that is still open
    flush() { const out = []; end(out); return out; },
    reset() { cur = null; },
  };
}

// The words the student sees. They only ask for the face to stay in view; they never say anything is being saved.
export const WARNING = {
  none: 'We cannot see your face. Move into view so the camera can see you.',
  multi: 'More than one person is in the camera view. Only you should be in view.',
  away: 'Please face the screen. Your face should stay in view during the exam.',
  phone: 'A phone or another device is in view. Please put it away and keep your hands and desk clear.',
};
// the short tag under the camera picture while a warning is on (the full sentence above is read out by screen readers)
export const WARNING_SHORT = { none: 'No face', multi: 'Another person', away: 'Look at the screen', phone: 'Phone in view' };
// the status line in the camera card for a reading right now
export function statusOf(sample, config) {
  if (sample.faces === 0) return { kind: 'bad', text: 'No face detected' };
  if (sample.faces >= 2) return { kind: 'bad', text: `${sample.faces} faces in view` };
  if (config.away.on && sample.yaw != null && Math.abs(sample.yaw) > config.away.deg) return { kind: 'warn', text: 'Looking away' };
  return { kind: 'ok', text: 'Face verified' };
}
// what the exam page does with a started / ended episode, given how this quiz is proctored: { warn, record, photo }
//   warnings only: warn the student (always), keep nothing;  full: warn when that check says so, record the episode and take a photo
export function planFor(mode, tell) {
  if (mode === 'warn') return { warn: true, record: false, photo: false };
  if (mode === 'full') return { warn: !!tell, record: true, photo: true };
  return { warn: false, record: false, photo: false };
}
export const PHOTO_REASON = { none: 'No face detected', multi: 'Multiple faces', away: 'Looking away', phone: 'Phone in view' };
