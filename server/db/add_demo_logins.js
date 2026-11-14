// Adds three demo sign-ins (student, faculty, admin) to the database in .env WITHOUT touching existing accounts.
//   node db/add_demo_logins.js            safe to run again: accounts that already exist are left as they are
// Local development only: refuses a database host other than this machine.
require('dotenv').config({ path: require('path').join(__dirname, '../.env') });
const mysql = require('mysql2/promise');
const { hash } = require('../src/utils/password');

const PASSWORD = 'Demo@12345';
const ACCOUNTS = [
  { reg: 'DEMO-STU', role: 'student', name: 'Demo Student' },
  { reg: 'DEMO-FAC', role: 'faculty', name: 'Demo Faculty' },
  { reg: 'DEMO-ADM', role: 'admin', name: 'Demo Admin' },
];

(async () => {
  if (!['127.0.0.1', 'localhost'].includes(process.env.DB_HOST || '127.0.0.1')) throw new Error('refusing: not a local database');
  const c = await mysql.createConnection({ host: process.env.DB_HOST, port: Number(process.env.DB_PORT) || 3306, user: process.env.DB_USER, password: process.env.DB_PASSWORD, database: process.env.DB_NAME });
  const [[dept]] = await c.query('SELECT id, name FROM departments WHERE tenant_id = 1 ORDER BY id LIMIT 1');
  if (!dept) throw new Error('no departments: run the migrate and seed first');
  const pw = await hash(PASSWORD);
  for (const a of ACCOUNTS) {
    const [[have]] = await c.query('SELECT id FROM students WHERE reg_id = ?', [a.reg]);
    if (have) { console.log(`${a.reg} already exists, left unchanged`); continue; }
    const [r] = await c.query('INSERT INTO students (tenant_id, reg_id, role, password_hash, must_change_password, name, department, advisor, programme, batch, attendance, year) VALUES (?,?,?,?,0,?,?,?,?,?,?,?)',
      [1, a.reg, a.role, pw, a.name, dept.name, '-', a.role === 'student' ? 'B.Tech' : '-', a.role === 'student' ? '2023-2027' : '-', 85, a.role === 'student' ? 2 : null]);
    const id = r.insertId;
    await c.query('INSERT INTO user_roles (user_id, role) VALUES (?,?)', [id, a.role]);
    await c.query('INSERT INTO user_departments (user_id, department_id) VALUES (?,?)', [id, dept.id]);
    await c.query('INSERT INTO student_profiles (student_id, email, phone, emergency_name, emergency_phone, guardian_phone) VALUES (?,?,?,?,?,?)', [id, `${a.reg.toLowerCase()}@svec.edu.in`, '9876500000', '-', '9876500000', '9876500000']);
    await c.query('INSERT INTO student_xp (student_id, tenant_id, department_id, xp, level, tier, next_xp) VALUES (?,?,?,?,?,?,?)', [id, 1, dept.id, 0, 1, 'Novice', 100]);
    console.log(`added ${a.reg} (${a.role})`);
  }
  await c.end();
  console.log(`\nSign in at http://localhost:5173 with the ID above and password ${PASSWORD}`);
})().catch((e) => { console.error(e.message); process.exit(1); });
