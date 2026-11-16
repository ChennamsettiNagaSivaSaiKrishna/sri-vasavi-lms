const fsp = require('fs/promises');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const db = require('../config/db');
const cache = require('../config/cache');
const env = require('../config/env');
const storageGuard = require('./storageGuard');
const reg = require('../config/uiRegistry');
const schema = require('./widgetSchema');
const { bad, forbidden, notFound, conflict } = require('../utils/errors');

const SLUG = /^[a-z0-9][a-z0-9-]{1,38}$/;
const json = (v) => (typeof v === 'string' ? JSON.parse(v) : v);

// ---------- roles (built-in + custom) ----------
async function roles(tenantId) {
  return cache.wrap(`roles:${tenantId}`, 60, async () => {
    const rows = await db.query('SELECT role_key AS `key`, label, builtin FROM roles WHERE tenant_id = ? ORDER BY builtin DESC, label', [tenantId]);
    return rows.map((r) => ({ key: r.key, label: r.label, builtin: !!r.builtin }));
  });
}
const roleKeys = async (tenantId) => (await roles(tenantId)).map((r) => r.key);
const roleLabels = async (tenantId) => Object.fromEntries((await roles(tenantId)).map((r) => [r.key, r.label]));
const bustRoles = (tenantId) => cache.del(`roles:${tenantId}`);

async function createRole(tenantId, raw) {
  const key = String(raw.key || '').trim().toLowerCase(), label = String(raw.label || '').trim();
  if (!/^[a-z][a-z0-9]{2,15}$/.test(key)) throw bad('Role key: 3-16 lowercase letters/digits, starting with a letter', 'validation');
  if (label.length < 2 || label.length > 60) throw bad('Role name must be 2-60 characters', 'validation');
  if ((await roleKeys(tenantId)).includes(key)) throw conflict('That role already exists', 'duplicate');
  await db.query('INSERT INTO roles (tenant_id, role_key, label, builtin) VALUES (?,?,?,0)', [tenantId, key, label]);
  await bustRoles(tenantId);
  return { key };
}
async function renameRole(tenantId, key, label) {
  const l = String(label || '').trim();
  if (l.length < 2 || l.length > 60) throw bad('Role name must be 2-60 characters', 'validation');
  const r = await db.query('UPDATE roles SET label = ? WHERE tenant_id = ? AND role_key = ?', [l, tenantId, key]);
  if (!r.affectedRows) throw notFound('Role not found');
  await bustRoles(tenantId);
}
async function deleteRole(tenantId, key) {
  const r = (await roles(tenantId)).find((x) => x.key === key);
  if (!r) throw notFound('Role not found');
  if (r.builtin) throw forbidden('Built-in roles cannot be deleted', 'builtin');
  const used = await db.one('SELECT COUNT(*) AS n FROM user_roles ur JOIN students s ON s.id = ur.user_id WHERE ur.role = ? AND s.tenant_id = ?', [key, tenantId]);
  if (Number(used.n)) throw conflict(`${used.n} people still hold this role - reassign them first`, 'in_use');
  await db.tx(async (t) => {
    await t.query('DELETE FROM roles WHERE tenant_id = ? AND role_key = ?', [tenantId, key]);
    await t.query('DELETE FROM ui_page_roles WHERE role_key = ? AND page_id IN (SELECT id FROM ui_pages WHERE tenant_id = ?)', [key, tenantId]);
    await t.query('DELETE FROM ui_nav_overrides WHERE tenant_id = ? AND role_key = ?', [tenantId, key]);
    await t.query('DELETE FROM ui_blocks_hidden WHERE tenant_id = ? AND role_key = ?', [tenantId, key]);
    await t.query('DELETE FROM ui_layouts WHERE tenant_id = ? AND role = ?', [tenantId, key]);
  });
  await bustRoles(tenantId);
}

