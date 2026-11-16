// Seeds one tenant, the demo student + faculty, course catalogue, tests, badges and a year of activity.
// Safe to re-run: it truncates seed-owned tables first. Never run against production data.
const mysql = require('mysql2/promise');
const env = require('../src/config/env');
const { hash } = require('../src/utils/password');
const { mulberry32, hashStr } = require('../src/utils/prng');

const DEMO_PASSWORD = process.env.DEMO_PASSWORD || 'veda@123';

const TV = 'https://test-videos.co.uk/vids/';
const CLIPS = [
  [`${TV}bigbuckbunny/mp4/h264/360/Big_Buck_Bunny_360_10s_1MB.mp4`, 10],
  [`${TV}jellyfish/mp4/h264/360/Jellyfish_360_10s_1MB.mp4`, 10],
  [`${TV}sintel/mp4/h264/360/Sintel_360_10s_1MB.mp4`, 10],
  ['https://interactive-examples.mdn.mozilla.net/media/cc0-videos/flower.mp4', 5],
];
let cursor = 0;
const v = (id, title) => { const [src, d] = CLIPS[cursor++ % CLIPS.length]; return { id, title, type: 'video', src, duration: d }; };
const m = (id, title, pages) => ({ id, title, type: 'material', pages });

const COURSES = [
  { id: 'c1', title: 'Vedic Mathematics & Computational Thinking', code: 'MA2104', instructor: 'Dr. Ananya Iyer', department: 'Mathematics', hue: ['#f6b26b', '#e2703a'], glyph: '∑', units: [
    { title: 'Sutras of Mental Calculation', topics: [v('c1u1t1', 'Ekādhikena Pūrvena — squaring by one more'), v('c1u1t2', 'Nikhilam multiplication'), m('c1u1t3', 'Sutra reference sheet', 6)] },
    { title: 'Algorithms from the Sulba Sutras', topics: [v('c1u2t1', 'Geometric constructions as algorithms'), v('c1u2t2', 'Approximating √2'), m('c1u2t3', 'Worked problems', 12)] },
    { title: "Recursion & Pingala's Chandaḥśāstra", topics: [v('c1u3t1', 'Binary enumeration of metres'), m('c1u3t2', 'Meru Prastāra notes', 8)] },
  ] },
  { id: 'c2', title: 'Data Structures & Algorithms', code: 'CS2201', instructor: 'Prof. Rahul Menon', department: 'Computer Science', hue: ['#8e7cf0', '#4a3aa8'], glyph: '{ }', units: [
    { title: 'Arrays, Lists & Complexity', topics: [v('c2u1t1', 'Big-O by example'), v('c2u1t2', 'Dynamic arrays and amortisation'), m('c2u1t3', 'Complexity cheat sheet', 4)] },
    { title: 'Stacks, Queues & Hashing', topics: [v('c2u2t1', 'Stack-based expression evaluation'), v('c2u2t2', 'Circular queues'), v('c2u2t3', 'Hash functions & collisions'), m('c2u2t4', 'Lab manual — hashing', 14)] },
    { title: 'Trees & Heaps', topics: [v('c2u3t1', 'Binary search trees'), v('c2u3t2', 'AVL rotations'), m('c2u3t3', 'Heap operations handout', 9)] },
    { title: 'Graphs', topics: [v('c2u4t1', 'BFS and DFS'), v('c2u4t2', "Dijkstra's shortest paths"), m('c2u4t3', 'Graph problem set', 10)] },
  ] },
  { id: 'c3', title: 'Sanskrit for Computational Linguistics', code: 'HS2310', instructor: 'Dr. Meera Sharma', department: 'Humanities', hue: ['#ef8fb1', '#c2456f'], glyph: 'अ', units: [
    { title: "Pāṇini's Aṣṭādhyāyī as a Grammar Engine", topics: [v('c3u1t1', 'Rules, meta-rules and ordering'), v('c3u1t2', 'Pratyāhāras as compression'), m('c3u1t3', 'Śiva Sūtras chart', 3)] },
    { title: 'Morphological Analysis', topics: [v('c3u2t1', 'Sandhi splitting'), m('c3u2t2', 'Finite-state morphology primer', 18)] },
    { title: 'Parsing & Semantics', topics: [v('c3u3t1', 'Kāraka theory and dependency parsing'), m('c3u3t2', 'Annotated corpus guide', 11)] },
  ] },
  { id: 'c4', title: 'Quantum Computing Foundations', code: 'PH3105', instructor: 'Dr. Vikram Rao', department: 'Physics', hue: ['#5cc6b5', '#227a74'], glyph: '|ψ⟩', units: [
    { title: 'Qubits & Linear Algebra', topics: [v('c4u1t1', 'States, kets and the Bloch sphere'), m('c4u1t2', 'Linear algebra refresher', 20)] },
    { title: 'Gates & Circuits', topics: [v('c4u2t1', 'Pauli, Hadamard and CNOT'), v('c4u2t2', 'Entanglement in practice'), m('c4u2t3', 'Circuit exercises', 7)] },
    { title: 'Algorithms', topics: [v('c4u3t1', 'Deutsch–Jozsa'), v('c4u3t2', 'Grover search'), m('c4u3t3', 'Algorithm derivations', 15)] },
  ] },
];

