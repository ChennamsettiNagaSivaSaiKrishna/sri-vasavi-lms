// Scale load test: 1,000 faculty x 10 courses x 10 units x 20 topics built from the Telusko YouTube channel (2,000,000 video topics),
// 100 quizzes x 100 questions written through the authoring API, then 10,000 students taking the quizzes at once and
// 10,000 students watching videos at once. Every student action is a real HTTP call with the real client's timings.
//   node scale.js --phase people,content,quizzes,login,enrol,exam,watch,verify --port 4010 --dbport 3307
// Phases keep their state in --state between runs. Only accepts a local database whose name contains "load".
const http = require('http');
const os = require('os');
const fs = require('fs');
const path = require('path');
const zlib = require('zlib');
const mysql = require('mysql2/promise');
const { hash } = require('../src/utils/password');

const arg = (k, d) => { const i = process.argv.indexOf('--' + k); return i > -1 ? process.argv[i + 1] : d; };
const PORT = Number(arg('port', 4010));
const DB = { host: '127.0.0.1', port: Number(arg('dbport', 3307)), user: 'root', password: '', database: arg('db', 'veda_loadtest') };
const STATE_FILE = arg('state', path.join(__dirname, 'scale-state.json'));
const OUT_DIR = path.join(__dirname, 'results', arg('tag', '')); // --tag after-fixes writes to results/after-fixes/
const PW = 'Load@12345';
const N_FACULTY = Number(arg('faculty', 1000)), COURSES_EACH = Number(arg('courses', 10)), UNITS = Number(arg('units', 10)), TOPICS = Number(arg('topics', 20));
const N_STUDENTS = Number(arg('students', 10000)), N_QUIZZES = Number(arg('quizzes', 100)), Q_PER_QUIZ = Number(arg('questions', 100));
const THINK = String(arg('think', '3,6')).split(',').map(Number); // seconds per question (a real student takes 20-40 s; this is ~7x faster = harder on the server)
const WATCH_SEC = Number(arg('watch', 300)), SYNC_SEC = 12, UNREAD_SEC = 120, PRESENCE_SEC = 120; // the real client's timings (the first run used 60 s for the unread check, twice as often as the real app)
const RAMP = Number(arg('ramp', 10)); // "at the same time" arrives over this many seconds
const TELUSKO = JSON.parse(fs.readFileSync(path.join(__dirname, 'telusko.json'), 'utf8')).playlists;

if (!['127.0.0.1', 'localhost'].includes(DB.host) || !/load/i.test(DB.database)) throw new Error('refusing: only a local database whose name contains "load"');

const agent = new http.Agent({ keepAlive: true, maxSockets: Number(arg('sockets', 2000)), maxFreeSockets: 1000 });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const rnd = (a, b) => a + Math.random() * (b - a);
const xff = (i) => `10.${(i >> 16) & 255}.${(i >> 8) & 255}.${i & 255}`;
const pad = (n, w) => String(n).padStart(w, '0');

