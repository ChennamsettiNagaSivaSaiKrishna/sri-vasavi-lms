const attendance = require('../services/attendanceService');
const userService = require('../services/userService');
const org = require('../services/departmentService');
const User = require('../models/User');
const uiService = require('../services/uiService');
const Setting = require('../models/Setting');
const { wrap, bad } = require('../utils/errors');

exports.departments = wrap(async (req, res) => {
  const all = await uiService.roleKeys(req.user.tenantId);
  const m = userService.MANAGES[req.user.role];
  res.json({
    departments: await User.departments(req.user.tenantId), roles: all, roleLabels: await uiService.roleLabels(req.user.tenantId), manageable: m === '*' ? all : (m || []),
    canManageDepartments: org.DEPT_MANAGERS.includes(req.user.role),
  });
});
exports.departmentList = wrap(async (req, res) => res.json(await org.listDepartments(req.user)));
exports.createDepartment = wrap(async (req, res) => res.status(201).json(await org.createDepartment(req.user, req.body || {})));
exports.updateDepartment = wrap(async (req, res) => res.json(await org.updateDepartment(req.user, Number(req.params.id), req.body || {})));
exports.deleteDepartment = wrap(async (req, res) => res.json(await org.removeDepartment(req.user, Number(req.params.id))));
exports.remove = wrap(async (req, res) => res.json(await userService.remove(req.user, Number(req.params.id))));
exports.deleted = wrap(async (req, res) => res.json(await userService.listDeleted(req.user, req.query)));
exports.restore = wrap(async (req, res) => res.json(await userService.restore(req.user, Number(req.params.id))));
exports.purge = wrap(async (req, res) => res.json(await userService.purge(req.user, Number(req.params.id))));
exports.list = wrap(async (req, res) => res.json(await userService.list(req.user, req.query)));
exports.create = wrap(async (req, res) => res.status(201).json(await userService.create(req.user, req.body || {})));
exports.update = wrap(async (req, res) => res.json(await userService.update(req.user, Number(req.params.id), req.body || {})));
exports.setActive = wrap(async (req, res) => {
  if (typeof (req.body && req.body.active) !== 'boolean') throw bad('active must be a boolean', 'validation');
  res.json(await userService.setActive(req.user, Number(req.params.id), req.body.active));
});
exports.resetPassword = wrap(async (req, res) => res.json(await userService.resetPassword(req.user, Number(req.params.id))));
const bulkSvc = require('../services/userBulkService');
exports.bulkImpact = wrap(async (req, res) => res.json(await bulkSvc.deleteImpact(req.user, req.body && req.body.ids)));
exports.bulkDelete = wrap(async (req, res) => res.json(await bulkSvc.bulkDelete(req.user, req.body && req.body.ids)));
exports.bulkRestore = wrap(async (req, res) => res.json(await bulkSvc.bulkRestore(req.user, req.body && req.body.ids)));
exports.bulkPurge = wrap(async (req, res) => res.json(await bulkSvc.bulkPurge(req.user, req.body && req.body.ids)));
exports.bulkUpdate = wrap(async (req, res) => res.json(await bulkSvc.bulkUpdate(req.user, req.body && req.body.ids, req.body && req.body.changes, { dryRun: !!(req.body && req.body.dryRun) })));
exports.bulk = wrap(async (req, res) => res.json(await userService.bulk(req.user, req.body && req.body.rows)));

