const svc = require('../services/quizService');
const { wrap } = require('../utils/errors');

exports.list = wrap(async (req, res) => { const p = await require('../services/proctorPolicy').policy(req.user.tenantId); res.json({ tests: await svc.list(req.user), proctor: { perQuiz: p.perQuiz, default: p.default, modes: p.allowed, defaultMode: p.defaultMode } }); });
exports.create = wrap(async (req, res) => res.status(201).json(await svc.create(req.user, req.body || {})));
exports.update = wrap(async (req, res) => res.json(await svc.update(req.user, req.params.testId, req.body || {})));
exports.publish = wrap(async (req, res) => res.json(await svc.publish(req.user, req.params.testId)));
exports.unpublish = wrap(async (req, res) => res.json(await svc.unpublish(req.user, req.params.testId)));
exports.bank = wrap(async (req, res) => res.json(await svc.bank(req.user, req.params.testId)));
exports.addQuestion = wrap(async (req, res) => res.status(201).json(await svc.addQuestion(req.user, req.params.testId, req.body || {})));
const audience = require('../services/quizAudienceService');
exports.pickStudents = wrap(async (req, res) => res.json(await audience.pick(req.user, req.query)));
exports.resolveStudents = wrap(async (req, res) => res.json(await audience.resolve(req.user, req.body && req.body.rolls)));
exports.audience = wrap(async (req, res) => res.json(await audience.getAudience(req.user, req.params.testId)));
exports.attemptsSheet = wrap(async (req, res) => res.json(await audience.sheet(req.user, req.params.testId, req.query)));
exports.grantAttempts = wrap(async (req, res) => res.json(await audience.grant(req.user, req.params.testId, req.body && req.body.ids, req.body && req.body.add)));
exports.editQuestion = wrap(async (req, res) => res.json(await svc.editQuestion(req.user, req.params.testId, Number(req.params.qid), req.body || {})));
exports.reorderQuestions = wrap(async (req, res) => res.json(await svc.reorderQuestions(req.user, req.params.testId, req.body && req.body.ids)));
exports.deleteQuestion =wrap(async (req, res) => res.json(await svc.deleteQuestion(req.user, req.params.testId, Number(req.params.qid))));