// ---------- measurement (same method as campus.js) ----------
let stats = {}, winCount = 0, winErr = 0, inflight = 0, peakInflight = 0; const gaveUp = {}; const bytes = {}; const errCodes = {}; // errCodes: why a request ended without an HTTP answer
const rec = (g, status, ms, size) => {
  const s = (stats[g] ||= { n: 0, err: 0, status: {}, lat: [], max: 0 });
  s.n++; s.status[status] = (s.status[status] || 0) + 1; if (s.lat.length < 400000) s.lat.push(ms); if (ms > s.max) s.max = ms;
  if (size) { const b = (bytes[g] ||= { n: 0, total: 0 }); b.n++; b.total += size; }
  winCount++; if (status >= 400 || status === 0) { s.err++; winErr++; }
};
const pct = (a, p) => { if (!a.length) return 0; const s = [...a].sort((x, y) => x - y); return Math.round(s[Math.min(s.length - 1, Math.floor(s.length * p))]); };
const probeAgent = new http.Agent({ keepAlive: true, maxSockets: 2 });
async function req(group, method, url, token, body, ip, timeout = 120000) {
  let r;
  for (let attempt = 0; attempt < 3; attempt++) { r = await reqOnce(group, method, url, token, body, ip, timeout); if (method !== 'GET' || r.status !== 503) break; await sleep(1500 + Math.random() * 2500); }
  if (method === 'GET' && r.status >= 400) gaveUp[group] = (gaveUp[group] || 0) + 1;
  return r;
}
function reqOnce(group, method, url, token, body, ip, timeout) {
  return new Promise((resolve) => {
    const t0 = process.hrtime.bigint();
    const data = body === undefined || body === null ? null : JSON.stringify(body);
    inflight++; if (inflight > peakInflight) peakInflight = inflight;
    const done = (status, json, size) => { inflight--; rec(group, status, Number(process.hrtime.bigint() - t0) / 1e6, size); resolve({ status, json }); };
    const r = http.request({ agent: group === 'health-probe' ? probeAgent : agent, host: '127.0.0.1', port: PORT, method, path: '/api' + url, timeout,
      headers: { ...(token ? { authorization: 'Bearer ' + token } : {}), ...(data ? { 'content-type': 'application/json', 'content-length': Buffer.byteLength(data) } : {}), ...(ip ? { 'x-forwarded-for': ip } : {}), 'accept-encoding': 'gzip' } }, (res) => {
      const chunks = []; res.on('data', (c) => chunks.push(c));
      res.on('end', () => {
        let json = null; const wire = chunks.reduce((a, c) => a + c.length, 0);
        try { let buf = Buffer.concat(chunks); if (res.headers['content-encoding'] === 'gzip') buf = zlib.gunzipSync(buf); json = buf.length ? JSON.parse(buf.toString()) : null; } catch { /* not json */ }
        done(res.statusCode, json, wire);
      });
    });
    r.on('timeout', () => { r.destroy(); errCodes.timeout = (errCodes.timeout || 0) + 1; done(0, null, 0); });
    r.on('error', (e) => { const k = e.code || e.message; errCodes[k] = (errCodes[k] || 0) + 1; done(0, null, 0); });
    if (data) r.write(data);
    r.end();
  });
}
let sampler = null;
function startSampler(label) {
  stats = {}; winCount = winErr = 0; peakInflight = 0; for (const k of Object.keys(gaveUp)) delete gaveUp[k]; for (const k of Object.keys(bytes)) delete bytes[k]; for (const k of Object.keys(errCodes)) delete errCodes[k];
  const timeline = []; let prev = os.cpus().map((c) => ({ ...c.times })), t0 = Date.now(), dbc = null, last = Date.now();
  mysql.createConnection(DB).then((c) => { dbc = c; }).catch(() => {});
  const probe = setInterval(() => req('health-probe', 'GET', '/health', null, null, null, 15000), 2000);
  const iv = setInterval(async () => {
    const cur = os.cpus().map((c) => ({ ...c.times }));
    let idle = 0, tot = 0; cur.forEach((c, i) => { const p = prev[i]; const d = (k) => c[k] - p[k]; idle += d('idle'); tot += d('user') + d('nice') + d('sys') + d('idle') + d('irq'); });
    prev = cur;
    let conns = null, running = null;
    if (dbc) { try { const [r] = await dbc.query("SHOW GLOBAL STATUS WHERE Variable_name IN ('Threads_connected','Threads_running')"); const m = Object.fromEntries(r.map((x) => [x.Variable_name, Number(x.Value)])); conns = m.Threads_connected; running = m.Threads_running; } catch { /* ignore */ } }
    const secs = (Date.now() - last) / 1000; last = Date.now();
    const row = { t: Math.round((Date.now() - t0) / 1000), rps: Math.round(winCount / secs), errPerSec: +(winErr / secs).toFixed(1), inflight, cpuPct: Math.round(100 * (1 - idle / tot)), freeMemGB: +(os.freemem() / 1073741824).toFixed(1), dbConns: conns, dbRunning: running };
    winCount = winErr = 0; timeline.push(row);
    console.log(`  [${label}] t=${row.t}s rps=${row.rps} err/s=${row.errPerSec} inflight=${row.inflight} cpu=${row.cpuPct}% db=${row.dbConns}/${row.dbRunning}`);
  }, 5000);
  sampler = { timeline, stop: async () => { clearInterval(iv); clearInterval(probe); if (dbc) await dbc.end().catch(() => {}); } };
}
async function endPhase(name, extra = {}) {
  await sampler.stop();
  const rows = Object.entries(stats).map(([g, s]) => ({ group: g, n: s.n, err: s.err, errPct: +(100 * s.err / s.n).toFixed(2), p50: pct(s.lat, 0.5), p95: pct(s.lat, 0.95), p99: pct(s.lat, 0.99), max: Math.round(s.max), status: s.status, avgKB: bytes[g] ? +(bytes[g].total / bytes[g].n / 1024).toFixed(1) : undefined }));
  const tl = sampler.timeline;
  const out = { phase: name, ...extra, connectionErrors: { ...errCodes }, readsFailedForStudent: { ...gaveUp }, peakInflight, peakRps: Math.max(0, ...tl.map((t) => t.rps)), peakCpuPct: Math.max(0, ...tl.map((t) => t.cpuPct)), peakDbConns: Math.max(0, ...tl.map((t) => t.dbConns || 0)), minFreeMemGB: Math.min(99, ...tl.map((t) => t.freeMemGB)), rows, timeline: tl };
  console.log(`\n=== ${name} ===  peak rps ${out.peakRps}, peak in-flight ${peakInflight}, peak CPU ${out.peakCpuPct}%, peak DB connections ${out.peakDbConns}`);
  console.table(rows.map((r) => ({ group: r.group, n: r.n, err: r.err, 'err%': r.errPct, p50: r.p50, p95: r.p95, p99: r.p99, max: r.max, kB: r.avgKB })));
  fs.mkdirSync(OUT_DIR, { recursive: true });
  fs.writeFileSync(path.join(OUT_DIR, `scale-${name}.json`), JSON.stringify(out, null, 1));
  return out;
}
async function pool(items, conc, fn) { let i = 0; await Promise.all(Array.from({ length: conc }, async () => { while (i < items.length) { const k = i++; await fn(items[k], k); } })); }

