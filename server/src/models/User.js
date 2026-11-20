const db = require('../config/db');
const search = require('../utils/search');

const ph = (n) => Array(n).fill('?').join(',');
const int = (v, d, max) => Math.max(0, Math.min(max, Number.isFinite(Number(v)) ? Math.floor(Number(v)) : d));

const MARKS = '(SELECT ROUND(AVG(100 * t.score / NULLIF(t.total, 0)), 1) FROM test_attempts t WHERE t.student_id = s.id AND t.submitted_at IS NOT NULL AND t.counted = 1 AND t.total > 0)';

const User = {
  departments: (tenantId) => db.query('SELECT id, code, name FROM departments WHERE tenant_id = ? ORDER BY code', [tenantId]),

  // Departments a person is attached to (their management scope when they are an HOD).
  departmentIds: async (userId) => (await db.query('SELECT department_id AS id FROM user_departments WHERE user_id = ?', [userId])).map((r) => r.id),

  // Scoped, filtered, paged listing. deptScope = null means "all departments"; otherwise only people attached to one of those departments.
  list: async (tenantId, f) => {
    const where = ['s.tenant_id = ?', 's.deleted_at IS NULL'], p = [tenantId];
    if (f.deptScope) {
      if (!f.deptScope.length) return { rows: [], total: 0 };
      where.push(`EXISTS (SELECT 1 FROM user_departments ud WHERE ud.user_id = s.id AND ud.department_id IN (${ph(f.deptScope.length)}))`); p.push(...f.deptScope);
    }
    if (f.onlyRoles) { where.push(`NOT EXISTS (SELECT 1 FROM user_roles ro WHERE ro.user_id = s.id AND ro.role NOT IN (${ph(f.onlyRoles.length)}))`); p.push(...f.onlyRoles); }
    if (f.deptId) { where.push('EXISTS (SELECT 1 FROM user_departments ud2 WHERE ud2.user_id = s.id AND ud2.department_id = ?)'); p.push(f.deptId); }
    if (f.role) { where.push('EXISTS (SELECT 1 FROM user_roles r WHERE r.user_id = s.id AND r.role = ?)'); p.push(f.role); }
    if (f.year) { where.push('s.year = ?'); p.push(f.year); }
    if (f.attMin != null) { where.push('s.attendance >= ?'); p.push(f.attMin); }
    if (f.attMax != null) { where.push('s.attendance <= ?'); p.push(f.attMax); }
    if (f.marksMin != null) { where.push(`${MARKS} >= ?`); p.push(f.marksMin); }
    if (f.marksMax != null) { where.push(`${MARKS} <= ?`); p.push(f.marksMax); }
    search.add(where, p, f.q, search.person('s')); // the typed words may be anywhere in the ID, name, email, phone, department or role
    if (f.active != null) { where.push('s.active = ?'); p.push(f.active ? 1 : 0); }
    if (f.never) where.push('s.last_login_at IS NULL AND s.active = 1'); // active people who have never signed in (the admin's Home)
    const W = where.join(' AND ');
    const limit = int(f.limit, 25, 200) || 25, offset = int(f.offset, 0, 1e7);
    const rows = await db.query(
      `SELECT s.id, s.reg_id AS regId, s.name, s.role AS primaryRole, s.active, s.year, s.attendance, s.programme, s.batch, p.email, p.phone, DATE_FORMAT(s.attendance_from, '%Y-%m-%d') AS attendanceFrom, DATE_FORMAT(s.created_at, '%Y-%m-%d') AS joined, ${MARKS} AS marks,
              (SELECT GROUP_CONCAT(r.role ORDER BY r.role) FROM user_roles r WHERE r.user_id = s.id) AS roles,
              (SELECT GROUP_CONCAT(d.code ORDER BY d.code) FROM user_departments ud JOIN departments d ON d.id = ud.department_id WHERE ud.user_id = s.id) AS depts,
              (SELECT COUNT(*) FROM faculty_students fs WHERE fs.faculty_id = s.id) AS assigned,
              (SELECT COUNT(*) FROM enrollments e WHERE e.student_id = s.id) AS courses
         FROM students s JOIN student_profiles p ON p.student_id = s.id WHERE ${W} ORDER BY s.reg_id LIMIT ${limit} OFFSET ${offset}`, p,
    );
    const total = Number((await db.one(`SELECT COUNT(*) AS n FROM students s WHERE ${W}`, p)).n);
    return { total, rows: rows.map((r) => ({
      ...r, active: !!r.active, roles: r.roles ? r.roles.split(',') : [], depts: r.depts ? r.depts.split(',') : [], attendance: r.attendance == null ? null : Number(r.attendance), marks: r.marks == null ? null : Number(r.marks),
      assigned: Number(r.assigned), courses: Number(r.courses),
    })) };
  },

  // People who were deleted are not found here (so no single or bulk action can touch them); { deleted: true } finds them instead (restore, delete for good).
  byId: async (tenantId, id, { deleted = false } = {}) => {
    const r = await db.one(
      `SELECT s.id, s.reg_id AS regId, s.name, s.role AS primaryRole, s.active, s.year, s.attendance, s.advisor, s.batch, s.programme, p.email, p.phone, DATE_FORMAT(s.attendance_from, '%Y-%m-%d') AS attendanceFrom, DATE_FORMAT(s.created_at, '%Y-%m-%d') AS joined, s.deleted_info AS deletedInfo
         FROM students s JOIN student_profiles p ON p.student_id = s.id WHERE s.id = ? AND s.tenant_id = ? AND s.deleted_at IS ${deleted ? 'NOT ' : ''}NULL`, [id, tenantId]);
    if (!r) return null;
    const [roles, depts] = await Promise.all([
      db.query('SELECT role FROM user_roles WHERE user_id = ?', [id]),
      db.query('SELECT d.id, d.code FROM user_departments ud JOIN departments d ON d.id = ud.department_id WHERE ud.user_id = ?', [id]),
    ]);
    return { ...r, active: !!r.active, roles: roles.map((x) => x.role), departmentIds: depts.map((d) => d.id), depts: depts.map((d) => d.code) };
  },

  regIdExists: async (tenantId, regId) => !!(await db.one('SELECT 1 AS x FROM students WHERE tenant_id = ? AND reg_id = ?', [tenantId, regId])),

  // d: { regId, name, roles[], departmentIds[], year, email, phone, passwordHash }. The first department is the primary one (leaderboard group).
  create: (tenantId, d) => db.tx(async (t) => {
    const deptRow = await t.one('SELECT name FROM departments WHERE id = ?', [d.departmentIds[0]]);
    const r = await t.query(
      `INSERT INTO students (tenant_id, reg_id, role, password_hash, must_change_password, name, department, advisor, programme, batch, attendance, year)
       VALUES (?,?,?,?,?,?,?,'-','B.Tech','-',NULL,?)`, // attendance stays NULL until a student's first college day is counted; staff never get one
      [tenantId, d.regId, d.roles[0], d.passwordHash, d.mustChange ? 1 : 0, d.name, deptRow ? deptRow.name : '-', d.year || null],
    );
    const id = r.insertId;
    for (const role of d.roles) await t.query('INSERT INTO user_roles (user_id, role) VALUES (?,?)', [id, role]);
    for (const dep of d.departmentIds) await t.query('INSERT INTO user_departments (user_id, department_id) VALUES (?,?)', [id, dep]);
    await t.query('INSERT INTO student_profiles (student_id, email, phone, emergency_name, emergency_phone, guardian_phone) VALUES (?,?,?,?,?,?)',
      [id, d.email || `${d.regId.toLowerCase()}@svec.edu.in`, d.phone || '0000000000', '-', '0000000000', d.roles.includes('student') ? '0000000000' : '']);
    if (d.roles.includes('student')) {
      await t.query(`INSERT INTO student_xp (student_id, tenant_id, department_id, xp, level, tier, next_xp) VALUES (?,?,?,0,1,'Novice',100)`, [id, tenantId, d.departmentIds[0]]);
    }
    return id;
  }),

  update: (tenantId, id, d) => db.tx(async (t) => {
    const deptRow = await t.one('SELECT name FROM departments WHERE id = ?', [d.departmentIds[0]]);
    await t.query('UPDATE students SET name = ?, role = ?, department = ?, year = ? WHERE id = ? AND tenant_id = ?',
      [d.name, d.roles[0], deptRow ? deptRow.name : '-', d.year || null, id, tenantId]);
    await t.query('UPDATE student_profiles SET email = ?, phone = ? WHERE student_id = ?', [d.email, d.phone, id]);
    await t.query('DELETE FROM user_roles WHERE user_id = ?', [id]);
    for (const role of d.roles) await t.query('INSERT INTO user_roles (user_id, role) VALUES (?,?)', [id, role]);
    await t.query('DELETE FROM user_departments WHERE user_id = ?', [id]);
    for (const dep of d.departmentIds) await t.query('INSERT INTO user_departments (user_id, department_id) VALUES (?,?)', [id, dep]);
    if (d.roles.includes('student')) {
      await t.query(`INSERT INTO student_xp (student_id, tenant_id, department_id, xp, level, tier, next_xp) VALUES (?,?,?,0,1,'Novice',100) ON DUPLICATE KEY UPDATE department_id = VALUES(department_id)`, [id, tenantId, d.departmentIds[0]]);
    }
  }),

  // Deleting hides and locks the person: nothing is erased, so a restore brings everything back. Subjects they taught become unassigned (remembered, so a
  // restore can hand them back); the account is deactivated at the same time so every roster that only counts active people drops them too.
  softDelete: (tenantId, id, byId) => db.tx(async (t) => {
    const me = await t.one('SELECT active FROM students WHERE id = ? AND tenant_id = ? AND deleted_at IS NULL FOR UPDATE', [id, tenantId]);
    if (!me) return false;
    const taught = (await t.query('SELECT id FROM courses WHERE owner_id = ? AND tenant_id = ?', [id, tenantId])).map((c) => c.id);
    if (taught.length) await t.query('UPDATE courses SET owner_id = NULL, instructor = ? WHERE owner_id = ? AND tenant_id = ?', ['-', id, tenantId]);
    await t.query('UPDATE students SET active = 0, deleted_at = NOW(), deleted_by = ?, deleted_info = ? WHERE id = ? AND tenant_id = ?', [byId, JSON.stringify({ wasActive: !!me.active, courses: taught }), id, tenantId]);
    return taught; // the subjects that lost their teacher (the caller drops their cached catalogue pages)
  }),

  // Brings a deleted person back as they were (active or not, with the subjects nobody has taken since).
  restore: (tenantId, id) => db.tx(async (t) => {
    const me = await t.one('SELECT name, deleted_info AS info FROM students WHERE id = ? AND tenant_id = ? AND deleted_at IS NOT NULL FOR UPDATE', [id, tenantId]);
    if (!me) return null;
    let info = {}; try { info = JSON.parse(me.info || '{}'); } catch { /* no details kept: restore as active */ }
    await t.query('UPDATE students SET active = ?, deleted_at = NULL, deleted_by = NULL, deleted_info = NULL WHERE id = ? AND tenant_id = ?', [info.wasActive === false ? 0 : 1, id, tenantId]);
    const courses = Array.isArray(info.courses) ? info.courses.map(String).filter(Boolean) : [];
    if (courses.length) await t.query(`UPDATE courses SET owner_id = ?, instructor = ? WHERE id IN (${ph(courses.length)}) AND tenant_id = ? AND owner_id IS NULL`, [id, me.name, ...courses, tenantId]);
    return { active: info.wasActive !== false, subjects: courses.length, courseIds: courses };
  }),

  // The Deleted users tab: same scope and filters as the people list, newest deletion first.
  listDeleted: async (tenantId, f) => {
    const where = ['s.tenant_id = ?', 's.deleted_at IS NOT NULL'], p = [tenantId];
    if (f.deptScope) {
      if (!f.deptScope.length) return { rows: [], total: 0 };
      where.push(`EXISTS (SELECT 1 FROM user_departments ud WHERE ud.user_id = s.id AND ud.department_id IN (${ph(f.deptScope.length)}))`); p.push(...f.deptScope);
    }
    if (f.onlyRoles) { where.push(`NOT EXISTS (SELECT 1 FROM user_roles ro WHERE ro.user_id = s.id AND ro.role NOT IN (${ph(f.onlyRoles.length)}))`); p.push(...f.onlyRoles); }
    if (f.role) { where.push('EXISTS (SELECT 1 FROM user_roles r WHERE r.user_id = s.id AND r.role = ?)'); p.push(f.role); }
    search.add(where, p, f.q, search.person('s')); // the typed words may be anywhere in the ID, name, email, phone, department or role
    const W = where.join(' AND ');
    const limit = int(f.limit, 25, 200) || 25, offset = int(f.offset, 0, 1e7);
    const rows = await db.query(
      `SELECT s.id, s.reg_id AS regId, s.name, s.year, s.programme, s.batch, p.email, p.phone, UNIX_TIMESTAMP(s.deleted_at) * 1000 AS deletedAt, b.name AS deletedBy,
              (SELECT GROUP_CONCAT(r.role ORDER BY r.role) FROM user_roles r WHERE r.user_id = s.id) AS roles,
              (SELECT GROUP_CONCAT(d.code ORDER BY d.code) FROM user_departments ud JOIN departments d ON d.id = ud.department_id WHERE ud.user_id = s.id) AS depts
         FROM students s JOIN student_profiles p ON p.student_id = s.id LEFT JOIN students b ON b.id = s.deleted_by
        WHERE ${W} ORDER BY s.deleted_at DESC, s.reg_id LIMIT ${limit} OFFSET ${offset}`, p,
    );
    const total = Number((await db.one(`SELECT COUNT(*) AS n FROM students s WHERE ${W}`, p)).n);
    return { total, rows: rows.map((r) => ({ ...r, deletedAt: Number(r.deletedAt), roles: r.roles ? r.roles.split(',') : [], depts: r.depts ? r.depts.split(',') : [] })) };
  },

  // Deleting for good (only ever for somebody already in the Deleted users tab): the person and everything that belongs to them.
  // Removes the person and everything that belongs to them. Tables without a foreign key are cleared by hand; subjects they owned become
  // unassigned and notices they posted pass to heirId. Returns stored file paths (proctoring photos, message attachments) for the caller to delete from disk.
  remove: (tenantId, id, heirId) => db.tx(async (t) => {
    const attempts = (await t.query('SELECT id FROM test_attempts WHERE student_id = ?', [id])).map((a) => a.id);
    const sent = await t.query('SELECT id, file_path AS filePath FROM messages WHERE sender_id = ? AND tenant_id = ?', [id, tenantId]);
    const files = sent.map((m) => m.filePath).filter(Boolean);
    if (attempts.length) {
      files.push(...(await t.query(`SELECT file_path AS filePath FROM proctor_captures WHERE attempt_id IN (${ph(attempts.length)})`, attempts)).map((c) => c.filePath));
      await t.query(`DELETE FROM proctor_captures WHERE attempt_id IN (${ph(attempts.length)})`, attempts);
      await t.query(`DELETE FROM proctor_events WHERE attempt_id IN (${ph(attempts.length)})`, attempts);
    }
    if (sent.length) await t.query(`DELETE FROM messages WHERE id IN (${ph(sent.length)})`, sent.map((m) => m.id)); // their audience rows go with them (cascade)
    await t.query('DELETE FROM message_targets WHERE user_id = ?', [id]);
    await t.query('UPDATE courses SET owner_id = NULL, instructor = ? WHERE owner_id = ? AND tenant_id = ?', ['-', id, tenantId]);
    await t.query('UPDATE notices SET author_id = ? WHERE author_id = ? AND tenant_id = ?', [heirId, id, tenantId]);
    for (const [table, col] of [['test_attempts', 'student_id'], ['topic_progress', 'student_id'], ['topic_notes', 'student_id'], ['topic_feedback', 'student_id'], ['item_progress', 'student_id'], ['unit_unlocks', 'student_id'], ['activity_days', 'student_id'], ['student_badges', 'student_id'], ['certificates', 'student_id'], ['message_reads', 'user_id'], ['form_submissions', 'user_id'], ['test_audience', 'student_id'], ['test_attempt_grants', 'student_id']]) {
      await t.query(`DELETE FROM ${table} WHERE ${col} = ?`, [id]);
    }
    await t.query('DELETE FROM students WHERE id = ? AND tenant_id = ?', [id, tenantId]); // profile, xp, enrolments, roles, departments, faculty assignments cascade
    return files;
  }),

  // advisor / batch / programme (the registrar columns that Users & Roles does not edit one by one)
  setFields: (tenantId, id, f) => {
    const cols = ['advisor', 'batch', 'programme'].filter((k) => f[k] !== undefined);
    return cols.length ? db.query(`UPDATE students SET ${cols.map((k) => `${k} = ?`).join(', ')} WHERE id = ? AND tenant_id = ?`, [...cols.map((k) => f[k]), id, tenantId]) : null;
  },
  // the day attendance starts counting for a student (null = the day the account was created)
  setAttendanceFrom: (tenantId, id, day) => db.query('UPDATE students SET attendance_from = ? WHERE id = ? AND tenant_id = ?', [day || null, id, tenantId]),
  setActive: (tenantId, id, on) => db.query('UPDATE students SET active = ? WHERE id = ? AND tenant_id = ?', [on ? 1 : 0, id, tenantId]),
  setPassword: (tenantId, id, hash, mustChange = false) => db.query('UPDATE students SET password_hash = ?, must_change_password = ? WHERE id = ? AND tenant_id = ?', [hash, mustChange ? 1 : 0, id, tenantId]),
};

module.exports = User;
