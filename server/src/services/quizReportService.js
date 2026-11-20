// Detailed quiz reports.
//  - studentReport: one student's own submitted attempt, question by question (their answer, the correct answer, the faculty's explanation).
//    Only when the faculty switched "students can download their report" on for that quiz, and only after the student has submitted.
//  - results: the faculty's sheet for a quiz, one row per student: which question they got right or wrong, how long it took, warnings, how it ended,
//    and the enrolled students who did not attempt it.
// Answers are stored as the ORIGINAL option index (see examService), so the key and every student's answers compare directly whatever order the student saw.
const db = require('../config/db');
const Test = require('../models/Test');
const Attempt = require('../models/Attempt');
const { forbidden, notFound } = require('../utils/errors');
const { right } = require('../utils/answerMatch');

const MAX_ROWS = 5000;

async function studentReport(user, testId) {
  const test = await Test.findForStudent(user.id, testId);
  if (!test) throw notFound('Test not found');
  const attempt = await Attempt.findCounted(testId, user.id); // the best submitted attempt, whatever attempt the student is in now
  if (!attempt || !attempt.submittedAt) throw forbidden('Submit the quiz to see your report', 'not_submitted');
  if (!test.allowReport) throw forbidden('The report is not available for this quiz', 'report_off');
  const [bank, me] = await Promise.all([Test.bank(testId), db.one('SELECT reg_id AS roll, name FROM students WHERE id = ?', [user.id])]);
  const questions = attempt.paper.map((p, i) => {
    const b = bank[p.qi];
    if (!b) return null; // the bank changed after this attempt (the paper no longer matches): left out
    const ans = attempt.state[i] ? attempt.state[i].ans : null;
    if (b.kind === 'typed') { // what they typed next to the accepted answers
      const typed = typeof ans === 'string' && ans.trim() ? ans : null;
      return { n: i + 1, kind: 'typed', q: b.q, options: [], typed, accepted: b.accepted, yourIndex: null, correctIndex: null, correct: right(b, typed), explanation: b.explanation || '' };
    }
    const yourIndex = ans == null ? -1 : p.opts.indexOf(ans);
    return {
      n: i + 1, kind: b.kind || 'mcq', q: b.q, options: p.opts.map((o) => b.options[o]),          // options in the order this student saw them
      yourIndex: yourIndex < 0 ? null : yourIndex, correctIndex: p.opts.indexOf(b.answer), correct: right(b, ans),
      explanation: b.explanation || '',
    };
  }).filter(Boolean);
  const score = questions.filter((q) => q.correct).length;
  return {
    quiz: { title: test.title, course: test.course },
    student: { name: me ? me.name : '', roll: me ? me.roll : '' },
    summary: { score, total: questions.length, percent: questions.length ? Math.round((score / questions.length) * 1000) / 10 : 0, startedAt: attempt.startedAt, submittedAt: attempt.submittedAt,
      seconds: Math.max(0, Math.round((attempt.submittedAt - attempt.startedAt) / 1000)), violations: attempt.violations, reason: attempt.reason },
    questions,
  };
}

