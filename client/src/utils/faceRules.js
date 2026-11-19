// The rules behind the on-device face checks, kept free of the camera and of React so they can be tested on their own.
//   yawDegrees()      how far the head is turned, from the six key points the face detector returns
//   createTracker()   turns one reading a second (how many faces, how far turned) into episodes: "no face", "more than one face", "looking away".
//                     An episode counts only once it has lasted the admin's number of seconds; it is then announced once ("start") and, when it is over, reported
//                     once with how long it lasted ("end"). A single stray reading (a blink, one blurry frame) does not break an episode.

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
export function createTracker(config, classify) {
  let cur = null; // { kind, since, last, fired, strays }
  const kindOf = classify ? (s) => { const k = classify(s); return k && config[k] && config[k].on ? k : null; } : (s) => {
    if (s.faces === 0) return config.none.on ? 'none' : null;
    if (s.faces >= 2) return config.multi.on ? 'multi' : null;
    if (config.away.on && s.yaw != null && Math.abs(s.yaw) > config.away.deg) return 'away';
    return null;
  };
  const secs = (k) => config[k].sec;
  const end = (out) => { if (cur && cur.fired) out.push({ type: 'end', kind: cur.kind, sec: Math.max(secs(cur.kind), Math.round((cur.last - cur.since) / 1000)) }); cur = null; };

  return {
    // one reading: { t (ms), faces (how many), yaw (degrees or null) }; returns what just happened
    push(s) {
      const out = [], k = kindOf(s);
      if (cur && k === cur.kind) { cur.last = s.t; cur.strays = 0; }
      else if (cur && k === null && cur.strays < 1) cur.strays++;   // one odd reading in a row is ignored
      else end(out);
      if (!cur && k) cur = { kind: k, since: s.t, last: s.t, fired: false, strays: 0 };
      if (cur && !cur.fired && (s.t - cur.since) / 1000 >= secs(cur.kind)) { cur.fired = true; out.push({ type: 'start', kind: cur.kind }); }
      return out;
    },
    // which episode is going on right now and has already counted (what the warning banner shows), or null
    active: () => (cur && cur.fired ? cur.kind : null),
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