// ---------- pages ----------
async function assertRoles(tenantId, list) {
  const valid = await roleKeys(tenantId);
  const out = [...new Set((Array.isArray(list) ? list : []).map(String))];
  if (out.some((r) => !valid.includes(r))) throw bad('Unknown role in the page audience', 'validation');
  return out;
}
function pageFields(raw) {
  const title = String(raw.title || '').trim();
  if (title.length < 2 || title.length > 80) throw bad('Page title must be 2-80 characters', 'validation');
  return { title, icon: reg.ICONS.includes(raw.icon) ? raw.icon : 'file' };
}

async function listPages(tenantId) {
  const rows = await db.query(
    `SELECT p.id, p.slug, p.title, p.icon, p.published, UNIX_TIMESTAMP(p.updated_at) * 1000 AS updatedAt, (SELECT GROUP_CONCAT(r.role_key) FROM ui_page_roles r WHERE r.page_id = p.id) AS roles
       FROM ui_pages p WHERE p.tenant_id = ? ORDER BY p.title`, [tenantId]);
  return rows.map((r) => ({ ...r, published: !!r.published, updatedAt: Number(r.updatedAt), roles: r.roles ? r.roles.split(',') : [] }));
}
async function getPageAdmin(tenantId, id) {
  const p = await db.one('SELECT id, slug, title, icon, layout, published FROM ui_pages WHERE id = ? AND tenant_id = ?', [id, tenantId]);
  if (!p) throw notFound('Page not found');
  const r = await db.query('SELECT role_key AS role FROM ui_page_roles WHERE page_id = ?', [id]);
  return { ...p, published: !!p.published, layout: json(p.layout), roles: r.map((x) => x.role) };
}
// The sidebar list of pages lives in the cached per-role config: drop it for every role a page change touches.
const bustConfig = (tenantId, roles) => cache.del(...[...new Set(roles)].map((r) => `uicfg:${tenantId}:${r}`));
function assertAudience(published, roles) { if (published && !roles.length) throw bad('Choose at least one role to publish this page to - otherwise nobody can see it', 'validation'); }

async function createPage(tenantId, raw) {
  const slug = String(raw.slug || '').trim().toLowerCase();
  if (!SLUG.test(slug)) throw bad('Slug: 2-39 lowercase letters, digits or dashes', 'validation');
  const f = pageFields(raw), rolesList = await assertRoles(tenantId, raw.roles), tree = schema.layout(raw.layout || []);
  assertAudience(!!raw.published, rolesList);
  try {
    const id = await db.tx(async (t) => {
      const r = await t.query('INSERT INTO ui_pages (tenant_id, slug, title, icon, layout, published) VALUES (?,?,?,?,?,?)', [tenantId, slug, f.title, f.icon, JSON.stringify(tree), raw.published ? 1 : 0]);
      for (const k of rolesList) await t.query('INSERT INTO ui_page_roles (page_id, role_key) VALUES (?,?)', [r.insertId, k]);
      return r.insertId;
    });
    await bustConfig(tenantId, rolesList);
    return { id, slug };
  } catch (e) { if (e.code === 'ER_DUP_ENTRY') throw conflict('A page with that slug already exists', 'duplicate'); throw e; }
}
async function updatePage(tenantId, id, raw) {
  const cur = await getPageAdmin(tenantId, id);
  const f = pageFields(raw), rolesList = await assertRoles(tenantId, raw.roles), tree = schema.layout(raw.layout || []);
  assertAudience(!!raw.published, rolesList);
  await db.tx(async (t) => {
    await t.query('UPDATE ui_pages SET title = ?, icon = ?, layout = ?, published = ? WHERE id = ?', [f.title, f.icon, JSON.stringify(tree), raw.published ? 1 : 0, id]);
    await t.query('DELETE FROM ui_page_roles WHERE page_id = ?', [id]);
    for (const k of rolesList) await t.query('INSERT INTO ui_page_roles (page_id, role_key) VALUES (?,?)', [id, k]);
  });
  await cache.del(`page:${tenantId}:${cur.slug}`);
  await bustConfig(tenantId, [...cur.roles, ...rolesList]);
  return { ok: true };
}
async function deletePage(tenantId, id) {
  const cur = await getPageAdmin(tenantId, id);
  await db.query('DELETE FROM ui_pages WHERE id = ?', [id]);
  await db.query('DELETE FROM ui_nav_overrides WHERE tenant_id = ? AND item_key = ?', [tenantId, `page:${cur.slug}`]);
  await cache.del(`page:${tenantId}:${cur.slug}`);
  await bustConfig(tenantId, cur.roles);
}

