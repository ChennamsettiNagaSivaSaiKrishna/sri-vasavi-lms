const db = require('../config/db');

// Progress is kept per ITEM (a video, PDF, note, assignment or quiz inside a topic) in item_progress. A topic is done (topic_progress.done)
// when every item in it is done; course completion, unit unlocking, certificates and analytics all read topic_progress.
const Progress = {
  // Everything one student has done in one course: item progress by item id, and the ids of finished topics.
  forCourse: async (studentId, courseId) => {
    const [items, topics] = await Promise.all([
      db.query('SELECT item_id AS id, watched_sec AS watched, resume_sec AS resume, done, UNIX_TIMESTAMP(updated_at) * 1000 AS at FROM item_progress WHERE student_id = ? AND course_id = ?', [studentId, courseId]),
      db.query('SELECT topic_id AS id FROM topic_progress WHERE student_id = ? AND course_id = ? AND done = 1', [studentId, courseId]),
    ]);
    return { items: new Map(items.map((r) => [r.id, { watched: Number(r.watched), resume: Number(r.resume), done: !!r.done, at: Number(r.at) || 0 }])), topics: new Set(topics.map((r) => r.id)) };
  },

  // Same as forCourse for several courses at once (2 queries in total instead of 2 per course): Map(courseId -> { items, topics }).
  forCourses: async (studentId, courseIds) => {
    const out = new Map(courseIds.map((id) => [id, { items: new Map(), topics: new Set() }]));
    if (!courseIds.length) return out;
    const ph = courseIds.map(() => '?').join(',');
    const [items, topics] = await Promise.all([
      db.query(`SELECT item_id AS id, course_id AS cid, watched_sec AS watched, resume_sec AS resume, done, UNIX_TIMESTAMP(updated_at) * 1000 AS at FROM item_progress WHERE student_id = ? AND course_id IN (${ph})`, [studentId, ...courseIds]),
      db.query(`SELECT topic_id AS id, course_id AS cid FROM topic_progress WHERE student_id = ? AND course_id IN (${ph}) AND done = 1`, [studentId, ...courseIds]),
    ]);
    items.forEach((r) => out.get(r.cid)?.items.set(r.id, { watched: Number(r.watched), resume: Number(r.resume), done: !!r.done, at: Number(r.at) || 0 }));
    topics.forEach((r) => out.get(r.cid)?.topics.add(r.id));
    return out;
  },

  forItem: (studentId, itemId) => db.one('SELECT watched_sec AS watched, resume_sec AS resume, done FROM item_progress WHERE student_id = ? AND item_id = ?', [studentId, itemId]),

  // One atomic upsert per sync. On conflict, MySQL clamps verified watch time to (time elapsed since the previous sync x 1.6 + 2 s slack),
  // so a tampered client cannot report more than real-time playback at 1.5x or less. Assignments evaluate left to right, so done
  // sees the freshly clamped watched_sec. resume_sec is where the student stopped (not clamped to watched time, so it also follows a rewind).
  syncWatch: (studentId, item, watched, position, threshold) => db.query(
    `INSERT INTO item_progress (student_id, item_id, topic_id, course_id, watched_sec, resume_sec, done, updated_at)
          VALUES (?, ?, ?, ?, ?, ?, ?, NOW(3))
     ON DUPLICATE KEY UPDATE
          watched_sec = LEAST(?, GREATEST(watched_sec, LEAST(?, watched_sec + TIMESTAMPDIFF(MICROSECOND, updated_at, NOW(3)) / 1000000 * 1.6 + 2))),
          resume_sec  = LEAST(?, GREATEST(?, 0)),
          done        = IF(done = 1 OR watched_sec >= ?, 1, 0),
          updated_at  = NOW(3)`,
    [studentId, item.id, item.topicId, item.courseId, Math.min(watched, 3), Math.min(position, 3), threshold <= 0 ? 1 : 0, item.duration, watched, item.duration, position, threshold],
  ),

  // Verified video seconds feed the "active hours" report and the heatmap (whole minutes roll up into video_min).
  addActive: (studentId, sec) => db.query(
    `INSERT INTO activity_days (student_id, day, logins, video_min, active_sec) VALUES (?, CURDATE(), 1, FLOOR(? / 60), ?)
     ON DUPLICATE KEY UPDATE video_min = video_min + FLOOR((active_sec % 60 + ?) / 60), active_sec = active_sec + ?`, [studentId, sec, sec, sec, sec],
  ),

  markItemDone: (studentId, item) => db.query(
    `INSERT INTO item_progress (student_id, item_id, topic_id, course_id, watched_sec, resume_sec, done) VALUES (?, ?, ?, ?, 0, 0, 1)
     ON DUPLICATE KEY UPDATE done = 1, updated_at = NOW(3)`, [studentId, item.id, item.topicId, item.courseId],
  ),

  // Marks the topic done when all its items are done. Returns true only when this call is what finished the topic.
  rollupTopic: async (studentId, item) => {
    const before = await db.one('SELECT done FROM topic_progress WHERE student_id = ? AND topic_id = ?', [studentId, item.topicId]);
    if (before && before.done) return false;
    const r = await db.query(
      `INSERT INTO topic_progress (student_id, topic_id, course_id, watched_sec, resume_sec, done)
       SELECT ?, ?, ?, 0, 0, 1 FROM DUAL
        WHERE EXISTS (SELECT 1 FROM topic_items WHERE topic_id = ?)
          AND NOT EXISTS (SELECT 1 FROM topic_items i LEFT JOIN item_progress ip ON ip.item_id = i.id AND ip.student_id = ? WHERE i.topic_id = ? AND COALESCE(ip.done, 0) = 0)
       ON DUPLICATE KEY UPDATE done = 1, updated_at = NOW(3)`,
      [studentId, item.topicId, item.courseId, item.topicId, studentId, item.topicId]);
    return r.affectedRows > 0;
  },

  // Of these quizzes, the ones this student has submitted (a submitted attempt finishes the quiz item).
  submittedTests: async (studentId, testIds) => {
    if (!testIds.length) return new Set();
    const rows = await db.query(`SELECT DISTINCT test_id AS id FROM test_attempts WHERE student_id = ? AND submitted_at IS NOT NULL AND test_id IN (${testIds.map(() => '?').join(',')})`, [studentId, ...testIds]);
    return new Set(rows.map((r) => r.id));
  },

  // Courses where every topic (that has content) is done: certificate eligible.
  completedCourses: (studentId) => db.query(
    `SELECT c.id, c.title, c.instructor
       FROM enrollments e JOIN courses c ON c.id = e.course_id AND c.deleted_at IS NULL
       JOIN topics t ON t.course_id = c.id AND EXISTS (SELECT 1 FROM topic_items i WHERE i.topic_id = t.id)
       LEFT JOIN topic_progress tp ON tp.topic_id = t.id AND tp.student_id = e.student_id
      WHERE e.student_id = ? GROUP BY c.id, c.title, c.instructor
     HAVING COUNT(*) = COALESCE(SUM(tp.done), 0)`, [studentId],
  ),

  courseCounts: (studentId, courseId) => db.one(
    `SELECT COUNT(*) AS total, COALESCE(SUM(tp.done), 0) AS done FROM topics t
       LEFT JOIN topic_progress tp ON tp.topic_id = t.id AND tp.student_id = ? WHERE t.course_id = ? AND EXISTS (SELECT 1 FROM topic_items i WHERE i.topic_id = t.id)`, [studentId, courseId],
  ),
};

module.exports = Progress;
