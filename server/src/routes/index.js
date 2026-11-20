const router = require('express').Router();
const { requireAuth, requireRole, requireTools } = require('../middleware/auth');
const limits = require('../middleware/rateLimit');

const auth = require('../controllers/authController');
const course = require('../controllers/courseController');
const ach = require('../controllers/achievementController');
const profile = require('../controllers/profileController');
const tests = require('../controllers/testController');
const users = require('../controllers/userController');
const author = require('../controllers/authorController');
const quiz = require('../controllers/quizController');
const subjects = require('../controllers/subjectController');
const presence = require('../controllers/presenceController');
const gov = require('../controllers/governanceController');
const uic = require('../controllers/uiController');
const faculty = require('../controllers/facultyController');
const mentor = require('../controllers/mentorController');
const express = require('express');
const db = require('../config/db');

// Liveness: answers as soon as the process is up, whatever the database is doing. The host (Render) uses this to decide the instance can take
// traffic, so a sleeping or unreachable database shows the app's own error instead of an endless "service waking up" page.
// /health?db=1 also checks the database (and keeps a free-tier database awake when something pings it every few minutes).
// The cause of a database failure (e.g. ETIMEDOUT, ER_ACCESS_DENIED_ERROR) goes to the host log, not to the visitor: it would tell a stranger what to attack.
router.get('/health', (req, res, next) => (req.query.db ? limits.health(req, res, next) : next()), async (req, res) => {
  if (!req.query.db) return res.json({ ok: true });
  try { await db.query('SELECT 1'); res.json({ ok: true, db: true }); } catch (e) { console.error(`[health] database check failed: ${e.code || e.name}: ${e.message}`); res.status(503).json({ ok: false, db: false }); }
});

// --- auth
router.post('/auth/login', limits.login, auth.login);
router.get('/auth/me', requireAuth, auth.me);
router.post('/auth/switch-role', requireAuth, auth.switchRole);
router.post('/auth/change-password', requireAuth, limits.password, auth.changePassword);
router.post('/auth/unlock-tools', requireAuth, requireRole('admin'), limits.unlock, auth.unlockTools);
router.delete('/auth/unlock-tools', requireAuth, requireRole('admin'), auth.lockTools);

router.use(requireAuth, limits.api);
router.use(require('../middleware/auth').mustChangeGuard); // an account on the default password can only change it (the /auth routes above are exempt)
const studio = requireRole('faculty', 'admin'); // course/quiz authoring

// --- courses & resources
router.get('/courses', course.list);
router.get('/courses/catalog', requireRole('student'), course.browse);
router.post('/courses/:courseId/enrol', requireRole('student'), course.enrol);
router.get('/courses/:courseId', course.get);
router.get('/courses/:courseId/certificate', course.certificate);
// Progress belongs to an ITEM (video / material / note / assignment / quiz inside a topic). /topics/:id/... is the same thing for a topic that holds a single item.
for (const base of ['/items/:topicId', '/topics/:topicId']) {
  router.post(`${base}/progress`, limits.progress, course.syncProgress);
  router.post(`${base}/complete`, course.completeMaterial);
  router.get(`${base}/notes`, course.listNotes);
  router.post(`${base}/notes`, course.addNote);
}
router.delete('/notes/:noteId', course.deleteNote);

// --- achievements & rewards
router.get('/achievements', ach.overview);
router.get('/achievements/activity', ach.activity);
router.get('/achievements/leaderboard', ach.leaderboard);
router.get('/achievements/staff-board', requireRole('faculty', 'hod', 'admin', 'principal', 'management'), ach.staffBoard); // real names, scoped by role (see staffBoardService)
router.post('/achievements/badges/seen', ach.badgesSeen);
router.put('/achievements/showcase', requireRole('student'), ach.setShowcase); // which badges (at most 5) the student shows next to their name

// --- personal information
router.get('/profile', profile.get);
router.put('/profile', profile.update);
router.put('/profile/avatar', profile.avatar); // a preset name or a 3D clay code, checked in the controller
router.put('/profile/anonymous', profile.anonymous);

