// Load generator: virtual students with the same polling/navigation behaviour as the real client.
//   node loadgen.js mixed  --users 10000 --ramp 60 --hold 120 --watch 0.3 --port 4010
//   node loadgen.js login  --n 600 --conc 64 --port 4010
const http = require('http');
const jwt = require('jsonwebtoken');
const mysql = require('mysql2/promise');
require('dotenv').config({ path: require('path').join(__dirname, '../.env') });

const arg = (k, d) => { const i = process.argv.indexOf('--' + k); return i > -1 ? process.argv[i + 1] : d; };
const MODE = process.argv[2];
const PORT = Number(arg('port', 4010));
const PORTS = String(arg('ports', PORT)).split(',').map(Number);
const agent = new http.Agent({ keepAlive: true, maxSockets: Number(arg('sockets', 800)), maxFreeSockets: 256 });
const SECRET = process.env.JWT_SECRET || 'dev-only-secret-change-me';

const stats = {}; // group -> { n, err, status:{}, lat:[] }
let windowCount = 0, windowErr = 0; const timeline = [];
const rec = (g, status, ms) => {
  const s = (stats[g] ||= { n: 0, err: 0, status: {}, lat: [] });
  s.n++; s.status[status] = (s.status[status] || 0) + 1; if (s.lat.length < 400000) s.lat.push(ms);
  windowCount++;
  if (status >= 400 || status === 0) { s.err++; windowErr++; }
};
const req = (group, method, path, token, body, xff) => new Promise((resolve) => {
  const t0 = process.hrtime.bigint();
  const data = body ? JSON.stringify(body) : null;
  const r = http.request({ agent, host: '127.0.0.1', port: PORTS[Math.floor(Math.random() * PORTS.length)], method, path: '/api' + path, timeout: 20000,
    headers: { ...(token ? { authorization: 'Bearer ' + token } : {}), ...(data ? { 'content-type': 'application/json', 'content-length': Buffer.byteLength(data) } : {}), ...(xff ? { 'x-forwarded-for': xff } : {}), 'accept-encoding': 'gzip' } }, (res) => {
    let size = 0; res.on('data', (c) => { size += c.length; });
    res.on('end', () => { rec(group, res.statusCode, Number(process.hrtime.bigint() - t0) / 1e6); resolve({ status: res.statusCode, size }); });
  });
  r.on('timeout', () => { r.destroy(); rec(group, 0, 20000); resolve({ status: 0 }); });
  r.on('error', () => { rec(group, 0, Number(process.hrtime.bigint() - t0) / 1e6); resolve({ status: 0 }); });
  if (data) r.write(data);
  r.end();
});
const pct = (a, p) => { if (!a.length) return 0; const s = [...a].sort((x, y) => x - y); return Math.round(s[Math.min(s.length - 1, Math.floor(s.length * p))]); };
const report = (extra = {}) => {
  const rows = Object.entries(stats).map(([g, s]) => ({ group: g, n: s.n, err: s.err, errPct: +(100 * s.err / s.n).toFixed(2), p50: pct(s.lat, 0.5), p95: pct(s.lat, 0.95), p99: pct(s.lat, 0.99), status: s.status }));
  return { ...extra, rows, timeline };
};
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const rnd = (a, b) => a + Math.random() * (b - a);

