const db = require('../config/db');
const cache = require('../config/cache');
const defaultBank = require('../../db/defaultBank');

const json = (v) => (v == null ? null : typeof v === 'string' ? JSON.parse(v) : v);
// a question row as the server uses it: kind 'mcq' | 'tf' (options and the index of the right one) or 'typed' (accepted answers; answer is null)
const Q_COLS = 'body AS q, options, answer_idx AS answer, explanation, kind, accepted, match_case AS matchCase';
const shapeQ = (r) => {
  const kind = r.kind || 'mcq';
  return { q: r.q, kind, options: json(r.options) || [], answer: kind === 'typed' ? null : Number(r.answer), accepted: kind === 'typed' ? json(r.accepted) || [] : [], matchCase: !!Number(r.matchCase), explanation: r.explanation || '' };
};
// a checked question (quizService.cleanQuestion) -> the values of its columns, in INSERT order after test_id and position
const qValues = (c) => [c.q, JSON.stringify(c.kind === 'typed' ? [] : c.options), c.kind === 'typed' ? 0 : c.answer, c.explanation || null, c.kind, c.kind === 'typed' ? JSON.stringify(c.accepted) : null, c.matchCase ? 1 : 0];
const Q_INSERT = 'INSERT INTO questions (test_id, position, body, options, answer_idx, explanation, kind, accepted, match_case) VALUES (?,?,?,?,?,?,?,?,?)';

// Who may see and take a quiz (the student is `me`, the quiz is `t`, the student's enrolment in the quiz's course is `e`):
// enrolled students; every student of the college (or of one department / year) when it is open to all; or the students it was made for.
const CAN_SEE = `((t.visibility = 'enrolled' AND e.student_id IS NOT NULL)
  OR (t.visibility = 'all' AND (t.target_department_id IS NULL OR EXISTS (SELECT 1 FROM user_departments ud WHERE ud.user_id = me.id AND ud.department_id = t.target_department_id)) AND (t.target_year IS NULL OR me.year = t.target_year))
  OR (t.visibility = 'selected' AND EXISTS (SELECT 1 FROM test_audience ta WHERE ta.test_id = t.id AND ta.student_id = me.id)))`;
// how many times this student has started the quiz, whether one is still open, and how many they may take in all (the quiz's limit + extra attempts staff gave them)
const ATTEMPT_COUNTS = `(SELECT COUNT(*) FROM test_attempts x WHERE x.test_id = t.id AND x.student_id = me.id) AS attemptsUsed,
            (SELECT COUNT(*) FROM test_attempts x WHERE x.test_id = t.id AND x.student_id = me.id AND x.submitted_at IS NULL) AS attemptsOpen,
            t.questions_per_student AS questionsPerStudent,
            GREATEST(CAST(t.max_attempts AS SIGNED) + COALESCE((SELECT g.extra FROM test_attempt_grants g WHERE g.test_id = t.id AND g.student_id = me.id), 0),
                     (SELECT COUNT(*) FROM test_attempts x WHERE x.test_id = t.id AND x.student_id = me.id)) AS attemptsAllowed`;