// --- tests & quizzes
router.get('/tests', tests.list);
router.get('/tests/:testId/attempt', tests.current);
router.get('/tests/:testId/report', tests.report);
router.post('/tests/:testId/attempts', tests.start);
router.delete('/tests/:testId/attempt', tests.reset);
router.put('/attempts/:attemptId', limits.autosave, tests.save);
router.post('/attempts/:attemptId/ping', limits.autosave, tests.ping);
router.post('/attempts/:attemptId/violations', tests.violation);
router.post('/attempts/:attemptId/events', limits.autosave, tests.event);
router.post('/attempts/:attemptId/submit', tests.submit);
const quizMgr = requireRole('faculty', 'admin', 'hod'); // what each of them may do with a given quiz is decided in quizService.canManage
router.put('/tests/:testId/bank', quizMgr, tests.uploadBank);
router.delete('/tests/:testId/bank', quizMgr, tests.restoreBank);

// --- course studio (faculty: own courses; admin: all)
router.get('/author/courses', studio, author.courses);
router.get('/author/courses/:courseId', studio, author.course);
router.put('/author/courses/:courseId/publish', studio, author.setPublished);
router.post('/author/courses/:courseId/units', studio, author.addUnit);
router.post('/author/courses/:courseId/import', studio, author.importOutline);
router.put('/author/units/:id', studio, author.renameUnit);
router.delete('/author/units/:id', studio, author.deleteUnit);
router.post('/author/units/:id/move', studio, author.moveUnit);
router.post('/author/units/:id/topics', studio, author.addTopic);
router.put('/author/topics/:topicId', studio, author.renameTopic);
router.post('/author/topics/:topicId/items', studio, author.addItem);
router.put('/author/items/:itemId', studio, author.updateItem);
router.delete('/author/items/:itemId', studio, author.deleteItem);
router.post('/author/items/:itemId/move', studio, author.moveItem);
router.put('/author/items/:itemId/file', studio, express.raw({ type: 'application/pdf', limit: '15mb' }), author.uploadFile);
router.delete('/author/topics/:topicId', studio, author.deleteTopic);
router.post('/author/topics/:topicId/move', studio, author.moveTopic);
router.put('/author/topics/:topicId/file', studio, express.raw({ type: 'application/pdf', limit: '15mb' }), author.uploadFile);
router.get('/items/:topicId/file', author.downloadFile);
router.get('/topics/:topicId/file', author.downloadFile);

// --- subjects: created and assigned to faculty by admin / principal / HOD
const subjectMgr = requireRole('admin', 'principal', 'hod');
router.get('/subjects', subjectMgr, subjects.list);
router.get('/subjects/faculty', subjectMgr, subjects.faculty);
router.post('/subjects', subjectMgr, subjects.create);
router.post('/subjects/bulk-update', subjectMgr, subjects.bulkUpdate);
router.post('/subjects/impact', requireRole('admin'), subjects.impact);
router.post('/subjects/bulk-delete', requireRole('admin'), subjects.bulkRemove);
router.get('/subjects/deleted', requireRole('admin'), subjects.deleted);
router.post('/subjects/bulk-restore', requireRole('admin'), subjects.bulkRestore);
router.post('/subjects/bulk-purge', requireRole('admin'), subjects.bulkPurge);
router.put('/subjects/:courseId', subjectMgr, subjects.update);
router.delete('/subjects/:courseId', requireRole('admin'), subjects.remove);
router.put('/subjects/:courseId/faculty', subjectMgr, subjects.assign);

// --- quiz authoring
router.get('/author/tests', quizMgr, quiz.list);
router.get('/author/tests/counts', quizMgr, quiz.counts);              // taking now / submitted / not started for every published quiz (the clay tiles)
router.get('/author/tests/:testId/people', quizMgr, quiz.people);    // who is in one of those groups, with the submitted ranked by score
router.post('/author/tests', studio, quiz.create);
router.put('/author/tests/:testId', quizMgr, quiz.update);
router.delete('/author/tests/:testId', quizMgr, quiz.remove); // to Deleted (restorable)
router.post('/author/tests/:testId/restore', quizMgr, quiz.restore);
router.delete('/author/tests/:testId/forever', quizMgr, quiz.purge);
router.get('/author/tests/:testId/bank', quizMgr, quiz.bank);
router.put('/author/tests/:testId/types', quizMgr, quiz.setTypes);       // the question types this quiz uses
router.post('/author/tests/:testId/publish', quizMgr, quiz.publish);
router.post('/author/tests/:testId/unpublish', quizMgr, quiz.unpublish);
router.get('/author/students', quizMgr, quiz.pickStudents);              // the picker for a quiz made for chosen students
router.post('/author/students/resolve', quizMgr, quiz.resolveStudents); // roll numbers from an uploaded sheet -> students
router.get('/author/tests/:testId/audience', quizMgr, quiz.audience);
router.get('/author/tests/:testId/attempts', quizMgr, quiz.attemptsSheet);
router.post('/author/tests/:testId/extra-attempts', quizMgr, quiz.grantAttempts);
router.get('/author/tests/:testId/results', quizMgr, tests.results);
router.post('/author/tests/:testId/questions', quizMgr, quiz.addQuestion);
router.put('/author/tests/:testId/questions/order', quizMgr, quiz.reorderQuestions);
router.put('/author/tests/:testId/questions/:qid', quizMgr, quiz.editQuestion);
router.delete('/author/tests/:testId/questions/:qid', quizMgr, quiz.deleteQuestion);

