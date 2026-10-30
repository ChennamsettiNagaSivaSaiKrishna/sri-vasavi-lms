// Whole-campus load test. Everything goes through the real HTTP API (real sign-ins, real authoring, enrolment, video progress, quizzes).
//   node campus.js --phase seed,login,build,enrol,watch,peak --port 4010 --dbport 3307 --state state.json
// Phases (run in order, state is kept in --state between them):
//   seed   10,000 students + 3,000 faculty over all departments (rows inserted directly: creating accounts is not what is measured)
//   login  every one of the 13,000 signs in at the same moment, then loads its landing screens
//   build  admin creates 500 subjects, each faculty builds units/videos/notes and a 10-question quiz, then publishes
//   enrol  every student opens the catalogue and enrols in 3 subjects, then loads "My courses"
//   watch  5,000 students play a 120 s video (progress sync every 6 s)
//   peak   all 10,000 students take their quiz at the same moment while 5,000 others keep playing a second video
// Refuses any database that is not on this machine.
const http = require('http');
const os = require('os');
const fs = require('fs');
const path = require('path');
const mysql = require('mysql2/promise');
const { hash } = require('../src/utils/password');

const arg = (k, d) => { const i = process.argv.indexOf('--' + k); return i > -1 ? process.argv[i + 1] : d; };
const PORT = Number(arg('port', 4010));
const DB = { host: '127.0.0.1', port: Number(arg('dbport', 3307)), user: 'root', password: '', database: arg('db', 'veda_loadtest') };
const STATE_FILE = arg('state', path.join(__dirname, 'campus-state.json'));
const OUT_DIR = path.join(__dirname, 'results');
const PW = 'Load@12345';
const N_STUDENTS = Number(arg('students', 10000)), N_FACULTY = Number(arg('faculty', 3000)), N_COURSES = Number(arg('courses', 500));
const N_WATCHERS = Number(arg('watchers', 5000)), VIDEO_SEC = Number(arg('video', 120)), SYNC_SEC = 6;
const Q_PER_QUIZ = Number(arg('questions', 10)), THINK = String(arg('think', '3,6')).split(',').map(Number);
const RAMP = Number(arg('ramp', 10)); // seconds over which "at the same time" actually arrive

const agent = new http.Agent({ keepAlive: true, maxSockets: Number(arg('sockets', 1500)), maxFreeSockets: 512 });
const gaveUp = {};
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const rnd = (a, b) => a + Math.random() * (b - a);
const xff = (i) => `10.${(i >> 16) & 255}.${(i >> 8) & 255}.${i & 255}`;

// ---------- measurement ----------
let stats = {}, winCount = 0, winErr = 0, inflight = 0, peakInflight = 0;
const rec = (g, status, ms) => {
  const s = (stats[g] ||= { n: 0, err: 0, status: {}, lat: [], max: 0 });
  s.n++; s.status[status] = (s.status[status] || 0) + 1; if (s.lat.length < 300000) s.lat.push(ms); if (ms > s.max) s.max = ms;
  winCount++; if (status >= 400 || status === 0) { s.err++; winErr++; }
};
const pct = (a, p) => { if (!a.length) return 0; const s = [...a].sort((x, y) => x - y); return Math.round(s[Math.min(s.length - 1, Math.floor(s.length * p))]); };