// Page for the signed-in user: published and addressed to their active role.
async function pageForUser(user, slug) {
  const p = await cache.wrap(`page:${user.tenantId}:${slug}`, 60, async () => {
    const r = await db.one('SELECT id, slug, title, icon, layout, published FROM ui_pages WHERE tenant_id = ? AND slug = ?', [user.tenantId, slug]);
    if (!r) return null;
    const rr = await db.query('SELECT role_key AS role FROM ui_page_roles WHERE page_id = ?', [r.id]);
    return { ...r, layout: json(r.layout), roles: rr.map((x) => x.role) };
  });
  if (!p || !p.published || !p.roles.includes(user.role)) throw notFound('Page not found');
  return { page: { slug: p.slug, title: p.title, icon: p.icon, layout: p.layout, hasSubmit: schema.hasSubmit(p.layout) } };
}

// ---------- navigation + blocks ----------
async function navOverrides(tenantId, role) {
  const rows = await db.query('SELECT item_key AS `key`, label, icon, position, visible FROM ui_nav_overrides WHERE tenant_id = ? AND role_key = ?', [tenantId, role]);
  // the admin's UI Builder tab can never be hidden (also repairs a hidden row saved before that rule existed)
  return rows.map((r) => ({ ...r, visible: !!r.visible || (role === 'admin' && r.key === 'builder') }));
}
async function saveNav(tenantId, role, items) {
  if (!(await roleKeys(tenantId)).includes(role)) throw notFound('Role not found');
  if (!Array.isArray(items) || items.length > 80) throw bad('Too many navigation items', 'validation');
  const pages = new Set((await listPages(tenantId)).map((p) => `page:${p.slug}`));
  const clean = items.map((i) => {
    const key = String(i.key ?? '');
    if (!(key in reg.NAV_ITEMS) && !pages.has(key)) throw bad(`Unknown tab: ${key}`, 'validation');
    if (key === 'profile' && i.visible === false) throw bad('Every role keeps its Personal Information tab', 'validation');
    if (key === 'builder' && role === 'admin' && i.visible === false) throw bad('The Admin keeps the UI Builder tab, otherwise nobody could turn tabs back on', 'validation');
    return { key, label: i.label ? String(i.label).trim().slice(0, 60) : null, icon: reg.ICONS.includes(i.icon) ? i.icon : null, position: Number.isInteger(i.position) ? i.position : null, visible: i.visible === false ? 0 : 1 };
  });
  await db.tx(async (t) => {
    await t.query('DELETE FROM ui_nav_overrides WHERE tenant_id = ? AND role_key = ?', [tenantId, role]);
    for (const c of clean) await t.query('INSERT INTO ui_nav_overrides (tenant_id, role_key, item_key, label, icon, position, visible) VALUES (?,?,?,?,?,?,?)', [tenantId, role, c.key, c.label, c.icon, c.position, c.visible]);
  });
  await cache.del(`uicfg:${tenantId}:${role}`);
}
async function hiddenBlocks(tenantId, role) { return (await db.query('SELECT block_key AS k FROM ui_blocks_hidden WHERE tenant_id = ? AND role_key = ?', [tenantId, role])).map((r) => r.k); }
async function saveBlocks(tenantId, role, hidden) {
  if (!(await roleKeys(tenantId)).includes(role)) throw notFound('Role not found');
  const list = [...new Set((Array.isArray(hidden) ? hidden : []).map(String))];
  if (list.some((k) => !reg.BLOCK_KEYS.has(k))) throw bad('Unknown screen component', 'validation');
  await db.tx(async (t) => {
    await t.query('DELETE FROM ui_blocks_hidden WHERE tenant_id = ? AND role_key = ?', [tenantId, role]);
    for (const k of list) await t.query('INSERT INTO ui_blocks_hidden (tenant_id, role_key, block_key) VALUES (?,?,?)', [tenantId, role, k]);
  });
  await cache.del(`uicfg:${tenantId}:${role}`);
}

