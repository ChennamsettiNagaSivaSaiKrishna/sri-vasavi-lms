const db = require('../config/db');
const cache = require('../config/cache');

const Achievement = {
  xp: (studentId) => db.one(
    `SELECT xp AS current, next_xp AS next, level, tier, streak_days AS streakDays, best_streak AS bestStreak,
            xp_videos AS videos, xp_tests AS tests, xp_logins AS logins, xp_badges AS badges
       FROM student_xp WHERE student_id = ?`, [studentId],
  ),

  badges: (studentId) => db.query(
    `SELECT b.name, b.descr AS description, b.icon, b.tone, (sb.student_id IS NOT NULL) AS earned
       FROM badges b LEFT JOIN student_badges sb ON sb.badge_id = b.id AND sb.student_id = ? ORDER BY b.id`, [studentId],
  ),

  // Clustered PK (student_id, day): one contiguous range scan for the heatmap window.
  activity: (studentId, from) => db.query(
    `SELECT DATE_FORMAT(day, "%Y-%m-%d") AS d, logins, video_min AS videoMin, tests FROM activity_days WHERE student_id = ? AND day >= ? ORDER BY day`, [studentId, from],
  ),

  recordLogin: async (studentId) => {
    const r = await db.query('INSERT INTO activity_days (student_id, day, logins) VALUES (?, CURDATE(), 1) ON DUPLICATE KEY UPDATE logins = 1', [studentId]);
    return r.affectedRows > 0; // 0 means today was already counted, so the streak needs no recompute
  },
  recomputeStreak: async (studentId) => {
    const days = await db.query('SELECT DATE_FORMAT(day, "%Y-%m-%d") AS d FROM activity_days WHERE student_id = ? AND logins > 0 ORDER BY day DESC LIMIT 400', [studentId]);
    let streak = 0;
    const cur = new Date();
    cur.setUTCHours(0, 0, 0, 0);
    for (const { d } of days) {
      if (d === cur.toISOString().slice(0, 10)) { streak++; cur.setUTCDate(cur.getUTCDate() - 1); } else break;
    }
    await db.query('UPDATE student_xp SET streak_days = ?, best_streak = GREATEST(best_streak, ?) WHERE student_id = ?', [streak, streak, studentId]);
  },
  addTestActivity: (studentId) => db.query('INSERT INTO activity_days (student_id, day, logins, tests) VALUES (?, CURDATE(), 1, 1) ON DUPLICATE KEY UPDATE tests = tests + 1', [studentId]),
  addXp: (studentId, amount, bucket) => db.query(`UPDATE student_xp SET xp = xp + ?, ${bucket} = ${bucket} + ? WHERE student_id = ?`, [amount, amount, studentId]),

  // Leaderboard rows for a department, a page at a time (best XP first, ties by id so pages never overlap): backward range scan on ix_xp_board
  // (tenant, department, xp). A page is cached 30 s; the cache key carries a generation that invalidateBoard retires (every page at once).
  board: async (tenantId, deptId, limit = 50, offset = 0) => {
    const gen = await cache.wrap(`boardgen:${tenantId}:${deptId}`, 3600, async () => Date.now());
    const lim = Math.max(1, Math.min(100, Number(limit) | 0)), off = Math.max(0, Number(offset) | 0);
    return cache.wrap(`board:${tenantId}:${deptId}:${gen}:${off}:${lim}`, 30, async () => ({
      total: Number((await db.one('SELECT COUNT(*) AS n FROM student_xp x JOIN students s ON s.id = x.student_id WHERE x.tenant_id = ? AND x.department_id = ? AND s.deleted_at IS NULL', [tenantId, deptId])).n),
      rows: await db.query(
        `SELECT x.student_id AS id, s.name, x.xp, p.anonymous AS anon
           FROM student_xp x JOIN students s ON s.id = x.student_id JOIN student_profiles p ON p.student_id = x.student_id
          WHERE x.tenant_id = ? AND x.department_id = ? AND s.deleted_at IS NULL ORDER BY x.xp DESC, x.student_id LIMIT ${lim} OFFSET ${off}`, [tenantId, deptId]),
    }));
  },
  rankOf: async (tenantId, deptId, xp) => Number((await db.one('SELECT COUNT(*) + 1 AS r FROM student_xp WHERE tenant_id = ? AND department_id = ? AND xp > ?', [tenantId, deptId, xp])).r),
  invalidateBoard: (tenantId, deptId) => cache.del(`boardgen:${tenantId}:${deptId}`),

  certificates: (studentId) => db.query(
    `SELECT code AS id, course_id AS cid, path_id AS pid, IF(path_id IS NULL, 'course', 'path') AS kind, course_title AS course, instructor, DATE_FORMAT(issued_on, "%Y-%m-%d") AS issued FROM certificates WHERE student_id = ? ORDER BY issued_on DESC, id DESC`, [studentId],
  ),
  issueCertificate: (tenantId, studentId, c, code) => db.query(
    `INSERT IGNORE INTO certificates (tenant_id, student_id, course_id, course_title, instructor, code, issued_on) VALUES (?,?,?,?,?,?,CURDATE())`,
    [tenantId, studentId, c.id, c.title, c.instructor, code],
  ),
};

module.exports = Achievement;
