const svc = require('../services/subjectService');
const { wrap } = require('../utils/errors');

exports.list = wrap(async (req, res) => res.json(await svc.list(req.user)));
exports.faculty = wrap(async (req, res) => res.json(await svc.faculty(req.user, req.query.departmentId)));
exports.create = wrap(async (req, res) => res.status(201).json(await svc.create(req.user, req.body || {})));
exports.update = wrap(async (req, res) => res.json(await svc.update(req.user, req.params.courseId, req.body || {})));
exports.bulkUpdate = wrap(async (req, res) => res.json(await svc.bulkUpdate(req.user, req.body && req.body.ids, req.body && req.body.changes, { dryRun: !!(req.body && req.body.dryRun) })));
exports.impact = wrap(async (req, res) => res.json(await svc.impact(req.user, req.body && req.body.ids)));
exports.bulkRemove = wrap(async (req, res) => res.json(await svc.bulkRemove(req.user, req.body && req.body.ids)));
exports.remove = wrap(async (req, res) => res.json(await svc.bulkRemove(req.user, [req.params.courseId])));
exports.deleted = wrap(async (req, res) => res.json(await svc.listDeleted(req.user)));
exports.bulkRestore = wrap(async (req, res) => res.json(await svc.bulkRestore(req.user, req.body && req.body.ids)));
exports.bulkPurge = wrap(async (req, res) => res.json(await svc.bulkPurge(req.user, req.body && req.body.ids)));
exports.assign = wrap(async (req, res) => res.json(await svc.assign(req.user, req.params.courseId, req.body && req.body.facultyId)));
