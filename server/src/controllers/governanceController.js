const analytics = require('../services/analyticsService');
const messages = require('../services/messageService');
const notices = require('../services/noticeService');
const layouts = require('../services/layoutService');
const { wrap, bad } = require('../utils/errors');

exports.overview = wrap(async (req, res) => res.json(await analytics.overview(req.user)));
exports.today = wrap(async (req, res) => res.json(await require('../services/homeService').today(req.user)));
exports.stats = wrap(async (req, res) => res.json(await require('../services/statsService').overview(req.user)));
const insights = require('../services/insightService');
exports.insights = wrap(async (req, res) => res.json(await insights.overview(req.user, req.query)));
exports.insightReport = wrap(async (req, res) => res.json(await insights.report(req.user, req.query, req.params.kind)));

exports.msgOptions = wrap(async (req, res) => res.json(await messages.options(req.user)));
exports.inbox = wrap(async (req, res) => res.json(await messages.inbox(req.user, req.query)));
exports.sent = wrap(async (req, res) => res.json(await messages.sent(req.user)));
exports.unread = wrap(async (req, res) => res.json(await messages.unread(req.user)));
exports.send = wrap(async (req, res) => res.status(201).json(await messages.send(req.user, req.body || {})));
exports.read = wrap(async (req, res) => res.json(await messages.read(req.user, Number(req.params.id))));
exports.attach = wrap(async (req, res) => res.json(await messages.attach(req.user, Number(req.params.id), req.body, decodeURIComponent(req.headers['x-file-name'] || 'document'))));
exports.file = wrap(async (req, res) => { const f = await messages.file(req.user, Number(req.params.id)); res.download(f.abs, f.name); });

exports.notices = wrap(async (req, res) => res.json(await notices.list(req.user, req.query)));
exports.noticesUnread = wrap(async (req, res) => res.json(await notices.unread(req.user)));
exports.noticesSeen = wrap(async (req, res) => res.json(await notices.markSeen(req.user)));
exports.createNotice = wrap(async (req, res) => res.status(201).json(await notices.create(req.user, req.body || {})));
exports.updateNotice = wrap(async (req, res) => res.json(await notices.update(req.user, Number(req.params.id), req.body || {})));
exports.deleteNotice = wrap(async (req, res) => res.json(await notices.remove(req.user, Number(req.params.id))));

// dashboards built by the admin
exports.myLayout = wrap(async (req, res) => res.json({ widgets: await layouts.get(req.user.tenantId, req.user.role) }));
exports.getLayout = wrap(async (req, res) => res.json({
  widgets: await layouts.get(req.user.tenantId, req.params.role),
  palette: { metrics: layouts.METRICS, tables: layouts.TABLES, charts: layouts.CHARTS, models: layouts.MODELS, roles: await require('../services/uiService').roleKeys(req.user.tenantId) },
}));
exports.putLayout = wrap(async (req, res) => {
  if (!req.body || !Array.isArray(req.body.widgets)) throw bad('widgets must be a list', 'validation');
  res.json(await layouts.save(req.user.tenantId, req.params.role, req.body.widgets));
});
exports.resetLayout = wrap(async (req, res) => { await layouts.reset(req.user.tenantId, req.params.role); res.json({ ok: true }); });

// certificate design: everyone signed in reads it (their own certificate is drawn from it); only the admin changes it
const certTpl = require('../services/certificateTemplateService');
exports.certificateTemplate = wrap(async (req, res) => res.json({ template: await certTpl.get(req.user.tenantId), defaults: certTpl.DEFAULTS }));
exports.saveCertificateTemplate = wrap(async (req, res) => res.json({ template: await certTpl.save(req.user.tenantId, req.body || {}) }));
exports.resetCertificateTemplate = wrap(async (req, res) => res.json({ template: await certTpl.reset(req.user.tenantId) }));

// learning paths
const paths = require('../services/pathService');
exports.paths = wrap(async (req, res) => res.json(await paths.list(req.user)));
exports.pathCourses = wrap(async (req, res) => res.json(await paths.courseOptions(req.user)));
exports.createPath = wrap(async (req, res) => res.status(201).json(await paths.create(req.user, req.body || {})));
exports.updatePath = wrap(async (req, res) => res.json(await paths.update(req.user, req.params.id, req.body || {})));
exports.deletePath = wrap(async (req, res) => res.json(await paths.remove(req.user, req.params.id)));
exports.enrolPath = wrap(async (req, res) => res.json(await paths.enrol(req.user, req.params.id)));
exports.pathCertificate = wrap(async (req, res) => res.json(await paths.certificate(req.user, req.params.id)));

// topic feedback
const feedback = require('../services/feedbackService');
exports.submitFeedback = wrap(async (req, res) => res.json(await feedback.submit(req.user, req.params.topicId, req.body || {})));
exports.courseFeedback = wrap(async (req, res) => res.json(await feedback.forCourse(req.user, req.params.courseId)));
exports.scopeFeedback = wrap(async (req, res) => res.json(await feedback.forScope(req.user, req.query)));

// exam integrity
exports.integrity = wrap(async (req, res) => res.json(await require('../services/integrityService').report(req.user, req.params.testId)));