const probeAgent = new http.Agent({ keepAlive: true, maxSockets: 2 });
async function req(group, method, url, token, body, ip, timeout = 120000) {
  let r;
  for (let attempt = 0; attempt < 3; attempt++) { // the client repeats a read twice on 503
    r = await reqOnce(group, method, url, token, body, ip, timeout);
    if (method !== 'GET' || r.status !== 503) break;
    await sleep(1500 + Math.random() * 2500);
  }
  if (method === 'GET' && r.status >= 400) gaveUp[group] = (gaveUp[group] || 0) + 1;
  return r;
}
function reqOnce(group, method, url, token, body, ip, timeout = 120000) {
  return new Promise((resolve) => {
    const t0 = process.hrtime.bigint();
    const data = body === undefined || body === null ? null : JSON.stringify(body);
    inflight++; if (inflight > peakInflight) peakInflight = inflight;
    const done = (status, json) => { inflight--; rec(group, status, Number(process.hrtime.bigint() - t0) / 1e6); resolve({ status, json }); };
    const r = http.request({ agent: group === 'health-probe' ? probeAgent : agent, host: '127.0.0.1', port: PORT, method, path: '/api' + url, timeout,
      headers: { ...(token ? { authorization: 'Bearer ' + token } : {}), ...(data ? { 'content-type': 'application/json', 'content-length': Buffer.byteLength(data) } : {}), ...(ip ? { 'x-forwarded-for': ip } : {}), 'accept-encoding': 'gzip' } }, (res) => {
      const chunks = []; res.on('data', (c) => chunks.push(c));
      res.on('end', () => {
        let json = null;
        try {
          let buf = Buffer.concat(chunks);
          if (res.headers['content-encoding'] === 'gzip') buf = require('zlib').gunzipSync(buf);
          json = buf.length ? JSON.parse(buf.toString()) : null;
        } catch { /* not json */ }
        done(res.statusCode, json);
      });
    });
    r.on('timeout', () => { r.destroy(); done(0, null); });
    r.on('error', () => done(0, null));
    if (data) r.write(data);
    r.end();
  });
}

// machine CPU, database connections and a 2-second "is the site answering" probe, sampled while a phase runs
let sampler = null;
function startSampler(label) {
  stats = {}; winCount = winErr = 0; peakInflight = 0; for (const k of Object.keys(gaveUp)) delete gaveUp[k];
  const timeline = [];
  let prev = os.cpus().map((c) => ({ ...c.times })), t0 = Date.now(), dbc = null, last = Date.now();
  mysql.createConnection(DB).then((c) => { dbc = c; }).catch(() => {});
  const probe = setInterval(() => req('health-probe', 'GET', '/health', null, null, null, 15000), 2000);
  const iv = setInterval(async () => {
    const cur = os.cpus().map((c) => ({ ...c.times }));
    let idle = 0, tot = 0; cur.forEach((c, i) => { const p = prev[i]; const d = (k) => c[k] - p[k]; idle += d('idle'); tot += d('user') + d('nice') + d('sys') + d('idle') + d('irq'); });
    prev = cur;
    let conns = null, running = null, maxUsed = null;
    if (dbc) { try { const [r] = await dbc.query("SHOW GLOBAL STATUS WHERE Variable_name IN ('Threads_connected','Threads_running','Max_used_connections')"); const m = Object.fromEntries(r.map((x) => [x.Variable_name, Number(x.Value)])); conns = m.Threads_connected; running = m.Threads_running; maxUsed = m.Max_used_connections; } catch { /* ignore */ } }
    const secs = (Date.now() - last) / 1000; last = Date.now();
    const row = { t: Math.round((Date.now() - t0) / 1000), rps: Math.round(winCount / secs), errPerSec: +(winErr / secs).toFixed(1), inflight, cpuPct: Math.round(100 * (1 - idle / tot)), dbConns: conns, dbRunning: running, dbMaxUsed: maxUsed };
    winCount = winErr = 0; timeline.push(row);
    console.log(`  [${label}] t=${row.t}s rps=${row.rps} err/s=${row.errPerSec} inflight=${row.inflight} cpu=${row.cpuPct}% db=${row.dbConns}/${row.dbRunning}`);
  }, 5000);
  sampler = { timeline, stop: async () => { clearInterval(iv); clearInterval(probe); if (dbc) await dbc.end().catch(() => {}); } };
}
async function endPhase(name, extra = {}) {
  await sampler.stop();
  const rows = Object.entries(stats).map(([g, s]) => ({ group: g, n: s.n, err: s.err, errPct: +(100 * s.err / s.n).toFixed(2), p50: pct(s.lat, 0.5), p95: pct(s.lat, 0.95), p99: pct(s.lat, 0.99), max: Math.round(s.max), status: s.status }));
  const tl = sampler.timeline;
  const out = { phase: name, ...extra, readsFailedForStudent: { ...gaveUp }, peakInflight, peakRps: Math.max(0, ...tl.map((t) => t.rps)), peakCpuPct: Math.max(0, ...tl.map((t) => t.cpuPct)), dbMaxUsed: Math.max(0, ...tl.map((t) => t.dbMaxUsed || 0)), rows, timeline: tl };
  console.log(`\n=== ${name} ===  peak rps ${out.peakRps}, peak in-flight ${peakInflight}, peak machine CPU ${out.peakCpuPct}%, max DB connections ${out.dbMaxUsed}`);
  console.table(rows.map((r) => ({ group: r.group, n: r.n, err: r.err, 'err%': r.errPct, p50: r.p50, p95: r.p95, p99: r.p99, max: r.max, status: JSON.stringify(r.status) })));
  fs.mkdirSync(OUT_DIR, { recursive: true });
  fs.writeFileSync(path.join(OUT_DIR, `campus-${name}.json`), JSON.stringify(out, null, 1));
  return out;
}