// ---------- state ----------
let S = fs.existsSync(STATE_FILE) ? JSON.parse(fs.readFileSync(STATE_FILE, 'utf8')) : {};
const save = () => fs.writeFileSync(STATE_FILE, JSON.stringify(S));

// ---------- phase: people (accounts are inserted directly: creating them is not what is measured) ----------
async function people() {
  const c = await mysql.createConnection(DB);
  const [depts] = await c.query('SELECT id, code, name FROM departments WHERE tenant_id = 1 ORDER BY id');
  if (!depts.length) throw new Error('run seed:clean on this database first');
  const [[have]] = await c.query("SELECT COUNT(*) n FROM students WHERE reg_id LIKE 'LS%' OR reg_id LIKE 'LF%'");
  if (have.n) throw new Error(`${have.n} load users already exist - use a fresh database`);
  const pw = await hash(PW); // one hash for all; every sign-in still verifies a full scrypt
  await c.query('UPDATE students SET password_hash = ?, must_change_password = 0 WHERE reg_id = ?', [pw, 'T-CSE-248']);
  const t0 = Date.now(), list = [];
  for (let i = 0; i < N_FACULTY; i++) list.push({ kind: 'faculty', reg: 'LF' + pad(i + 1, 5), dept: depts[i % depts.length], name: `Faculty ${i + 1}` });
  for (let i = 0; i < N_STUDENTS; i++) list.push({ kind: 'student', reg: 'LS' + pad(i + 1, 5), dept: depts[i % depts.length], name: `Student ${i + 1}` });
  for (let off = 0; off < list.length; off += 1000) {
    const part = list.slice(off, off + 1000);
    const [r] = await c.query('INSERT INTO students (tenant_id, reg_id, role, password_hash, name, department, advisor, programme, batch, attendance, year) VALUES ?',
      [part.map((p) => [1, p.reg, p.kind, pw, p.name, p.dept.name, '-', p.kind === 'student' ? 'B.Tech' : '-', p.kind === 'student' ? '2023-2027' : '-', 80, p.kind === 'student' ? 2 : null])]);
    const ids = part.map((_, k) => r.insertId + k);
    await c.query('INSERT INTO user_roles (user_id, role) VALUES ?', [ids.map((id, k) => [id, part[k].kind])]);
    await c.query('INSERT INTO user_departments (user_id, department_id) VALUES ?', [ids.map((id, k) => [id, part[k].dept.id])]);
    await c.query('INSERT INTO student_profiles (student_id, email, phone, emergency_name, emergency_phone, guardian_phone) VALUES ?', [ids.map((id, k) => [id, `${part[k].reg.toLowerCase()}@svec.edu.in`, '9876500000', '-', '9876500000', '9876500000'])]);
    await c.query('INSERT INTO student_xp (student_id, tenant_id, department_id, xp, level, tier, next_xp) VALUES ?', [ids.map((id, k) => [id, 1, part[k].dept.id, 0, 1, 'Novice', 100])]);
    part.forEach((p, k) => { p.id = ids[k]; });
  }
  S = { depts: depts.map((d) => ({ id: d.id, code: d.code, name: d.name })),
    faculty: list.filter((p) => p.kind === 'faculty').map((p) => ({ reg: p.reg, id: p.id, deptId: p.dept.id, dept: p.dept.name, name: p.name })),
    students: list.filter((p) => p.kind === 'student').map((p) => ({ reg: p.reg, id: p.id })) };
  save(); await c.end();
  console.log(`people: ${N_FACULTY} faculty + ${N_STUDENTS} students in ${((Date.now() - t0) / 1000).toFixed(1)} s`);
}

