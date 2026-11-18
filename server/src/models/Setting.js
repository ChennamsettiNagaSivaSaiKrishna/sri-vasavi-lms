const db = require('../config/db');
const cache = require('../config/cache');

const DEFAULTS = { video_threshold_pct: 90, unit_unlock_pct: 90, attendance_threshold_pct: 75, attendance_min_minutes: 10, working_days: 6, force_password_change: 1, exam_away_seconds: 15, exam_ping_seconds: 5, proctor_captures_max: 3, proctor_photo_days: 0, proctor_camera_required: 0, proctor_per_quiz: 1, proctor_default: 1, proctor_fullscreen: 1, proctor_block_copy: 1 };
const LIMITS = { video_threshold_pct: [50, 100], unit_unlock_pct: [50, 100], attendance_threshold_pct: [50, 95], attendance_min_minutes: [1, 120], working_days: [5, 7], force_password_change: [0, 1], exam_away_seconds: [5, 300], exam_ping_seconds: [5, 30], proctor_captures_max: [0, 10], proctor_photo_days: [0, 365], proctor_camera_required: [0, 1], proctor_per_quiz: [0, 1], proctor_default: [0, 1], proctor_fullscreen: [0, 2], proctor_block_copy: [0, 2] };

const Setting = {
  LIMITS,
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
