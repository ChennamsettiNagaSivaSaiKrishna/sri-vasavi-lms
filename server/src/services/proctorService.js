const fsp = require('fs/promises');
const fs = require('fs');
const path = require('path');
const { ZipArchive } = require('archiver');
const db = require('../config/db');
const env = require('../config/env');
const storageGuard = require('./storageGuard');
const { bad, forbidden, notFound, conflict } = require('../utils/errors');

const policy = require('./proctorPolicy');
const Test = require('../models/Test');
const MAX_CAPTURES = 3; // the usual cap; the admin's setting (Global Parameters) decides
const MAX_BYTES = 250 * 1024;
const root = () => path.join(env.storageDir, 'proctor');

// Student side: the HUD sends a JPEG when it detects an anomaly. At most 3 per attempt; files stay on disk, only the path is stored.
async function capture(user, attemptId, buf, reason) {
  const a = await db.one('SELECT id, test_id AS testId, student_id AS studentId, submitted_at AS submittedAt FROM test_attempts WHERE id = ?', [attemptId]);
  if (!a || a.studentId !== user.id) throw notFound('Attempt not found');
  if (a.submittedAt) throw conflict('Attempt already submitted', 'already_submitted');
  if (!Buffer.isBuffer(buf) || buf.length < 500 || buf.length > MAX_BYTES || buf[0] !== 0xff || buf[1] !== 0xd8) throw bad('Send a JPEG under 250 KB', 'validation');
  const pol = await policy.policy(user.tenantId), max = pol.maxCaptures;
  if (!max || !policy.isProctored(pol, await Test.findCached(a.testId))) return { stored: false, limit: max }; // photos are off, or this quiz is not proctored: nothing is kept
  const { n: have } = await db.one('SELECT COUNT(*) AS n FROM proctor_captures WHERE attempt_id = ?', [attemptId]);
  if (Number(have) >= max) return { stored: false, limit: max };
  const n = Number(have) + 1;
  const rel = path.join('proctor', String(attemptId), `${n}.jpg`).replace(/\\/g, '/');
  await fsp.mkdir(path.join(env.storageDir, 'proctor', String(attemptId)), { recursive: true });
  await storageGuard.assertRoom(buf.length); // refuses the upload once STORAGE_MAX_MB is reached
  await fsp.writeFile(path.join(env.storageDir, rel), buf);
  await db.query('INSERT INTO proctor_captures (attempt_id, n, file_path, bytes, reason) VALUES (?,?,?,?,?)', [attemptId, n, rel, buf.length, String(reason || 'anomaly').slice(0, 60)]);
  return { stored: true, n, remaining: max - n };
}

// Faculty review: attempts with captures on tests of their courses (admin: all).
async function review(user, testId) {
  const p = [user.tenantId], w = ['t.tenant_id = ?'];
  if (user.role !== 'admin') { w.push('c.owner_id = ?'); p.push(user.id); }
  if (testId) { w.push('a.test_id = ?'); p.push(String(testId)); }
  const rows = await db.query(
    `SELECT pc.id, pc.attempt_id AS attemptId, pc.n, pc.reason, DATE_FORMAT(pc.at, "%Y-%m-%d %H:%i:%s") AS at, s.reg_id AS roll, s.name, (SELECT GROUP_CONCAT(d.code ORDER BY d.code) FROM user_departments ud JOIN departments d ON d.id = ud.department_id WHERE ud.user_id = s.id) AS dept, t.title AS quiz, a.violations
       FROM proctor_captures pc JOIN test_attempts a ON a.id = pc.attempt_id JOIN tests t ON t.id = a.test_id JOIN courses c ON c.id = t.course_id AND c.deleted_at IS NULL JOIN students s ON s.id = a.student_id
      WHERE ${w.join(' AND ')} ORDER BY pc.at DESC, pc.n LIMIT 600`, p,
  );
  const byAttempt = new Map();
  rows.forEach((r) => {
    if (!byAttempt.has(r.attemptId)) byAttempt.set(r.attemptId, { attemptId: r.attemptId, roll: r.roll, name: r.name, dept: r.dept, quiz: r.quiz, violations: r.violations, captures: [] });
    byAttempt.get(r.attemptId).captures.push({ id: r.id, n: r.n, reason: r.reason, at: r.at });
  });
  return { attempts: [...byAttempt.values()] };
}

async function image(user, id) {
  const r = await db.one(
    `SELECT pc.file_path AS filePath, t.tenant_id AS tenantId, c.owner_id AS ownerId FROM proctor_captures pc JOIN test_attempts a ON a.id = pc.attempt_id JOIN tests t ON t.id = a.test_id JOIN courses c ON c.id = t.course_id WHERE pc.id = ?`, [id]);
  if (!r || r.tenantId !== user.tenantId) throw notFound('Photo not found');
  if (user.role !== 'admin' && r.ownerId !== user.id) throw forbidden('Not your quiz', 'not_owner');
  const abs = path.join(env.storageDir, r.filePath);
  if (!fs.existsSync(abs)) throw notFound('The photo file is missing');
  return abs;
}