async function blockLayout(tenantId, role) {
  const rows = await db.query('SELECT block_key AS k, position, size_pref AS pref, size_min AS minPx, size_max AS maxPx, layout FROM ui_block_layout WHERE tenant_id = ? AND role_key = ?', [tenantId, role]);
  return rows.map((r) => ({ key: r.k, position: r.position, size: r.pref == null ? null : { pref: Number(r.pref), min: r.minPx, max: r.maxPx }, layout: r.layout ? json(r.layout) : null }));
}
async function saveBlockLayout(tenantId, role, items) {
  if (!(await roleKeys(tenantId)).includes(role)) throw notFound('Role not found');
  if (!Array.isArray(items) || items.length > 80) throw bad('Too many screen components', 'validation');
  const seen = new Set();
  const clean = items.map((i) => {
    const key = String((i && i.key) ?? '');
    if (!reg.BLOCK_KEYS.has(key) || seen.has(key)) throw bad(`Unknown screen component: ${key}`, 'validation');
    seen.add(key);
    const sz = i.size && Number.isFinite(Number(i.size.pref)) ? { pref: Math.round(Math.max(5, Math.min(100, Number(i.size.pref))) * 100) / 100, min: i.size.min > 0 ? Math.min(2000, Math.round(i.size.min)) : null, max: i.size.max > 0 ? Math.min(4000, Math.round(i.size.max)) : null } : null;
    const layout = Array.isArray(i.layout) && i.layout.length ? schema.layout(i.layout) : null;
    if (layout && schema.hasSubmit(layout)) throw bad('Replacement widgets cannot contain a Submit button; build a page for forms', 'validation');
    return { key, position: Number.isInteger(i.position) ? i.position : null, sz, layout };
  });
  await db.tx(async (t) => {
    await t.query('DELETE FROM ui_block_layout WHERE tenant_id = ? AND role_key = ?', [tenantId, role]);
    for (const c of clean) await t.query('INSERT INTO ui_block_layout (tenant_id, role_key, block_key, position, size_pref, size_min, size_max, layout) VALUES (?,?,?,?,?,?,?,?)',
      [tenantId, role, c.key, c.position, c.sz && c.sz.pref, c.sz && c.sz.min, c.sz && c.sz.max, c.layout ? JSON.stringify(c.layout) : null]);
  });
  await cache.del(`uicfg:${tenantId}:${role}`);
}

// Everything the signed-in client needs to shape itself, in one call (cached 60 s per role).
async function config(user) {
  const { tenantId, role } = user;
  const cfg = await cache.wrap(`uicfg:${tenantId}:${role}`, 60, async () => {
    const [nav, blocks, blockLayoutRows, pages] = await Promise.all([
      navOverrides(tenantId, role), hiddenBlocks(tenantId, role), blockLayout(tenantId, role),
      db.query(`SELECT p.slug, p.title, p.icon FROM ui_pages p JOIN ui_page_roles r ON r.page_id = p.id AND r.role_key = ? WHERE p.tenant_id = ? AND p.published = 1 ORDER BY p.title`, [role, tenantId]),
    ]);
    return { nav, hiddenBlocks: blocks, blockLayout: blockLayoutRows, pages };
  });
  const [labels, badges] = await Promise.all([roleLabels(tenantId), require('./badgeService').get(tenantId)]);
  return { ...cfg, roleLabels: labels, badges };
}

