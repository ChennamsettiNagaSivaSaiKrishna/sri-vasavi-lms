const Setting = require('../models/Setting');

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
    pingSec: Math.max(2, Math.min(s.exam_ping_seconds, Math.floor(s.exam_away_seconds / 3))), // never slower than a third of the away limit, or a quiet page could be counted as away
  };
}
// the mode of one quiz: what was chosen for it (it keeps working even when the admin later stops offering that choice); a quiz with nothing chosen follows the default
const modeOf = (p, test) => (test.proctored === undefined || test.proctored === null ? p.defaultMode : NAME[Number(test.proctored)] || 'full');
const isProctored = (p, test) => modeOf(p, test) !== 'off'; // the camera is on
const isFull = (p, test) => modeOf(p, test) === 'full';     // face flags, events and photos are saved

module.exports = { policy, isProctored, isFull, modeOf, CODE, NAME };
