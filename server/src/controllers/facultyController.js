const reports = require('../services/reportService');
const proctor = require('../services/proctorService');
const { wrap, bad } = require('../utils/errors');

// reports
exports.quizResults = wrap(async (req, res) => res.json(await reports.quizResults(req.user, req.query)));
exports.activeHours = wrap(async (req, res) => res.json(await reports.activeHours(req.user, req.query)));
exports.attendance = wrap(async (req, res) => res.json(await reports.attendanceReport(req.user, req.query)));

// proctoring photos
exports.capture = wrap(async (req, res) => res.status(201).json(await proctor.capture(req.user, Number(req.params.attemptId), req.body, req.headers['x-reason'])));
exports.review = wrap(async (req, res) => res.json(await proctor.review(req.user, req.query.testId)));
exports.attemptDetail = wrap(async (req, res) => res.json(await proctor.attemptDetail(req.user, Number(req.params.attemptId))));
exports.image = wrap(async (req, res) => res.sendFile(await proctor.image(req.user, Number(req.params.id))));
exports.stats = wrap(async (req, res) => res.json(await proctor.stats(req.user.tenantId)));
exports.backup = wrap(async (req, res) => { await proctor.backup(res, req.user.tenantId); });
exports.clear = wrap(async (req, res) => {
  const d = req.body && req.body.olderThanDays;
  if (d !== 0 && !(Number.isInteger(d) && d > 0)) throw bad('olderThanDays must be 0 (everything) or a positive whole number', 'validation');
  res.json(await proctor.clear(d));
});