// ---------- shared state ----------
let S = fs.existsSync(STATE_FILE) ? JSON.parse(fs.readFileSync(STATE_FILE, 'utf8')) : {};
const save = () => fs.writeFileSync(STATE_FILE, JSON.stringify(S));
const results = {};

// ---------- phase: seed ----------
async function seed() {
  if (!['127.0.0.1', 'localhost'].includes(DB.host)) throw new Error('not a local database');
  const c = await mysql.createConnection(DB);
  const [depts] = await c.query('SELECT id, code, name FROM departments WHERE tenant_id = 1 ORDER BY id');
  if (!depts.length) throw new Error('run seed:clean on this database first');
  const [[have]] = await c.query("SELECT COUNT(*) n FROM students WHERE reg_id LIKE 'LS%' OR reg_id LIKE 'LF%'");
  if (have.n) throw new Error(`${have.n} load users already exist - use a fresh database`);
  const pw = await hash(PW); // one hash for all: verifying it still costs a full scrypt per sign-in
  await c.query('UPDATE students SET password_hash = ?, must_change_password = 0 WHERE reg_id = ?', [pw, 'T-CSE-248']);
  const t0 = Date.now();
  const people = [];
  for (let i = 0; i < N_FACULTY; i++) people.push({ kind: 'faculty', reg: 'LF' + String(i + 1).padStart(5, '0'), dept: depts[i % depts.length], name: `Faculty ${i + 1}` });
  for (let i = 0; i < N_STUDENTS; i++) people.push({ kind: 'student', reg: 'LS' + String(i + 1).padStart(5, '0'), dept: depts[i % depts.length], name: `Student ${i + 1}` });
  const B = 1000;
  for (let off = 0; off < people.length; off += B) {
    const part = people.slice(off, off + B);
    const [r] = await c.query('INSERT INTO students (tenant_id, reg_id, role, password_hash, name, department, advisor, programme, batch, attendance, year) VALUES ?',
      [part.map((p) => [1, p.reg, p.kind, pw, p.name, p.dept.name, '-', p.kind === 'student' ? 'B.Tech' : '-', p.kind === 'student' ? '2023-2027' : '-', 80, p.kind === 'student' ? 2 : null])]);
    const ids = part.map((_, k) => r.insertId + k);
    await c.query('INSERT INTO user_roles (user_id, role) VALUES ?', [ids.map((id, k) => [id, part[k].kind])]);
    await c.query('INSERT INTO user_departments (user_id, department_id) VALUES ?', [ids.map((id, k) => [id, part[k].dept.id])]);
    await c.query('INSERT INTO student_profiles (student_id, email, phone, emergency_name, emergency_phone, guardian_phone) VALUES ?', [ids.map((id, k) => [id, `${part[k].reg.toLowerCase()}@svec.edu.in`, '9876500000', '-', '9876500000', '9876500000'])]);
    await c.query('INSERT INTO student_xp (student_id, tenant_id, department_id, xp, level, tier, next_xp) VALUES ?', [ids.map((id, k) => [id, 1, part[k].dept.id, 0, 1, 'Novice', 100])]);
    part.forEach((p, k) => { p.id = ids[k]; });
  }
  const [[adm]] = await c.query("SELECT id FROM students WHERE reg_id = 'T-CSE-248'");
  S = { depts: depts.map((d) => ({ id: d.id, code: d.code })), admin: { reg: 'T-CSE-248', id: adm.id },
    faculty: people.filter((p) => p.kind === 'faculty').map((p) => ({ reg: p.reg, id: p.id, deptId: p.dept.id, deptCode: p.dept.code })),
    students: people.filter((p) => p.kind === 'student').map((p) => ({ reg: p.reg, id: p.id, deptId: p.dept.id })) };
  save(); await c.end();
  console.log(`seeded ${N_STUDENTS} students + ${N_FACULTY} faculty over ${depts.length} departments in ${((Date.now() - t0) / 1000).toFixed(1)} s`);
}

