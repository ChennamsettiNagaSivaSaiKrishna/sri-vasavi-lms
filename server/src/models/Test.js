const db = require('../config/db');
const cache = require('../config/cache');
const defaultBank = require('../../db/defaultBank');

const LETTERS = ['A', 'B', 'C', 'D', 'E', 'F'];

const Test = {
  // Tests of the student courses plus their own attempt state in a single indexed join.
  listForStudent: (studentId) => db.query(
    `SELECT t.id, t.title, IF(t.closes_at IS NOT NULL AND t.closes_at <= NOW(3), 'completed', t.status) AS status, UNIX_TIMESTAMP(t.closes_at) * 1000 AS closesAt, t.shuffle_questions AS shuffleQuestions, t.shuffle_options AS shuffleOptions, t.visibility, t.window_label AS windowLabel, t.duration_sec AS durationSec, t.min_submit_sec AS minSubmitSec, t.marks, t.custom_bank AS customBank,
            c.title AS course, a.id AS attemptId, a.submitted_at AS submittedAt, a.score, a.total,
            (SELECT COUNT(*) FROM questions q WHERE q.test_id = t.id) AS questionCount
       FROM tests t
       JOIN students me ON me.id = ?
       JOIN courses c ON c.id = t.course_id
       LEFT JOIN enrollments e ON e.course_id = t.course_id AND e.student_id = me.id
       LEFT JOIN test_attempts a ON a.test_id = t.id AND a.student_id = me.id
      WHERE t.tenant_id = me.tenant_id AND (e.student_id IS NOT NULL OR t.visibility = 'all')
      ORDER BY t.position`, [studentId],
  ),

  // Faculty view: every test of the tenant (authoring/management), without attempt state.
  listForTenant: (tenantId) => db.query(
    `SELECT t.id, t.title, IF(t.closes_at IS NOT NULL AND t.closes_at <= NOW(3), 'completed', t.status) AS status, UNIX_TIMESTAMP(t.closes_at) * 1000 AS closesAt, t.shuffle_questions AS shuffleQuestions, t.shuffle_options AS shuffleOptions, t.visibility, t.window_label AS windowLabel, t.duration_sec AS durationSec, t.min_submit_sec AS minSubmitSec, t.marks, t.custom_bank AS customBank,
            c.title AS course, NULL AS attemptId, NULL AS submittedAt, NULL AS score, NULL AS total,
            (SELECT COUNT(*) FROM questions q WHERE q.test_id = t.id) AS questionCount
       FROM tests t JOIN courses c ON c.id = t.course_id WHERE t.tenant_id = ? ORDER BY t.position`, [tenantId],
  ),

  findForStudent: (studentId, testId) => db.one(
    `SELECT t.id, t.tenant_id AS tenantId, t.title, IF(t.closes_at IS NOT NULL AND t.closes_at <= NOW(3), 'completed', t.status) AS status, UNIX_TIMESTAMP(t.closes_at) * 1000 AS closesAt, t.shuffle_questions AS shuffleQuestions, t.shuffle_options AS shuffleOptions, t.visibility, t.window_label AS windowLabel, t.duration_sec AS durationSec, t.min_submit_sec AS minSubmitSec, t.marks, t.custom_bank AS customBank, c.title AS course
       FROM tests t JOIN students me ON me.id = ? LEFT JOIN enrollments e ON e.course_id = t.course_id AND e.student_id = me.id JOIN courses c ON c.id = t.course_id WHERE t.id = ? AND t.tenant_id = me.tenant_id AND (e.student_id IS NOT NULL OR t.visibility = 'all')`, [studentId, testId],
  ),

  find: (testId) => db.one("SELECT id, tenant_id AS tenantId, title, IF(closes_at IS NOT NULL AND closes_at <= NOW(3), 'completed', status) AS status, UNIX_TIMESTAMP(closes_at) * 1000 AS closesAt, duration_sec AS durationSec, min_submit_sec AS minSubmitSec, marks, shuffle_questions AS shuffleQuestions, shuffle_options AS shuffleOptions, visibility FROM tests WHERE id = ?", [testId]),

  // The same quiz settings (length, closing time, shuffle flags) are needed by every answer saved and every submit, from every student of the quiz.
  // Read once per 10 s instead of once per save: a change to the closing time reaches a running attempt within 10 s.
  findCached: (testId) => cache.wrap(`tmeta:${testId}`, 10, () => Test.find(testId)),

  // Full bank including the answer key: server-side only, cached, invalidated whenever faculty replace it.
  bank: (testId) => cache.wrap(`bank:${testId}`, 600, async () => (await db.query('SELECT body AS q, options, answer_idx AS answer FROM questions WHERE test_id = ? ORDER BY position', [testId]))
    .map((r) => ({ q: r.q, options: typeof r.options === 'string' ? JSON.parse(r.options) : r.options, answer: r.answer }))),

  // rows: [question, optA..optD (blank allowed), answerLetter]
  replaceBank: (testId, rows, custom) => db.tx(async (t) => {
    await t.query('DELETE FROM questions WHERE test_id = ?', [testId]);
    for (const [i, r] of rows.entries()) {
      const letter = String(r[r.length - 1]).trim().toUpperCase();
      const options = r.slice(1, -1).map((o) => String(o).trim()).filter(Boolean);
      await t.query('INSERT INTO questions (test_id, position, body, options, answer_idx) VALUES (?,?,?,?,?)', [testId, i, String(r[0]).trim(), JSON.stringify(options), Math.max(0, LETTERS.indexOf(letter))]);
    }
    await t.query('UPDATE tests SET custom_bank = ?, marks = ? WHERE id = ?', [custom ? 1 : 0, rows.length, testId]);
    // Old papers index into the previous bank, so unsubmitted attempts are discarded.
    await t.query('DELETE FROM test_attempts WHERE test_id = ? AND submitted_at IS NULL', [testId]);
  }).then(() => cache.del(`bank:${testId}`)),

  // ---- authoring ----
  owner: (testId) => db.one('SELECT t.id, t.tenant_id AS tenantId, t.course_id AS courseId, t.created_by AS createdBy, c.department_id AS departmentId, c.owner_id AS ownerId FROM tests t JOIN courses c ON c.id = t.course_id WHERE t.id = ?', [testId]),
  listOwned: (tenantId, who) => db.query(
    `SELECT t.id, t.course_id AS courseId, t.title, t.status, UNIX_TIMESTAMP(t.closes_at) * 1000 AS closesAt, t.shuffle_questions AS shuffleQuestions, t.shuffle_options AS shuffleOptions, t.visibility, t.window_label AS windowLabel, t.duration_sec AS durationSec, t.min_submit_sec AS minSubmitSec, t.marks, t.custom_bank AS customBank,
            c.title AS course, (SELECT COUNT(*) FROM questions q WHERE q.test_id = t.id) AS questionCount,
            (SELECT COUNT(*) FROM test_attempts a WHERE a.test_id = t.id AND a.submitted_at IS NOT NULL) AS submitted
       FROM tests t JOIN courses c ON c.id = t.course_id WHERE t.tenant_id = ? ${who && who.userId ? 'AND (t.created_by = ? OR (t.created_by IS NULL AND c.owner_id = ?))' : ''}${who && who.deptIds ? `AND c.department_id IN (${who.deptIds.length ? who.deptIds.map(() => '?').join(',') : 'NULL'})` : ''} ORDER BY t.position, t.title`,
    who && who.userId ? [tenantId, who.userId, who.userId] : who && who.deptIds ? [tenantId, ...who.deptIds] : [tenantId],
  ),
  create: (tenantId, t) => db.query('INSERT INTO tests (id, tenant_id, course_id, title, status, window_label, duration_sec, min_submit_sec, closes_at, shuffle_questions, shuffle_options, visibility, created_by, marks, position) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,0,100)',
    [t.id, tenantId, t.courseId, t.title, t.status, t.windowLabel, t.durationSec, t.minSubmitSec, t.closesAt, t.shuffleQuestions ? 1 : 0, t.shuffleOptions ? 1 : 0, t.visibility || 'enrolled', t.createdBy || null]),
  update: (id, t) => db.query('UPDATE tests SET title = ?, status = ?, window_label = ?, duration_sec = ?, min_submit_sec = ?, closes_at = ?, shuffle_questions = ?, shuffle_options = ?, visibility = COALESCE(?, visibility) WHERE id = ?', [t.title, t.status, t.windowLabel, t.durationSec, t.minSubmitSec, t.closesAt, t.shuffleQuestions ? 1 : 0, t.shuffleOptions ? 1 : 0, t.visibility || null, id]),
  bankRows: async (testId) => (await db.query('SELECT id, position, body AS q, options, answer_idx AS answer FROM questions WHERE test_id = ? ORDER BY position', [testId]))
    .map((r) => ({ ...r, options: typeof r.options === 'string' ? JSON.parse(r.options) : r.options })),
  addQuestion: async (testId, q, options, answer) => {
    const r = await db.one('SELECT COALESCE(MAX(position) + 1, 0) AS p FROM questions WHERE test_id = ?', [testId]);
    await db.query('INSERT INTO questions (test_id, position, body, options, answer_idx) VALUES (?,?,?,?,?)', [testId, r.p, q, JSON.stringify(options), answer]);
    await Test.afterBankChange(testId, true);
  },
  deleteQuestion: async (testId, qid) => { await db.query('DELETE FROM questions WHERE id = ? AND test_id = ?', [qid, testId]); await Test.afterBankChange(testId, true); },
  // Keeps marks = number of questions, drops in-progress papers (they index into the old bank) and clears the cached key.
  afterBankChange: async (testId, custom) => {
    await db.query('UPDATE tests SET marks = (SELECT COUNT(*) FROM questions WHERE test_id = ?), custom_bank = ? WHERE id = ?', [testId, custom ? 1 : 0, testId]);
    await db.query('DELETE FROM test_attempts WHERE test_id = ? AND submitted_at IS NULL', [testId]);
    await cache.del(`bank:${testId}`);
  },

  restoreDefault: (testId) => Test.replaceBank(testId, defaultBank.map(([q, ...opts]) => [q, ...opts, 'A']), false),
};

module.exports = Test;