// ---------- form submissions + uploads ----------
async function targetLayout(user, target) {
  if (target.startsWith('page:')) { const { page } = await pageForUser(user, target.slice(5)); return page.layout; }
  if (target === `home:${user.role}`) { const r = await db.one('SELECT layout FROM ui_layouts WHERE tenant_id = ? AND role = ?', [user.tenantId, user.role]); if (r) return json(r.layout); }
  throw notFound('Form not found');
}
async function submit(user, target, data) {
  const tree = await targetLayout(user, String(target || ''));
  const clean = schema.submission(tree, data);
  await db.query('INSERT INTO form_submissions (tenant_id, target, user_id, data) VALUES (?,?,?,?)', [user.tenantId, target, user.id, JSON.stringify(clean)]);
  return { ok: true };
}
async function submissions(tenantId, target) {
  const rows = await db.query(
    `SELECT f.id, f.target, f.data, UNIX_TIMESTAMP(f.created_at) * 1000 AS at, s.name, s.reg_id AS regId FROM form_submissions f JOIN students s ON s.id = f.user_id
      WHERE f.tenant_id = ?${target ? ' AND f.target = ?' : ''} ORDER BY f.created_at DESC LIMIT 2000`, target ? [tenantId, target] : [tenantId]);
  return { submissions: rows.map((r) => ({ ...r, data: json(r.data), at: Number(r.at) })) };
}

const MAGIC = [['%PDF-', 'pdf'], ['\x89PNG', 'png'], ['\xff\xd8\xff', 'jpg'], ['GIF8', 'gif']];
const TYPES = { pdf: 'application/pdf', png: 'image/png', jpg: 'image/jpeg', gif: 'image/gif' };
async function upload(user, buf, name) {
  const head = Buffer.isBuffer(buf) ? buf.subarray(0, 8).toString('latin1') : '';
  const kind = Buffer.isBuffer(buf) && buf.length >= 8 && buf.length <= 5 * 1024 * 1024 ? (MAGIC.find(([sig]) => head.startsWith(sig)) || [])[1] : null;
  if (!kind) throw bad('Upload a PDF, PNG, JPEG or GIF (max 5 MB)', 'validation');
  // a file called "x.html" that starts with the PDF signature must not be stored (and later served) as a web page
  const safe = `${String(name || 'file').replace(/\.[^.]*$/, '').replace(/[^\w. -]/g, '_').slice(0, 90) || 'file'}.${kind}`;
  const rel = `uploads/${crypto.randomBytes(6).toString('hex')}-${safe}`.replace(/[ ]/g, '_');
  await fsp.mkdir(path.join(env.storageDir, 'uploads'), { recursive: true });
  await storageGuard.assertRoom(buf.length); // refuses the upload once STORAGE_MAX_MB is reached
  await fsp.writeFile(path.join(env.storageDir, rel), buf);
  return { path: rel, name: safe };
}
// How a stored upload is sent back: only the four known types, with their own content type, never as a page.
function uploadType(abs) { return TYPES[path.extname(abs).slice(1).toLowerCase()] || 'application/octet-stream'; }
function uploadPath(rel) {
  if (!/^uploads\/[\w.-]+$/.test(rel)) throw bad('Invalid file', 'validation');
  const abs = path.join(env.storageDir, rel);
  if (!fs.existsSync(abs)) throw notFound('File not found');
  return abs;
}

module.exports = { roles, roleKeys, roleLabels, createRole, renameRole, deleteRole, listPages, getPageAdmin, createPage, updatePage, deletePage, pageForUser, navOverrides, saveNav, hiddenBlocks, saveBlocks, blockLayout, saveBlockLayout, config, submit, submissions, upload, uploadPath, uploadType };
