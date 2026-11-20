const Setting = require('../models/Setting');
const { bad: badReq } = require('../utils/errors');

// The college-wide proctoring rules the admin sets in Global Parameters, and how one quiz is proctored.
//   A quiz has one of three proctoring modes (stored in tests.proctored as 0, 1 or 2):
//     off  (0): no camera, no face checks, no photos
//     full (1): camera on, face checks run and are recorded (flags, a timeline, photos), the student is warned if that check says so
//     warn (2): camera on, face checks run and the student is warned on screen, but nothing about the face is saved
//   Tab switches (leaving the exam page) count in EVERY mode, and three submit the exam.
//   modes       : which of the three the admin lets faculty choose from;  defaultMode : the one a new quiz starts with
//   cameraRequired : a quiz with the camera on cannot be started without it (otherwise it can, and the missing camera is recorded)
//   maxCaptures    : photos kept per attempt (0 = none); pingSec : how often the open exam page says it is still there
//   face           : the on-device camera checks (no face, more than one face, looking away, a phone in view): switch, seconds, angle / sureness, and whether the student is told
const CODE = { off: 0, full: 1, warn: 2 };
const NAME = ['off', 'full', 'warn'];
const ORDER = ['off', 'warn', 'full']; // the order faculty see them in

async function policy(tenantId) {
  const s = await Setting.all(tenantId);
  const modes = { off: !!s.proctor_allow_off, warn: !!s.proctor_allow_warn, full: !!s.proctor_allow_full };
  const allowed = ORDER.filter((m) => modes[m]);
  const defaultMode = modes[NAME[s.proctor_default_mode]] ? NAME[s.proctor_default_mode] : (allowed[0] || 'full'); // a default that is no longer offered falls back to the first one that is
  return {
    fullscreen: s.proctor_fullscreen, blockCopy: s.proctor_block_copy, cameraRequired: !!s.proctor_camera_required, maxCaptures: s.proctor_captures_max,
    modes, allowed: allowed.length ? allowed : ['full'], defaultMode, perQuiz: allowed.length > 1, default: defaultMode !== 'off',
    face: {
      none: { on: !!s.proctor_face_none, sec: s.proctor_face_none_sec, tell: !!s.proctor_face_none_tell },
      multi: { on: !!s.proctor_face_multi, sec: s.proctor_face_multi_sec, tell: !!s.proctor_face_multi_tell },
      away: { on: !!s.proctor_face_away, deg: s.proctor_face_away_deg, sec: s.proctor_face_away_sec, tell: !!s.proctor_face_away_tell },
      phone: { on: !!s.proctor_face_phone, conf: s.proctor_face_phone_conf, sec: s.proctor_face_phone_sec, tell: !!s.proctor_face_phone_tell },
    },
    // what faculty may change for one quiz (all off unless the admin switched "Let faculty customise a quiz" on)
    custom: { on: !!s.proctor_custom_on, checks: !!s.proctor_custom_on && !!s.proctor_custom_checks, screen: !!s.proctor_custom_on && !!s.proctor_custom_screen, photos: !!s.proctor_custom_on && !!s.proctor_custom_photos },
    pingSec: Math.max(2, Math.min(s.exam_ping_seconds, Math.floor(s.exam_away_seconds / 3))), // never slower than a third of the away limit, or a quiet page could be counted as away
  };
}
// the mode of one quiz: what was chosen for it (it keeps working even when the admin later stops offering that choice); a quiz with nothing chosen follows the default
const modeOf = (p, test) => (test.proctored === undefined || test.proctored === null ? p.defaultMode : NAME[Number(test.proctored)] || 'full');
const isProctored = (p, test) => modeOf(p, test) !== 'off'; // the camera is on
const isFull = (p, test) => modeOf(p, test) === 'full';     // face flags, events and photos are saved