// ---------- phase: login ----------
async function login() {
  const people = [...S.faculty.map((p) => ({ p, k: 'faculty' })), ...S.students.map((p) => ({ p, k: 'student' }))];
  for (let i = people.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [people[i], people[j]] = [people[j], people[i]]; } // arrival order is mixed
  startSampler('login');
  const t0 = Date.now(); let ok = 0, fail = 0, firstDone = 0;
  await Promise.all(people.map(async ({ p, k }, i) => {
    const ip = xff(i + 1000);
    // like the sign-in page: on 503 "busy" wait 2-4.5 s and try again (up to 21 tries, growing pauses, as the page does)
    let r;
    for (let a = 0; a < 21; a++) { r = await req('login', 'POST', '/auth/login', null, { regId: p.reg, password: PW }, ip); if (r.status !== 503) break; await sleep(Math.min(20000, 2500 * 1.25 ** a) * (0.7 + Math.random() * 0.6)); }
    if (r.status !== 200 || !r.json || !r.json.token) { fail++; return; }
    ok++; p.token = r.json.token; if (!firstDone) firstDone = Date.now() - t0;
    // what the browser loads right after sign-in
    await Promise.all([req('landing-ui-config', 'GET', '/ui/config', p.token, null, ip), req('landing-layout', 'GET', '/layout/mine', p.token, null, ip), req('landing-unread', 'GET', '/messages/unread', p.token, null, ip),
      k === 'student' ? req('landing-courses', 'GET', '/courses', p.token, null, ip) : req('landing-author-courses', 'GET', '/author/courses', p.token, null, ip)]);
  }));
  const secs = (Date.now() - t0) / 1000;
  const a = await req('login', 'POST', '/auth/login', null, { regId: S.admin.reg, password: PW }, xff(1));
  S.admin.token = a.json && a.json.token;
  save();
  results.login = await endPhase('1-login', { users: people.length, ok, fail, seconds: +secs.toFixed(1), loginsPerSec: +(ok / secs).toFixed(1) });
  console.log(`login: ${ok} ok / ${fail} failed in ${secs.toFixed(1)} s (${(ok / secs).toFixed(0)} sign-ins/s)`);
}

