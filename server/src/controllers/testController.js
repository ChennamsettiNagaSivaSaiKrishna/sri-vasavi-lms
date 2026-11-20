const Test = require('../models/Test');
const examService = require('../services/examService');
const proctorPolicy = require('../services/proctorPolicy');
const env = require('../config/env');
const { wrap, bad, forbidden, notFound } = require('../utils/errors');

// a student with no attempts left who never took the quiz (staff took their attempts away): shown as finished, with its own message
const noAttempts = (t) => !t.submittedAt && Number(t.attemptsUsed) >= Number(t.attemptsAllowed) && Number(t.attemptsOpen) === 0 && t.attemptsAllowed !== undefined && t.attemptsAllowed !== null;
exports.list = wrap(async (req, res) => {
  const rows = req.user.role === 'faculty' ? await Test.listForTenant(req.user.tenantId) : await Test.listForStudent(req.user.id);
  res.json({
    tests: rows.map((t) => ({
      id: t.id, title: t.title, course: t.course, window: t.windowLabel, closesAt: t.closesAt ? Number(t.closesAt) : null, durationSec: t.durationSec, minSubmitSec: t.minSubmitSec,
      marks: t.questionsPerStudent && t.questionsPerStudent < t.marks ? Number(t.questionsPerStudent) : t.marks, // a student's quiz is worth the questions THEY get
      questionsPerStudent: t.questionsPerStudent == null ? null : Number(t.questionsPerStudent),
      // a finished quiz shows as completed unless the student may still take it again (attempts left, quiz live), or has one running
      status: (t.submittedAt && !(Number(t.attemptsOpen) > 0) && !(t.status === 'live' && Number(t.attemptsUsed) < Number(t.attemptsAllowed))) || noAttempts(t) ? 'completed' : t.status,
      noAttempts: noAttempts(t),
      score: t.submittedAt ? t.score : null, of: t.submittedAt ? t.total : null,
      attemptStarted: Number(t.attemptsOpen) > 0,
      attemptsUsed: Number(t.attemptsUsed) || 0, attemptsAllowed: t.attemptsAllowed == null ? 1 : Number(t.attemptsAllowed), retake: !!t.submittedAt && !(Number(t.attemptsOpen) > 0) && t.status === 'live' && Number(t.attemptsUsed) < Number(t.attemptsAllowed),
      questionCount: Number(t.questionCount), customBank: !!t.customBank,
      allowReport: !!t.submittedAt && !!t.allowReport, // the download button is shown only after submitting, and only when the faculty switched the report on
    })),
  });
});

exports.current = wrap(async (req, res) => {
  const test = await Test.findForStudent(req.user.id, req.params.testId);
  if (!test) throw notFound('Test not found');
  const [attempt, bank] = await Promise.all([examService.current(req.user, req.params.testId), Test.bank(req.params.testId)]);
  const pol = await proctorPolicy.policy(req.user.tenantId), rules = proctorPolicy.rulesFor(pol, test); // Global Parameters with this quiz's own changes
  const { proctorCustom, ...shown } = test; // eslint-disable-line no-unused-vars
  res.json({ attempt, test: { ...shown, proctor: { on: proctorPolicy.isProctored(pol, test), mode: proctorPolicy.modeOf(pol, test), save: proctorPolicy.isFull(pol, test), cameraRequired: pol.cameraRequired, maxCaptures: rules.maxCaptures, pingSec: pol.pingSec, fullscreen: rules.fullscreen, blockCopy: rules.blockCopy, face: rules.face }, questionCount: test.questionsPerStudent && test.questionsPerStudent < bank.length ? Number(test.questionsPerStudent) : bank.length, attemptsUsed: Number(test.attemptsUsed), attemptsOpen: Number(test.attemptsOpen), attemptsAllowed: Number(test.attemptsAllowed), maxAttempts: Number(test.maxAttempts) } });
});

exports.start = wrap(async (req, res) => res.status(201).json({ attempt: await examService.start(req.user, req.params.testId, !!(req.body && req.body.camOk)) }));

exports.save = wrap(async (req, res) => {
  const { state, cur } = req.body || {};
  res.json(await examService.save(req.user, Number(req.params.attemptId), state, cur));
});

exports.ping = wrap(async (req, res) => res.json(await examService.ping(req.user, Number(req.params.attemptId))));

exports.event = wrap(async (req, res) => res.json(await examService.event(req.user, Number(req.params.attemptId), String((req.body && req.body.kind) || ''), String((req.body && req.body.detail) || ''))));
exports.violation = wrap(async (req, res) => res.json(await examService.violation(req.user, Number(req.params.attemptId), String((req.body && req.body.why) || ''))));

exports.submit = wrap(async (req, res) => res.json(await examService.submit(req.user, Number(req.params.attemptId), req.body && req.body.state)));

// Demo helper: lets a student retake the prototype exam. Disabled in production.
exports.reset = wrap(async (req, res) => {
  if (env.isProd) throw forbidden('Attempt reset is disabled', 'disabled');
  await examService.reset(req.user, req.params.testId);
  res.status(204).end();
});

// Faculty: replace the question bank (rows parsed from Excel / CSV in the browser: questions of the quiz's types, or the older multiple-choice rows).
exports.uploadBank = wrap(async (req, res) => res.json(await require('../services/quizService').replaceBank(req.user, req.params.testId, req.body && req.body.rows)));

exports.restoreBank = wrap(async (req, res) => {
  const test = await require('../services/quizService').assertOwn(req.user, req.params.testId);
  if (test.id !== 't1') throw bad('No default bank for this test', 'validation');
  await Test.restoreDefault(test.id);
  res.json({ ok: true });
});

// Detailed reports: the student's own (when the faculty allows it) and the faculty's results sheet for a quiz.
const reportSvc = require('../services/quizReportService');
exports.report = wrap(async (req, res) => res.json(await reportSvc.studentReport(req.user, req.params.testId)));
exports.results = wrap(async (req, res) => res.json(await reportSvc.results(req.user, req.params.testId)));
