const svc = require('../services/mentorService');
const { wrap } = require('../utils/errors');

// assignment (HOD / Principal / Admin)
exports.facultyList = wrap(async (req, res) => res.json(await svc.facultyList(req.user)));
exports.studentsOf = wrap(async (req, res) => res.json(await svc.studentsOf(req.user, Number(req.params.facultyId))));
exports.search = wrap(async (req, res) => res.json(await svc.searchStudents(req.user, req.query)));
exports.assign = wrap(async (req, res) => res.json(await svc.assign(req.user, req.body && req.body.rows)));
exports.unassign = wrap(async (req, res) => res.json(await svc.unassign(req.user, Number(req.params.facultyId), Number(req.params.studentId))));

// progress (Faculty / Admin)
exports.myStudents = wrap(async (req, res) => res.json(await svc.myStudents(req.user, req.query)));
exports.studentProgress = wrap(async (req, res) => res.json(await svc.studentProgress(req.user, Number(req.params.studentId))));
exports.scholars = wrap(async (req, res) => res.json(await svc.scholars(req.user, req.params.courseId)));
exports.studentCourse = wrap(async (req, res) => res.json(await svc.studentCourse(req.user, req.params.courseId, req.params.studentId)));
