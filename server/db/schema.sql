-- Sri Vasavi LMS schema (MySQL 8, InnoDB, utf8mb4).
-- Multi-tenant: every top-level entity carries tenant_id. Composite indexes lead with the access path used by the API.

CREATE TABLE IF NOT EXISTS tenants (
  id            SMALLINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
  slug          VARCHAR(40)  NOT NULL UNIQUE,
  name          VARCHAR(120) NOT NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS students (
  id             BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
  tenant_id      SMALLINT UNSIGNED NOT NULL,
  reg_id         VARCHAR(24)  NOT NULL,
  role           VARCHAR(16)  NOT NULL DEFAULT 'student',   -- primary (default) role; all held roles live in user_roles
  active         TINYINT(1)   NOT NULL DEFAULT 1,
  year           TINYINT UNSIGNED NULL,
  password_hash  VARCHAR(200) NOT NULL,
  must_change_password TINYINT(1) NOT NULL DEFAULT 0,   -- 1 while the account still has the default password: sign-in works but nothing else until a new one is set
  name           VARCHAR(120) NOT NULL,
  department     VARCHAR(120) NOT NULL,
  advisor        VARCHAR(120) NOT NULL,
  programme      VARCHAR(80)  NOT NULL,
  batch          VARCHAR(40)  NOT NULL,
  attendance     DECIMAL(5,2) NULL DEFAULT NULL,   -- students only; NULL until their first college day has been counted
  created_at     DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP,   -- attendance is counted from this day, unless attendance_from says otherwise
  attendance_from DATE        NULL,                               -- set by the admin: the day attendance starts counting for this student (NULL = the day the account was created)
  deleted_at     DATETIME     NULL,           -- set when the person was deleted: hidden everywhere and locked out, but nothing is erased until they are deleted for good
  deleted_by     BIGINT UNSIGNED NULL,
  deleted_info   VARCHAR(4000) NULL,          -- JSON: whether the account was active, and the subjects they taught (so a restore can hand them back)
  last_login_at  DATETIME     NULL,           -- the last sign-in (the admin's Home counts people who never signed in)
  UNIQUE KEY uq_student_reg (tenant_id, reg_id),
  CONSTRAINT fk_student_tenant FOREIGN KEY (tenant_id) REFERENCES tenants(id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

-- Editable (non-institutional) details, kept apart so profile writes never touch the registrar row.
CREATE TABLE IF NOT EXISTS student_profiles (
  student_id       BIGINT UNSIGNED NOT NULL PRIMARY KEY,
  email            VARCHAR(160) NOT NULL,
  phone            CHAR(10)     NOT NULL,
  emergency_name   VARCHAR(120) NOT NULL,
  emergency_phone  CHAR(10)     NOT NULL,
  guardian_phone   CHAR(10)     NOT NULL,
  bio              VARCHAR(240) NOT NULL DEFAULT '',
  avatar           VARCHAR(40)  NOT NULL DEFAULT 'scholar',   -- preset name, or a 3D clay code (see src/utils/avatar.js)
  anonymous        TINYINT(1)   NOT NULL DEFAULT 0,
  alert_sms        TINYINT(1)   NOT NULL DEFAULT 1,
  alert_email      TINYINT(1)   NOT NULL DEFAULT 1,
  alert_threshold  TINYINT UNSIGNED NOT NULL DEFAULT 78,
  updated_at       TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  CONSTRAINT fk_profile_student FOREIGN KEY (student_id) REFERENCES students(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS courses (
  id          VARCHAR(16)  NOT NULL PRIMARY KEY,
  tenant_id   SMALLINT UNSIGNED NOT NULL,
  code        VARCHAR(16)  NOT NULL,
  title       VARCHAR(160) NOT NULL,
  instructor  VARCHAR(120) NOT NULL,
  department  VARCHAR(80)  NOT NULL,
  hue1        CHAR(7)      NOT NULL,
  hue2        CHAR(7)      NOT NULL,
  glyph       VARCHAR(8)   NOT NULL,
  position    SMALLINT UNSIGNED NOT NULL DEFAULT 0,
  owner_id    BIGINT UNSIGNED NULL,                 -- faculty the subject is assigned to (only they can add content)
  department_id SMALLINT UNSIGNED NULL,
  published   TINYINT(1)   NOT NULL DEFAULT 0,       -- published subjects appear in every student's catalogue and can be enrolled in
  deleted_at  DATETIME     NULL,                     -- set when the subject was deleted: hidden everywhere (and unpublished) but nothing is erased until it is deleted for good
  deleted_by  BIGINT UNSIGNED NULL,
  deleted_info VARCHAR(200) NULL,                    -- JSON: whether it was published, so a restore puts it back as it was
  KEY ix_course_tenant (tenant_id, position),
  KEY ix_course_catalog (tenant_id, published, department, title),
  KEY ix_course_owner (owner_id),
  CONSTRAINT fk_course_tenant FOREIGN KEY (tenant_id) REFERENCES tenants(id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS units (
  id          INT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
  course_id   VARCHAR(16)  NOT NULL,
  position    SMALLINT UNSIGNED NOT NULL,
  title       VARCHAR(200) NOT NULL,
  UNIQUE KEY uq_unit_pos (course_id, position),
  CONSTRAINT fk_unit_course FOREIGN KEY (course_id) REFERENCES courses(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS topics (
  id            VARCHAR(24)  NOT NULL PRIMARY KEY,
  unit_id       INT UNSIGNED NOT NULL,
  course_id     VARCHAR(16)  NOT NULL,           -- denormalised: progress queries avoid a units join
  position      SMALLINT UNSIGNED NOT NULL,
  type          VARCHAR(12)  NOT NULL DEFAULT 'topic',   -- a topic is a titled container; what a student studies lives in topic_items
  title         VARCHAR(200) NOT NULL,
  src           VARCHAR(400) NULL,               -- legacy single-content columns (copied into topic_items by db:migrate, then unused)
  duration_sec  INT UNSIGNED NULL,
  pages         SMALLINT UNSIGNED NULL,
  body          TEXT NULL,
  file_name     VARCHAR(200) NULL,
  file_path     VARCHAR(300) NULL,
  UNIQUE KEY uq_topic_pos (unit_id, position),
  KEY ix_topic_course (course_id),
  CONSTRAINT fk_topic_unit FOREIGN KEY (unit_id) REFERENCES units(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

-- Everything a student studies under one topic: videos, PDFs, notes, assignments and quizzes, in the order the faculty chose.
CREATE TABLE IF NOT EXISTS topic_items (
  id            VARCHAR(24)  NOT NULL PRIMARY KEY,
  topic_id      VARCHAR(24)  NOT NULL,
  course_id     VARCHAR(16)  NOT NULL,
  position      SMALLINT UNSIGNED NOT NULL,
  kind          ENUM('video','material','note','assignment','quiz') NOT NULL,
  title         VARCHAR(200) NOT NULL,
  src           VARCHAR(400) NULL,               -- video: YouTube link or file URL
  duration_sec  INT UNSIGNED NULL,               -- video: faculty-entered; drives the mandatory-watch threshold
  pages         SMALLINT UNSIGNED NULL,
  body          TEXT NULL,                       -- note text / assignment brief
  file_name     VARCHAR(200) NULL,               -- original name of an uploaded PDF
  file_path     VARCHAR(300) NULL,               -- path under STORAGE_DIR
  test_id       VARCHAR(16)  NULL,               -- quiz: the faculty's own quiz (tests.id)
  created_at    DATETIME NULL,                   -- when the content was added (drives the NEW badge); NULL on older content
  updated_at    DATETIME NULL,                   -- last time the content itself was changed (drives the UPDATED badge)
  KEY ix_item_topic (topic_id, position),
  KEY ix_item_course (course_id),
  KEY ix_item_test (test_id),
  CONSTRAINT fk_item_topic FOREIGN KEY (topic_id) REFERENCES topics(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

-- A student's progress on one item (watch time for videos, done for the rest). A topic is done (topic_progress.done) when all its items are.
CREATE TABLE IF NOT EXISTS item_progress (
  student_id    BIGINT UNSIGNED NOT NULL,
  item_id       VARCHAR(24)     NOT NULL,
  topic_id      VARCHAR(24)     NOT NULL,
  course_id     VARCHAR(16)     NOT NULL,
  watched_sec   INT UNSIGNED    NOT NULL DEFAULT 0,
  resume_sec    INT UNSIGNED    NOT NULL DEFAULT 0,
  done          TINYINT(1)      NOT NULL DEFAULT 0,
  updated_at    DATETIME(3)     NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  PRIMARY KEY (student_id, item_id),
  KEY ix_ip_topic (student_id, topic_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

-- A unit a student has opened stays open: adding topics to an earlier unit later lowers its percentage but never locks it again.
CREATE TABLE IF NOT EXISTS unit_unlocks (
  student_id   BIGINT UNSIGNED NOT NULL,
  unit_id      INT UNSIGNED    NOT NULL,
  course_id    VARCHAR(16)     NOT NULL,
  unlocked_at  TIMESTAMP       NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (student_id, unit_id),
  KEY ix_unlock_course (student_id, course_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS enrollments (
  student_id  BIGINT UNSIGNED NOT NULL,
  course_id   VARCHAR(16)     NOT NULL,
  enrolled_at TIMESTAMP       NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (student_id, course_id),
  KEY ix_enroll_course (course_id),
  CONSTRAINT fk_enr_student FOREIGN KEY (student_id) REFERENCES students(id) ON DELETE CASCADE,
  CONSTRAINT fk_enr_course  FOREIGN KEY (course_id)  REFERENCES courses(id)  ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

-- Hot write table (one sync every ~10 s per watching student): primary-key upsert, no secondary-index fan-out beyond one.
CREATE TABLE IF NOT EXISTS topic_progress (
  student_id    BIGINT UNSIGNED NOT NULL,
  topic_id      VARCHAR(24)     NOT NULL,
  course_id     VARCHAR(16)     NOT NULL,
  watched_sec   DECIMAL(8,1)    NOT NULL DEFAULT 0,   -- verified watch time (server-clamped)
  resume_sec    DECIMAL(8,1)    NOT NULL DEFAULT 0,
  done          TINYINT(1)      NOT NULL DEFAULT 0,
  updated_at    TIMESTAMP(3)    NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  PRIMARY KEY (student_id, topic_id),
  KEY ix_progress_course (student_id, course_id, done)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS topic_notes (
  id          BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
  student_id  BIGINT UNSIGNED NOT NULL,
  topic_id    VARCHAR(24)     NOT NULL,
  ts_sec      DECIMAL(8,1)    NOT NULL,
  body        VARCHAR(1000)   NOT NULL,
  created_at  TIMESTAMP       NOT NULL DEFAULT CURRENT_TIMESTAMP,
  KEY ix_note_lookup (student_id, topic_id, ts_sec)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS student_xp (
  student_id   BIGINT UNSIGNED NOT NULL PRIMARY KEY,
  tenant_id    SMALLINT UNSIGNED NOT NULL,
  department_id SMALLINT UNSIGNED NOT NULL DEFAULT 0,   -- leaderboard group: the student's department
  xp           INT UNSIGNED NOT NULL DEFAULT 0,
  xp_videos    INT UNSIGNED NOT NULL DEFAULT 0,
  xp_tests     INT UNSIGNED NOT NULL DEFAULT 0,
  xp_logins    INT UNSIGNED NOT NULL DEFAULT 0,
  xp_badges    INT UNSIGNED NOT NULL DEFAULT 0,
  level        SMALLINT UNSIGNED NOT NULL DEFAULT 1,
  tier         VARCHAR(40) NOT NULL DEFAULT 'Novice',
  next_xp      INT UNSIGNED NOT NULL DEFAULT 100,
  streak_days  SMALLINT UNSIGNED NOT NULL DEFAULT 0,
  best_streak  SMALLINT UNSIGNED NOT NULL DEFAULT 0,
  KEY ix_xp_board (tenant_id, department_id, xp),
  CONSTRAINT fk_xp_student FOREIGN KEY (student_id) REFERENCES students(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS activity_days (
  student_id  BIGINT UNSIGNED NOT NULL,
  day         DATE            NOT NULL,
  logins      TINYINT UNSIGNED NOT NULL DEFAULT 0,
  video_min   SMALLINT UNSIGNED NOT NULL DEFAULT 0,
  tests       TINYINT UNSIGNED NOT NULL DEFAULT 0,
  online_sec  INT UNSIGNED NOT NULL DEFAULT 0,   -- seconds the student was signed in with the app visible (heartbeat based)
  last_ping   DATETIME NULL,
  present     TINYINT(1) NOT NULL DEFAULT 0,     -- online_sec reached the admin threshold: present for the day
  active_sec  INT UNSIGNED NOT NULL DEFAULT 0,   -- verified video seconds (video_min is the rolled-up whole minutes)
  PRIMARY KEY (student_id, day)                      -- clustered: a year of heatmap is one contiguous range scan
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS badges (
  id      SMALLINT UNSIGNED NOT NULL PRIMARY KEY,
  name    VARCHAR(60)  NOT NULL,
  descr   VARCHAR(160) NOT NULL,
  icon    VARCHAR(24)  NOT NULL,
  tone    CHAR(7)      NOT NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS student_badges (
  student_id  BIGINT UNSIGNED   NOT NULL,
  badge_id    SMALLINT UNSIGNED NOT NULL,
  earned_at   TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  level       TINYINT UNSIGNED  NOT NULL DEFAULT 1,   -- the level reached: 1 for a one-time badge, 1-18 for a tiered one (Bronze I ... Legendary III); never goes down
  seen_level  TINYINT UNSIGNED  NOT NULL DEFAULT 0,   -- the level whose unlock the student has already watched (the pop plays while level > seen_level)
  showcase    TINYINT UNSIGNED  NULL,                 -- 1-5: the place of this badge among the (at most 5) the student shows next to their name on the leaderboard; NULL = not shown
  PRIMARY KEY (student_id, badge_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS certificates (
  id            BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
  tenant_id     SMALLINT UNSIGNED NOT NULL,
  student_id    BIGINT UNSIGNED NOT NULL,
  course_id     VARCHAR(16) NULL,
  path_id       VARCHAR(16) NULL,                 -- set for a learning-path certificate (course_id is then empty)
  course_title  VARCHAR(160) NOT NULL,
  instructor    VARCHAR(120) NOT NULL,
  code          VARCHAR(24)  NOT NULL,
  issued_on     DATE NOT NULL,
  UNIQUE KEY uq_cert_code (code),
  UNIQUE KEY uq_cert_student_course (student_id, course_id),
  UNIQUE KEY uq_cert_student_path (student_id, path_id),
  KEY ix_cert_student (student_id, issued_on)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS tests (
  id             VARCHAR(16)  NOT NULL PRIMARY KEY,
  tenant_id      SMALLINT UNSIGNED NOT NULL,
  course_id      VARCHAR(16)  NOT NULL,
  title          VARCHAR(200) NOT NULL,
  status         ENUM('live','upcoming','completed','draft') NOT NULL,   -- draft: being prepared, students cannot see it until the faculty publishes it
  window_label   VARCHAR(80)  NOT NULL,
  duration_sec   INT UNSIGNED NOT NULL,
  min_submit_sec INT UNSIGNED NOT NULL DEFAULT 0,   -- faculty threshold before Submit unlocks
  marks          SMALLINT UNSIGNED NOT NULL,
  custom_bank    TINYINT(1) NOT NULL DEFAULT 0,
  position       SMALLINT UNSIGNED NOT NULL DEFAULT 0,
  closes_at      DATETIME(3) NULL,                  -- UTC; after this moment students can no longer open or continue the quiz
  shuffle_questions TINYINT(1) NOT NULL DEFAULT 1,  -- each student gets the questions in their own order
  target_department_id SMALLINT UNSIGNED NULL,                           -- visibility 'all' only: show the quiz to students of this department only (NULL = every department)
  target_year       TINYINT UNSIGNED NULL,                                -- visibility 'all' only: show the quiz to students of this year of study only (NULL = every year)
  allow_report      TINYINT(1) NOT NULL DEFAULT 0,                       -- 1: students can download their detailed report (answers, correct answers, explanations) after submitting
  created_by        INT UNSIGNED NULL,                                  -- the faculty member (or admin) who published the quiz; NULL on quizzes made before this was recorded
  visibility        ENUM('enrolled','all','selected') NOT NULL DEFAULT 'enrolled', -- enrolled: only students enrolled in the course; all: every student of the college (or of one department / year); selected: only the students listed in test_audience
  questions_per_student SMALLINT UNSIGNED NULL,                           -- NULL: every student gets every question; N: each student gets N questions picked at random from the bank (a different set per student and attempt)
  max_attempts      TINYINT UNSIGNED NOT NULL DEFAULT 1,                -- how many times each student may take the quiz (the best score counts); staff can add extra attempts per student (test_attempt_grants)
  proctored         TINYINT(1) NOT NULL DEFAULT 1,                       -- 1: the camera check, photos and focus rules apply to this quiz; 0: a plain quiz (only counts when the admin lets faculty choose per quiz)
  shuffle_options   TINYINT(1) NOT NULL DEFAULT 0,  -- off: option letters match the faculty's key (A is A for everyone); on: options are shuffled per student
  deleted_at        DATETIME NULL,                                       -- set when the quiz was deleted: students no longer see it, nothing is erased until it is deleted forever
  deleted_by        BIGINT UNSIGNED NULL,
  proctor_custom    VARCHAR(500) NULL,
  question_types    VARCHAR(20) NOT NULL DEFAULT 'mcq',
  created_at        DATETIME NULL DEFAULT CURRENT_TIMESTAMP,                -- when the quiz was made (Sort: Recently created / Oldest first)                   -- the question types this quiz uses (comma list of mcq, tf, typed), within what the admin allows                                   -- faculty "Customise for this quiz": only the values that differ from Global Parameters (JSON); used only while the admin allows it
  KEY ix_test_tenant (tenant_id, position)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS questions (
  id          BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
  test_id     VARCHAR(16) NOT NULL,
  position    SMALLINT UNSIGNED NOT NULL,
  body        VARCHAR(1000) NOT NULL,
  options     JSON NOT NULL,
  answer_idx  TINYINT UNSIGNED NOT NULL,           -- never sent to the browser
  explanation VARCHAR(1000) NULL,                  -- optional: why the answer is right; only in the student's report (when the faculty allows it), never during the exam
  kind        ENUM('mcq','tf','typed') NOT NULL DEFAULT 'mcq', -- multiple choice, true / false (options True, False) or a typed short answer
  accepted    JSON NULL,                           -- typed answer: the answers that count as right; never sent to the browser
  match_case  TINYINT(1) NOT NULL DEFAULT 0,       -- typed answer: capital letters must match
  UNIQUE KEY uq_q_pos (test_id, position)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS test_attempts (
  id             BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
  test_id        VARCHAR(16) NOT NULL,
  student_id     BIGINT UNSIGNED NOT NULL,
  attempt_no     TINYINT UNSIGNED NOT NULL DEFAULT 1,              -- 1 for the first time the student takes the quiz, 2 for the second, ...
  counted        TINYINT(1) NOT NULL DEFAULT 1,                    -- 1 on the attempt whose score counts (the best submitted one); every report and average reads only these rows
  started_at     TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),   -- the server clock is the exam clock
  paper          JSON NOT NULL,                    -- per-student shuffled [{qi, opts:[...]}]
  state          JSON NOT NULL,                    -- [{ans, flag, seen}]
  cur            SMALLINT UNSIGNED NOT NULL DEFAULT 0,
  violations     TINYINT UNSIGNED NOT NULL DEFAULT 0,
  cam_ok         TINYINT(1) NOT NULL DEFAULT 0,
  last_seen_at   TIMESTAMP(3) NULL,                -- the last time the open exam page told the server it was there; coming back after a long gap counts as leaving the exam
  submitted_at   TIMESTAMP(3) NULL,
  reason         ENUM('manual','time','violations') NULL,
  score          SMALLINT UNSIGNED NULL,
  total          SMALLINT UNSIGNED NULL,
  UNIQUE KEY uq_attempt (test_id, student_id, attempt_no),
  KEY ix_attempt_student (student_id, submitted_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

-- Quizzes made for chosen students (visibility 'selected'): the people who may see and take them.
CREATE TABLE IF NOT EXISTS test_audience (
  test_id     VARCHAR(16) NOT NULL,
  student_id  BIGINT UNSIGNED NOT NULL,
  PRIMARY KEY (test_id, student_id),
  KEY ix_audience_student (student_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

-- Extra attempts staff gave one student on top of the quiz's own limit (a lost connection, a broken device, ...).
CREATE TABLE IF NOT EXISTS test_attempt_grants (
  test_id     VARCHAR(16) NOT NULL,
  student_id  BIGINT UNSIGNED NOT NULL,
  extra       SMALLINT NOT NULL DEFAULT 0,                 -- may be negative: staff can also take attempts away (never below what the student has already used)
  granted_by  BIGINT UNSIGNED NULL,
  updated_at  TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (test_id, student_id),
  KEY ix_grant_student (student_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS proctor_events (
  id          BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
  attempt_id  BIGINT UNSIGNED NOT NULL,
  kind        VARCHAR(24)  NOT NULL,
  detail      VARCHAR(160) NOT NULL DEFAULT '',
  at          TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  KEY ix_event_attempt (attempt_id, at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

-- ===== Milestone 2: roles, departments, global parameters =====
CREATE TABLE IF NOT EXISTS departments (
  id         SMALLINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
  tenant_id  SMALLINT UNSIGNED NOT NULL,
  code       VARCHAR(12)  NOT NULL,
  name       VARCHAR(120) NOT NULL,
  UNIQUE KEY uq_dept_code (tenant_id, code)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

-- A user may hold several roles at once (e.g. hod + faculty); the JWT carries the active one.
CREATE TABLE IF NOT EXISTS user_roles (
  user_id  BIGINT UNSIGNED NOT NULL,
  role     VARCHAR(16)     NOT NULL,   -- management | principal | hod | faculty | student | admin
  PRIMARY KEY (user_id, role),
  KEY ix_role_users (role, user_id),
  CONSTRAINT fk_ur_user FOREIGN KEY (user_id) REFERENCES students(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

-- Department scope: students belong to one, faculty to several, HODs to every department they head.
CREATE TABLE IF NOT EXISTS user_departments (
  user_id        BIGINT UNSIGNED   NOT NULL,
  department_id  SMALLINT UNSIGNED NOT NULL,
  PRIMARY KEY (user_id, department_id),
  KEY ix_dept_users (department_id, user_id),
  CONSTRAINT fk_ud_user FOREIGN KEY (user_id) REFERENCES students(id) ON DELETE CASCADE,
  CONSTRAINT fk_ud_dept FOREIGN KEY (department_id) REFERENCES departments(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS settings (
  tenant_id  SMALLINT UNSIGNED NOT NULL,
  skey       VARCHAR(40)  NOT NULL,
  svalue     VARCHAR(200) NOT NULL,
  PRIMARY KEY (tenant_id, skey)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

-- ===== Milestone 3: faculty tooling =====
-- A college day is any day on which at least one student was marked present; attendance % = days present / college days (rolling 60 days).
-- Days the college was closed (declared by the Admin); weekends outside the working week are not listed here.
CREATE TABLE IF NOT EXISTS college_holidays (
  tenant_id  SMALLINT UNSIGNED NOT NULL,
  day        DATE NOT NULL,
  label      VARCHAR(80) NOT NULL DEFAULT '',
  PRIMARY KEY (tenant_id, day)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

-- The college calendar: every working day (the working week minus holidays) from the first account to today, kept in step by attendanceService.
CREATE TABLE IF NOT EXISTS college_days (
  tenant_id  SMALLINT UNSIGNED NOT NULL,
  day        DATE NOT NULL,
  PRIMARY KEY (tenant_id, day)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

-- Suspicious-moment photos from the proctoring HUD. Files live on disk (STORAGE_DIR/proctor/<attempt>/<n>.jpg); only the path is stored.
CREATE TABLE IF NOT EXISTS proctor_captures (
  id          BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
  attempt_id  BIGINT UNSIGNED NOT NULL,
  n           TINYINT UNSIGNED NOT NULL,
  file_path   VARCHAR(300) NOT NULL,
  bytes       INT UNSIGNED NOT NULL,
  reason      VARCHAR(60)  NOT NULL,
  at          TIMESTAMP    NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE KEY uq_capture (attempt_id, n),
  KEY ix_capture_at (at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

-- ===== Milestone 4: messaging, documents, notice board =====
CREATE TABLE IF NOT EXISTS messages (
  id             BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
  tenant_id      SMALLINT UNSIGNED NOT NULL,
  sender_id      BIGINT UNSIGNED NOT NULL,
  category       ENUM('message','memo','directive','circular') NOT NULL DEFAULT 'message',
  subject        VARCHAR(200) NOT NULL,
  body           TEXT NOT NULL,
  file_name      VARCHAR(200) NULL,
  file_path      VARCHAR(300) NULL,
  created_at     TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  KEY ix_msg_sender (sender_id, created_at),
  KEY ix_msg_tenant (tenant_id, created_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

-- Audience is stored as rules, not per-recipient rows (no fan-out for 35k students). A rule matches a person when ALL its set columns match.
CREATE TABLE IF NOT EXISTS message_targets (
  id          BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
  message_id  BIGINT UNSIGNED NOT NULL,
  user_id     BIGINT UNSIGNED NULL,
  role        VARCHAR(16) NULL,
  dept_id     SMALLINT UNSIGNED NULL,
  KEY ix_target_user (user_id),
  KEY ix_target_role (role, dept_id),
  KEY ix_target_msg (message_id),
  CONSTRAINT fk_target_msg FOREIGN KEY (message_id) REFERENCES messages(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS message_reads (
  user_id     BIGINT UNSIGNED NOT NULL,
  message_id  BIGINT UNSIGNED NOT NULL,
  read_at     TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (user_id, message_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

-- One-off times the admin's Home needs to remember, e.g. 'proctor_backup' = the last time the proctoring photo backup was downloaded.
CREATE TABLE IF NOT EXISTS admin_marks (
  tenant_id   SMALLINT UNSIGNED NOT NULL,
  mark        VARCHAR(40)       NOT NULL,
  at          DATETIME          NOT NULL,
  PRIMARY KEY (tenant_id, mark)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS notices (
  id          BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
  tenant_id   SMALLINT UNSIGNED NOT NULL,
  author_id   BIGINT UNSIGNED NOT NULL,
  category    ENUM('event','extracurricular','academic','circular') NOT NULL,
  title       VARCHAR(200) NOT NULL,
  body        TEXT NOT NULL,
  pinned      TINYINT(1) NOT NULL DEFAULT 0,
  created_at  TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  KEY ix_notice_board (tenant_id, pinned, created_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

-- ===== Milestone 5: admin-built dashboards =====
CREATE TABLE IF NOT EXISTS ui_layouts (
  tenant_id   SMALLINT UNSIGNED NOT NULL,
  role        VARCHAR(16) NOT NULL,
  layout      JSON NOT NULL,                 -- ordered list of widgets
  updated_at  TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (tenant_id, role)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

-- ===== Advanced admin UI control =====
-- Roles are data: the six built-in roles plus any role the admin adds later (custom roles are page-driven: their screens come from builder pages).
CREATE TABLE IF NOT EXISTS roles (
  tenant_id  SMALLINT UNSIGNED NOT NULL,
  role_key   VARCHAR(16) NOT NULL,
  label      VARCHAR(60) NOT NULL,
  builtin    TINYINT(1)  NOT NULL DEFAULT 0,
  PRIMARY KEY (tenant_id, role_key)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

-- Custom tabs/pages designed in the builder.
CREATE TABLE IF NOT EXISTS ui_pages (
  id          INT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
  tenant_id   SMALLINT UNSIGNED NOT NULL,
  slug        VARCHAR(40)  NOT NULL,
  title       VARCHAR(80)  NOT NULL,
  icon        VARCHAR(24)  NOT NULL DEFAULT 'file',
  layout      JSON NOT NULL,
  published   TINYINT(1) NOT NULL DEFAULT 0,
  created_at  TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at  TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  UNIQUE KEY uq_page_slug (tenant_id, slug)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS ui_page_roles (
  page_id   INT UNSIGNED NOT NULL,
  role_key  VARCHAR(16) NOT NULL,
  PRIMARY KEY (page_id, role_key),
  KEY ix_pagerole_role (role_key),
  CONSTRAINT fk_pr_page FOREIGN KEY (page_id) REFERENCES ui_pages(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

-- Per-role control of every tab (built-in or custom): label, icon, order, visibility.
CREATE TABLE IF NOT EXISTS ui_nav_overrides (
  tenant_id  SMALLINT UNSIGNED NOT NULL,
  role_key   VARCHAR(16) NOT NULL,
  item_key   VARCHAR(48) NOT NULL,
  label      VARCHAR(60) NULL,
  icon       VARCHAR(24) NULL,
  position   SMALLINT NULL,
  visible    TINYINT(1) NOT NULL DEFAULT 1,
  PRIMARY KEY (tenant_id, role_key, item_key)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

-- Screen components (parts of built-in pages) hidden for a role. Only hidden ones are stored.
CREATE TABLE IF NOT EXISTS ui_blocks_hidden (
  tenant_id  SMALLINT UNSIGNED NOT NULL,
  role_key   VARCHAR(16) NOT NULL,
  block_key  VARCHAR(48) NOT NULL,
  PRIMARY KEY (tenant_id, role_key, block_key)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

-- Admin-made changes to built-in screen components: order, fluid width and optional replacement widgets (per role).
CREATE TABLE IF NOT EXISTS ui_block_layout (
  tenant_id  SMALLINT UNSIGNED NOT NULL,
  role_key   VARCHAR(16) NOT NULL,
  block_key  VARCHAR(48) NOT NULL,
  position   INT NULL,
  size_pref  DECIMAL(5,2) NULL,
  size_min   SMALLINT UNSIGNED NULL,
  size_max   SMALLINT UNSIGNED NULL,
  layout     JSON NULL,
  PRIMARY KEY (tenant_id, role_key, block_key)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

-- Sessions cut early (account deactivated, password reset or changed, account deleted). See src/config/revocation.js.
-- No foreign key on purpose: the row of a deleted account must outlive it so its token stays refused.
CREATE TABLE IF NOT EXISTS user_revocations (
  user_id     BIGINT UNSIGNED NOT NULL PRIMARY KEY,
  revoked_at  BIGINT UNSIGNED NOT NULL,
  blocked     TINYINT(1) NOT NULL DEFAULT 0
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

-- Students assigned to a faculty member by an HOD (bulk upload or by hand). The faculty member sees their progress.
CREATE TABLE IF NOT EXISTS faculty_students (
  faculty_id   BIGINT UNSIGNED NOT NULL,
  student_id   BIGINT UNSIGNED NOT NULL,
  assigned_by  BIGINT UNSIGNED NULL,
  created_at   TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (faculty_id, student_id),
  KEY ix_fs_student (student_id),
  CONSTRAINT fk_fs_faculty FOREIGN KEY (faculty_id) REFERENCES students(id) ON DELETE CASCADE,
  CONSTRAINT fk_fs_student FOREIGN KEY (student_id) REFERENCES students(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS form_submissions (
  id          BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
  tenant_id   SMALLINT UNSIGNED NOT NULL,
  target      VARCHAR(60) NOT NULL,          -- page:<slug> or home:<role>
  user_id     BIGINT UNSIGNED NOT NULL,
  data        JSON NOT NULL,
  created_at  TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  KEY ix_sub_target (tenant_id, target, created_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

-- Departments a notice is meant for. No rows = the whole college; otherwise only people of those departments (and its author / leadership) see it.
CREATE TABLE IF NOT EXISTS notice_departments (
  notice_id      BIGINT UNSIGNED   NOT NULL,
  department_id  SMALLINT UNSIGNED NOT NULL,
  PRIMARY KEY (notice_id, department_id),
  KEY ix_nd_dept (department_id),
  CONSTRAINT fk_nd_notice FOREIGN KEY (notice_id) REFERENCES notices(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

-- The Admin's certificate design (wording, colours, border, logo...) as JSON; see src/services/certificateTemplateService.js.
CREATE TABLE IF NOT EXISTS certificate_templates (
  tenant_id   SMALLINT UNSIGNED NOT NULL PRIMARY KEY,
  config      JSON NOT NULL,
  updated_at  TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

-- Learning paths: a named bundle of published courses with one progress figure and one certificate.
CREATE TABLE IF NOT EXISTS learning_paths (
  id           VARCHAR(16)  NOT NULL PRIMARY KEY,
  tenant_id    SMALLINT UNSIGNED NOT NULL,
  title        VARCHAR(160) NOT NULL,
  description  VARCHAR(400) NOT NULL DEFAULT '',
  owner_id     BIGINT UNSIGNED NOT NULL,
  published    TINYINT(1) NOT NULL DEFAULT 0,
  created_at   TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  KEY ix_path_tenant (tenant_id, published),
  KEY ix_path_owner (owner_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS learning_path_courses (
  path_id    VARCHAR(16) NOT NULL,
  course_id  VARCHAR(16) NOT NULL,
  position   SMALLINT UNSIGNED NOT NULL,
  PRIMARY KEY (path_id, course_id),
  KEY ix_lpc_course (course_id),
  CONSTRAINT fk_lpc_path FOREIGN KEY (path_id) REFERENCES learning_paths(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

-- Topic feedback: 1-5 stars and an optional "what confused you". One row per student per topic (changing your mind updates it).
CREATE TABLE IF NOT EXISTS topic_feedback (
  student_id  BIGINT UNSIGNED NOT NULL,
  topic_id    VARCHAR(24)     NOT NULL,
  course_id   VARCHAR(16)     NOT NULL,
  rating      TINYINT UNSIGNED NOT NULL,
  confused    VARCHAR(400)    NOT NULL DEFAULT '',
  created_at  TIMESTAMP       NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at  TIMESTAMP       NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (student_id, topic_id),
  KEY ix_fb_course (course_id, topic_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

-- When a person last opened the notice board: notices newer than this (and not their own) are the "unread" count on the menu.
CREATE TABLE IF NOT EXISTS notice_seen (
  user_id  BIGINT UNSIGNED NOT NULL PRIMARY KEY,
  seen_at  TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

-- How badges look (NEW, Updated, Live now ...), set by the admin under Badges. One JSON document per college; missing values use the built-in defaults.
CREATE TABLE IF NOT EXISTS badge_theme (
  tenant_id   SMALLINT UNSIGNED NOT NULL PRIMARY KEY,
  config      JSON NOT NULL,
  updated_at  TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
