const db = require('../config/db');
const cache = require('../config/cache');
const search = require('../utils/search');

const Course = {
  // Enrolment rarely changes, so a positive answer is cached for a minute (it sits on every progress write). Negatives are never cached,
  // so a student who has just enrolled gains access immediately.
  isEnrolled: async (studentId, courseId) => {
    const key = `enr:${studentId}:${courseId}`;
    if (await cache.get(key)) return true;
    const ok = !!(await db.one('SELECT 1 AS ok FROM enrollments e JOIN courses c ON c.id = e.course_id WHERE e.student_id = ? AND e.course_id = ? AND c.deleted_at IS NULL', [studentId, courseId]));
    if (ok) await cache.set(key, true, 60);
    return ok;
  },

  // Every published subject of the college (any department), flagged with whether this student is already in it.
  // The list and its counts are the same for every student, so they are cached (30 s; publishing drops it). Only "am I in it" is read per student.
  // The catalogue is read one page at a time (24 courses, searched and filtered by the database), never as one list of every course: with thousands of
  // courses the whole list is ~100 KB for every student and a count over every course for every request. A page is the same for every student, so it is
  // cached for 30 s; only "am I in it" is read per student (one lookup by primary key for the 24 ids). The tenant's cache key is a generation stamp:
  // dropping browse:<tenant> (publishing a subject does) retires every cached page at once.
  browse: async (tenantId, studentId, { page = 1, limit = 24, q = '', dept = '' } = {}) => {
    const gen = await cache.wrap(`browse:${tenantId}`, 3600, async () => Date.now());
    const shared = await cache.wrap(`browse:${tenantId}:${gen}:${dept}:${q}:${page}:${limit}`, 30, async () => {
      const where = ['c.tenant_id = ?', 'c.published = 1', 'c.deleted_at IS NULL'], args = [tenantId];
      if (dept) { where.push('c.department = ?'); args.push(dept); }
      search.add(where, args, q, search.subject('c')); // the words may be anywhere in the code, title, faculty or department
      const total = Number((await db.one(`SELECT COUNT(*) AS n FROM courses c WHERE ${where.join(' AND ')}`, args)).n);
      // page and limit are validated integers, so they go into the text (a bound LIMIT is refused by some MySQL 8 versions)
      const rows = await db.query(
        `SELECT c.id, c.code, c.title, c.instructor, c.department, c.hue1, c.hue2, c.glyph,
                (SELECT COUNT(*) FROM topics t WHERE t.course_id = c.id) AS topics,
                (SELECT COUNT(*) FROM enrollments e WHERE e.course_id = c.id) AS students
           FROM courses c WHERE ${where.join(' AND ')} ORDER BY c.department, c.title, c.id LIMIT ${limit} OFFSET ${(page - 1) * limit}`, args);
      return { total, rows };
    });
    const ids = shared.rows.map((r) => r.id);
    const mine = ids.length ? await db.query(`SELECT course_id FROM enrollments WHERE student_id = ? AND course_id IN (${ids.map(() => '?').join(',')})`, [studentId, ...ids]) : [];
    const joined = new Set(mine.map((r) => r.course_id));
    return { total: shared.total, rows: shared.rows.map((r) => ({ ...r, enrolled: joined.has(r.id) })) };
  },
  // Department names for the catalogue's filter (a handful of values, cached for a minute).
  catalogDepartments: (tenantId) => cache.wrap(`browse-depts:${tenantId}`, 60, async () => (await db.query('SELECT DISTINCT department FROM courses WHERE tenant_id = ? AND published = 1 ORDER BY department', [tenantId])).map((r) => r.department)),
  isPublished: async (tenantId, courseId) => !!(await db.one('SELECT 1 AS ok FROM courses WHERE id = ? AND tenant_id = ? AND published = 1', [courseId, tenantId])),
  enrol: (studentId, courseId) => db.query('INSERT IGNORE INTO enrollments (student_id, course_id) VALUES (?,?)', [studentId, courseId]),

  enrolledIds: async (studentId) => (await db.query(
    `SELECT e.course_id AS id FROM enrollments e JOIN courses c ON c.id = e.course_id WHERE e.student_id = ? AND c.deleted_at IS NULL ORDER BY c.position`, [studentId],
  )).map((r) => r.id),

  // Course structure is identical for every student, so it is cached (5 min) and shared across all requests.
  // Units hold topics; a topic holds items (video / material / note / assignment / quiz) in the order the faculty set.
  catalog: (courseId) => cache.wrap(`catalog:${courseId}`, 300, async () => {
    const c = await db.one('SELECT id, code, title, instructor, department, hue1, hue2, glyph FROM courses WHERE id = ? AND deleted_at IS NULL', [courseId]);
    if (!c) return null;
    const rows = await db.query(
      `SELECT u.id AS unitId, u.position AS unitPos, u.title AS unitTitle, t.id AS topicId, t.position AS topicPos, t.title AS topicTitle,
              i.id AS itemId, i.kind, i.title AS itemTitle, i.src, i.duration_sec AS duration, i.pages, i.body, i.file_name AS fileName, (i.file_path IS NOT NULL) AS hasFile, i.test_id AS testId, UNIX_TIMESTAMP(i.created_at) * 1000 AS createdAt, UNIX_TIMESTAMP(i.updated_at) * 1000 AS updatedAt,
              IF(q.deleted_at IS NULL, q.title, NULL) AS quizTitle, q.duration_sec AS quizDuration, IF(q.questions_per_student IS NOT NULL AND q.questions_per_student < q.marks, q.questions_per_student, q.marks) AS quizMarks, q.status AS quizStatus, UNIX_TIMESTAMP(q.closes_at) * 1000 AS quizClosesAt
         FROM units u LEFT JOIN topics t ON t.unit_id = u.id LEFT JOIN topic_items i ON i.topic_id = t.id LEFT JOIN tests q ON q.id = i.test_id
        WHERE u.course_id = ? ORDER BY u.position, t.position, i.position`, [courseId],
    );
    const units = [];
    for (const r of rows) {
      let u = units[r.unitPos];
      if (!u) { u = { id: r.unitId, title: r.unitTitle, topics: [] }; units[r.unitPos] = u; }
      if (!r.topicId) continue;
      let t = u.topics[r.topicPos];
      if (!t) { t = { id: r.topicId, title: r.topicTitle, items: [] }; u.topics[r.topicPos] = t; }
      if (r.itemId) {
        t.items.push({
          id: r.itemId, kind: r.kind, title: r.itemTitle, src: r.src, duration: r.duration, pages: r.pages, body: r.body, fileName: r.fileName, hasFile: !!r.hasFile, createdAt: r.createdAt ? Number(r.createdAt) : null, updatedAt: r.updatedAt ? Number(r.updatedAt) : null,
          ...(r.kind === 'quiz' ? { testId: r.testId, quiz: r.quizTitle ? { title: r.quizTitle, durationSec: Number(r.quizDuration), marks: Number(r.quizMarks), status: r.quizStatus, closesAt: r.quizClosesAt ? Number(r.quizClosesAt) : null } : null } : {}),
        });
      }
    }
    for (const u of units) u.topics = u.topics.filter(Boolean);
    return { id: c.id, code: c.code, title: c.title, instructor: c.instructor, department: c.department, hue: [c.hue1, c.hue2], glyph: c.glyph, units: units.filter(Boolean) };
  }),

  // Item metadata used by the progress endpoints (cached per item, 10 min). The id may also be a TOPIC id: it then means the topic's first item
  // (so a topic created with a single piece of content still answers to its own id).
  item: (id) => cache.wrap(`item:${id}`, 600, async () => {
    const sql = `SELECT i.id, i.topic_id AS topicId, i.course_id AS courseId, i.kind, i.duration_sec AS duration, i.test_id AS testId, u.position AS unitPos, u.id AS unitId
                  FROM topic_items i JOIN topics t ON t.id = i.topic_id JOIN units u ON u.id = t.unit_id`;
    return (await db.one(`${sql} WHERE i.id = ?`, [id])) || (await db.one(`${sql} WHERE i.topic_id = ? ORDER BY i.position LIMIT 1`, [id]));
  }),

  // Units this student has already opened (they stay open even if content added later pulls the previous unit below the unlock mark).
  unlockedUnits: async (studentId, courseId) => new Set((await db.query('SELECT unit_id AS id FROM unit_unlocks WHERE student_id = ? AND course_id = ?', [studentId, courseId])).map((r) => r.id)),
  rememberUnlocks: (studentId, courseId, unitIds) => (unitIds.length ? db.query(`INSERT IGNORE INTO unit_unlocks (student_id, unit_id, course_id) VALUES ${unitIds.map(() => '(?,?,?)').join(',')}`, unitIds.flatMap((u) => [studentId, u, courseId])) : null),
  isUnitUnlocked: async (studentId, unitId) => !!(await db.one('SELECT 1 AS x FROM unit_unlocks WHERE student_id = ? AND unit_id = ?', [studentId, unitId])),

  previousUnitDone: async (studentId, courseId, unitPos) => {
    const r = await db.one(
      `SELECT COUNT(*) AS total, COALESCE(SUM(tp.done), 0) AS done
         FROM units u JOIN topics t ON t.unit_id = u.id AND EXISTS (SELECT 1 FROM topic_items i WHERE i.topic_id = t.id)
         LEFT JOIN topic_progress tp ON tp.topic_id = t.id AND tp.student_id = ?
        WHERE u.course_id = ? AND u.position = ?`, [studentId, courseId, unitPos - 1],
    );
    return r.total ? (Number(r.done) / r.total) * 100 : 100;
  },
};

module.exports = Course;
