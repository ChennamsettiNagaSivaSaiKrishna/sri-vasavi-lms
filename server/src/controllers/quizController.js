const svc = require('../services/quizService');
const { wrap } = require('../utils/errors');

exports.list = wrap(async (req, res) => { const p = await require('../services/proctorPolicy').policy(req.user.tenantId); res.json({ tests: await svc.list(req.user), deleted: await svc.listDeleted(req.user), questionTypes: await svc.allowedTypes(req.user.tenantId), proctor: { perQuiz: p.perQuiz, default: p.default, modes: p.allowed, defaultMode: p.defaultMode,
  // Customise for this quiz: which parts the admin allows, the Global Parameters values every quiz starts from, and the ranges
  custom: p.custom, globals: { face: Object.fromEntries(Object.entries(p.face).map(([k, f]) => [k, { on: f.on, sec: f.sec }])), fullscreen: p.fullscreen, blockCopy: p.blockCopy, maxCaptures: p.maxCaptures },
  secLimits: { none: Setting.LIMITS.proctor_face_none_sec, multi: Setting.LIMITS.proctor_face_multi_sec, away: Setting.LIMITS.proctor_face_away_sec, phone: Setting.LIMITS.proctor_face_phone_sec } } }); });
const Setting = require('../models/Setting');
exports.create = wrap(async (req, res) => res.status(201).json(await svc.create(req.user, req.body || {})));
exports.update = wrap(async (req, res) => res.json(await svc.update(req.user, req.params.testId, req.body || {})));
exports.remove = wrap(async (req, res) => res.json(await svc.remove(req.user, req.params.testId)));
exports.restore = wrap(async (req, res) => res.json(await svc.restore(req.user, req.params.testId)));
exports.purge = wrap(async (req, res) => res.json(await svc.purge(req.user, req.params.testId)));
exports.publish = wrap(async (req, res) => res.json(await svc.publish(req.user, req.params.testId)));
exports.unpublish = wrap(async (req, res) => res.json(await svc.unpublish(req.user, req.params.testId)));
exports.setTypes = wrap(async (req, res) => res.json(await svc.setTypes(req.user, req.params.testId, req.body && req.body.types)));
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
const quizPeople = require('../services/quizPeopleService');
exports.counts = wrap(async (req, res) => res.json(await quizPeople.counts(req.user)));
exports.people = wrap(async (req, res) => res.json(await quizPeople.people(req.user, req.params.testId, req.query)));