// ---- admin: storage stats, backup (zip) and clear ----
async function stats() {
  const r = await db.one('SELECT COUNT(*) AS photos, COALESCE(SUM(bytes), 0) AS bytes, MIN(at) AS oldest FROM proctor_captures');
  return { photos: Number(r.photos), bytes: Number(r.bytes), oldest: r.oldest };
}

async function backup(res) {
  const rows = await db.query(
    `SELECT pc.id, pc.file_path AS filePath, pc.reason, pc.at, a.id AS attemptId, s.reg_id AS roll, s.name, t.title AS quiz
       FROM proctor_captures pc JOIN test_attempts a ON a.id = pc.attempt_id JOIN students s ON s.id = a.student_id JOIN tests t ON t.id = a.test_id ORDER BY pc.at`);
  const zip = new ZipArchive({ zlib: { level: 1 } }); // JPEGs are already compressed
  zip.on('error', () => res.destroy());
  res.setHeader('Content-Type', 'application/zip');
  res.setHeader('Content-Disposition', `attachment; filename="proctor-photos-${new Date().toISOString().slice(0, 10)}.zip"`);
  zip.pipe(res);
  const q = (v) => `"${String(v ?? '').replace(/"/g, '""')}"`;
  let manifest = 'photo,roll,name,quiz,attempt,reason,captured_at\n';
  for (const r of rows) {
    const abs = path.join(env.storageDir, r.filePath);
    if (!fs.existsSync(abs)) continue;
    zip.file(abs, { name: r.filePath });
    manifest += [r.filePath, r.roll, r.name, r.quiz, r.attemptId, r.reason, new Date(r.at).toISOString()].map(q).join(',') + '\n';
  }
  zip.append(manifest, { name: 'manifest.csv' });
  await zip.finalize();
}

// olderThanDays = 0 clears everything. Rows first, then files, so a crash never leaves rows pointing at deleted files.
async function clear(olderThanDays) {
  const days = Number(olderThanDays) || 0;
  const rows = await db.query(days > 0 ? 'SELECT id, file_path AS filePath FROM proctor_captures WHERE at < NOW() - INTERVAL ? DAY' : 'SELECT id, file_path AS filePath FROM proctor_captures', days > 0 ? [days] : []);
  if (!rows.length) return { deleted: 0 };
  for (let i = 0; i < rows.length; i += 500) {
    const ids = rows.slice(i, i + 500).map((r) => r.id);
    await db.query(`DELETE FROM proctor_captures WHERE id IN (${ids.map(() => '?').join(',')})`, ids);
  }
  await Promise.all(rows.map((r) => fsp.rm(path.join(env.storageDir, r.filePath), { force: true })));
  // tidy empty attempt folders
  try { for (const d of await fsp.readdir(root())) { const full = path.join(root(), d); if (!(await fsp.readdir(full)).length) await fsp.rmdir(full); } } catch { /* nothing to tidy */ }
  return { deleted: rows.length };
}

// Automatic clean-up: photos older than the admin's "keep photos for N days" (0 = keep) are deleted, file and row, a few hundred at a time.
async function purgeOld() {
  const Setting = require('../models/Setting');
  let deleted = 0;
  for (const t of await db.query('SELECT id FROM tenants')) {
    const days = Number((await Setting.all(t.id)).proctor_photo_days);
    if (!days) continue;
    for (;;) {
      const rows = await db.query(
        `SELECT pc.id, pc.file_path AS filePath FROM proctor_captures pc JOIN test_attempts a ON a.id = pc.attempt_id JOIN tests q ON q.id = a.test_id
          WHERE q.tenant_id = ? AND pc.at < NOW() - INTERVAL ? DAY LIMIT 500`, [t.id, days]);
      if (!rows.length) break;
      await db.query(`DELETE FROM proctor_captures WHERE id IN (${rows.map(() => '?').join(',')})`, rows.map((r) => r.id));
      await Promise.all(rows.map((r) => fsp.rm(path.join(env.storageDir, r.filePath), { force: true })));
      deleted += rows.length;
      if (rows.length < 500) break;
    }
  }
  return { deleted };
}
// once shortly after start, then every 6 hours: one cheap query per college when nothing is due
function startPurge() {
  const run = () => purgeOld().catch((e) => console.error('[proctor] photo clean-up failed:', e.message));
  setTimeout(run, 60 * 1000).unref();
  setInterval(run, 6 * 3600 * 1000).unref();
}

module.exports = { capture, review, image, stats, backup, clear, purgeOld, startPurge, MAX_CAPTURES };