const TESTS = [
  { id: 't1', course: 'c2', title: 'DSA — Mid-Term Proctored Assessment', status: 'live', dur: 15 * 60, min: 60, marks: 15, window: 'Closes today, 6:00 PM' },
  { id: 't2', course: 'c4', title: 'Quantum Foundations — Quiz 2', status: 'upcoming', dur: 20 * 60, min: 300, marks: 20, window: 'Opens 29 Oct, 10:00 AM' },
  { id: 't3', course: 'c1', title: 'Vedic Mathematics — Unit 3 Quiz', status: 'completed', dur: 10 * 60, min: 0, marks: 10, window: 'Submitted 18 Oct' },
  { id: 't4', course: 'c3', title: 'Pāṇinian Grammar — Quiz 1', status: 'completed', dur: 15 * 60, min: 0, marks: 15, window: 'Submitted 9 Oct' },
];

const BANK = require('./defaultBank');

const BADGES = [
  [1, 'First Light', 'Completed your first unit', 'sparkles', '#f2a541', true],
  [2, 'Unskippable', '50 videos watched to 90%+', 'video', '#8e7cf0', true],
  [3, 'Streak Keeper', '21-day learning streak', 'flame', '#ee6b4d', true],
  [4, 'Clean Proctor', '5 exams with zero violations', 'shield', '#3fae8c', true],
  [5, 'Sutra Master', 'Finished Vedic Mathematics', 'award', '#e2a33a', true],
  [6, 'Top of Department', 'Rank #1 for a week', 'trophy', '#d9a441', false],
  [7, 'Night Owl', '30 sessions after 10 PM', 'star', '#5b6fd6', false],
  [8, 'Centurion', '100-day streak', 'zap', '#e5484d', false],
];

const PEERS = [
  ['VA22CSE1011', 'Ishita Rao', 6120, 0], ['VA22CSE1033', 'Rohan Pillai', 5530, 1], ['VA22CSE1058', 'Sneha Kulkarni', 4710, 0],
  ['VA22CSE1062', 'Aditya Verma', 4385, 0], ['VA22CSE1070', 'Diya Menon', 4120, 1], ['VA22CSE1081', 'Karthik S.', 3990, 0], ['VA22CSE1094', 'Nandini Gupta', 3710, 0],
];

const ymd = (d) => d.toISOString().slice(0, 10);

