const svc = require('../services/subjectService');
const { wrap } = require('../utils/errors');

exports.list = wrap(async (req, res) => res.json(await svc.list(req.user)));
exports.faculty = wrap(async (req, res) => res.json(await svc.faculty(req.user, req.query.departmentId)));
exports.create = wrap(async (req, res) => res.status(201).json(await svc.create(req.user, req.body || {})));
exports.update = wrap(async (req, res) => res.json(await svc.update(req.user, req.params.courseId, req.body || {})));
exports.assign = wrap(async (req, res) => res.json(await svc.assign(req.user, req.params.courseId, req.body && req.body.facultyId)));