// ---------- phase: build (500 subjects with videos, notes and a quiz each) ----------
async function pool(items, conc, fn) {
  let i = 0;
  await Promise.all(Array.from({ length: conc }, async () => { while (i < items.length) { const k = i++; await fn(items[k], k); } }));
}
async function build() {
  startSampler('build');
  // 500 faculty spread over every department
  const byDept = new Map(); S.faculty.forEach((f) => { if (!byDept.has(f.deptId)) byDept.set(f.deptId, []); byDept.get(f.deptId).push(f); });
  const chosen = []; for (let r = 0; chosen.length < N_COURSES; r++) for (const list of byDept.values()) if (chosen.length < N_COURSES && list[r]) chosen.push(list[r]);
  const courses = chosen.map((f, k) => ({ k, faculty: f }));
  const t0 = Date.now();
  await pool(courses, 40, async (c) => {
    const r = await req('admin-create-subject', 'POST', '/subjects', S.admin.token, { departmentId: c.faculty.deptId, title: `Load Subject ${c.k + 1} ${c.faculty.deptCode}`, code: 'LT' + String(c.k + 1).padStart(4, '0'), facultyId: c.faculty.id }, xff(c.k));
    if (r.status === 201) c.id = r.json.id;
  });
  let built = 0, failed = 0;
  await pool(courses.filter((c) => c.id), 150, async (c) => {
    const t = c.faculty.token, ip = xff(50000 + c.k);
    const must = async (g, m, u, b) => { const r = await req(g, m, u, t, b, ip); if (r.status >= 300) throw new Error(`${g} ${r.status}`); return r.json; };
    try {
      const unit = await must('author-add-unit', 'POST', `/author/courses/${c.id}/units`, { title: 'Unit 1' });
      const yt = 'https://www.youtube.com/watch?v=dQw4w9WgXcQ';
      const a = await must('author-add-topic', 'POST', `/author/units/${unit.id}/topics`, { title: 'Video A', type: 'video', src: yt, duration: VIDEO_SEC });
      const b = await must('author-add-topic', 'POST', `/author/units/${unit.id}/topics`, { title: 'Video B', type: 'video', src: yt, duration: VIDEO_SEC });
      await must('author-add-topic', 'POST', `/author/units/${unit.id}/topics`, { title: 'Reading notes', type: 'note', body: 'Lecture notes for this subject.' });
      const quiz = await must('author-create-quiz', 'POST', '/author/tests', { courseId: c.id, title: `Quiz for ${c.id}`, durationSec: 600, minSubmitSec: 0, status: 'live', shuffleQuestions: true, windowLabel: 'Load test' });
      for (let j = 0; j < Q_PER_QUIZ; j++) await must('author-add-question', 'POST', `/author/tests/${quiz.id}/questions`, { q: `Question ${j + 1}: pick option ${'ABCD'[j % 4]}`, options: ['Option A', 'Option B', 'Option C', 'Option D'], answer: j % 4 });
      await must('author-add-topic', 'POST', `/author/units/${unit.id}/topics`, { title: 'Quiz', type: 'quiz', testId: quiz.id });
      await must('author-publish', 'PUT', `/author/courses/${c.id}/publish`, { published: true });
      Object.assign(c, { unitId: unit.id, videoA: a.itemId, videoB: b.itemId, testId: quiz.id });
      built++;
    } catch (e) { failed++; c.error = e.message; }
  });
  S.courses = courses.map(({ k, id, videoA, videoB, testId, error, faculty }) => ({ k, id, videoA, videoB, testId, error, facultyReg: faculty.reg }));
  save();
  results.build = await endPhase('2-build', { subjects: courses.filter((c) => c.id).length, fullyBuilt: built, failed, quizzes: built, questions: built * Q_PER_QUIZ, seconds: +((Date.now() - t0) / 1000).toFixed(1) });
}

// ---------- phase: enrol ----------
async function enrol() {
  const ok = S.courses.filter((c) => c.id && c.testId); if (ok.length < N_COURSES) console.log(`warning: only ${ok.length} usable subjects`);
  const pick = (i, n) => { const s = new Set([i % ok.length]); let k = 1; while (s.size < n) { s.add((i * (7 + 6 * k) + 13 * k) % ok.length); k++; } return [...s]; };
  startSampler('enrol'); const t0 = Date.now();
  await Promise.all(S.students.map(async (st, i) => {
    const ip = xff(100000 + i); st.courses = pick(i, 3).map((x) => ok[x].id); st.primary = ok[i % ok.length].id;
    await sleep(Math.random() * RAMP * 1000);
    await req('catalogue', 'GET', '/courses/catalog', st.token, null, ip);
    for (const cid of st.courses) await req('enrol', 'POST', `/courses/${cid}/enrol`, st.token, {}, ip);
    await req('my-courses', 'GET', '/courses', st.token, null, ip);
  }));
  save();
  results.enrol = await endPhase('3-enrol', { students: S.students.length, enrolments: S.students.length * 3, seconds: +((Date.now() - t0) / 1000).toFixed(1) });
}