(async () => {
  const conn = await mysql.createConnection({ host: env.db.host, port: env.db.port, user: env.db.user, password: env.db.password, database: env.db.database, ssl: env.db.ssl, multipleStatements: true });
  const run = (sql, p = []) => conn.execute(sql, p);
  await conn.query('SET FOREIGN_KEY_CHECKS=0');
  for (const t of ['proctor_events', 'test_attempts', 'questions', 'tests', 'certificates', 'student_badges', 'badges', 'activity_days', 'student_xp', 'topic_notes', 'topic_progress', 'enrollments', 'topics', 'units', 'courses', 'student_profiles', 'students', 'tenants', 'user_roles', 'user_departments', 'departments', 'settings', 'college_days', 'college_holidays', 'proctor_captures', 'messages', 'message_targets', 'message_reads', 'notices', 'ui_layouts', 'roles', 'ui_pages', 'ui_page_roles', 'ui_nav_overrides', 'ui_blocks_hidden', 'form_submissions', 'user_revocations', 'faculty_students', 'notice_departments', 'topic_items', 'item_progress', 'unit_unlocks', 'certificate_templates', 'learning_paths', 'learning_path_courses', 'topic_feedback', 'notice_seen', 'badge_theme']) await conn.query(`TRUNCATE TABLE ${t}`);
  await conn.query('SET FOREIGN_KEY_CHECKS=1');

  await run('INSERT INTO tenants (id, slug, name) VALUES (1, ?, ?)', ['veda', 'Sri Vasavi Engineering College']);
  const pw = await hash(DEMO_PASSWORD);
  for (const [k, l] of [['management', 'Management'], ['principal', 'Principal'], ['hod', 'Head of Department'], ['faculty', 'Faculty'], ['student', 'Student'], ['admin', 'Admin']]) await run('INSERT INTO roles (tenant_id, role_key, label, builtin) VALUES (1,?,?,1)', [k, l]);

  const DEPTS = [['CSE', 'Computer Science & Engineering'], ['IT', 'Information Technology'], ['ECE', 'Electronics & Communication Engineering'], ['EEE', 'Electrical & Electronics Engineering'], ['MECH', 'Mechanical Engineering'], ['CIVIL', 'Civil Engineering'], ['AIML', 'Artificial Intelligence & Machine Learning'], ['DS', 'Data Science']];
  const deptId = {};
  for (const [code, name] of DEPTS) { const [r] = await run('INSERT INTO departments (tenant_id, code, name) VALUES (1,?,?)', [code, name]); deptId[code] = r.insertId; }
  for (const [k, v] of [['video_threshold_pct', '90'], ['unit_unlock_pct', '90'], ['attendance_threshold_pct', '75'], ['attendance_min_minutes', '10'], ['working_days', '6']]) await run('INSERT INTO settings (tenant_id, skey, svalue) VALUES (1,?,?)', [k, v]);

  // roles: array of held roles (first = primary); depts: department codes
  const addStudent = async (regId, name, roles, attendance, extra = {}) => {
    const depts = extra.depts || ['CSE'];
    const [r] = await run('INSERT INTO students (tenant_id, reg_id, role, password_hash, name, department, advisor, programme, batch, attendance, year, created_at) VALUES (1,?,?,?,?,?,?,?,?,?,?, NOW() - INTERVAL 400 DAY)', // demo accounts are old enough for the whole attendance window
      [regId, roles[0], pw, name, DEPTS.find((d) => d[0] === depts[0])[1], 'Dr. Lakshmi Narayanan', 'B.Tech · Semester 5', '2022 – 2026', roles.includes('student') ? attendance : null, extra.year ?? null]);
    const id = r.insertId;
    for (const role of roles) await run('INSERT INTO user_roles (user_id, role) VALUES (?,?)', [id, role]);
    for (const d of depts) await run('INSERT INTO user_departments (user_id, department_id) VALUES (?,?)', [id, deptId[d]]);
    await run('INSERT INTO student_profiles (student_id, email, phone, emergency_name, emergency_phone, guardian_phone, bio, avatar, anonymous) VALUES (?,?,?,?,?,?,?,?,?)',
      [id, extra.email || `${regId.toLowerCase()}@svec.edu.in`, '9876543210', 'Kavya Krishnan', '9845012345', roles.includes('student') ? '9845098765' : '', extra.bio || '', extra.avatar || 'scholar', extra.anon || 0]);
    return id;
  };

  const me = await addStudent('VA22CSE1047', 'Aarav Krishnan', ['student'], 82.4, { year: 3, email: 'aarav.krishnan@student.veda.edu', bio: 'Curious about algorithms, Sanskrit prosody and the places where they meet.' });
  const fac = await addStudent('FAC1001', 'Prof. Rahul Menon', ['faculty'], 100, { depts: ['CSE'] });
  const fac2 = await addStudent('FAC1002', 'Dr. Ananya Iyer', ['faculty'], 100, { depts: ['CSE', 'AIML'] });
  await addStudent('FAC1003', 'Dr. Vikram Rao', ['faculty'], 100, { depts: ['IT'] });
  await addStudent('FAC1004', 'Dr. Meera Sharma', ['faculty'], 100, { depts: ['ECE', 'EEE'] });
  await addStudent('HOD001', 'Dr. Lakshmi Narayanan', ['hod'], 100, { depts: ['CSE', 'IT'] });
  await addStudent('HOD002', 'Dr. Suresh Babu', ['hod', 'faculty'], 100, { depts: ['ECE'] });
  await addStudent('PRIN001', 'Dr. K. Ramamurthy', ['principal'], 100, { depts: ['CSE'] });
  await addStudent('MGT001', 'Sri P. Venkateswara Rao', ['management'], 100, { depts: ['CSE'] });
  await addStudent('ADMIN01', 'System Administrator', ['admin'], 100, { depts: ['CSE'] });
  const peers = [];
  for (const [reg, name, xp, anon] of PEERS) peers.push([await addStudent(reg, name, ['student'], 80, { anon, year: 3 }), xp]);
  // students of other branches who joined a CSE course (any student may enrol in any published course)
  const itStu = await addStudent('VA22IT2011', 'Meghana Reddy', ['student'], 78, { depts: ['IT'], year: 3 });
  const eceStu = await addStudent('VA22ECE3005', 'Harsha Vardhan', ['student'], 84, { depts: ['ECE'], year: 3 });

  for (const [ci, c] of COURSES.entries()) {
    await run('INSERT INTO courses (id, tenant_id, code, title, instructor, department, hue1, hue2, glyph, position, published) VALUES (?,?,?,?,?,?,?,?,?,?,1)', [c.id, 1, c.code, c.title, c.instructor, c.department, c.hue[0], c.hue[1], c.glyph, ci]);
    for (const [ui, u] of c.units.entries()) {
      const [ur] = await run('INSERT INTO units (course_id, position, title) VALUES (?,?,?)', [c.id, ui, u.title]);
      for (const [ti, t] of u.topics.entries()) {
        await run('INSERT INTO topics (id, unit_id, course_id, position, type, title) VALUES (?,?,?,?,?,?)', [t.id, ur.insertId, c.id, ti, 'topic', t.title]);
        // the topic's content is its first item (same id as the topic, so a topic id still opens its video / material)
        await run('INSERT INTO topic_items (id, topic_id, course_id, position, kind, title, src, duration_sec, pages) VALUES (?,?,?,?,?,?,?,?,?)', [t.id, t.id, c.id, 0, t.type, t.title, t.src || null, t.duration || null, t.pages || null]);
      }
    }
    await run('UPDATE courses SET owner_id = ?, department_id = ? WHERE id = ?', [fac, deptId.CSE, c.id]);
    for (const sid of [me, ...peers.map((p) => p[0])]) await run('INSERT INTO enrollments (student_id, course_id) VALUES (?,?)', [sid, c.id]);
  }

  // the other branches' students took the Data Structures course (c2); the IT student also took c1
  for (const sid of [itStu, eceStu]) await run("INSERT INTO enrollments (student_id, course_id) VALUES (?, 'c2')", [sid]);
  await run("INSERT INTO enrollments (student_id, course_id) VALUES (?, 'c1')", [itStu]);
  // faculty -> assigned students (normally uploaded by the HOD)
  for (const sid of [me, ...peers.slice(0, 4).map((p) => p[0])]) await run('INSERT INTO faculty_students (faculty_id, student_id) VALUES (?,?)', [fac, sid]);
  for (const sid of [...peers.slice(4).map((p) => p[0]), itStu]) await run('INSERT INTO faculty_students (faculty_id, student_id) VALUES (?,?)', [fac2, sid]);

  // Aarav's starting progress (identical to the original prototype)
  const done = new Set([...COURSES[0].units.flatMap((u) => u.topics.map((t) => t.id)), ...COURSES[1].units[0].topics.map((t) => t.id), 'c2u2t1', 'c2u2t2', 'c2u2t4', 'c3u1t1']);
  const all = COURSES.flatMap((c) => c.units.flatMap((u) => u.topics.map((t) => ({ ...t, course: c.id }))));
  for (const t of all.filter((x) => done.has(x.id))) await run('INSERT INTO topic_progress (student_id, topic_id, course_id, watched_sec, resume_sec, done) VALUES (?,?,?,?,?,1)', [me, t.id, t.course, t.duration || 0, 0]);

  await run('INSERT INTO item_progress (student_id, item_id, topic_id, course_id, watched_sec, resume_sec, done) SELECT student_id, topic_id, topic_id, course_id, watched_sec, resume_sec, done FROM topic_progress');

  for (const [i, t] of TESTS.entries()) await run('INSERT INTO tests (id, tenant_id, course_id, title, status, window_label, duration_sec, min_submit_sec, marks, position) VALUES (?,?,?,?,?,?,?,?,?,?)', [t.id, 1, t.course, t.title, t.status, t.window, t.dur, t.min, t.marks, i]);
  for (const [i, [q, ...opts]] of BANK.entries()) await run('INSERT INTO questions (test_id, position, body, options, answer_idx) VALUES (?,?,?,?,0)', ['t1', i, q, JSON.stringify(opts)]);
  await run("INSERT INTO test_attempts (test_id, student_id, started_at, paper, state, submitted_at, reason, score, total) VALUES ('t3',?,NOW(3) - INTERVAL 20 DAY,'[]','[]',NOW(3) - INTERVAL 20 DAY,'manual',9,10)", [me]);
  await run("INSERT INTO test_attempts (test_id, student_id, started_at, paper, state, submitted_at, reason, score, total) VALUES ('t4',?,NOW(3) - INTERVAL 30 DAY,'[]','[]',NOW(3) - INTERVAL 30 DAY,'manual',12,15)", [me]);

  await run('INSERT INTO student_xp (student_id, tenant_id, department_id, xp, xp_videos, xp_tests, xp_logins, xp_badges, level, tier, next_xp, streak_days, best_streak) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)', [me, 1, deptId.CSE, 4850, 2140, 1560, 730, 420, 14, 'Grandmaster Scholar', 5000, 27, 41]);
  for (const [pid, xp] of peers) await run('INSERT INTO student_xp (student_id, tenant_id, department_id, xp, level, tier, next_xp, streak_days, best_streak) VALUES (?,?,?,?,?,?,?,?,?)', [pid, 1, deptId.CSE, xp, 12, 'Scholar', 6500, 5, 20]);
  for (const [sid, dep, xp] of [[itStu, 'IT', 3100], [eceStu, 'ECE', 2650]]) await run('INSERT INTO student_xp (student_id, tenant_id, department_id, xp, level, tier, next_xp) VALUES (?,?,?,?,?,?,?)', [sid, 1, deptId[dep], xp, 9, 'Scholar', 4000]);
  for (const b of BADGES) { await run('INSERT INTO badges (id, name, descr, icon, tone) VALUES (?,?,?,?,?)', b.slice(0, 5)); if (b[5]) await run('INSERT INTO student_badges (student_id, badge_id) VALUES (?,?)', [me, b[0]]); }
  await run('INSERT INTO certificates (tenant_id, student_id, course_id, course_title, instructor, code, issued_on) VALUES (1,?,NULL,?,?,?,?)', [me, 'Discrete Mathematics', 'Dr. Sunil Bhat', 'VA-CERT-2025-0917', '2025-12-14']);
  await run('INSERT INTO certificates (tenant_id, student_id, course_id, course_title, instructor, code, issued_on) VALUES (1,?,NULL,?,?,?,?)', [me, 'Programming in C', 'Prof. Rekha Joshi', 'VA-CERT-2026-0342', '2026-05-02']);

  // 52 weeks of activity (same generator as the prototype, so the heatmap looks identical)
  const rnd = mulberry32(hashStr('VA22CSE1047'));
  const today = new Date(); today.setUTCHours(0, 0, 0, 0);
  const start = new Date(today); start.setUTCDate(start.getUTCDate() - today.getUTCDay() - 51 * 7);
  const rows = [];
  for (const d = new Date(start); d <= today; d.setUTCDate(d.getUTCDate() + 1)) {
    const daysAgo = Math.round((today - d) / 864e5), inStreak = daysAgo < 27;
    const holiday = !inStreak && rnd() < 0.16;
    const login = inStreak || (!holiday && rnd() < 0.78) ? 1 : 0;
    const videoMin = login ? Math.round((inStreak ? 20 : 0) + rnd() * 70) : 0;
    const tests = login && rnd() < 0.09 ? 1 + (rnd() < 0.2 ? 1 : 0) : 0;
    rows.push([me, ymd(d), login, videoMin, tests, login]);
  }
  for (let i = 0; i < rows.length; i += 200) await conn.query('INSERT INTO activity_days (student_id, day, logins, video_min, tests, present) VALUES ?', [rows.slice(i, i + 200)]);

  // Automatic attendance demo data: college days = Mon-Sat of the last 70 days; peers attend ~80% of them.
  const days = [];
  for (let i = 0; i < 70; i++) { const d = new Date(today); d.setUTCDate(d.getUTCDate() - i); if (d.getUTCDay() !== 0) days.push(ymd(d)); }
  await conn.query('INSERT INTO college_days (tenant_id, day) VALUES ?', [days.map((d) => [1, d])]);
  const prow = [];
  for (const [pid] of peers) for (const d of days) if (rnd() < 0.8) prow.push([pid, d, 1, 0, 0, 1]);
  for (let i = 0; i < prow.length; i += 500) await conn.query('INSERT INTO activity_days (student_id, day, logins, video_min, tests, present) VALUES ?', [prow.slice(i, i + 500)]);
  // the demo students' attendance comes from the same calendar-based calculation the running app uses
  await require('../src/services/attendanceService').refresh(1);
  await require('../src/config/db').pool.end();

  await conn.end();
  console.log(`Seeded. Demo login: VA22CSE1047 / ${DEMO_PASSWORD}   (others: FAC1001, HOD001, HOD002 [hod+faculty], PRIN001, MGT001, ADMIN01)`);
})().catch((e) => { console.error(e); process.exit(1); });
