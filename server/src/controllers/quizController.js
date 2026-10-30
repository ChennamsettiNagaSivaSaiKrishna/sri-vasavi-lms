const svc = require('../services/quizService');
const { wrap } = require('../utils/errors');

exports.list = wrap(async (req, res) => res.json({ tests: await svc.list(req.user) }));
exports.create = wrap(async (req, res) => res.status(201).json(await svc.create(req.user, req.body || {})));
exports.update = wrap(async (req, res) => res.json(await svc.update(req.user, req.params.testId, req.body || {})));
exports.bank = wrap(async (req, res) => res.json(await svc.bank(req.user, req.params.testId)));
exports.addQuestion = wrap(async (req, res) => res.status(201).json(await svc.addQuestion(req.user, req.params.testId, req.body || {})));
exports.deleteQuestion = wrap(async (req, res) => res.json(await svc.deleteQuestion(req.user, req.params.testId, Number(req.params.qid))));