// ---- a quiz's own rules (faculty "Customise for this quiz") ----
// Stored in tests.proctor_custom as JSON holding only what the faculty member changed:
//   { none|multi|away|phone: { on: 0|1, sec: n }, fs: 0..2, copy: 0..2, photos: n }
// Each part counts only while the admin allows it; anything not stored follows Global Parameters. Values the admin no longer allows are kept, not used.
const FACES = ['none', 'multi', 'away', 'phone'];
const SEC_KEY = { none: 'proctor_face_none_sec', multi: 'proctor_face_multi_sec', away: 'proctor_face_away_sec', phone: 'proctor_face_phone_sec' };
const parse = (v) => { if (!v) return {}; if (typeof v === 'object') return v; try { const o = JSON.parse(v); return o && typeof o === 'object' && !Array.isArray(o) ? o : {}; } catch { return {}; } };
const clamp = (n, [lo, hi]) => Math.min(hi, Math.max(lo, n));

// the rules one quiz actually runs with: Global Parameters, with the quiz's own changes where the admin allows them
function rulesFor(p, test) {
  const c = parse(test && test.proctorCustom), face = {};
  let changed = 0;
  for (const k of FACES) {
    face[k] = { ...p.face[k] };
    const own = p.custom.checks && c[k] && typeof c[k] === 'object' ? c[k] : null;
    if (own && (own.on === 0 || own.on === 1) && !!own.on !== face[k].on) { face[k].on = !!own.on; changed++; }
    if (own && Number.isInteger(own.sec)) { const s = clamp(own.sec, Setting.LIMITS[SEC_KEY[k]]); if (s !== face[k].sec) { face[k].sec = s; changed++; } }
  }
  let fullscreen = p.fullscreen, blockCopy = p.blockCopy, maxCaptures = p.maxCaptures;
  if (p.custom.screen && [0, 1, 2].includes(c.fs) && c.fs !== fullscreen) { fullscreen = c.fs; changed++; }
  if (p.custom.screen && [0, 1, 2].includes(c.copy) && c.copy !== blockCopy) { blockCopy = c.copy; changed++; }
  if (p.custom.photos && Number.isInteger(c.photos) && Math.min(c.photos, p.maxCaptures) !== maxCaptures && c.photos >= 0) { maxCaptures = Math.min(c.photos, p.maxCaptures); changed++; } // never above the admin's cap
  return { face, fullscreen, blockCopy, maxCaptures, changed };
}

// Checks what the quiz form sends and returns the JSON to store. Parts the admin does not allow keep what the quiz already had.
function cleanCustom(p, raw, existing) {
  const bad = (m) => badReq(m, 'validation');
  if (raw === null) raw = {};
  if (typeof raw !== 'object' || Array.isArray(raw)) throw bad('Customise: send the changed values as an object');
  const old = parse(existing), out = {};
  for (const k of FACES) {
    const v = p.custom.checks ? raw[k] : old[k];
    if (v === undefined || v === null) continue;
    if (typeof v !== 'object') throw bad('Customise: a camera check needs on and / or sec');
    const o = {};
    if (v.on !== undefined) { if (![0, 1, true, false].includes(v.on)) throw bad('Customise: a camera check is on or off'); o.on = v.on ? 1 : 0; }
    if (v.sec !== undefined) { const [lo, hi] = Setting.LIMITS[SEC_KEY[k]]; if (!Number.isInteger(v.sec) || v.sec < lo || v.sec > hi) throw bad(`Customise: seconds for this check must be ${lo} to ${hi}`); o.sec = v.sec; }
    if (Object.keys(o).length) out[k] = o;
  }
  for (const k of ['fs', 'copy']) {
    const v = p.custom.screen ? raw[k] : old[k];
    if (v === undefined || v === null) continue;
    if (![0, 1, 2].includes(v)) throw bad('Customise: choose one of the screen rule options');
    out[k] = v;
  }
  const ph = p.custom.photos ? raw.photos : old.photos;
  if (ph !== undefined && ph !== null) {
    // a value the quiz already had is accepted as it is (the admin may have lowered the cap since; it is applied capped)
    if (ph !== old.photos && (!Number.isInteger(ph) || ph < 0 || (p.custom.photos && ph > p.maxCaptures))) throw bad(`Customise: photos per attempt must be 0 to ${p.maxCaptures} (your admin's limit)`);
    out.photos = ph;
  }
  return Object.keys(out).length ? JSON.stringify(out) : null;
}

module.exports = { policy, isProctored, isFull, modeOf, rulesFor, cleanCustom, parseCustom: parse, CODE, NAME };
