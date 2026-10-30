// Wipes EVERY row of EVERY table (and the uploaded files) and leaves only what the app needs to start:
// the college, the built-in roles, the departments, the global parameters, the badge catalogue and ONE admin who also holds Faculty.
//   npm run seed:clean -w server            (default account: T-CSE-248 / Srivasavi@123, asked to change the password at first sign-in)
// Refuses to run against a database that is not on this machine. Never run it on data you want to keep.
const fs = require('fs');
const fsp = require('fs/promises');
const path = require('path');
const mysql = require('mysql2/promise');
const env = require('../src/config/env');
const { hash } = require('../src/utils/password');

const ADMIN = { regId: process.env.CLEAN_ADMIN_ID || 'T-CSE-248', name: process.env.CLEAN_ADMIN_NAME || 'Test Admin', roles: ['admin', 'faculty'], depts: ['CSE', 'IT'] };
const PASSWORD = process.env.CLEAN_ADMIN_PASSWORD || 'Srivasavi@123';

const DEPTS = [['CSE', 'Computer Science & Engineering'], ['IT', 'Information Technology'], ['ECE', 'Electronics & Communication Engineering'], ['EEE', 'Electrical & Electronics Engineering'], ['MECH', 'Mechanical Engineering'], ['CIVIL', 'Civil Engineering'], ['AIML', 'Artificial Intelligence & Machine Learning'], ['DS', 'Data Science']];
const ROLES = [['management', 'Management'], ['principal', 'Principal'], ['hod', 'Head of Department'], ['faculty', 'Faculty'], ['student', 'Student'], ['admin', 'Admin']];
const BADGES = [
  [1, 'First Light', 'Completed your first unit', 'sparkles', '#f2a541'], [2, 'Unskippable', '50 videos watched to 90%+', 'video', '#8e7cf0'], [3, 'Streak Keeper', '21-day learning streak', 'flame', '#ee6b4d'],
  [4, 'Clean Proctor', '5 exams with zero violations', 'shield', '#3fae8c'], [5, 'Course Finisher', 'Finished a whole course', 'award', '#e2a33a'], [6, 'Top of Department', 'Rank #1 for a week', 'trophy', '#d9a441'],
  [7, 'Night Owl', '30 sessions after 10 PM', 'star', '#5b6fd6'], [8, 'Centurion', '100-day streak', 'zap', '#e5484d'],
];

(async () => {
  if (!['127.0.0.1', 'localhost', '::1'].includes(env.db.host)) throw new Error(`Refusing to wipe ${env.db.host}: this script only runs against a local database`);
  const conn = await mysql.createConnection({ host: env.db.host, port: env.db.port, user: env.db.user, password: env.db.password, database: env.db.database, ssl: env.db.ssl, multipleStatements: true });
  const run = (sql, p = []) => conn.execute(sql, p);

  const [tables] = await conn.query('SHOW TABLES');
  await conn.query('SET FOREIGN_KEY_CHECKS=0');
  for (const t of tables.map((r) => Object.values(r)[0])) await conn.query(`TRUNCATE TABLE \`${t}\``);
  await conn.query('SET FOREIGN_KEY_CHECKS=1');

  // ids start high so a sign-in token left in a browser from the old data can never match the new account
  await conn.query('ALTER TABLE students AUTO_INCREMENT = 100000');
  await run('INSERT INTO tenants (id, slug, name) VALUES (1, ?, ?)', ['veda', 'Sri Vasavi Engineering College']);
  for (const [k, l] of ROLES) await run('INSERT INTO roles (tenant_id, role_key, label, builtin) VALUES (1,?,?,1)', [k, l]);
  const deptId = {};
  for (const [code, name] of DEPTS) { const [r] = await run('INSERT INTO departments (tenant_id, code, name) VALUES (1,?,?)', [code, name]); deptId[code] = r.insertId; }
  for (const [k, v] of [['video_threshold_pct', '90'], ['unit_unlock_pct', '90'], ['attendance_threshold_pct', '75'], ['attendance_min_minutes', '10']]) await run('INSERT INTO settings (tenant_id, skey, svalue) VALUES (1,?,?)', [k, v]);
  for (const b of BADGES) await run('INSERT INTO badges (id, name, descr, icon, tone) VALUES (?,?,?,?,?)', b);

  // the one account: Admin + Faculty in CSE and IT, on the default password (it must be replaced at first sign-in)
  const [u] = await run(
    `INSERT INTO students (tenant_id, reg_id, role, password_hash, must_change_password, name, department, advisor, programme, batch, attendance, year) VALUES (1,?,?,?,1,?,?,'-','-','-',0,NULL)`,
    [ADMIN.regId, ADMIN.roles[0], await hash(PASSWORD), ADMIN.name, DEPTS.find((d) => d[0] === ADMIN.depts[0])[1]]);
  for (const r of ADMIN.roles) await run('INSERT INTO user_roles (user_id, role) VALUES (?,?)', [u.insertId, r]);
  for (const d of ADMIN.depts) await run('INSERT INTO user_departments (user_id, department_id) VALUES (?,?)', [u.insertId, deptId[d]]);
  await run('INSERT INTO student_profiles (student_id, email, phone, emergency_name, emergency_phone, guardian_phone) VALUES (?,?,?,?,?,?)',
    [u.insertId, `${ADMIN.regId.toLowerCase()}@svec.edu.in`, '0000000000', '-', '0000000000', '0000000000']);
  await conn.end();

  // uploaded study PDFs, message attachments, proctoring photos and form uploads of the test data
  let files = 0;
  for (const dir of ['documents', 'materials', 'proctor', 'uploads']) {
    const abs = path.join(env.storageDir, dir);
    if (!fs.existsSync(abs)) continue;
    for (const f of await fsp.readdir(abs)) { await fsp.rm(path.join(abs, f), { recursive: true, force: true }); files++; }
  }
  console.log(`Database is empty except: 1 college, ${ROLES.length} roles, ${DEPTS.length} departments, global parameters, ${BADGES.length} badges and the account ${ADMIN.regId} (${ADMIN.roles.join(' + ')}; ${ADMIN.depts.join(', ')}). Removed ${files} stored file(s) or folder(s).`);
  console.log(`Sign in as ${ADMIN.regId} with ${PASSWORD} - you will be asked to choose a new password.`);
})().catch((e) => { console.error(e.message); process.exit(1); });
