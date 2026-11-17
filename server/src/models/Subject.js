const db = require('../config/db');
const cache = require('../config/cache');

const ph = (n) => Array(n).fill('?').join(',');
const grouped = async (sql, ids) => new Map((await db.query(sql.replace('%IN%', ph(ids.length)), ids)).map((r) => [r.k, Number(r.n)]));

const Subject = {
  // What deleting these subjects would remove (per subject), so the admin sees the cost first.
  impact: async (ids) => {
    if (!ids.length) return [];
    const [enrolled, topics, items, quizzes, attempts, certificates, paths] = await Promise.all([
      grouped('SELECT course_id AS k, COUNT(*) AS n FROM enrollments WHERE course_id IN (%IN%) GROUP BY course_id', ids),
      grouped('SELECT course_id AS k, COUNT(*) AS n FROM topics WHERE course_id IN (%IN%) GROUP BY course_id', ids),
      grouped('SELECT course_id AS k, COUNT(*) AS n FROM topic_items WHERE course_id IN (%IN%) GROUP BY course_id', ids),
      grouped('SELECT course_id AS k, COUNT(*) AS n FROM tests WHERE course_id IN (%IN%) GROUP BY course_id', ids),
      grouped('SELECT t.course_id AS k, COUNT(*) AS n FROM test_attempts a JOIN tests t ON t.id = a.test_id WHERE t.course_id IN (%IN%) GROUP BY t.course_id', ids),
      grouped('SELECT course_id AS k, COUNT(*) AS n FROM certificates WHERE course_id IN (%IN%) GROUP BY course_id', ids),
      grouped('SELECT course_id AS k, COUNT(*) AS n FROM learning_path_courses WHERE course_id IN (%IN%) GROUP BY course_id', ids),
    ]);
    return ids.map((id) => ({ id, enrolled: enrolled.get(id) || 0, topics: topics.get(id) || 0, items: items.get(id) || 0, quizzes: quizzes.get(id) || 0, attempts: attempts.get(id) || 0, certificates: certificates.get(id) || 0, pathLinks: paths.get(id) || 0 }));
  },

  // Quiz items in OTHER subjects that point at these subjects' quizzes (they go too: the quiz is gone).
  outsideQuizItems: async (ids) => {
    if (!ids.length) return 0;
    const r = await db.one(`SELECT COUNT(*) AS n FROM topic_items i WHERE i.test_id IN (SELECT id FROM tests WHERE course_id IN (${ph(ids.length)})) AND i.course_id NOT IN (${ph(ids.length)})`, [...ids, ...ids]);
    return Number(r.n);
  },

  // Deleting a subject hides it: it is unpublished and flagged, and every list, catalogue, report and quiz screen stops showing it. Nothing is erased, so a
  // restore brings it back as it was (published or hidden). Returns false when it is not there (or already deleted).
  softDelete: async (tenantId, id, byId) => {
    const c = await db.one('SELECT published FROM courses WHERE id = ? AND tenant_id = ? AND deleted_at IS NULL', [id, tenantId]);
    if (!c) return false;
    await db.query('UPDATE courses SET published = 0, deleted_at = NOW(), deleted_by = ?, deleted_info = ? WHERE id = ? AND tenant_id = ?', [byId, JSON.stringify({ wasPublished: !!c.published }), id, tenantId]);
    await cache.del(`catalog:${id}`, `browse:${tenantId}`);
    return true;
  },
  restore: async (tenantId, id) => {
    const c = await db.one('SELECT deleted_info AS info FROM courses WHERE id = ? AND tenant_id = ? AND deleted_at IS NOT NULL', [id, tenantId]);
    if (!c) return false;
    let info = {}; try { info = JSON.parse(c.info || '{}'); } catch { /* restore as hidden */ }
    await db.query('UPDATE courses SET published = ?, deleted_at = NULL, deleted_by = NULL, deleted_info = NULL WHERE id = ? AND tenant_id = ?', [info.wasPublished ? 1 : 0, id, tenantId]);
    await cache.del(`catalog:${id}`, `browse:${tenantId}`);
    return true;
  },
  // the Deleted subjects list: newest deletion first, with what a restore brings back
  listDeleted: async (tenantId) => {
    const rows = await db.query(
      `SELECT c.id, c.code, c.title, d.code AS departmentCode, f.name AS facultyName, UNIX_TIMESTAMP(c.deleted_at) * 1000 AS deletedAt, b.name AS deletedBy
         FROM courses c LEFT JOIN departments d ON d.id = c.department_id LEFT JOIN students f ON f.id = c.owner_id LEFT JOIN students b ON b.id = c.deleted_by
        WHERE c.tenant_id = ? AND c.deleted_at IS NOT NULL ORDER BY c.deleted_at DESC, c.code`, [tenantId]);
    const per = await Subject.impact(rows.map((r) => r.id));
    return rows.map((r, i) => ({ ...r, deletedAt: Number(r.deletedAt), ...per[i], id: r.id }));
  },

  // Deletes one subject for good, and everything that belongs to it: units, topics, content, student progress, enrolments, certificates, its quizzes with their
  // questions and attempts (and proctoring photos), links from learning paths. Returns the stored files for the caller to remove from disk.
  remove: async (tenantId, courseId) => {
    const res = await db.tx(async (t) => {
      const items = await t.query('SELECT id, file_path AS filePath FROM topic_items WHERE course_id = ?', [courseId]);
      const topicIds = (await t.query('SELECT id FROM topics WHERE course_id = ?', [courseId])).map((r) => r.id);
      const tests = (await t.query('SELECT id FROM tests WHERE course_id = ? AND tenant_id = ?', [courseId, tenantId])).map((r) => r.id);
      const files = items.map((i) => i.filePath).filter(Boolean);
      const itemIds = items.map((i) => i.id);
      if (tests.length) {
        const attemptIds = (await t.query(`SELECT id FROM test_attempts WHERE test_id IN (${ph(tests.length)})`, tests)).map((a) => a.id);
        if (attemptIds.length) {
          files.push(...(await t.query(`SELECT file_path AS filePath FROM proctor_captures WHERE attempt_id IN (${ph(attemptIds.length)})`, attemptIds)).map((c) => c.filePath).filter(Boolean));
          await t.query(`DELETE FROM proctor_captures WHERE attempt_id IN (${ph(attemptIds.length)})`, attemptIds);
          await t.query(`DELETE FROM proctor_events WHERE attempt_id IN (${ph(attemptIds.length)})`, attemptIds);
          await t.query(`DELETE FROM test_attempts WHERE id IN (${ph(attemptIds.length)})`, attemptIds);
        }
        // quiz items of other subjects that point at these quizzes
        const outside = (await t.query(`SELECT id FROM topic_items WHERE test_id IN (${ph(tests.length)}) AND course_id <> ?`, [...tests, courseId])).map((r) => r.id);
        if (outside.length) {
          await t.query(`DELETE FROM item_progress WHERE item_id IN (${ph(outside.length)})`, outside);
          await t.query(`DELETE FROM topic_notes WHERE topic_id IN (${ph(outside.length)})`, outside);
          await t.query(`DELETE FROM topic_items WHERE id IN (${ph(outside.length)})`, outside);
        }
        await t.query(`DELETE FROM test_audience WHERE test_id IN (${ph(tests.length)})`, tests);
        await t.query(`DELETE FROM test_attempt_grants WHERE test_id IN (${ph(tests.length)})`, tests);
        await t.query(`DELETE FROM questions WHERE test_id IN (${ph(tests.length)})`, tests);
        await t.query(`DELETE FROM tests WHERE id IN (${ph(tests.length)})`, tests);
      }
      const noteIds = [...itemIds, ...topicIds];
      if (noteIds.length) await t.query(`DELETE FROM topic_notes WHERE topic_id IN (${ph(noteIds.length)})`, noteIds);
      for (const table of ['item_progress', 'topic_progress', 'topic_feedback', 'unit_unlocks', 'certificates', 'learning_path_courses', 'enrollments']) await t.query(`DELETE FROM ${table} WHERE course_id = ?`, [courseId]);
      await t.query('DELETE FROM courses WHERE id = ? AND tenant_id = ?', [courseId, tenantId]); // units, topics and their items go with it (cascade)
      return { files, itemIds, tests };
    });
    await cache.del(`catalog:${courseId}`, `browse:${tenantId}`, ...res.itemIds.map((i) => `item:${i}`), ...res.tests.flatMap((tid) => [`bank:${tid}`, `tmeta:${tid}`]));
    return res.files;
  },
};

module.exports = Subject;