async function mixed() {
  const N = Number(arg('users', 10000)), RAMP = Number(arg('ramp', 60)), HOLD = Number(arg('hold', 120)), WATCH = Number(arg('watch', 0.3));
  const POLL = Number(arg('poll', 60)) * 1000, NAV = Number(arg('nav', 60)) * 1000, SYNC = Number(arg('sync', 6)) * 1000;
  const db = await mysql.createConnection({ host: process.env.DB_HOST, user: process.env.DB_USER, password: process.env.DB_PASSWORD, database: process.env.DB_NAME });
  const [rows] = await db.query('SELECT id FROM students WHERE reg_id LIKE "LD%" ORDER BY id LIMIT ?', [N]); await db.end();
  if (rows.length < N) throw new Error('only ' + rows.length + ' load users');
  const tok = (id) => jwt.sign({ sub: id, tid: 1, roles: ['student'], role: 'student' }, SECRET, { expiresIn: '2h' });
  const topics = ['c1u1t1', 'c2u1t1', 'c3u1t1', 'c4u1t1'];
  const bundles = [
    (t, x) => [req('courses', 'GET', '/courses', t, 0, x)],
    (t, x) => [req('course-detail', 'GET', '/courses/c2', t, 0, x)],
    (t, x) => [req('achievements', 'GET', '/achievements', t, 0, x), req('activity', 'GET', '/achievements/activity', t, 0, x), req('leaderboard', 'GET', '/achievements/leaderboard', t, 0, x)],
    (t, x) => [req('tests', 'GET', '/tests', t, 0, x)],
    (t, x) => [req('profile', 'GET', '/profile', t, 0, x)],
    (t, x) => [req('notices', 'GET', '/notices?limit=4', t, 0, x), req('inbox', 'GET', '/messages/inbox', t, 0, x)],
  ];
  const start = Date.now(), endAt = start + (RAMP + HOLD) * 1000;
  let active = 0, stop = false;
  const iv = setInterval(() => { const tl = { t: Math.round((Date.now() - start) / 1000), vus: active, rps: Math.round(windowCount / 5), errPerSec: +(windowErr / 5).toFixed(1) }; timeline.push(tl); windowCount = 0; windowErr = 0; console.log(JSON.stringify(tl)); }, 5000);

  const vu = async (id, idx) => {
    const t = tok(id), x = `10.${(idx >> 16) & 255}.${(idx >> 8) & 255}.${idx & 255}`;
    active++;
    await Promise.all([req('auth-me', 'GET', '/auth/me', t, 0, x), req('ui-config', 'GET', '/ui/config', t, 0, x), req('layout-mine', 'GET', '/layout/mine', t, 0, x), req('unread', 'GET', '/messages/unread', t, 0, x), req('courses', 'GET', '/courses', t, 0, x)]);
    const watcher = Math.random() < WATCH, topic = topics[idx % 4];
    const timers = [];
    const loop = (fn, every, jitter = 0.3, first = true) => { const go = async () => { if (stop) return; await fn(); if (!stop) timers.push(setTimeout(go, every * rnd(1 - jitter, 1 + jitter))); }; timers.push(setTimeout(go, first ? every * Math.random() : every)); };
    loop(() => req('unread', 'GET', '/messages/unread', t, 0, x), POLL);
    let pings = 0; loop(() => (pings++ < 4 ? req('presence', 'POST', '/presence/ping', t, {}, x) : Promise.resolve()), 120000);
    loop(() => Promise.all(bundles[Math.floor(Math.random() * bundles.length)](t, x)), NAV);
    if (watcher) { let w = 0; loop(() => { w += SYNC / 1000; return req('video-sync', 'POST', `/topics/${topic}/progress`, t, { watched: w, position: w % 10 }, x); }, SYNC, 0.05); }
    while (!stop) await sleep(1000);
    timers.forEach(clearTimeout); active--;
  };
  const per = (RAMP * 1000) / N; const vus = [];
  for (let i = 0; i < N; i++) { vus.push(vu(rows[i].id, i)); if (per >= 1) await sleep(per); else if (i % Math.ceil(1 / per) === 0) await sleep(1); }
  const left = endAt - Date.now(); if (left > 0) await sleep(left);
  stop = true; await Promise.all(vus); clearInterval(iv);
  console.log('RESULT ' + JSON.stringify(report({ mode: 'mixed', users: N, ramp: RAMP, hold: HOLD, watch: WATCH, poll: POLL / 1000, nav: NAV / 1000, sync: SYNC / 1000 })));
}

async function login() {
  const n = Number(arg('n', 600)), conc = Number(arg('conc', 64));
  let i = 0, t0 = Date.now();
  const worker = async () => { while (i < n) { const k = i++; const id = 'LD' + String((k % 30000) + 1).padStart(6, '0'); await req('login', 'POST', '/auth/login', null, { regId: id, password: 'veda@123' }, `172.16.${(k >> 8) & 255}.${k & 255}`); } };
  await Promise.all(Array.from({ length: conc }, worker));
  const secs = (Date.now() - t0) / 1000;
  console.log('RESULT ' + JSON.stringify(report({ mode: 'login', n, conc, seconds: +secs.toFixed(1), loginsPerSec: +(n / secs).toFixed(1) })));
}