// ---------- virtual students ----------
const byId = () => Object.fromEntries(S.courses.filter((c) => c.id).map((c) => [c.id, c]));
async function watchVideo(st, i, which, tally) {
  const course = byId()[st.primary], item = course[which], ip = xff(200000 + i), t = st.token;
  await sleep(Math.random() * RAMP * 1000);
  const start = Date.now(); let last = null, syncs = 0;
  while (true) {
    const el = Math.min(VIDEO_SEC, (Date.now() - start) / 1000);
    const r = await req('video-sync', 'POST', `/items/${item}/progress`, t, { watched: el, position: el }, ip);
    syncs++; if (r.status === 200) last = r.json;
    if (el >= VIDEO_SEC) break;
    await sleep(SYNC_SEC * 1000 * rnd(0.95, 1.05));
  }
  tally.watchers++; tally.syncs += syncs; if (last && last.done) tally.completed++; if (last && last.justCompleted) tally.justCompleted++;
  tally.watchedSec += last ? last.watched : 0;
}
async function takeQuiz(st, i, tally) {
  const course = byId()[st.primary], test = course.testId, ip = xff(300000 + i), t = st.token;
  await sleep(Math.random() * RAMP * 1000);
  await req('quiz-list', 'GET', '/tests', t, null, ip);
  await req('quiz-open', 'GET', `/tests/${test}/attempt`, t, null, ip);
  const s = await req('quiz-start', 'POST', `/tests/${test}/attempts`, t, { camOk: false }, ip);
  if (s.status !== 201) { tally.startFailed++; return; }
  const a = s.json.attempt, state = a.state.map((x) => ({ ...x }));
  let expected = 0;
  for (let j = 0; j < state.length; j++) {
    await sleep(rnd(THINK[0], THINK[1]) * 1000);
    const qi = a.paper[j].qi, right = qi % 4;
    const ans = Math.random() < 0.6 ? right : Math.floor(Math.random() * a.paper[j].opts.length);
    if (ans === right) expected++;
    state[j] = { ans, flag: false, seen: true };
    const v = await req('quiz-autosave', 'PUT', `/attempts/${a.id}`, t, { state, cur: j }, ip);
    if (v.status !== 200) tally.saveFailed++;
  }
  const sub = await req('quiz-submit', 'POST', `/attempts/${a.id}/submit`, t, { state }, ip);
  if (sub.status === 200 && sub.json.submitted) { tally.submitted++; if (sub.json.result.score === expected && sub.json.result.total === state.length) tally.scoreCorrect++; else tally.scoreWrong++; } else tally.submitFailed++;
  await req('quiz-result-list', 'GET', '/tests', t, null, ip);
}
function pollUnread(sts, until) { // the sidebar badge polls every 60 s in the real client
  return Promise.all(sts.map(async (st, i) => { await sleep(Math.random() * 60000); while (Date.now() < until()) { await req('unread-poll', 'GET', '/messages/unread', st.token, null, xff(400000 + i)); await sleep(60000 * rnd(0.8, 1.2)); } }));
}