// Global institutional parameters (admin).
const badgeSvc = require('../services/badgeService');
exports.getBadges = wrap(async (req, res) => res.json({ badges: await badgeSvc.get(req.user.tenantId), options: badgeSvc.options() }));
exports.putBadges = wrap(async (req, res) => res.json(await badgeSvc.put(req.user, req.body && req.body.badges)));
exports.resetBadges = wrap(async (req, res) => res.json(await badgeSvc.reset(req.user)));
exports.getSettings = wrap(async (req, res) => {
  const s = await Setting.all(req.user.tenantId);
  res.json({ settings: { videoThresholdPct: s.video_threshold_pct, unitUnlockPct: s.unit_unlock_pct, attendanceThresholdPct: s.attendance_threshold_pct, attendanceMinMinutes: s.attendance_min_minutes, workingDays: s.working_days, forcePasswordChange: !!s.force_password_change, examAwaySeconds: s.exam_away_seconds, examPingSeconds: s.exam_ping_seconds, proctorCaptures: s.proctor_captures_max, proctorPhotoDays: s.proctor_photo_days, proctorCameraRequired: !!s.proctor_camera_required, proctorPerQuiz: !!s.proctor_per_quiz, proctorDefault: !!s.proctor_default, proctorFullscreen: s.proctor_fullscreen, proctorBlockCopy: s.proctor_block_copy }, limits: Setting.LIMITS });
});
exports.putSettings = wrap(async (req, res) => {
  const b = req.body || {};
  const cur = await Setting.all(req.user.tenantId);
  if (b.attendanceMinMinutes === undefined) b.attendanceMinMinutes = cur.attendance_min_minutes;
  if (b.workingDays === undefined) b.workingDays = cur.working_days;
  if (b.examAwaySeconds === undefined) b.examAwaySeconds = cur.exam_away_seconds;
  if (b.examPingSeconds === undefined) b.examPingSeconds = cur.exam_ping_seconds;
  if (b.proctorCaptures === undefined) b.proctorCaptures = cur.proctor_captures_max;
  if (b.proctorPhotoDays === undefined) b.proctorPhotoDays = cur.proctor_photo_days;
  if (b.proctorFullscreen === undefined) b.proctorFullscreen = cur.proctor_fullscreen;
  const flag = (v, old) => (v === undefined ? old : v === true || v === 1 ? 1 : 0);
  b.proctorCameraRequired = flag(b.proctorCameraRequired, cur.proctor_camera_required); b.proctorPerQuiz = flag(b.proctorPerQuiz, cur.proctor_per_quiz); b.proctorDefault = flag(b.proctorDefault, cur.proctor_default); if (b.proctorBlockCopy === undefined) b.proctorBlockCopy = cur.proctor_block_copy;
  // on = accounts created (or reset) from now on must replace the default password at first sign-in; accounts that exist are not touched
  b.forcePasswordChange = b.forcePasswordChange === undefined ? cur.force_password_change : (b.forcePasswordChange === true || b.forcePasswordChange === 1 ? 1 : 0);
  const map = { video_threshold_pct: b.videoThresholdPct, unit_unlock_pct: b.unitUnlockPct, attendance_threshold_pct: b.attendanceThresholdPct, attendance_min_minutes: b.attendanceMinMinutes, working_days: b.workingDays, force_password_change: b.forcePasswordChange, exam_away_seconds: b.examAwaySeconds, exam_ping_seconds: b.examPingSeconds, proctor_captures_max: b.proctorCaptures, proctor_photo_days: b.proctorPhotoDays, proctor_camera_required: b.proctorCameraRequired, proctor_per_quiz: b.proctorPerQuiz, proctor_default: b.proctorDefault, proctor_fullscreen: b.proctorFullscreen, proctor_block_copy: b.proctorBlockCopy };
  for (const [k, v] of Object.entries(map)) {
    const [lo, hi] = Setting.LIMITS[k];
    if (!Number.isInteger(v) || v < lo || v > hi) throw bad(`${k.replace(/_/g, ' ')} must be a whole number from ${lo} to ${hi}`, 'validation');
  }
  await Setting.set(req.user.tenantId, map);
  attendance.refresh(req.user.tenantId).catch(() => {}); // a new working week or threshold changes everyone's figure
  res.json({ ok: true });
});

// College holidays (admin): days the college was closed, so nobody is marked absent for them.
exports.holidays = wrap(async (req, res) => res.json({ holidays: await attendance.holidays(req.user.tenantId) }));
exports.addHoliday = wrap(async (req, res) => res.status(201).json(await attendance.addHoliday(req.user.tenantId, req.body && req.body.day, req.body && req.body.label)));
exports.addHolidaysBulk = wrap(async (req, res) => res.status(201).json(await attendance.addHolidaysBulk(req.user.tenantId, req.body && req.body.rows)));
exports.removeHoliday = wrap(async (req, res) => res.json(await attendance.removeHoliday(req.user.tenantId, req.params.day)));