async function sat() {
  const C = Number(arg('conc', 200)), SECS = Number(arg('secs', 30)), POOL = Number(arg('pool', 3000));
  const db = await mysql.createConnection({ host: process.env.DB_HOST, user: process.env.DB_USER, password: process.env.DB_PASSWORD, database: process.env.DB_NAME });
  const [rows] = await db.query('SELECT id FROM students WHERE reg_id LIKE "LD%" ORDER BY id LIMIT ?', [POOL]); await db.end();
  const toks = rows.map((r) => jwt.sign({ sub: r.id, tid: 1, roles: ['student'], role: 'student' }, SECRET, { expiresIn: '2h' }));
  const topics = ['c1u1t1', 'c2u1t1', 'c3u1t1', 'c4u1t1'];
  const only = arg('only', '');
  const kinds = (arg('mix', 'new') === 'old' ? [['unread', 35], ['video-sync', 28], ['courses', 8], ['course-detail', 4], ['achievements', 4], ['tests', 4], ['profile', 3], ['notices', 4], ['presence', 7], ['leaderboard', 3]] : [['unread', 8], ['video-sync', 25], ['courses', 5], ['course-detail', 3], ['achievements', 3], ['tests', 3], ['profile', 2], ['notices', 3], ['presence', 8], ['leaderboard', 2]]).filter(([k]) => !only || only === k);
  const total = kinds.reduce((a, [, w]) => a + w, 0);
  const pick = () => { let r = Math.random() * total; for (const [k, w] of kinds) { if ((r -= w) < 0) return k; } return kinds[0][0]; };
  const end = Date.now() + SECS * 1000; let n = 0;
  const iv = setInterval(() => { console.log(JSON.stringify({ rps: Math.round(windowCount / 5) })); windowCount = 0; windowErr = 0; }, 5000);
  const worker = async (w) => {
    let wsec = 0;
    while (Date.now() < end) {
      const i = (w * 7919 + n++) % toks.length, t = toks[i], x = `10.1.${(i >> 8) & 255}.${i & 255}`, k = pick();
      if (k === 'unread') await req(k, 'GET', '/messages/unread', t, 0, x);
      else if (k === 'video-sync') { wsec += 6; await req(k, 'POST', `/topics/${topics[i % 4]}/progress`, t, { watched: wsec, position: wsec % 10 }, x); }
      else if (k === 'courses') await req(k, 'GET', '/courses', t, 0, x);
      else if (k === 'course-detail') await req(k, 'GET', '/courses/c2', t, 0, x);
      else if (k === 'achievements') await req(k, 'GET', '/achievements', t, 0, x);
      else if (k === 'tests') await req(k, 'GET', '/tests', t, 0, x);
      else if (k === 'profile') await req(k, 'GET', '/profile', t, 0, x);
      else if (k === 'notices') await req(k, 'GET', '/notices?limit=4', t, 0, x);
      else if (k === 'presence') await req(k, 'POST', '/presence/ping', t, {}, x);
      else if (k === 'leaderboard') await req(k, 'GET', '/achievements/leaderboard', t, 0, x);
    }
  };
  const t0 = Date.now();
  await Promise.all(Array.from({ length: C }, (_, w) => worker(w)));
  clearInterval(iv);
  let tot = 0, err = 0; for (const s of Object.values(stats)) { tot += s.n; err += s.err; }
  console.log('RESULT ' + JSON.stringify(report({ mode: 'sat', conc: C, seconds: SECS, totalRps: Math.round(tot / ((Date.now() - t0) / 1000)), total: tot, errors: err })));
}
(MODE === 'login' ? login() : MODE === 'sat' ? sat() : mixed()).then(() => process.exit(0)).catch((e) => { console.error(e); process.exit(1); });
