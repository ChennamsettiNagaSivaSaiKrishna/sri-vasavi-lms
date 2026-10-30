// Seeds 30,000 load-test students (reg ids LD000001..LD030000, enrolled in the 4 seeded subjects).
const mysql = require('mysql2/promise');
require('dotenv').config({ path: require('path').join(__dirname, '../.env') });
const { hash } = require('../src/utils/password');
const N = Number(process.argv[2] || 30000);
(async () => {
  const c = await mysql.createConnection({ host: process.env.DB_HOST, user: process.env.DB_USER, password: process.env.DB_PASSWORD, database: process.env.DB_NAME });
  if (!['127.0.0.1', 'localhost'].includes(process.env.DB_HOST)) throw new Error('not local');
  const pw = await hash('veda@123');
  const t0 = Date.now();
  const B = 1000;
  for (let off = 0; off < N; off += B) {
    const rows = [];
    for (let i = off; i < Math.min(N, off + B); i++) {
      rows.push([1, 'LD' + String(i + 1).padStart(6, '0'), 'student', pw, `Load Student ${i + 1}`, 'Computer Science & Engineering', '-', 'B.Tech', '2023-2027', 80, 2]);
    }
    const [r] = await c.query('INSERT INTO students (tenant_id, reg_id, role, password_hash, name, department, advisor, programme, batch, attendance, year) VALUES ?', [rows]);
    const first = r.insertId; const ids = rows.map((_, k) => first + k);
    await c.query('INSERT INTO user_roles (user_id, role) VALUES ?', [ids.map((id) => [id, 'student'])]);
    await c.query('INSERT INTO user_departments (user_id, department_id) VALUES ?', [ids.map((id) => [id, 1])]);
    await c.query('INSERT INTO student_profiles (student_id, email, phone, emergency_name, emergency_phone, guardian_phone) VALUES ?', [ids.map((id, k) => [id, `ld${off + k + 1}@svec.edu.in`, '9876500000', '-', '9876500000', '9876500000'])]);
    await c.query('INSERT INTO student_xp (student_id, tenant_id, department_id, xp, level, tier, next_xp) VALUES ?', [ids.map((id, k) => [id, 1, 1, (id * 37) % 5000, 1, 'Novice', 100])]);
    const enr = []; for (const id of ids) for (const cid of ['c1', 'c2', 'c3', 'c4']) enr.push([id, cid]);
    await c.query('INSERT INTO enrollments (student_id, course_id) VALUES ?', [enr]);
    if ((off / B) % 5 === 0) console.log('seeded', off + B, Date.now() - t0, 'ms');
  }
  const [[n]] = await c.query('SELECT COUNT(*) n FROM students');
  console.log('students total', n.n, 'in', Date.now() - t0, 'ms');
  await c.end();
})().catch((e) => { console.error(e); process.exit(1); });