// ---------- phase: content (10 courses per faculty, each from a Telusko playlist; 10 units x 20 video topics) ----------
const HUES = [['#f6b26b', '#e2703a'], ['#8e7cf0', '#4a3aa8'], ['#ef8fb1', '#c2456f'], ['#5cc6b5', '#227a74'], ['#7fb1f5', '#3a66c4']];
const GLYPHS = ['∑', '{ }', 'अ', '|ψ⟩', 'Ω', 'π', '⚙', '∫'];
const courseId = (ci) => 'TL' + pad(ci, 6);
async function content() {
  const conns = await Promise.all(Array.from({ length: 6 }, () => mysql.createConnection(DB)));
  const t0 = Date.now(); let done = 0;
  const courses = [];
  S.faculty.forEach((f, fi) => { for (let k = 0; k < COURSES_EACH; k++) courses.push({ ci: fi * COURSES_EACH + k, f }); });
  // courses first (one batch per 1000)
  for (let off = 0; off < courses.length; off += 1000) {
    await conns[0].query('INSERT INTO courses (id, tenant_id, code, title, instructor, department, hue1, hue2, glyph, position, owner_id, department_id, published) VALUES ?', [courses.slice(off, off + 1000).map(({ ci, f }) => {
      const p = TELUSKO[ci % TELUSKO.length], h = HUES[ci % HUES.length];
      return [courseId(ci), 1, 'TL' + pad(ci + 1, 5), `${p.title.split('|')[0].trim().slice(0, 120)} · Batch ${Math.floor(ci / TELUSKO.length) + 1}`, f.name, f.dept, h[0], h[1], GLYPHS[ci % GLYPHS.length], 100, f.id, f.deptId, 1];
    })]);
  }
  console.log(`  ${courses.length} courses inserted`);
  // units, topics and one video item per topic, course by course over several connections
  let next = 0;
  await Promise.all(conns.map(async (c) => {
    while (next < courses.length) {
      const batch = courses.slice(next, next + 10); next += 10;
      const unitRows = []; batch.forEach(({ ci }) => { const p = TELUSKO[ci % TELUSKO.length]; for (let u = 0; u < UNITS; u++) unitRows.push([courseId(ci), u, `Unit ${u + 1} · ${p.videos[(u * TOPICS) % p.videos.length].title.slice(0, 150)}`]); });
      const [ur] = await c.query('INSERT INTO units (course_id, position, title) VALUES ?', [unitRows]);
      const topics = [], items = [];
      unitRows.forEach((row, k) => {
        const unitId = ur.insertId + k, cid = row[0], u = row[1], ci = Number(cid.slice(2)), p = TELUSKO[ci % TELUSKO.length];
        for (let t = 0; t < TOPICS; t++) {
          const v = p.videos[(u * TOPICS + t) % p.videos.length], tid = `${cid}u${u}t${t}`;
          topics.push([tid, unitId, cid, t, 'topic', v.title.slice(0, 200)]);
          items.push(['i' + tid, tid, cid, 0, 'video', v.title.slice(0, 200), `https://www.youtube.com/watch?v=${v.id}`, v.sec]);
        }
      });
      await c.query('INSERT INTO topics (id, unit_id, course_id, position, type, title) VALUES ?', [topics]);
      await c.query('INSERT INTO topic_items (id, topic_id, course_id, position, kind, title, src, duration_sec) VALUES ?', [items]);
      done += batch.length;
      if (done % 500 === 0) console.log(`  ${done}/${courses.length} courses filled (${((Date.now() - t0) / 1000).toFixed(0)} s)`);
    }
  }));
  await Promise.all(conns.map((c) => c.end()));
  S.content = { courses: courses.length, units: courses.length * UNITS, topics: courses.length * UNITS * TOPICS, seconds: +((Date.now() - t0) / 1000).toFixed(1) };
  save(); console.log('content:', S.content);
}

