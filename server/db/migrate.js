// Applies db/schema.sql. Idempotent (CREATE TABLE IF NOT EXISTS). Creates the database when the account may.
// Then brings a database created by an earlier version up to date (each step checks first, so re-running is safe).
const fs = require('fs');
const path = require('path');
const mysql = require('mysql2/promise');
const env = require('../src/config/env');

(async () => {
  const conn = await mysql.createConnection({ host: env.db.host, port: env.db.port, user: env.db.user, password: env.db.password, ssl: env.db.ssl, multipleStatements: true });
  // hosted databases come with their database already created and the account may not create one: then USE below decides
  try { await conn.query(`CREATE DATABASE IF NOT EXISTS \`${env.db.database}\` CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci`); } catch (e) { console.warn(`  create database skipped: ${e.message}`); }
  await conn.query(`USE \`${env.db.database}\``);
  await conn.query(fs.readFileSync(path.join(__dirname, 'schema.sql'), 'utf8'));

  const has = async (table, column) => {
    const [r] = await conn.query('SELECT 1 FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = ? AND TABLE_NAME = ? AND COLUMN_NAME = ?', [env.db.database, table, column]);
    return r.length > 0;
  };
  const step = async (label, fn) => { try { await fn(); } catch (e) { console.warn(`  ${label}: ${e.message}`); } };

  // a deleted account's revocation row must survive it, so the old foreign key goes
  try { await conn.query('ALTER TABLE user_revocations DROP FOREIGN KEY fk_revoke_user'); } catch { /* already gone */ }
  // avatars were a four-value ENUM; they can now also be a 3D clay code
  await step('avatar column', () => conn.query("ALTER TABLE student_profiles MODIFY avatar VARCHAR(40) NOT NULL DEFAULT 'scholar'"));

  // Sections are gone: students belong to departments only, and courses are enrolled in, not delivered to a section.
  if (await has('student_xp', 'section')) {
    await step('xp department', async () => {
      await conn.query('ALTER TABLE student_xp ADD COLUMN department_id SMALLINT UNSIGNED NOT NULL DEFAULT 0 AFTER tenant_id');
      await conn.query('UPDATE student_xp x SET x.department_id = COALESCE((SELECT MIN(ud.department_id) FROM user_departments ud WHERE ud.user_id = x.student_id), 0)');
      await conn.query('ALTER TABLE student_xp DROP INDEX ix_xp_board, DROP COLUMN section, ADD KEY ix_xp_board (tenant_id, department_id, xp)');
    });
  }
  if (await has('students', 'section')) await step('students.section', () => conn.query('ALTER TABLE students DROP INDEX ix_student_section, DROP COLUMN section'));
  if (await has('message_targets', 'section')) await step('message_targets.section', () => conn.query('ALTER TABLE message_targets DROP COLUMN section'));
  if (!(await has('courses', 'published'))) {
    await step('courses.published', async () => {
      await conn.query('ALTER TABLE courses ADD COLUMN published TINYINT(1) NOT NULL DEFAULT 0');
      await conn.query('UPDATE courses SET published = 1'); // everything that existed was already in use, so it stays available
    });
  }
  await conn.query('DROP TABLE IF EXISTS user_sections, sections, course_sections');
  // enrolments carry a date, so the analytics can show enrolments over time
  if (!(await has('topic_items', 'created_at'))) await step('topic_items.created_at', () => conn.query('ALTER TABLE topic_items ADD COLUMN created_at DATETIME NULL'));
  if (!(await has('topic_items', 'updated_at'))) await step('topic_items.updated_at', () => conn.query('ALTER TABLE topic_items ADD COLUMN updated_at DATETIME NULL'));
  if (!(await has('enrollments', 'enrolled_at'))) await step('enrolled_at', () => conn.query('ALTER TABLE enrollments ADD COLUMN enrolled_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP'));

  // Topics became containers: what used to be one video / PDF / note per topic is now the first item of that topic (same id, so old
  // progress, notes and file paths keep working). Runs once: it is skipped as soon as the old type column no longer holds content types.
  await step('topics.type', () => conn.query("ALTER TABLE topics MODIFY type VARCHAR(12) NOT NULL DEFAULT 'topic'"));
  const [[legacy]] = await conn.query("SELECT COUNT(*) AS n FROM topics WHERE type <> 'topic'");
  if (legacy.n > 0) {
    await step('topic items', async () => {
      await conn.query(`INSERT IGNORE INTO topic_items (id, topic_id, course_id, position, kind, title, src, duration_sec, pages, body, file_name, file_path)
                        SELECT id, id, course_id, 0, type, title, src, duration_sec, pages, body, file_name, file_path FROM topics WHERE type <> 'topic'`);
      await conn.query(`INSERT IGNORE INTO item_progress (student_id, item_id, topic_id, course_id, watched_sec, resume_sec, done, updated_at)
                        SELECT student_id, topic_id, topic_id, course_id, watched_sec, resume_sec, done, updated_at FROM topic_progress`);
      await conn.query("UPDATE topics SET type = 'topic'");
    });
  }
  // the paged catalogue reads published courses in department and title order: this index serves it without sorting every course
  {
    const [idx] = await conn.query("SELECT 1 FROM information_schema.STATISTICS WHERE TABLE_SCHEMA = ? AND TABLE_NAME = 'courses' AND INDEX_NAME = 'ix_course_catalog'", [env.db.database]);
    if (!idx.length) await step('courses catalogue index', () => conn.query('ALTER TABLE courses ADD KEY ix_course_catalog (tenant_id, published, department, title)'));
  }
  // quizzes can close at a chosen date and time
  if (!(await has('tests', 'closes_at'))) await step('tests.closes_at', () => conn.query('ALTER TABLE tests ADD COLUMN closes_at DATETIME(3) NULL'));

  if (!(await has('tests', 'target_department_id'))) await step('tests.target_department_id', () => conn.query('ALTER TABLE tests ADD COLUMN target_department_id SMALLINT UNSIGNED NULL'));
  if (!(await has('tests', 'target_year'))) await step('tests.target_year', () => conn.query('ALTER TABLE tests ADD COLUMN target_year TINYINT UNSIGNED NULL'));
  if (!(await has('tests', 'allow_report'))) await step('tests.allow_report', () => conn.query('ALTER TABLE tests ADD COLUMN allow_report TINYINT(1) NOT NULL DEFAULT 0'));
  if (!(await has('questions', 'explanation'))) await step('questions.explanation', () => conn.query('ALTER TABLE questions ADD COLUMN explanation VARCHAR(1000) NULL'));
  if (!(await has('tests', 'created_by'))) await step('tests.created_by', () => conn.query('ALTER TABLE tests ADD COLUMN created_by INT UNSIGNED NULL'));
  if (!(await has('tests', 'visibility'))) await step('tests.visibility', () => conn.query("ALTER TABLE tests ADD COLUMN visibility ENUM('enrolled','all') NOT NULL DEFAULT 'enrolled'"));
  if (!(await has('tests', 'shuffle_questions'))) await step('quiz shuffle', () => conn.query('ALTER TABLE tests ADD COLUMN shuffle_questions TINYINT(1) NOT NULL DEFAULT 1, ADD COLUMN shuffle_options TINYINT(1) NOT NULL DEFAULT 0'));
  // units a student could already open stay open (from now on adding content never locks them)
  await step('unit unlocks', async () => {
    const [[c]] = await conn.query('SELECT COUNT(*) AS n FROM unit_unlocks');
    if (c.n === 0) await conn.query(`INSERT IGNORE INTO unit_unlocks (student_id, unit_id, course_id)
      SELECT e.student_id, u.id, u.course_id FROM enrollments e JOIN units u ON u.course_id = e.course_id WHERE u.position = 0`);
  });

  if (!(await has('students', 'must_change_password'))) await step('must_change_password', () => conn.query('ALTER TABLE students ADD COLUMN must_change_password TINYINT(1) NOT NULL DEFAULT 0 AFTER password_hash'));

  // attendance is counted from the day an account was created; accounts that already exist count from their first activity (or from today when they have none)
  if (!(await has('students', 'created_at'))) {
    await step('students.created_at', async () => {
      await conn.query('ALTER TABLE students ADD COLUMN created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP');
      await conn.query('UPDATE students s SET s.created_at = COALESCE((SELECT MIN(a.day) FROM activity_days a WHERE a.student_id = s.id), NOW())');
    });
  }
  // only students have attendance and a guardian: nobody else carries a figure or a placeholder number
  await step('attendance nullable', () => conn.query('ALTER TABLE students MODIFY attendance DECIMAL(5,2) NULL DEFAULT NULL'));
  await step('non-students: no attendance, no guardian', async () => {
    await conn.query("UPDATE students s SET s.attendance = NULL WHERE NOT EXISTS (SELECT 1 FROM user_roles r WHERE r.user_id = s.id AND r.role = 'student')");
    await conn.query("UPDATE student_profiles p SET p.guardian_phone = '' WHERE NOT EXISTS (SELECT 1 FROM user_roles r WHERE r.user_id = p.student_id AND r.role = 'student')");
  });

  if (!(await has('certificates', 'path_id'))) await step('certificates.path_id', () => conn.query('ALTER TABLE certificates ADD COLUMN path_id VARCHAR(16) NULL AFTER course_id, ADD UNIQUE KEY uq_cert_student_path (student_id, path_id)'));

  // quizzes can be made for chosen students, with a limit on how many times each student may take them (the best score counts)
  {
    const [[vis]] = await conn.query("SELECT COLUMN_TYPE AS t FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = ? AND TABLE_NAME = 'tests' AND COLUMN_NAME = 'visibility'", [env.db.database]);
    if (vis && !String(vis.t).includes('selected')) await step('tests.visibility selected', () => conn.query("ALTER TABLE tests MODIFY visibility ENUM('enrolled','all','selected') NOT NULL DEFAULT 'enrolled'"));
  }
  {
    const [[st]] = await conn.query("SELECT COLUMN_TYPE AS t FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = ? AND TABLE_NAME = 'tests' AND COLUMN_NAME = 'status'", [env.db.database]);
    if (st && !String(st.t).includes('draft')) await step('tests.status draft', () => conn.query("ALTER TABLE tests MODIFY status ENUM('live','upcoming','completed','draft') NOT NULL"));
    const [[ex]] = await conn.query("SELECT COLUMN_TYPE AS t FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = ? AND TABLE_NAME = 'test_attempt_grants' AND COLUMN_NAME = 'extra'", [env.db.database]);
    if (ex && /unsigned/i.test(String(ex.t))) await step('grants.extra signed', () => conn.query('ALTER TABLE test_attempt_grants MODIFY extra SMALLINT NOT NULL DEFAULT 0'));
  }
  if (!(await has('tests', 'questions_per_student'))) await step('tests.questions_per_student', () => conn.query('ALTER TABLE tests ADD COLUMN questions_per_student SMALLINT UNSIGNED NULL'));
  if (!(await has('tests', 'proctored'))) await step('tests.proctored', () => conn.query('ALTER TABLE tests ADD COLUMN proctored TINYINT(1) NOT NULL DEFAULT 1'));
  // proctoring choices: the old "faculty choose per quiz" and "new quizzes start proctored" settings become the three allowed choices and a default (each college once; a college that
  // had faculty choosing offers all three, one that did not offers only what its default was). The old rows stay in the table, unused.
  await step('proctor modes', async () => {
    const [tenants] = await conn.query('SELECT id FROM tenants');
    for (const t of tenants) {
      const [[done]] = await conn.query("SELECT COUNT(*) AS n FROM settings WHERE tenant_id = ? AND skey = 'proctor_allow_full'", [t.id]);
      if (done.n) continue;
      const [old] = await conn.query("SELECT skey, svalue FROM settings WHERE tenant_id = ? AND skey IN ('proctor_per_quiz', 'proctor_default')", [t.id]);
      const get = (k, d) => { const r = old.find((x) => x.skey === k); return r ? Number(r.svalue) : d; };
      const perQuiz = get('proctor_per_quiz', 1), dflt = get('proctor_default', 1);
      const rows = { proctor_allow_off: perQuiz || !dflt ? 1 : 0, proctor_allow_warn: perQuiz ? 1 : 0, proctor_allow_full: perQuiz || dflt ? 1 : 0, proctor_default_mode: dflt ? 1 : 0 };
      if (!perQuiz) await conn.query('UPDATE tests SET proctored = ? WHERE tenant_id = ?', [dflt ? 1 : 0, t.id]); // every quiz followed the default then; now each keeps its own choice, so make it say so
      for (const [k, v] of Object.entries(rows)) await conn.query('INSERT INTO settings (tenant_id, skey, svalue) VALUES (?,?,?) ON DUPLICATE KEY UPDATE svalue = VALUES(svalue)', [t.id, k, String(v)]);
    }
  });
  if (!(await has('tests', 'max_attempts'))) await step('tests.max_attempts', () => conn.query('ALTER TABLE tests ADD COLUMN max_attempts TINYINT UNSIGNED NOT NULL DEFAULT 1'));
  if (!(await has('test_attempts', 'attempt_no'))) {
    await step('test_attempts.attempt_no', () => conn.query('ALTER TABLE test_attempts ADD COLUMN attempt_no TINYINT UNSIGNED NOT NULL DEFAULT 1 AFTER student_id, ADD COLUMN counted TINYINT(1) NOT NULL DEFAULT 1 AFTER attempt_no, DROP INDEX uq_attempt, ADD UNIQUE KEY uq_attempt (test_id, student_id, attempt_no)'));
  }

  // the exam page pings the server while it is open, so closing it and coming back later can be told apart from staying on it (attempts already open start with no ping)
  if (!(await has('test_attempts', 'last_seen_at'))) await step('test_attempts.last_seen_at', () => conn.query('ALTER TABLE test_attempts ADD COLUMN last_seen_at TIMESTAMP(3) NULL AFTER cam_ok'));

  // deleting a subject hides it (restorable from Deleted subjects) instead of erasing it
  if (!(await has('courses', 'deleted_at'))) await step('courses.deleted_at', () => conn.query('ALTER TABLE courses ADD COLUMN deleted_at DATETIME NULL, ADD COLUMN deleted_by BIGINT UNSIGNED NULL, ADD COLUMN deleted_info VARCHAR(200) NULL'));

  // deleting a person hides and locks them (restorable from the Deleted users tab) instead of erasing them
  // achievement badges have levels (Bronze I ... Legendary III); badges that were already earned count as level 1 and need no celebration
  if (!(await has('student_badges', 'level'))) await step('student_badges.level', () => conn.query('ALTER TABLE student_badges ADD COLUMN level TINYINT UNSIGNED NOT NULL DEFAULT 1, ADD COLUMN seen_level TINYINT UNSIGNED NOT NULL DEFAULT 1').then(() => conn.query('ALTER TABLE student_badges ALTER COLUMN seen_level SET DEFAULT 0')));
  // the badges a student chooses to show next to their name (at most 5, in an order they pick)
  if (!(await has('student_badges', 'showcase'))) await step('student_badges.showcase', () => conn.query('ALTER TABLE student_badges ADD COLUMN showcase TINYINT UNSIGNED NULL'));
  if (!(await has('students', 'attendance_from'))) await step('students.attendance_from', () => conn.query('ALTER TABLE students ADD COLUMN attendance_from DATE NULL'));
  if (!(await has('students', 'deleted_at'))) await step('students.deleted_at', () => conn.query('ALTER TABLE students ADD COLUMN deleted_at DATETIME NULL, ADD COLUMN deleted_by BIGINT UNSIGNED NULL, ADD COLUMN deleted_info VARCHAR(4000) NULL'));
  // deleting a quiz hides it (restorable from the Deleted tab on the Quizzes page) instead of erasing it
  if (!(await has('tests', 'deleted_at'))) await step('tests.deleted_at', () => conn.query('ALTER TABLE tests ADD COLUMN deleted_at DATETIME NULL, ADD COLUMN deleted_by BIGINT UNSIGNED NULL'));
  // a quiz's own proctoring rules (faculty "Customise for this quiz"): only the values that differ from Global Parameters, as JSON
  if (!(await has('tests', 'proctor_custom'))) await step('tests.proctor_custom', () => conn.query('ALTER TABLE tests ADD COLUMN proctor_custom VARCHAR(500) NULL'));
  // when each person last signed in (the admin's Home: "never signed in"). People who already exist get the last day they were seen (students), or the day
  // their account was made when they have set their own password (staff), so the count does not start out with everyone in it.
  if (!(await has('students', 'last_login_at'))) {
    await step('students.last_login_at', () => conn.query('ALTER TABLE students ADD COLUMN last_login_at DATETIME NULL'));
    await step('last_login_at backfill', () => conn.query('UPDATE students s SET s.last_login_at = COALESCE((SELECT MAX(a.day) FROM activity_days a WHERE a.student_id = s.id AND a.logins > 0), IF(s.must_change_password = 0 AND NOT EXISTS (SELECT 1 FROM user_roles r WHERE r.user_id = s.id AND r.role = \'student\'), s.created_at, NULL))'));
  }

  // question types: true / false and typed answers beside multiple choice; each quiz says which types it uses
  if (!(await has('questions', 'kind'))) await step('questions.kind', () => conn.query("ALTER TABLE questions ADD COLUMN kind ENUM('mcq','tf','typed') NOT NULL DEFAULT 'mcq', ADD COLUMN accepted JSON NULL, ADD COLUMN match_case TINYINT(1) NOT NULL DEFAULT 0"));
  if (!(await has('tests', 'question_types'))) await step('tests.question_types', () => conn.query("ALTER TABLE tests ADD COLUMN question_types VARCHAR(20) NOT NULL DEFAULT 'mcq'"));
  // when a quiz was made (sorting by Recently created). Quizzes that already exist get the start of their first attempt, or the moment of this update.
  if (!(await has('tests', 'created_at'))) {
    await step('tests.created_at', () => conn.query('ALTER TABLE tests ADD COLUMN created_at DATETIME NULL'));
    await step('tests.created_at backfill', () => conn.query('UPDATE tests t SET t.created_at = COALESCE((SELECT MIN(a.started_at) FROM test_attempts a WHERE a.test_id = t.id), NOW())'));
    await step('tests.created_at default', () => conn.query('ALTER TABLE tests MODIFY created_at DATETIME NULL DEFAULT CURRENT_TIMESTAMP'));
  }

  await conn.end();
  console.log(`Schema applied to ${env.db.database}`);
})().catch((e) => { console.error(e); process.exit(1); });