async function results(user, testId) {
  await require('./quizService').assertOwn(user, testId);
  const t = await db.one('SELECT t.id, t.tenant_id AS tenantId, t.title, t.course_id AS courseId, t.visibility, t.target_department_id AS deptId, t.target_year AS year, t.max_attempts AS maxAttempts, t.questions_per_student AS perStudent, c.title AS course, c.code FROM tests t JOIN courses c ON c.id = t.course_id WHERE t.id = ?', [testId]);
  const bank = await Test.bank(testId);
  const attempts = await db.query(
    `SELECT s.id AS sid, s.reg_id AS roll, s.name, a.paper, a.state, a.violations, a.reason, a.score, a.total,
            UNIX_TIMESTAMP(a.started_at) * 1000 AS startedAt, UNIX_TIMESTAMP(a.submitted_at) * 1000 AS submittedAt
       FROM test_attempts a JOIN students s ON s.id = a.student_id WHERE a.test_id = ? AND a.counted = 1 AND s.deleted_at IS NULL ORDER BY s.reg_id LIMIT ${MAX_ROWS}`, [testId]); // the attempt that counts: the best submitted one
  // how many attempts each student has used, and the extra ones staff gave them
  const used = new Map((await db.query('SELECT student_id AS sid, COUNT(*) AS n FROM test_attempts WHERE test_id = ? GROUP BY student_id', [testId])).map((r) => [Number(r.sid), Number(r.n)]));
  const extra = new Map((await db.query('SELECT student_id AS sid, extra FROM test_attempt_grants WHERE test_id = ?', [testId])).map((r) => [Number(r.sid), Number(r.extra)]));
  const allowedOf = (sid) => Math.max(Number(t.maxAttempts) + (extra.get(Number(sid)) || 0), used.get(Number(sid)) || 0); // never below what the student has already used
  // who the quiz was open to: the enrolled students, or for an "All students" quiz every active student of the chosen department and year (everyone when none is chosen)
  const enrolled = t.visibility === 'selected'
    ? await db.query(`SELECT s.id AS sid, s.reg_id AS roll, s.name FROM test_audience ta JOIN students s ON s.id = ta.student_id WHERE ta.test_id = ? AND s.deleted_at IS NULL ORDER BY s.reg_id LIMIT ${MAX_ROWS}`, [testId])
    : t.visibility === 'all'
    ? await db.query(
      `SELECT s.id AS sid, s.reg_id AS roll, s.name FROM students s
        WHERE s.tenant_id = ? AND s.active = 1 AND EXISTS (SELECT 1 FROM user_roles ur WHERE ur.user_id = s.id AND ur.role = 'student')
          ${t.deptId ? 'AND EXISTS (SELECT 1 FROM user_departments ud WHERE ud.user_id = s.id AND ud.department_id = ?)' : ''} ${t.year ? 'AND s.year = ?' : ''}
        ORDER BY s.reg_id LIMIT ${MAX_ROWS}`, [t.tenantId, ...(t.deptId ? [t.deptId] : []), ...(t.year ? [t.year] : [])])
    : await db.query(`SELECT s.id AS sid, s.reg_id AS roll, s.name FROM enrollments e JOIN students s ON s.id = e.student_id WHERE e.course_id = ? AND s.deleted_at IS NULL ORDER BY s.reg_id LIMIT ${MAX_ROWS}`, [t.courseId]);
  const perStudent = t.perStudent && t.perStudent < bank.length ? Number(t.perStudent) : bank.length;
  const json = (v) => (typeof v === 'string' ? JSON.parse(v) : v);
  const seen = new Set();
  const rows = attempts.map((a) => {
    seen.add(a.sid);
    const paper = json(a.paper), state = json(a.state);
    const answers = bank.map(() => null);                       // by question position in the bank, as the original option index
    paper.forEach((p, i) => { const a = state[i] ? state[i].ans : null; if (p.qi < answers.length && a != null && !(typeof a === 'string' && !a.trim())) answers[p.qi] = a; }); // a typed answer is its text
    const given = bank.map(() => false);                        // the questions this student was given (a random pick from the bank, or all of them)
    paper.forEach((p) => { if (p.qi < given.length) given[p.qi] = true; });
    const outOf = given.filter(Boolean).length;
    const submitted = a.submittedAt != null;
    const answered = answers.filter((v) => v != null).length;
    return {
      roll: a.roll, name: a.name, status: submitted ? 'submitted' : 'in_progress', attempts: used.get(Number(a.sid)) || 1, allowed: allowedOf(a.sid), answers, given, right: answers.map((x, k) => right(bank[k], x)),
      score: submitted ? Number(a.score) : null, total: outOf, answered, skipped: outOf - answered,
      seconds: submitted ? Math.max(0, Math.round((Number(a.submittedAt) - Number(a.startedAt)) / 1000)) : null,
      violations: Number(a.violations), ended: submitted ? a.reason : null,
    };
  });
  enrolled.filter((e) => !seen.has(e.sid)).forEach((e) => rows.push({ roll: e.roll, name: e.name, status: 'not_attempted', attempts: 0, allowed: allowedOf(e.sid), answers: bank.map(() => null), right: bank.map(() => false), given: null, score: null, total: perStudent, answered: 0, skipped: perStudent, seconds: null, violations: 0, ended: null }));
  rows.sort((a, b) => String(a.roll).localeCompare(String(b.roll), undefined, { numeric: true }));
  const submittedRows = rows.filter((r) => r.status === 'submitted');
  return {
    quiz: { id: t.id, title: t.title, course: t.course, code: t.code, questionCount: bank.length, perStudent: t.perStudent && t.perStudent < bank.length ? Number(t.perStudent) : null },
    questions: bank.map((b, i) => ({
      n: i + 1, kind: b.kind || 'mcq', q: b.q, options: b.options, key: b.answer, accepted: b.accepted || [], explanation: b.explanation || '',
      // of the students who were given this question (with a random pick not everybody was)
      correctPercent: submittedRows.filter((r) => r.given[i]).length ? Math.round((submittedRows.filter((r) => r.given[i] && right(b, r.answers[i])).length / submittedRows.filter((r) => r.given[i]).length) * 1000) / 10 : null,
    })),
    summary: { enrolled: enrolled.length, submitted: submittedRows.length, inProgress: rows.filter((r) => r.status === 'in_progress').length, notAttempted: rows.filter((r) => r.status === 'not_attempted').length,
      average: submittedRows.length ? Math.round((submittedRows.reduce((n, r) => n + r.score, 0) / submittedRows.length) * 100) / 100 : null },
    rows,
  };
}

module.exports = { studentReport, results };
