const db = require('../config/db');

const ph = (n) => Array(n).fill('?').join(',');

const Author = {
  // Faculty see their own courses; admin sees the whole tenant.
  courses: async (tenantId, ownerId) => {
    const rows = await db.query(
      `SELECT c.id, c.code, c.title, c.department, c.hue1, c.hue2, c.glyph, c.owner_id AS ownerId, c.published,
              (SELECT COUNT(*) FROM units u WHERE u.course_id = c.id) AS units,
              (SELECT COUNT(*) FROM topics t WHERE t.course_id = c.id) AS topics,
              (SELECT COUNT(*) FROM topic_items ti WHERE ti.course_id = c.id) AS items,
              (SELECT COUNT(*) FROM enrollments e WHERE e.course_id = c.id) AS students
         FROM courses c WHERE c.tenant_id = ? AND c.deleted_at IS NULL ${ownerId ? 'AND c.owner_id = ?' : ''} ORDER BY c.position, c.title`, ownerId ? [tenantId, ownerId] : [tenantId],
    );
    return rows.map((r) => ({ ...r, published: !!r.published }));
  },

  course: (courseId) => db.one('SELECT id, tenant_id AS tenantId, owner_id AS ownerId, code, title, department, instructor, hue1, hue2, glyph, published FROM courses WHERE id = ? AND deleted_at IS NULL', [courseId]),
  unit: (unitId) => db.one('SELECT u.id, u.course_id AS courseId, u.position, u.title FROM units u WHERE u.id = ?', [unitId]),
  topic: (topicId) => db.one('SELECT t.id, t.course_id AS courseId, t.unit_id AS unitId, t.position, t.title FROM topics t WHERE t.id = ?', [topicId]),
  item: (id) => db.one('SELECT i.id, i.topic_id AS topicId, i.course_id AS courseId, i.position, i.kind, i.title, i.file_path AS filePath, i.file_name AS fileName, i.test_id AS testId FROM topic_items i WHERE i.id = ?', [id]),
  itemsOf: (topicId) => db.query('SELECT id, position FROM topic_items WHERE topic_id = ? ORDER BY position', [topicId]),
  itemFiles: async (topicId) => (await db.query('SELECT file_path AS f FROM topic_items WHERE topic_id = ? AND file_path IS NOT NULL', [topicId])).map((r) => r.f),
  itemIds: async (courseId) => (await db.query('SELECT id FROM topic_items WHERE course_id = ?', [courseId])).map((r) => r.id),

  topicIds: async (courseId) => (await db.query('SELECT id FROM topics WHERE course_id = ?', [courseId])).map((r) => r.id),

  structure: async (courseId) => {
    const units = await db.query('SELECT id, position, title FROM units WHERE course_id = ? ORDER BY position', [courseId]);
    const topics = await db.query('SELECT t.id, t.unit_id AS unitId, t.position, t.title FROM topics t WHERE t.course_id = ? ORDER BY t.position', [courseId]);
    const items = await db.query(
      `SELECT i.id, i.topic_id AS topicId, i.position, i.kind, i.title, i.src, i.duration_sec AS duration, i.pages, i.body, i.file_name AS fileName, (i.file_path IS NOT NULL) AS hasFile, i.test_id AS testId, q.title AS quizTitle
         FROM topic_items i LEFT JOIN tests q ON q.id = i.test_id WHERE i.course_id = ? ORDER BY i.position`, [courseId]);
    return { units: units.map((u) => ({ ...u, topics: topics.filter((t) => t.unitId === u.id).map((t) => ({ ...t, items: items.filter((i) => i.topicId === t.id).map((i) => ({ ...i, hasFile: !!i.hasFile })) })) })) };
  },

  createCourse: async (tenantId, ownerId, c) => {
    await db.query('INSERT INTO courses (id, tenant_id, code, title, instructor, department, hue1, hue2, glyph, position, owner_id) VALUES (?,?,?,?,?,?,?,?,?,100,?)',
      [c.id, tenantId, c.code, c.title, c.instructor, c.department, c.hue1, c.hue2, c.glyph, ownerId]);
  },
  updateCourse: (id, c) => db.query('UPDATE courses SET code = ?, title = ?, department = ?, hue1 = ?, hue2 = ?, glyph = ? WHERE id = ?', [c.code, c.title, c.department, c.hue1, c.hue2, c.glyph, id]),

  addUnit: async (courseId, title) => {
    const r = await db.one('SELECT COALESCE(MAX(position) + 1, 0) AS p FROM units WHERE course_id = ?', [courseId]);
    const ins = await db.query('INSERT INTO units (course_id, position, title) VALUES (?,?,?)', [courseId, r.p, title]);
    return ins.insertId;
  },
  renameUnit: (id, title) => db.query('UPDATE units SET title = ? WHERE id = ?', [title, id]),
  deleteUnit: (unit) => db.tx(async (t) => {
    const ids = (await t.query('SELECT id FROM topics WHERE unit_id = ?', [unit.id])).map((x) => x.id);
    if (ids.length) {
      const itemIds = (await t.query(`SELECT id FROM topic_items WHERE topic_id IN (${ph(ids.length)})`, ids)).map((x) => x.id);
      await t.query(`DELETE FROM topic_progress WHERE topic_id IN (${ph(ids.length)})`, ids);
      await t.query(`DELETE FROM item_progress WHERE topic_id IN (${ph(ids.length)})`, ids);
      await t.query(`DELETE FROM topic_feedback WHERE topic_id IN (${ph(ids.length)})`, ids);
      if (itemIds.length) await t.query(`DELETE FROM topic_notes WHERE topic_id IN (${ph(itemIds.length)})`, itemIds);
    }
    await t.query('DELETE FROM units WHERE id = ?', [unit.id]); // topics cascade
    // close the gap so positions stay 0..n-1
    const rest = await t.query('SELECT id FROM units WHERE course_id = ? ORDER BY position', [unit.courseId]);
    for (const [i, u] of rest.entries()) await t.query('UPDATE units SET position = ? WHERE id = ?', [i + 1000, u.id]);
    for (const [i, u] of rest.entries()) await t.query('UPDATE units SET position = ? WHERE id = ?', [i, u.id]);
    return ids;
  }),
  moveUnit: (unit, dir) => db.tx(async (t) => {
    const nb = await t.one(`SELECT id, position FROM units WHERE course_id = ? AND position ${dir < 0 ? '<' : '>'} ? ORDER BY position ${dir < 0 ? 'DESC' : 'ASC'} LIMIT 1`, [unit.courseId, unit.position]);
    if (!nb) return false;
    await t.query('UPDATE units SET position = 60000 WHERE id = ?', [unit.id]);
    await t.query('UPDATE units SET position = ? WHERE id = ?', [unit.position, nb.id]);
    await t.query('UPDATE units SET position = ? WHERE id = ?', [nb.position, unit.id]);
    return true;
  }),

  addTopic: async (unit, id, title) => {
    const r = await db.one('SELECT COALESCE(MAX(position) + 1, 0) AS p FROM topics WHERE unit_id = ?', [unit.id]);
    await db.query("INSERT INTO topics (id, unit_id, course_id, position, type, title) VALUES (?,?,?,?,'topic',?)", [id, unit.id, unit.courseId, r.p, title]);
  },
  renameTopic: (id, title) => db.query('UPDATE topics SET title = ? WHERE id = ?', [title, id]),

  // ---- items (the content inside a topic)
  addItem: async (topic, id, d) => {
    const r = await db.one('SELECT COALESCE(MAX(position) + 1, 0) AS p FROM topic_items WHERE topic_id = ?', [topic.id]);
    await db.query('INSERT INTO topic_items (id, topic_id, course_id, position, kind, title, src, duration_sec, pages, body, test_id, created_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,NOW())',
      [id, topic.id, topic.courseId, r.p, d.kind, d.title, d.src, d.duration, d.pages, d.body, d.testId]);
  },
  updateItem: (id, d) => db.query('UPDATE topic_items SET title = ?, src = ?, duration_sec = ?, pages = ?, body = ?, test_id = ?, updated_at = NOW() WHERE id = ?', [d.title, d.src, d.duration, d.pages, d.body, d.testId, id]),
  setItemFile: (id, filePath, fileName) => db.query('UPDATE topic_items SET file_path = ?, file_name = ?, updated_at = NOW() WHERE id = ?', [filePath, fileName, id]),
  deleteItem: (item) => db.tx(async (t) => {
    await t.query('DELETE FROM item_progress WHERE item_id = ?', [item.id]);
    await t.query('DELETE FROM topic_notes WHERE topic_id = ?', [item.id]);
    await t.query('DELETE FROM topic_items WHERE id = ?', [item.id]);
    const rest = await t.query('SELECT id FROM topic_items WHERE topic_id = ? ORDER BY position', [item.topicId]);
    for (const [i, x] of rest.entries()) await t.query('UPDATE topic_items SET position = ? WHERE id = ?', [i, x.id]);
  }),
  moveItem: (item, dir) => db.tx(async (t) => {
    const nb = await t.one(`SELECT id, position FROM topic_items WHERE topic_id = ? AND position ${dir < 0 ? '<' : '>'} ? ORDER BY position ${dir < 0 ? 'DESC' : 'ASC'} LIMIT 1`, [item.topicId, item.position]);
    if (!nb) return false;
    await t.query('UPDATE topic_items SET position = 60000 WHERE id = ?', [item.id]);
    await t.query('UPDATE topic_items SET position = ? WHERE id = ?', [item.position, nb.id]);
    await t.query('UPDATE topic_items SET position = ? WHERE id = ?', [nb.position, item.id]);
    return true;
  }),
  // the faculty's own quizzes a topic can point at: same tenant, in a course they own (admin: any)
  quizOwnedBy: (tenantId, testId, ownerId) => db.one(`SELECT t.id, t.title, t.course_id AS courseId FROM tests t JOIN courses c ON c.id = t.course_id WHERE t.id = ? AND t.tenant_id = ? AND c.deleted_at IS NULL${ownerId ? ' AND c.owner_id = ?' : ''}`, ownerId ? [testId, tenantId, ownerId] : [testId, tenantId]),
  deleteTopic: (topic) => db.tx(async (t) => {
    const itemIds = (await t.query('SELECT id FROM topic_items WHERE topic_id = ?', [topic.id])).map((x) => x.id);
    await t.query('DELETE FROM topic_progress WHERE topic_id = ?', [topic.id]);
    await t.query('DELETE FROM item_progress WHERE topic_id = ?', [topic.id]);
    await t.query('DELETE FROM topic_feedback WHERE topic_id = ?', [topic.id]);
    if (itemIds.length) await t.query(`DELETE FROM topic_notes WHERE topic_id IN (${ph(itemIds.length)})`, itemIds);
    await t.query('DELETE FROM topics WHERE id = ?', [topic.id]); // its items go with it (cascade)
    const rest = await t.query('SELECT id FROM topics WHERE unit_id = ? ORDER BY position', [topic.unitId]);
    for (const [i, x] of rest.entries()) await t.query('UPDATE topics SET position = ? WHERE id = ?', [i + 1000, x.id]);
    for (const [i, x] of rest.entries()) await t.query('UPDATE topics SET position = ? WHERE id = ?', [i, x.id]);
  }),
  moveTopic: (topic, dir) => db.tx(async (t) => {
    const nb = await t.one(`SELECT id, position FROM topics WHERE unit_id = ? AND position ${dir < 0 ? '<' : '>'} ? ORDER BY position ${dir < 0 ? 'DESC' : 'ASC'} LIMIT 1`, [topic.unitId, topic.position]);
    if (!nb) return false;
    await t.query('UPDATE topics SET position = 60000 WHERE id = ?', [topic.id]);
    await t.query('UPDATE topics SET position = ? WHERE id = ?', [topic.position, nb.id]);
    await t.query('UPDATE topics SET position = ? WHERE id = ?', [nb.position, topic.id]);
    return true;
  }),

  // Publishing makes a subject appear in every student's catalogue (any department); enrolments are never removed, so unpublishing keeps history.
  setPublished: (courseId, on) => db.query('UPDATE courses SET published = ? WHERE id = ?', [on ? 1 : 0, courseId]),
};

module.exports = Author;