// ---------- phase: quizzes (100 faculty sign in and write 100 questions each through the authoring API) ----------
const BANK = [
  ['Which keyword creates an object in Java?', 'new', ['class', 'this', 'create']], ['What does JVM stand for?', 'Java Virtual Machine', ['Java Variable Method', 'Joint Virtual Memory', 'Java Visual Model']],
  ['Which collection does not allow duplicates?', 'Set', ['List', 'ArrayList', 'Queue']], ['Which method starts a thread in Java?', 'start()', ['run()', 'begin()', 'init()']],
  ['What does OOP encapsulation hide?', 'Internal state', ['Method names', 'Class names', 'Comments']], ['Which annotation marks a Spring Boot entry class?', '@SpringBootApplication', ['@Entity', '@Bean', '@Service']],
  ['Which annotation exposes a REST controller in Spring?', '@RestController', ['@Repository', '@Component', '@Configuration']], ['Which Python type is immutable?', 'tuple', ['list', 'dict', 'set']],
  ['What does len() return for a string?', 'Its number of characters', ['Its memory size', 'Its last index', 'Its hash']], ['Which keyword defines a function in Python?', 'def', ['func', 'function', 'lambda']],
  ['What does NumPy mainly provide?', 'Fast n-dimensional arrays', ['Web routing', 'Database drivers', 'GUI widgets']], ['Which command creates a new Git branch?', 'git branch name', ['git new name', 'git make name', 'git fork name']],
  ['What does git commit do?', 'Records staged changes', ['Uploads to GitHub', 'Deletes a branch', 'Clones a repo']], ['What is a Docker image?', 'A read-only template for containers', ['A running container', 'A virtual machine', 'A log file']],
  ['Which file describes how to build a Docker image?', 'Dockerfile', ['compose.lock', 'image.json', 'build.xml']], ['What does FastAPI generate automatically?', 'OpenAPI docs', ['CSS files', 'SQL schemas', 'Unit tests']],
  ['Which Terraform command shows planned changes?', 'terraform plan', ['terraform show', 'terraform list', 'terraform diff']], ['What kind of database is MongoDB?', 'Document database', ['Graph database', 'Relational database', 'Key-value cache only']],
  ['What does an interface in Java contain by default?', 'Abstract methods', ['Constructors', 'Instance fields', 'Private classes']], ['Which Java feature arrived with records?', 'Compact data classes', ['Lambdas', 'Generics', 'Annotations']],
];
async function quizzes() {
  const c = await mysql.createConnection(DB);
  const authors = S.faculty.slice(0, N_QUIZZES).map((f, qi) => ({ f, qi, cid: courseId(qi * COURSES_EACH) }));
  const [units] = await c.query('SELECT id, course_id FROM units WHERE position = ? AND course_id IN (?)', [UNITS - 1, authors.map((a) => a.cid)]);
  const lastUnit = Object.fromEntries(units.map((u) => [u.course_id, u.id])); await c.end();
  startSampler('quizzes'); const t0 = Date.now(); let built = 0, failed = 0;
  await Promise.all(authors.map(async (a) => {
    const ip = xff(60000 + a.qi);
    const li = await req('faculty-login', 'POST', '/auth/login', null, { regId: a.f.reg, password: PW }, ip);
    if (li.status !== 200) { failed++; return; }
    const t = li.json.token;
    const must = async (g, m, u, b) => { const r = await req(g, m, u, t, b, ip); if (r.status >= 300) throw new Error(`${g} ${r.status}`); return r.json; };
    try {
      const quiz = await must('author-create-quiz', 'POST', '/author/tests', { courseId: a.cid, title: `${TELUSKO[(a.qi * COURSES_EACH) % TELUSKO.length].title.split('|')[0].trim().slice(0, 80)} - Unit test ${a.qi + 1}`, durationSec: 3600, minSubmitSec: 0, status: 'live', shuffleQuestions: true, windowLabel: 'Load test' });
      for (let j = 0; j < Q_PER_QUIZ; j++) {
        const [q, right, wrong] = BANK[(j + a.qi) % BANK.length], ans = j % 4, options = [...wrong]; options.splice(ans, 0, right);
        await must('author-add-question', 'POST', `/author/tests/${quiz.id}/questions`, { q: `Q${j + 1}. ${q}`, options, answer: ans });
      }
      await must('author-add-quiz-topic', 'POST', `/author/units/${lastUnit[a.cid]}/topics`, { title: 'Unit test', type: 'quiz', testId: quiz.id });
      a.testId = quiz.id; built++;
    } catch (e) { failed++; a.error = e.message; }
  }));
  S.quizzes = authors.map(({ qi, cid, testId, error }) => ({ qi, cid, testId, error })); save();
  await endPhase('1-author-quizzes', { quizzes: built, failed, questions: built * Q_PER_QUIZ, seconds: +((Date.now() - t0) / 1000).toFixed(1) });
}

