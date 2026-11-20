const db = require('../config/db');
const cache = require('../config/cache');

const DEFAULTS = { video_threshold_pct: 90, unit_unlock_pct: 90, attendance_threshold_pct: 75, attendance_min_minutes: 10, working_days: 6, force_password_change: 1, exam_away_seconds: 15, exam_ping_seconds: 5, proctor_captures_max: 3, proctor_photo_days: 0, proctor_camera_required: 0, proctor_fullscreen: 1, proctor_block_copy: 1,
  // which proctoring choices faculty are offered per quiz (off / warnings only / full) and the one a new quiz starts with (0 = off, 1 = full, 2 = warnings only)
  proctor_allow_off: 1, proctor_allow_warn: 1, proctor_allow_full: 1, proctor_default_mode: 1,
  // on-device face checks: each can be switched off, how long the problem must last before it counts, and whether the student sees a warning
  proctor_face_none: 1, proctor_face_none_sec: 6, proctor_face_none_tell: 1, proctor_face_multi: 1, proctor_face_multi_sec: 3, proctor_face_multi_tell: 1, proctor_face_away: 1, proctor_face_away_deg: 40, proctor_face_away_sec: 6, proctor_face_away_tell: 0,
  // a phone in the camera view: how sure the detector must be (percent), how long it must stay
  proctor_face_phone: 1, proctor_face_phone_conf: 45, proctor_face_phone_sec: 2, proctor_face_phone_tell: 1,
  // what faculty may customise for one quiz (off until the admin allows it), and which parts: camera checks, screen rules, photos per attempt
  proctor_custom_on: 0, proctor_custom_checks: 1, proctor_custom_screen: 1, proctor_custom_photos: 1,
  // the question types faculty may use (multiple choice, true / false, typed answer); at least one stays on
  qtype_mcq: 1, qtype_tf: 0, qtype_typed: 0 };
const LIMITS = { video_threshold_pct: [0, 100], unit_unlock_pct: [0, 100], attendance_threshold_pct: [0, 100], attendance_min_minutes: [1, 120], working_days: [5, 7], force_password_change: [0, 1], exam_away_seconds: [5, 300], exam_ping_seconds: [5, 30], proctor_captures_max: [0, 10], proctor_photo_days: [0, 365], proctor_camera_required: [0, 1], proctor_fullscreen: [0, 2], proctor_block_copy: [0, 2],
  proctor_allow_off: [0, 1], proctor_allow_warn: [0, 1], proctor_allow_full: [0, 1], proctor_default_mode: [0, 2],
  proctor_face_none: [0, 1], proctor_face_none_sec: [3, 30], proctor_face_none_tell: [0, 1], proctor_face_multi: [0, 1], proctor_face_multi_sec: [2, 30], proctor_face_multi_tell: [0, 1], proctor_face_away: [0, 1], proctor_face_away_deg: [20, 70], proctor_face_away_sec: [3, 30], proctor_face_away_tell: [0, 1],
  proctor_face_phone: [0, 1], proctor_face_phone_conf: [25, 80], proctor_face_phone_sec: [1, 30], proctor_face_phone_tell: [0, 1],
  proctor_custom_on: [0, 1], proctor_custom_checks: [0, 1], proctor_custom_screen: [0, 1], proctor_custom_photos: [0, 1],
  qtype_mcq: [0, 1], qtype_tf: [0, 1], qtype_typed: [0, 1] };

// the proctoring settings the admin screen sends, as [name in the request, name in the database]; every one is optional on a save (left out = unchanged)
const PROCTOR_KEYS = [['proctorAllowOff', 'proctor_allow_off'], ['proctorAllowWarn', 'proctor_allow_warn'], ['proctorAllowFull', 'proctor_allow_full'], ['proctorDefaultMode', 'proctor_default_mode'],
  ['proctorFaceNone', 'proctor_face_none'], ['proctorFaceNoneSec', 'proctor_face_none_sec'], ['proctorFaceNoneTell', 'proctor_face_none_tell'], ['proctorFaceMulti', 'proctor_face_multi'], ['proctorFaceMultiSec', 'proctor_face_multi_sec'], ['proctorFaceMultiTell', 'proctor_face_multi_tell'],
  ['proctorFaceAway', 'proctor_face_away'], ['proctorFaceAwayDeg', 'proctor_face_away_deg'], ['proctorFaceAwaySec', 'proctor_face_away_sec'], ['proctorFaceAwayTell', 'proctor_face_away_tell'],
  ['proctorFacePhone', 'proctor_face_phone'], ['proctorFacePhoneConf', 'proctor_face_phone_conf'], ['proctorFacePhoneSec', 'proctor_face_phone_sec'], ['proctorFacePhoneTell', 'proctor_face_phone_tell'],
  ['proctorCustomOn', 'proctor_custom_on'], ['proctorCustomChecks', 'proctor_custom_checks'], ['proctorCustomScreen', 'proctor_custom_screen'], ['proctorCustomPhotos', 'proctor_custom_photos'],
  ['qtypeMcq', 'qtype_mcq'], ['qtypeTf', 'qtype_tf'], ['qtypeTyped', 'qtype_typed']];

// the question types switched on, in a fixed order (Setting.all values)
const QTYPES = ['mcq', 'tf', 'typed'];
const questionTypes = (s) => QTYPES.filter((k) => Number(s[`qtype_${k}`]));

const Setting = {
  LIMITS, PROCTOR_KEYS, DEFAULTS, QTYPES, questionTypes,
  // Cached 60 s per tenant; every worker re-reads at most once a minute (and immediately after an admin change).
  all: (tenantId) => cache.wrap(`settings:${tenantId}`, 60, async () => {
    const rows = await db.query('SELECT skey, svalue FROM settings WHERE tenant_id = ?', [tenantId]);
    const out = { ...DEFAULTS };
    rows.forEach((r) => { out[r.skey] = Number(r.svalue); });
    return out;
  }),
  set: async (tenantId, values) => {
    for (const [k, v] of Object.entries(values)) {
      await db.query('INSERT INTO settings (tenant_id, skey, svalue) VALUES (?,?,?) ON DUPLICATE KEY UPDATE svalue = VALUES(svalue)', [tenantId, k, String(v)]);
    }
    await cache.del(`settings:${tenantId}`);
  },
};

module.exports = Setting;
