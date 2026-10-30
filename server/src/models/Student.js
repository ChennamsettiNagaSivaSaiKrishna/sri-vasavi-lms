const db = require('../config/db');

const Student = {
  findByReg: (tenantSlug, regId) => db.one(
    `SELECT s.id, s.tenant_id, s.role, s.active, s.password_hash, s.must_change_password FROM students s JOIN tenants t ON t.id = s.tenant_id WHERE t.slug = ? AND s.reg_id = ?`,
    [tenantSlug, regId],
  ),

  credentials: (id) => db.one('SELECT id, tenant_id, password_hash FROM students WHERE id = ?', [id]),
  setPassword: (id, hash) => db.query('UPDATE students SET must_change_password = 0, password_hash = ? WHERE id = ?', [hash, id]),

  roles: async (id) => (await db.query('SELECT role FROM user_roles WHERE user_id = ?', [id])).map((r) => r.role),
  departments: (id) => db.query('SELECT d.id, d.code, d.name FROM user_departments ud JOIN departments d ON d.id = ud.department_id WHERE ud.user_id = ? ORDER BY d.code', [id]),

  // Everything the sidebar and profile screens need, in one PK join.
  summary: (id) => db.one(
    `SELECT s.id, s.tenant_id AS tenantId, s.role, s.must_change_password AS mustChangePassword, s.reg_id AS regId, s.name, s.department, s.advisor, s.programme, s.batch, s.attendance,
            p.email, p.phone, p.emergency_name AS emergencyName, p.emergency_phone AS emergencyPhone, p.guardian_phone AS guardianPhone,
            p.bio, p.avatar, p.anonymous, p.alert_sms AS alertSms, p.alert_email AS alertEmail, p.alert_threshold AS alertThreshold,
            COALESCE(x.department_id, (SELECT MIN(ud.department_id) FROM user_departments ud WHERE ud.user_id = s.id)) AS departmentId,
            (SELECT d.code FROM departments d WHERE d.id = COALESCE(x.department_id, (SELECT MIN(ud2.department_id) FROM user_departments ud2 WHERE ud2.user_id = s.id))) AS departmentCode
       FROM students s JOIN student_profiles p ON p.student_id = s.id LEFT JOIN student_xp x ON x.student_id = s.id WHERE s.id = ?`,
    [id],
  ),

  updatePersonal: (id, d) => db.query(
    `UPDATE student_profiles SET email = ?, phone = ?, emergency_name = ?, emergency_phone = ?, guardian_phone = ?, bio = ? WHERE student_id = ?`,
    [d.email, d.phone, d.emergencyName, d.emergencyPhone, d.guardianPhone, d.bio, id],
  ),
  updateAvatar: (id, avatar) => db.query('UPDATE student_profiles SET avatar = ? WHERE student_id = ?', [avatar, id]),
  updateAlerts: (id, a) => db.query('UPDATE student_profiles SET alert_sms = ?, alert_email = ?, alert_threshold = ? WHERE student_id = ?', [a.sms ? 1 : 0, a.email ? 1 : 0, a.threshold, id]),
  setAnonymous: (id, on) => db.query('UPDATE student_profiles SET anonymous = ? WHERE student_id = ?', [on ? 1 : 0, id]),
};

module.exports = Student;