// ---------- phase: login (all students at once, as the sign-in page does: retry on 503 with growing pauses) ----------
async function login() {
  S.students.forEach((p) => { delete p.token; }); // a student who does not get in this time has no session, whatever an earlier run left behind
  startSampler('login'); const t0 = Date.now(); let ok = 0, fail = 0;
  const order = S.students.map((p, i) => ({ p, i })).sort(() => Math.random() - 0.5);
  await Promise.all(order.map(async ({ p, i }) => {
    const ip = xff(1000 + i); let r;
    await sleep(Math.random() * RAMP * 1000);
    for (let a = 0; a < 21; a++) { r = await req('login', 'POST', '/auth/login', null, { regId: p.reg, password: PW }, ip); if (r.status !== 503) break; await sleep(Math.min(20000, 2500 * 1.25 ** a) * rnd(0.7, 1.3)); }
    if (r.status !== 200 || !r.json || !r.json.token) { fail++; return; }
    ok++; p.token = r.json.token;
    await Promise.all([req('landing-ui-config', 'GET', '/ui/config', p.token, null, ip), req('landing-layout', 'GET', '/layout/mine', p.token, null, ip), req('landing-unread', 'GET', '/messages/unread', p.token, null, ip), req('landing-courses', 'GET', '/courses', p.token, null, ip)]);
  }));
  const secs = (Date.now() - t0) / 1000; save();
  await endPhase('2-login', { students: S.students.length, ok, fail, seconds: +secs.toFixed(1), signInsPerSec: +(ok / secs).toFixed(1) });
}

// ---------- phase: enrol (catalogue of 10,000 courses, the quiz course + 2 others each, then "My courses") ----------
async function enrol() {
  const quizCourses = S.quizzes.filter((q) => q.testId);
  startSampler('enrol'); const t0 = Date.now();
  await Promise.all(S.students.map(async (st, i) => {
    const ip = xff(100000 + i), q = quizCourses[i % quizCourses.length];
    st.quiz = q.testId; st.quizCourse = q.cid;
    const total = N_FACULTY * COURSES_EACH; const a = courseId((i * 7919 + 13) % total), b = courseId((i * 104729 + 71) % total);
    st.watchCourse = a === q.cid ? b : a;
    await sleep(Math.random() * RAMP * 1000);
    // what the Browse tab does now: the first page, then about half the students search and a third go to page 2
    await req('catalogue', 'GET', '/courses/catalog?page=1', st.token, null, ip);
    if (i % 2 === 0) await req('catalogue-search', 'GET', `/courses/catalog?q=${encodeURIComponent(['java', 'python', 'spring', 'git', 'docker', 'sql'][i % 6])}`, st.token, null, ip);
    if (i % 3 === 0) await req('catalogue-page-2', 'GET', '/courses/catalog?page=2', st.token, null, ip);
    for (const cid of new Set([q.cid, a, b])) await req('enrol', 'POST', `/courses/${cid}/enrol`, st.token, {}, ip);
    await req('my-courses', 'GET', '/courses', st.token, null, ip);
  }));
  save();
  await endPhase('3-enrol', { students: S.students.length, enrolments: S.students.length * 3, seconds: +((Date.now() - t0) / 1000).toFixed(1) });
}