// --- automatic attendance: the signed-in student app sends a heartbeat
router.post('/presence/ping', requireRole('student'), limits.presence, presence.ping);

// --- reports, proctoring review
router.get('/reports/quiz-results', studio, faculty.quizResults);
router.get('/reports/active-hours', studio, faculty.activeHours);
router.get('/reports/attendance', studio, faculty.attendance);
router.post('/attempts/:attemptId/captures', requireRole('student'), express.raw({ type: 'image/jpeg', limit: '300kb' }), faculty.capture);
router.get('/proctor/review', studio, faculty.review);
router.get('/proctor/integrity/:testId', studio, gov.integrity);
router.get('/proctor/photos/:id', studio, faculty.image);
router.get('/proctor/attempts/:attemptId', studio, faculty.attemptDetail);
router.get('/admin/proctor', requireRole('admin'), faculty.stats);
router.get('/admin/proctor/backup', requireRole('admin'), faculty.backup);
router.post('/admin/proctor/clear', requireRole('admin'), faculty.clear);

// --- analytics, messaging, documents, notice board, admin-built dashboards
router.get('/analytics/overview', gov.overview);
router.get('/home/today', requireRole('faculty', 'admin'), gov.today); // the faculty's and the admin's Home
router.get('/analytics/stats', gov.stats);
router.get('/insights', gov.insights);
router.get('/insights/feedback', gov.scopeFeedback);
router.get('/insights/report/:kind', gov.insightReport);
router.get('/messages/options', gov.msgOptions);
router.get('/messages/inbox', gov.inbox);
router.get('/messages/sent', gov.sent);
router.get('/messages/unread', gov.unread);
router.post('/messages', gov.send);
router.get('/messages/:id', gov.read);
router.put('/messages/:id/file', express.raw({ type: '*/*', limit: '10mb' }), gov.attach);
router.get('/messages/:id/file', gov.file);
router.get('/notices/unread', gov.noticesUnread);
router.post('/notices/seen', gov.noticesSeen);
router.get('/notices', gov.notices);
router.post('/notices', gov.createNotice);
router.put('/notices/:id', gov.updateNotice);
router.delete('/notices/:id', gov.deleteNotice);
router.get('/layout/mine', gov.myLayout);
router.get('/certificate/template', gov.certificateTemplate);
router.get('/paths', gov.paths);
router.get('/paths/courses', gov.pathCourses);
router.post('/paths', gov.createPath);
router.put('/paths/:id', gov.updatePath);
router.delete('/paths/:id', gov.deletePath);
router.post('/paths/:id/enrol', requireRole('student'), gov.enrolPath);
router.get('/paths/:id/certificate', requireRole('student'), gov.pathCertificate);
// the Admin's two hidden tools (Certificate Template, UI Builder and the dashboards it edits) also need the access code: see /auth/unlock-tools
const tools = [requireRole('admin'), requireTools];
router.put('/admin/certificate/template', tools, gov.saveCertificateTemplate);
router.delete('/admin/certificate/template', tools, gov.resetCertificateTemplate);
router.get('/admin/layouts/:role', tools, gov.getLayout);
router.put('/admin/layouts/:role', tools, gov.putLayout);
router.delete('/admin/layouts/:role', tools, gov.resetLayout);

