const db = require('../config/db');
const User = require('../models/User');
const { bad, forbidden, notFound } = require('../utils/errors');
const { plain } = require('../utils/text');

// Management, Principal and Admin publish for the whole college (or for chosen departments); an HOD publishes for chosen departments of their own.
const POSTERS = ['management', 'principal', 'admin', 'hod'];
const SEE_ALL = ['management', 'principal', 'admin'];
const CATS = ['event', 'extracurricular', 'academic', 'circular'];
const ph = (n) => Array(n).fill('?').join(',');

// A notice with no departments is for everyone. One with departments is seen by the people attached to one of them (faculty, students, HODs),
// by its author, and by Management, Principal and Admin.
const visibleTo = (user) => (SEE_ALL.includes(user.role) ? { sql: '', p: [] } : {
  sql: ` AND (n.author_id = ? OR NOT EXISTS (SELECT 1 FROM notice_departments nd WHERE nd.notice_id = n.id)
          OR EXISTS (SELECT 1 FROM notice_departments nd JOIN user_departments ud ON ud.department_id = nd.department_id AND ud.user_id = ? WHERE nd.notice_id = n.id))`,
  p: [user.id, user.id],
});

const list = async (user, q) => {
  const limit = Math.min(100, Math.max(1, Number(q.limit) || 50)) | 0;
  const cat = q.category && CATS.includes(q.category) ? q.category : null;
  const vis = visibleTo(user);
  const rows = await db.query(
    `SELECT n.id, n.category, n.title, n.body, n.pinned, n.author_id AS authorId, UNIX_TIMESTAMP(n.created_at) * 1000 AS at, s.name AS author FROM notices n JOIN students s ON s.id = n.author_id
      WHERE n.tenant_id = ?${cat ? ' AND n.category = ?' : ''}${vis.sql} ORDER BY n.pinned DESC, n.created_at DESC LIMIT ${limit}`,
    [user.tenantId, ...(cat ? [cat] : []), ...vis.p]);
  const targets = rows.length ? await db.query(`SELECT nd.notice_id AS noticeId, d.id, d.code FROM notice_departments nd JOIN departments d ON d.id = nd.department_id WHERE nd.notice_id IN (${ph(rows.length)}) ORDER BY d.code`, rows.map((r) => r.id)) : [];
  return {
    notices: rows.map((r) => ({
      id: r.id, category: r.category, title: r.title, body: r.body, pinned: !!r.pinned, at: Number(r.at), author: r.author,
      departments: targets.filter((t) => t.noticeId === r.id).map(({ id, code }) => ({ id, code })),
      canEdit: user.role === 'hod' ? r.authorId === user.id : SEE_ALL.includes(user.role),
    })),
    canPost: POSTERS.includes(user.role),
  };
};

const assertPoster = (u) => { if (!POSTERS.includes(u.role)) throw forbidden('Your current role cannot publish notices'); };

async function clean(user, raw) {
  const title = plain(raw.title), body = plain(raw.body);
  if (title.length < 3 || title.length > 200) throw bad('Title must be 3-200 characters', 'validation');
  if (!body || body.length > 8000) throw bad('Write the notice (up to 8000 characters)', 'validation');
  if (!CATS.includes(raw.category)) throw bad('Choose a category', 'validation');
  const wanted = [...new Set((Array.isArray(raw.departmentIds) ? raw.departmentIds : []).map(Number).filter(Boolean))];
  const known = new Set((await User.departments(user.tenantId)).map((d) => d.id));
  if (wanted.some((d) => !known.has(d))) throw bad('Unknown department', 'validation');
  if (user.role === 'hod') {
    if (!wanted.length) throw bad('Choose the department(s) this announcement is for', 'validation');
    const mine = await User.departmentIds(user.id);
    if (wanted.some((d) => !mine.includes(d))) throw forbidden('You can announce to your own departments only', 'dept_out_of_scope');
  }
  return { title, body, category: raw.category, pinned: raw.pinned ? 1 : 0, departmentIds: wanted };
}

const setTargets = async (t, id, ids) => {
  await t.query('DELETE FROM notice_departments WHERE notice_id = ?', [id]);
  if (ids.length) await t.query(`INSERT INTO notice_departments (notice_id, department_id) VALUES ${ids.map(() => '(?,?)').join(',')}`, ids.flatMap((d) => [id, d]));
};

async function create(user, raw) {
  assertPoster(user);
  const n = await clean(user, raw);
  const id = await db.tx(async (t) => {
    const r = await t.query('INSERT INTO notices (tenant_id, author_id, category, title, body, pinned) VALUES (?,?,?,?,?,?)', [user.tenantId, user.id, n.category, n.title, n.body, n.pinned]);
    await setTargets(t, r.insertId, n.departmentIds);
    return r.insertId;
  });
  return { id };
}

async function update(user, id, raw) {
  assertPoster(user);
  const n = await clean(user, raw);
  await db.tx(async (t) => {
    const own = user.role === 'hod' ? ' AND author_id = ?' : '';
    const r = await t.query(`UPDATE notices SET category = ?, title = ?, body = ?, pinned = ? WHERE id = ? AND tenant_id = ?${own}`, [n.category, n.title, n.body, n.pinned, id, user.tenantId, ...(own ? [user.id] : [])]);
    if (!r.affectedRows) throw notFound('Notice not found');
    await setTargets(t, id, n.departmentIds);
  });
  return { ok: true };
}

async function remove(user, id) {
  assertPoster(user);
  const own = user.role === 'hod' ? ' AND author_id = ?' : '';
  await db.query(`DELETE FROM notices WHERE id = ? AND tenant_id = ?${own}`, [id, user.tenantId, ...(own ? [user.id] : [])]);
  return { ok: true };
}

// Unread = notices this person can see that others published after they last opened the board. A person with no record yet starts at zero
// (the notices that were already there are not "new" to them).
async function unread(user) {
  const row = await db.one('SELECT UNIX_TIMESTAMP(seen_at) AS at FROM notice_seen WHERE user_id = ?', [user.id]);
  if (!row) { await db.query('INSERT IGNORE INTO notice_seen (user_id) VALUES (?)', [user.id]); return { unread: 0 }; }
  const vis = visibleTo(user);
  const r = await db.one(`SELECT COUNT(*) AS n FROM notices n WHERE n.tenant_id = ? AND n.author_id <> ? AND n.created_at > FROM_UNIXTIME(?)${vis.sql}`, [user.tenantId, user.id, row.at, ...vis.p]);
  return { unread: Number(r.n) };
}
const markSeen = async (user) => { await db.query('INSERT INTO notice_seen (user_id) VALUES (?) ON DUPLICATE KEY UPDATE seen_at = CURRENT_TIMESTAMP', [user.id]); return { ok: true }; };

module.exports = { list, create, update, remove, unread, markSeen };