// ---------- phase: repair (students the storm left without a session or an enrolment try again later, at a calm moment) ----------
async function repair() {
  startSampler('repair'); const t0 = Date.now(); let signedIn = 0, enrolled = 0;
  const missing = S.students.map((st, i) => ({ st, i })).filter(({ st }) => !st.token);
  await pool(missing, 60, async ({ st, i }) => {
    const r = await req('retry-login', 'POST', '/auth/login', null, { regId: st.reg, password: PW }, xff(1000 + i));
    if (r.status === 200 && r.json && r.json.token) { st.token = r.json.token; signedIn++; }
  });
  const c = await mysql.createConnection(DB);
  const [rows] = await c.query('SELECT student_id, course_id FROM enrollments'); await c.end();
  const have = new Set(rows.map((r) => `${r.student_id}|${r.course_id}`));
  const todo = [];
  S.students.forEach((st, i) => { if (!st.quizCourse) return; for (const cid of new Set([st.quizCourse, st.watchCourse])) if (!have.has(`${st.id}|${cid}`)) todo.push({ st, i, cid }); });
  await pool(todo, 100, async ({ st, i, cid }) => { const r = await req('retry-enrol', 'POST', `/courses/${cid}/enrol`, st.token, {}, xff(100000 + i)); if (r.status === 200) enrolled++; });
  save();
  await endPhase('3b-retry', { signInsRetried: missing.length, signedIn, enrolmentsRetried: todo.length, enrolled, studentsWithSession: S.students.filter((s) => s.token).length, seconds: +((Date.now() - t0) / 1000).toFixed(1) });
}

// ---------- background behaviour of every signed-in student ----------
function background(sts, until) {
  return Promise.all(sts.map(async (st, i) => {
    const ip = xff(400000 + i);
    const unread = (async () => { await sleep(Math.random() * UNREAD_SEC * 1000); while (Date.now() < until()) { await req('unread-poll', 'GET', '/messages/unread', st.token, null, ip); await sleep(UNREAD_SEC * 1000 * rnd(0.9, 1.1)); } })();
    const pres = (async () => { await sleep(Math.random() * PRESENCE_SEC * 1000); while (Date.now() < until()) { await req('presence-ping', 'POST', '/presence/ping', st.token, {}, ip); await sleep(PRESENCE_SEC * 1000 * rnd(0.9, 1.1)); } })();
    await Promise.all([unread, pres]);
  }));
}

// ---------- phase: exam (all 10,000 students take a 100-question quiz at once) ----------
async function exam() {
  startSampler('exam'); const t0 = Date.now();
  const q = { submitted: 0, scoreCorrect: 0, scoreWrong: 0, startFailed: 0, saveFailed: 0, submitFailed: 0, answers: 0, minutes: [] };
  let stop = false; const bg = background(S.students, () => (stop ? 0 : Infinity));
  await Promise.all(S.students.map(async (st, i) => {
    const ip = xff(300000 + i), t = st.token;
    await sleep(Math.random() * RAMP * 1000);
    const began = Date.now();
    await req('quiz-list', 'GET', '/tests', t, null, ip);
    await req('quiz-open', 'GET', `/tests/${st.quiz}/attempt`, t, null, ip);
    const s = await req('quiz-start', 'POST', `/tests/${st.quiz}/attempts`, t, { camOk: false }, ip);
    if (s.status !== 201) { q.startFailed++; return; }
    const a = s.json.attempt, state = a.state.map((x) => ({ ...x })); let expected = 0;
    for (let j = 0; j < state.length; j++) {
      await sleep(rnd(THINK[0], THINK[1]) * 1000);
      const right = a.paper[j].qi % 4, ans = Math.random() < 0.6 ? right : Math.floor(Math.random() * a.paper[j].opts.length);
      if (ans === right) expected++;
      state[j] = { ans, flag: false, seen: true };
      const v = await req('quiz-autosave', 'PUT', `/attempts/${a.id}`, t, { state, cur: j }, ip); q.answers++;
      if (v.status !== 200) q.saveFailed++;
    }
    const sub = await req('quiz-submit', 'POST', `/attempts/${a.id}/submit`, t, { state }, ip);
    if (sub.status === 200 && sub.json.submitted) { q.submitted++; q.minutes.push((Date.now() - began) / 60000); if (sub.json.result.score === expected && sub.json.result.total === state.length) q.scoreCorrect++; else q.scoreWrong++; } else q.submitFailed++;
    await req('quiz-result-list', 'GET', '/tests', t, null, ip);
  }));
  stop = true; await bg;
  const mins = q.minutes.sort((x, y) => x - y); delete q.minutes;
  await endPhase('4-exam-10000-students', { students: S.students.length, quizzes: N_QUIZZES, questionsEach: Q_PER_QUIZ, thinkSec: THINK, ...q, examMinutesMedian: +(mins[Math.floor(mins.length / 2)] || 0).toFixed(1), examMinutesMax: +(mins[mins.length - 1] || 0).toFixed(1), seconds: +((Date.now() - t0) / 1000).toFixed(1) });
}