// --- UI control: config for every client, builder for the admin
router.get('/ui/config', uic.config);
router.get('/ui/pages/:slug', uic.page);
router.post('/ui/submit', limits.submit, uic.submit);
router.post('/ui/upload', limits.submit, express.raw({ type: '*/*', limit: '5mb' }), uic.upload);
const admin = tools;
router.get('/admin/ui/registry', admin, uic.registry);
router.post('/admin/ui/roles', admin, uic.createRole);
router.put('/admin/ui/roles/:key', admin, uic.renameRole);
router.delete('/admin/ui/roles/:key', admin, uic.deleteRole);
router.get('/admin/ui/pages', admin, uic.pages);
router.post('/admin/ui/pages', admin, uic.createPage);
router.get('/admin/ui/pages/:id', admin, uic.getPage);
router.put('/admin/ui/pages/:id', admin, uic.updatePage);
router.delete('/admin/ui/pages/:id', admin, uic.deletePage);
router.get('/admin/ui/nav/:role', admin, uic.getNav);
router.put('/admin/ui/nav/:role', admin, uic.putNav);
router.get('/admin/ui/blocks/:role', admin, uic.getBlocks);
router.put('/admin/ui/blocks/:role', admin, uic.putBlocks);
router.get('/admin/ui/block-layout/:role', admin, uic.getBlockLayout);
router.put('/admin/ui/block-layout/:role', admin, uic.putBlockLayout);
router.get('/admin/ui/submissions', admin, uic.submissions);
router.get('/admin/ui/files/:file', admin, uic.file);

// --- faculty <-> student assignment (HOD / Principal / Admin) and the progress screens for faculty
const assigner = requireRole('admin', 'principal', 'hod');
router.get('/mentoring/faculty', assigner, mentor.facultyList);
router.get('/mentoring/faculty/:facultyId/students', assigner, mentor.studentsOf);
router.get('/mentoring/search', assigner, mentor.search);
router.post('/mentoring/assign', assigner, mentor.assign);
router.delete('/mentoring/faculty/:facultyId/students/:studentId', assigner, mentor.unassign);
router.get('/mentoring/students', studio, mentor.myStudents);
router.get('/mentoring/students/:studentId', studio, mentor.studentProgress);
router.get('/mentoring/courses/:courseId/scholars', studio, mentor.scholars);
router.get('/mentoring/courses/:courseId/scholars/:studentId', studio, mentor.studentCourse);
router.get('/mentoring/courses/:courseId/feedback', studio, gov.courseFeedback);
router.post('/topics/:topicId/feedback', requireRole('student'), gov.submitFeedback);

// --- people & governance (scope and role rules are enforced in userService)
router.get('/meta/departments', users.departments);
const orgViewer = requireRole('admin', 'principal', 'management', 'hod'); // who sees the structure; who may change it is decided in departmentService
router.get('/departments', orgViewer, users.departmentList);
router.post('/departments', users.createDepartment);
router.put('/departments/:id', users.updateDepartment);
router.delete('/departments/:id', users.deleteDepartment);
router.get('/users', users.list);
router.get('/users/deleted', users.deleted);
router.post('/users', users.create);
router.post('/users/bulk', users.bulk);
router.post('/users/bulk-impact', users.bulkImpact);
router.post('/users/bulk-delete', users.bulkDelete);
router.post('/users/bulk-update', users.bulkUpdate);
router.post('/users/bulk-restore', users.bulkRestore);
router.post('/users/bulk-purge', requireRole('admin'), users.bulkPurge);
router.put('/users/:id', users.update);
router.patch('/users/:id/active', users.setActive);
router.delete('/users/:id', users.remove);
router.post('/users/:id/restore', users.restore);
router.delete('/users/:id/purge', requireRole('admin'), users.purge);
router.post('/users/:id/reset-password', users.resetPassword);
router.get('/admin/settings', requireRole('admin'), users.getSettings);
router.get('/admin/badges', requireRole('admin'), users.getBadges);
router.put('/admin/badges', requireRole('admin'), users.putBadges);
router.delete('/admin/badges', requireRole('admin'), users.resetBadges);
router.get('/admin/holidays', requireRole('admin'), users.holidays);
router.post('/admin/holidays', requireRole('admin'), users.addHoliday);
router.post('/admin/holidays/bulk', requireRole('admin'), users.addHolidaysBulk);
router.delete('/admin/holidays/:day', requireRole('admin'), users.removeHoliday);
router.put('/admin/settings', requireRole('admin'), users.putSettings);

module.exports = router;