async function watch() {
  startSampler('watch'); const t0 = Date.now(); const tally = { watchers: 0, syncs: 0, completed: 0, justCompleted: 0, watchedSec: 0 };
  const ws = S.students.slice(0, N_WATCHERS); let stop = false; const polls = pollUnread(ws, () => (stop ? 0 : Infinity));
  await Promise.all(ws.map((st, i) => watchVideo(st, i, 'videoA', tally))); stop = true;
  results.watch = await endPhase('4-watch-videos', { students: ws.length, videoSec: VIDEO_SEC, ...tally, seconds: +((Date.now() - t0) / 1000).toFixed(1) });
}
async function peak() {
  startSampler('peak'); const t0 = Date.now();
  const q = { submitted: 0, scoreCorrect: 0, scoreWrong: 0, startFailed: 0, saveFailed: 0, submitFailed: 0 };
  const w = { watchers: 0, syncs: 0, completed: 0, justCompleted: 0, watchedSec: 0 };
  const watchers = S.students.slice(N_STUDENTS - N_WATCHERS); // the last 5,000 accounts, not the batch that watched in phase 4, so every sync is first-time work (they also take their quiz: a worst case, like two tabs open)
  let stop = false; const polls = pollUnread(S.students, () => (stop ? 0 : Infinity));
  await Promise.all([...S.students.map((st, i) => takeQuiz(st, i, q)), ...watchers.map((st, i) => watchVideo(st, i, 'videoB', w))]); stop = true;
  results.peak = await endPhase('5-peak-quizzes-plus-videos', { quizTakers: S.students.length, quizzes: N_COURSES, ...q, watchers: watchers.length, video: w, seconds: +((Date.now() - t0) / 1000).toFixed(1) });
}

// ---------- verification against the database ----------
async function verify() {
  const c = await mysql.createConnection(DB);
  const one = async (sql) => Object.values((await c.query(sql))[0][0])[0];
  const v = {
    students: await one("SELECT COUNT(*) FROM students WHERE role='student' AND reg_id LIKE 'LS%'"), faculty: await one("SELECT COUNT(*) FROM students WHERE role='faculty' AND reg_id LIKE 'LF%'"),
    departmentsWithFaculty: await one("SELECT COUNT(DISTINCT department_id) FROM user_departments ud JOIN user_roles r ON r.user_id=ud.user_id AND r.role='faculty'"),
    subjects: await one("SELECT COUNT(*) FROM courses WHERE code LIKE 'LT%'"), published: await one("SELECT COUNT(*) FROM courses WHERE code LIKE 'LT%' AND published=1"),
    quizzes: await one('SELECT COUNT(*) FROM tests'), questions: await one('SELECT COUNT(*) FROM questions'), videos: await one("SELECT COUNT(*) FROM topic_items WHERE kind='video'"),
    enrolments: await one('SELECT COUNT(*) FROM enrollments'), attempts: await one('SELECT COUNT(*) FROM test_attempts'), submittedAttempts: await one('SELECT COUNT(*) FROM test_attempts WHERE submitted_at IS NOT NULL'),
    avgScore: await one('SELECT ROUND(AVG(score),2) FROM test_attempts WHERE submitted_at IS NOT NULL'),
    videoRowsDone: await one("SELECT COUNT(*) FROM item_progress p JOIN topic_items i ON i.id=p.item_id WHERE i.kind='video' AND p.done=1"), videoRows: await one("SELECT COUNT(*) FROM item_progress p JOIN topic_items i ON i.id=p.item_id WHERE i.kind='video'"),
    studentsWithLoginToday: await one('SELECT COUNT(*) FROM activity_days WHERE day=CURDATE() AND logins>0'),
    dbSizeMB: await one(`SELECT ROUND(SUM(data_length+index_length)/1048576) FROM information_schema.tables WHERE table_schema='${DB.database}'`),
  };
  await c.end(); results.verify = v; console.log('\n=== database check ==='); console.table(v);
  fs.mkdirSync(OUT_DIR, { recursive: true }); fs.writeFileSync(path.join(OUT_DIR, 'campus-verify.json'), JSON.stringify(v, null, 1));
}

const PHASES = { seed, login, build, enrol, watch, peak, verify };
(async () => {
  for (const p of String(arg('phase', 'seed,login,build,enrol,watch,peak,verify')).split(',')) {
    console.log(`\n##### phase ${p} #####`);
    if (!PHASES[p]) throw new Error('unknown phase ' + p);
    await PHASES[p]();
  }
  process.exit(0);
})().catch((e) => { console.error(e); process.exit(1); });