// ---------- phase: watch (all 10,000 students open an enrolled course and watch a video at once) ----------
async function watch() {
  startSampler('watch'); const t0 = Date.now();
  const w = { watchers: 0, syncs: 0, syncFailed: 0, courseOpenFailed: 0, savedSec: 0 };
  let stop = false; const bg = background(S.students, () => (stop ? 0 : Infinity));
  await Promise.all(S.students.map(async (st, i) => {
    // --course shared: each student opens the course their quiz belongs to (100 courses for 10,000 students, like a real class);
    // the default gives every student a different one of the 10,000 courses, which is the hardest case for the cache
    const ip = xff(200000 + i), t = st.token, cid = arg('course', 'distinct') === 'shared' ? st.quizCourse : st.watchCourse, item = `i${cid}u0t0`;
    await sleep(Math.random() * RAMP * 1000);
    const open = await req('course-open', 'GET', `/courses/${cid}`, t, null, ip);
    if (open.status !== 200) { w.courseOpenFailed++; return; }
    const start = Date.now(); let last = null;
    while (true) {
      const el = Math.min(WATCH_SEC, (Date.now() - start) / 1000);
      const r = await req('video-sync', 'POST', `/items/${item}/progress`, t, { watched: el, position: el }, ip);
      w.syncs++; if (r.status === 200) last = r.json; else w.syncFailed++;
      if (el >= WATCH_SEC) break;
      await sleep(SYNC_SEC * 1000 * rnd(0.97, 1.03));
    }
    w.watchers++; w.savedSec += last ? last.watched : 0;
  }));
  stop = true; await bg;
  await endPhase('5-watch-10000-students', { students: S.students.length, watchSecEach: WATCH_SEC, syncEverySec: SYNC_SEC, ...w, avgSavedSec: +(w.savedSec / Math.max(1, w.watchers)).toFixed(1), seconds: +((Date.now() - t0) / 1000).toFixed(1) });
}

// ---------- verification against the database ----------
async function verify() {
  const c = await mysql.createConnection(DB);
  const one = async (sql) => Object.values((await c.query(sql))[0][0])[0];
  const v = {
    faculty: await one("SELECT COUNT(*) FROM students WHERE reg_id LIKE 'LF%'"), students: await one("SELECT COUNT(*) FROM students WHERE reg_id LIKE 'LS%'"),
    courses: await one("SELECT COUNT(*) FROM courses WHERE id LIKE 'TL%'"), units: await one("SELECT COUNT(*) FROM units WHERE course_id LIKE 'TL%'"),
    topics: await one("SELECT COUNT(*) FROM topics WHERE course_id LIKE 'TL%'"), videoItems: await one("SELECT COUNT(*) FROM topic_items WHERE kind='video'"),
    distinctTeluskoVideos: await one("SELECT COUNT(DISTINCT src) FROM topic_items WHERE kind='video'"),
    quizzes: await one('SELECT COUNT(*) FROM tests'), questions: await one('SELECT COUNT(*) FROM questions'),
    enrolments: await one('SELECT COUNT(*) FROM enrollments'), attempts: await one('SELECT COUNT(*) FROM test_attempts'),
    submittedAttempts: await one('SELECT COUNT(*) FROM test_attempts WHERE submitted_at IS NOT NULL'), avgScore: await one('SELECT ROUND(AVG(score),1) FROM test_attempts WHERE submitted_at IS NOT NULL'),
    videoProgressRows: await one("SELECT COUNT(*) FROM item_progress"), avgWatchedSec: await one('SELECT ROUND(AVG(watched_sec)) FROM item_progress'),
    dbSizeMB: await one(`SELECT ROUND(SUM(data_length+index_length)/1048576) FROM information_schema.tables WHERE table_schema='${DB.database}'`),
  };
  await c.end(); console.log('\n=== database check ==='); console.table(v);
  fs.mkdirSync(OUT_DIR, { recursive: true }); fs.writeFileSync(path.join(OUT_DIR, 'scale-verify.json'), JSON.stringify({ ...v, content: S.content }, null, 1));
}

const PHASES = { people, content, quizzes, login, enrol, repair, exam, watch, verify };
(async () => {
  for (const p of String(arg('phase', 'people,content,quizzes,login,enrol,exam,watch,verify')).split(',')) {
    console.log(`\n##### phase ${p} #####`);
    if (!PHASES[p]) throw new Error('unknown phase ' + p);
    await PHASES[p]();
  }
  process.exit(0);
})().catch((e) => { console.error(e); process.exit(1); });