const Test = {
  // Tests of the student courses plus their own attempt state in a single indexed join.
  listForStudent: (studentId) => db.query(
    `SELECT t.id, t.title, IF(t.closes_at IS NOT NULL AND t.closes_at <= NOW(3), 'completed', t.status) AS status, UNIX_TIMESTAMP(t.closes_at) * 1000 AS closesAt, t.shuffle_questions AS shuffleQuestions, t.shuffle_options AS shuffleOptions, t.visibility, t.allow_report AS allowReport, t.target_department_id AS targetDepartmentId, t.target_year AS targetYear, t.window_label AS windowLabel, t.duration_sec AS durationSec, t.min_submit_sec AS minSubmitSec, t.marks, t.custom_bank AS customBank,
            c.title AS course, a.id AS attemptId, a.submitted_at AS submittedAt, a.score, a.total, ${ATTEMPT_COUNTS},
            (SELECT COUNT(*) FROM questions q WHERE q.test_id = t.id) AS questionCount
       FROM tests t
       JOIN students me ON me.id = ?
       JOIN courses c ON c.id = t.course_id AND c.deleted_at IS NULL
       LEFT JOIN enrollments e ON e.course_id = t.course_id AND e.student_id = me.id
       LEFT JOIN test_attempts a ON a.test_id = t.id AND a.student_id = me.id AND a.counted = 1
      WHERE t.tenant_id = me.tenant_id AND t.status <> 'draft' AND t.deleted_at IS NULL AND ${CAN_SEE}
      ORDER BY t.position`, [studentId],
  ),

  // Faculty view: every test of the tenant (authoring/management), without attempt state.
  listForTenant: (tenantId) => db.query(
    `SELECT t.id, t.title, IF(t.closes_at IS NOT NULL AND t.closes_at <= NOW(3), 'completed', t.status) AS status, UNIX_TIMESTAMP(t.closes_at) * 1000 AS closesAt, t.shuffle_questions AS shuffleQuestions, t.shuffle_options AS shuffleOptions, t.visibility, t.allow_report AS allowReport, t.target_department_id AS targetDepartmentId, t.target_year AS targetYear, t.window_label AS windowLabel, t.duration_sec AS durationSec, t.min_submit_sec AS minSubmitSec, t.marks, t.custom_bank AS customBank,
            c.title AS course, NULL AS attemptId, NULL AS submittedAt, NULL AS score, NULL AS total,
            (SELECT COUNT(*) FROM questions q WHERE q.test_id = t.id) AS questionCount
       FROM tests t JOIN courses c ON c.id = t.course_id WHERE t.tenant_id = ? AND c.deleted_at IS NULL AND t.deleted_at IS NULL ORDER BY t.position`, [tenantId],
  ),

  findForStudent: (studentId, testId) => db.one(
    `SELECT t.id, t.tenant_id AS tenantId, t.title, IF(t.closes_at IS NOT NULL AND t.closes_at <= NOW(3), 'completed', t.status) AS status, UNIX_TIMESTAMP(t.closes_at) * 1000 AS closesAt, t.shuffle_questions AS shuffleQuestions, t.shuffle_options AS shuffleOptions, t.visibility, t.allow_report AS allowReport, t.target_department_id AS targetDepartmentId, t.target_year AS targetYear, t.window_label AS windowLabel, t.duration_sec AS durationSec, t.min_submit_sec AS minSubmitSec, t.marks, t.custom_bank AS customBank, t.proctored, t.proctor_custom AS proctorCustom, c.title AS course, t.max_attempts AS maxAttempts, ${ATTEMPT_COUNTS}
       FROM tests t JOIN students me ON me.id = ? LEFT JOIN enrollments e ON e.course_id = t.course_id AND e.student_id = me.id JOIN courses c ON c.id = t.course_id WHERE t.id = ? AND c.deleted_at IS NULL AND t.deleted_at IS NULL AND t.status <> 'draft' AND t.tenant_id = me.tenant_id AND ${CAN_SEE}`, [studentId, testId],
  ),

  find: (testId) => db.one("SELECT id, tenant_id AS tenantId, title, IF(closes_at IS NOT NULL AND closes_at <= NOW(3), 'completed', status) AS status, UNIX_TIMESTAMP(closes_at) * 1000 AS closesAt, duration_sec AS durationSec, min_submit_sec AS minSubmitSec, marks, shuffle_questions AS shuffleQuestions, shuffle_options AS shuffleOptions, visibility, allow_report AS allowReport, target_department_id AS targetDepartmentId, target_year AS targetYear, proctored, proctor_custom AS proctorCustom FROM tests WHERE id = ?", [testId]),

  // The same quiz settings (length, closing time, shuffle flags) are needed by every answer saved and every submit, from every student of the quiz.
  // Read once per 10 s instead of once per save: a change to the closing time reaches a running attempt within 10 s.
  findCached: (testId) => cache.wrap(`tmeta:${testId}`, 10, () => Test.find(testId)),

  // Full bank including the answer key: server-side only, cached, invalidated whenever faculty replace it.
  bank: (testId) => cache.wrap(`bank:${testId}`, 600, async () => (await db.query(`SELECT ${Q_COLS} FROM questions WHERE test_id = ? ORDER BY position`, [testId])).map(shapeQ)),

  // rows: checked questions (quizService.cleanQuestion), in order
  replaceBank: (testId, rows, custom) => db.tx(async (t) => {
    await t.query('DELETE FROM questions WHERE test_id = ?', [testId]);
    for (const [i, c] of rows.entries()) await t.query(Q_INSERT, [testId, i, ...qValues(c)]);
    await t.query('UPDATE tests SET custom_bank = ?, marks = ? WHERE id = ?', [custom ? 1 : 0, rows.length, testId]);
    // Old papers index into the previous bank, so unsubmitted attempts are discarded.
    await t.query('DELETE FROM test_attempts WHERE test_id = ? AND submitted_at IS NULL', [testId]);
  }).then(() => cache.del(`bank:${testId}`)),

  // ---- authoring ----
  owner: (testId) => db.one('SELECT t.id, t.tenant_id AS tenantId, t.course_id AS courseId, t.created_by AS createdBy, c.department_id AS departmentId, c.owner_id AS ownerId, t.deleted_at AS deletedAt FROM tests t JOIN courses c ON c.id = t.course_id WHERE t.id = ? AND c.deleted_at IS NULL', [testId]),
  // the quizzes this person manages; deleted = true: the ones in Deleted, newest first, with when, by whom and how many attempts they keep
  listOwned: (tenantId, who, deleted = false) => db.query(
    `SELECT t.id, t.course_id AS courseId, t.title, t.status, UNIX_TIMESTAMP(t.closes_at) * 1000 AS closesAt, t.shuffle_questions AS shuffleQuestions, t.shuffle_options AS shuffleOptions, t.visibility, t.max_attempts AS maxAttempts, t.questions_per_student AS questionsPerStudent, t.proctored, t.proctor_custom AS proctorCustom, t.question_types AS questionTypes, UNIX_TIMESTAMP(t.created_at) * 1000 AS createdAt, t.allow_report AS allowReport, t.target_department_id AS targetDepartmentId, t.target_year AS targetYear, t.window_label AS windowLabel, t.duration_sec AS durationSec, t.min_submit_sec AS minSubmitSec, t.marks, t.custom_bank AS customBank,
            c.title AS course, (SELECT COUNT(*) FROM questions q WHERE q.test_id = t.id) AS questionCount, (SELECT COUNT(*) FROM test_audience ta WHERE ta.test_id = t.id) AS selectedCount,
            (SELECT COUNT(*) FROM test_attempts a WHERE a.test_id = t.id AND a.counted = 1 AND a.submitted_at IS NOT NULL) AS submitted,
            (SELECT COUNT(*) FROM test_attempts a WHERE a.test_id = t.id) AS attempts, UNIX_TIMESTAMP(t.deleted_at) * 1000 AS deletedAt, (SELECT d.name FROM students d WHERE d.id = t.deleted_by) AS deletedBy, t.deleted_by AS deletedById
       FROM tests t JOIN courses c ON c.id = t.course_id WHERE t.tenant_id = ? AND c.deleted_at IS NULL AND t.deleted_at IS ${deleted ? 'NOT NULL' : 'NULL'} ${who && who.userId ? 'AND (t.created_by = ? OR (t.created_by IS NULL AND c.owner_id = ?))' : ''}${who && who.deptIds ? `AND c.department_id IN (${who.deptIds.length ? who.deptIds.map(() => '?').join(',') : 'NULL'})` : ''} ORDER BY ${deleted ? 't.deleted_at DESC' : 't.position, t.title'}`,
    who && who.userId ? [tenantId, who.userId, who.userId] : who && who.deptIds ? [tenantId, ...who.deptIds] : [tenantId],
  ),
  create: (tenantId, t) => db.query('INSERT INTO tests (id, tenant_id, course_id, title, status, window_label, duration_sec, min_submit_sec, closes_at, shuffle_questions, shuffle_options, visibility, target_department_id, target_year, allow_report, created_by, max_attempts, questions_per_student, proctored, marks, position) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,0,100)',
    [t.id, tenantId, t.courseId, t.title, t.status, t.windowLabel, t.durationSec, t.minSubmitSec, t.closesAt, t.shuffleQuestions ? 1 : 0, t.shuffleOptions ? 1 : 0, t.visibility || 'enrolled', t.visibility === 'all' ? t.targetDepartmentId || null : null, t.visibility === 'all' ? t.targetYear || null : null, t.allowReport ? 1 : 0, t.createdBy || null, t.maxAttempts || 1, t.questionsPerStudent || null, t.proctored === undefined || t.proctored === null ? 1 : Number(t.proctored)]),
  update: (id, t) => db.query('UPDATE tests SET title = ?, status = ?, window_label = ?, duration_sec = ?, min_submit_sec = ?, closes_at = ?, shuffle_questions = ?, shuffle_options = ?, visibility = COALESCE(?, visibility), target_department_id = IF(? = 1, ?, target_department_id), target_year = IF(? = 1, ?, target_year), allow_report = COALESCE(?, allow_report), proctored = COALESCE(?, proctored), max_attempts = COALESCE(?, max_attempts), questions_per_student = IF(? = 1, ?, questions_per_student) WHERE id = ?', [t.title, t.status, t.windowLabel, t.durationSec, t.minSubmitSec, t.closesAt, t.shuffleQuestions ? 1 : 0, t.shuffleOptions ? 1 : 0, t.visibility || null, t.visibility ? 1 : 0, t.targetDepartmentId || null, t.visibility ? 1 : 0, t.targetYear || null, t.allowReport === undefined ? null : (t.allowReport ? 1 : 0), t.proctored === undefined ? null : Number(t.proctored), t.maxAttempts || null, t.questionsPerStudent === undefined ? 0 : 1, t.questionsPerStudent || null, id]),
  bankRows: async (testId) => (await db.query(`SELECT id, position, ${Q_COLS} FROM questions WHERE test_id = ? ORDER BY position`, [testId])).map((r) => ({ id: Number(r.id), position: r.position, ...shapeQ(r) })),
  addQuestion: async (testId, c) => {
    const r = await db.one('SELECT COALESCE(MAX(position) + 1, 0) AS p FROM questions WHERE test_id = ?', [testId]);
    await db.query(Q_INSERT, [testId, r.p, ...qValues(c)]);
    await Test.afterBankChange(testId, true);
  },
  deleteQuestion: async (testId, qid) => { await db.query('DELETE FROM questions WHERE id = ? AND test_id = ?', [qid, testId]); await Test.afterBankChange(testId, true); },
  // a changed question keeps its place. A change of the wording only (same options count, same answer) leaves running papers alone, since they still
  // point at the right question; any other change restarts them, like every other change to the bank.
  editQuestion: async (testId, qid, c, restart) => {
    await db.query('UPDATE questions SET body = ?, options = ?, answer_idx = ?, explanation = ?, kind = ?, accepted = ?, match_case = ? WHERE id = ? AND test_id = ?', [...qValues(c), qid, testId]);
    if (restart) await Test.afterBankChange(testId, true); else await cache.del(`bank:${testId}`);
  },
  // ids: every question of the test, in the new order
  reorderQuestions: async (testId, ids) => {
    // a place is unique within a test, so every question first moves out of the way, then takes its new place (all or nothing)
    await db.tx(async (t) => {
      // (positions are SMALLINT UNSIGNED and a test has at most 500 questions, so 30000 + i is free and in range)
      for (const [i, id] of ids.entries()) await t.query('UPDATE questions SET position = ? WHERE id = ? AND test_id = ?', [30000 + i, id, testId]);
      for (const [i, id] of ids.entries()) await t.query('UPDATE questions SET position = ? WHERE id = ? AND test_id = ?', [i, id, testId]);
    });
    await Test.afterBankChange(testId, true);
  },
  // the quiz's own proctoring rules (JSON of the changed values, or NULL); running attempts pick them up within 10 s (findCached)
  setProctorCustom: async (testId, json) => { await db.query('UPDATE tests SET proctor_custom = ? WHERE id = ?', [json, testId]); await cache.del(`tmeta:${testId}`); },
  proctorCustom: async (testId) => { const r = await db.one('SELECT proctor_custom AS c FROM tests WHERE id = ?', [testId]); return r ? r.c : null; },
  // Delete: students stop seeing the quiz (a running attempt can still be finished); nothing is erased. Restore brings it back as a draft.
  softDelete: (testId, by) => db.query('UPDATE tests SET deleted_at = NOW(), deleted_by = ? WHERE id = ? AND deleted_at IS NULL', [by, testId]),
  restore: (testId) => db.query("UPDATE tests SET deleted_at = NULL, deleted_by = NULL, status = 'draft' WHERE id = ? AND deleted_at IS NOT NULL", [testId]),
  // Delete forever: the quiz, its questions, attempts, proctoring events and photos, extra attempts and chosen students. A course item that
  // pointed at it stays and says the quiz is no longer available. Returns the stored photo files for the caller to remove from disk.
  purge: async (testId) => {
    const res = await db.tx(async (t) => {
      const attemptIds = (await t.query('SELECT id FROM test_attempts WHERE test_id = ?', [testId])).map((a) => a.id);
      let files = [];
      if (attemptIds.length) {
        const ph = attemptIds.map(() => '?').join(',');
        files = (await t.query(`SELECT file_path AS filePath FROM proctor_captures WHERE attempt_id IN (${ph})`, attemptIds)).map((c) => c.filePath).filter(Boolean);
        await t.query(`DELETE FROM proctor_captures WHERE attempt_id IN (${ph})`, attemptIds);
        await t.query(`DELETE FROM proctor_events WHERE attempt_id IN (${ph})`, attemptIds);
        await t.query(`DELETE FROM test_attempts WHERE id IN (${ph})`, attemptIds);
      }
      const items = (await t.query('SELECT id, course_id AS courseId FROM topic_items WHERE test_id = ?', [testId]));
      await t.query('UPDATE topic_items SET test_id = NULL WHERE test_id = ?', [testId]);
      for (const table of ['test_audience', 'test_attempt_grants', 'questions']) await t.query(`DELETE FROM ${table} WHERE test_id = ?`, [testId]);
      await t.query('DELETE FROM tests WHERE id = ?', [testId]);
      return { files, items };
    });
    await cache.del(`bank:${testId}`, `tmeta:${testId}`, ...res.items.flatMap((i) => [`item:${i.id}`, `catalog:${i.courseId}`]));
    return res.files;
  },
  submittedCount: async (testId) => Number((await db.one('SELECT COUNT(*) AS n FROM test_attempts WHERE test_id = ? AND submitted_at IS NOT NULL', [testId])).n),
  // Keeps marks = number of questions, drops in-progress papers (they index into the old bank) and clears the cached key.
  afterBankChange: async (testId, custom) => {
    await db.query('UPDATE tests SET marks = (SELECT COUNT(*) FROM questions WHERE test_id = ?), custom_bank = ? WHERE id = ?', [testId, custom ? 1 : 0, testId]);
    await db.query('DELETE FROM test_attempts WHERE test_id = ? AND submitted_at IS NULL', [testId]);
    await cache.del(`bank:${testId}`);
  },

  restoreDefault: (testId) => Test.replaceBank(testId, defaultBank.map(([q, ...opts]) => ({ kind: 'mcq', q, options: opts, answer: 0, explanation: '' })), false),
  // the question types a quiz uses, and the ones its questions actually have
  setQuestionTypes: (testId, list) => db.query('UPDATE tests SET question_types = ? WHERE id = ?', [list.join(','), testId]),
  kindsUsed: async (testId) => (await db.query('SELECT kind, COUNT(*) AS n FROM questions WHERE test_id = ? GROUP BY kind', [testId])).reduce((m, r) => ({ ...m, [r.kind]: Number(r.n) }), {}),
};

module.exports = Test;
