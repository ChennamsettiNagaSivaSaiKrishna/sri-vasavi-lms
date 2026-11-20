const fsp = require('fs/promises');
const path = require('path');
const db = require('../config/db');
const env = require('../config/env');
const User = require('../models/User');
const password = require('../utils/password');
const { bad, forbidden, notFound, conflict } = require('../utils/errors');

const uiService = require('./uiService');
const revocation = require('../config/revocation');
const cache = require('../config/cache');
const Setting = require('../models/Setting');
const attendance = require('./attendanceService');

// Global parameter: when on, an account that starts on the default password must replace it at first sign-in. It is read when the account is created, so it never changes accounts that already exist.
const mustForce = async (tenantId) => !!(await Setting.all(tenantId)).force_password_change;

// Who may create / edit whom. Admin: everyone. Principal: HODs, faculty, students. HOD: faculty and students of their own departments.
const MANAGES = { admin: '*', principal: ['hod', 'faculty', 'student'], hod: ['faculty', 'student'] };
// Who may see the directory. Management is read-only.
const VIEWS = ['admin', 'principal', 'management', 'hod'];

// The day attendance starts counting for a student. undefined = not mentioned (leave as it is); '' / null = back to the day the account was created;
// a date = that day. Only the administrator may set it.
function cleanAttendanceFrom(actor, raw) {
  if (raw === undefined) return undefined;
  if (actor.role !== 'admin') throw forbidden('Only the administrator can change the day attendance starts', 'forbidden');
  if (raw === null || raw === '') return null;
  const d = String(raw);
  const t = new Date(`${d}T00:00:00Z`);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(d) || Number.isNaN(t.getTime()) || t.toISOString().slice(0, 10) !== d) throw bad('Choose a valid date', 'validation');
  if (d < '2000-01-01' || t.getTime() > Date.now() + 366 * 86400000) throw bad('Choose a date from 2000 up to one year ahead', 'validation');
  return d;
}

const REG = /^[A-Z0-9][A-Z0-9_-]{3,23}$/;
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
const PHONE = /^[6-9]\d{9}$/;

// Every new account, and every reset, gets this password; people change it from Personal Information (or the Principal / Admin resets it again).
const DEFAULT_PASSWORD = 'Srivasavi@123';

// Department scope of the acting user: null = every department, array = only these.
async function scopeOf(actor) {
  if (actor.role === 'hod') return User.departmentIds(actor.id);
  return null;
}

function assertCanView(actor) { if (!VIEWS.includes(actor.role)) throw forbidden('Your current role cannot view users'); }
function assertCanManage(actor) { if (!MANAGES[actor.role]) throw forbidden('Your current role cannot manage users'); }

function assertRolesAllowed(actor, roles) {
  if (MANAGES[actor.role] === '*') return; // admin may assign any role, including custom ones
  const ok = MANAGES[actor.role] || [];
  const denied = roles.filter((r) => !ok.includes(r));
  if (denied.length) throw forbidden(actor.role === 'hod' ? `An HOD can create students and faculty only, not: ${denied.join(', ')}` : `As ${actor.role} you cannot assign the role: ${denied.join(', ')}`, 'role_not_allowed');
}

function assertDeptsAllowed(scope, deptIds) {
  if (scope && deptIds.some((d) => !scope.includes(d))) throw forbidden('That department is outside your assigned departments', 'dept_out_of_scope');
}

async function cleanInput(tenantId, raw, { partial = false } = {}) {
  const roles = [...new Set((Array.isArray(raw.roles) ? raw.roles : String(raw.roles || '').split(/[,|;\s]+/)).map((r) => String(r).trim().toLowerCase()).filter(Boolean))];
  const validRoles = await uiService.roleKeys(tenantId);
  if (!roles.length || roles.some((r) => !validRoles.includes(r))) throw bad('Choose at least one valid role', 'validation');
  const name = String(raw.name || '').trim();
  if (name.length < 2 || name.length > 120) throw bad('Name must be 2-120 characters', 'validation');
  const regId = String(raw.regId || '').trim().toUpperCase();
  if (!partial && !REG.test(regId)) throw bad('ID must be 4-24 letters, digits, - or _', 'validation');
  const depts = await User.departments(tenantId);
  const byCode = new Map(depts.map((d) => [d.code, d.id]));
  let departmentIds = Array.isArray(raw.departmentIds) ? raw.departmentIds.map(Number) : String(raw.departments || '').split(/[,|;\s]+/).filter(Boolean).map((c) => byCode.get(c.toUpperCase()));
  departmentIds = [...new Set(departmentIds)];
  if (!departmentIds.length || departmentIds.some((d) => !depts.some((x) => x.id === d))) throw bad('Choose at least one valid department', 'validation');
  const year = raw.year === '' || raw.year == null ? null : Number(raw.year);
  if (year !== null && !(Number.isInteger(year) && year >= 1 && year <= 4)) throw bad('Year must be 1-4', 'validation');
  const email = raw.email ? String(raw.email).trim() : '';
  if (email && (!EMAIL.test(email) || email.length > 160)) throw bad('Invalid email address', 'validation');
  const phone = raw.phone ? String(raw.phone).trim() : '';
  if (phone && !PHONE.test(phone)) throw bad('Phone must be a 10-digit Indian mobile number', 'validation');
  return { regId, name, roles, departmentIds, year, email, phone };
}

async function list(actor, q) {
  assertCanView(actor);
  const scope = await scopeOf(actor);
  let deptId = q.deptId ? Number(q.deptId) : null;
  if (deptId && scope && !scope.includes(deptId)) throw forbidden('That department is outside your assigned departments', 'dept_out_of_scope');
  const num = (v) => (v === undefined || v === '' ? null : Number(v));
  const ok = MANAGES[actor.role];
  const out = await User.list(actor.tenantId, {
    deptScope: scope, onlyRoles: Array.isArray(ok) && actor.role === 'hod' ? ok : null, deptId, role: (await uiService.roleKeys(actor.tenantId)).includes(q.role) ? q.role : null, year: num(q.year),
    attMin: num(q.attMin), attMax: num(q.attMax), marksMin: num(q.marksMin), marksMax: num(q.marksMax), q: q.q ? String(q.q).trim().slice(0, 60) : null, active: q.active === undefined || q.active === '' ? null : q.active === 'true', never: q.signin === 'never',
    limit: q.limit, offset: q.offset,
  });
  const can = (roles) => ok === '*' || (Array.isArray(ok) && roles.every((r) => ok.includes(r)));
  return { ...out, rows: out.rows.map((r) => ({ ...r, canManage: can(r.roles) })) };
}

// A target is manageable when every role they hold is manageable by the actor and (for HODs) they share a department.
async function loadManageable(actor, id, opts) {
  assertCanManage(actor);
  const target = await User.byId(actor.tenantId, id, opts);
  if (!target) throw notFound(opts && opts.deleted ? 'That person is not in the deleted list' : 'User not found');
  assertRolesAllowed(actor, target.roles);
  assertDeptsAllowed(null, []); // placeholder keeps the order of checks explicit
  const scope = await scopeOf(actor);
  if (scope && !target.departmentIds.some((d) => scope.includes(d))) throw forbidden('That user is outside your departments', 'dept_out_of_scope');
  return { target, scope };
}

async function create(actor, raw) {
  assertCanManage(actor);
  const d = await cleanInput(actor.tenantId, raw);
  assertRolesAllowed(actor, d.roles);
  assertDeptsAllowed(await scopeOf(actor), d.departmentIds);
  const from = cleanAttendanceFrom(actor, raw.attendanceFrom);
  if (await User.regIdExists(actor.tenantId, d.regId)) throw conflict(`ID ${d.regId} already exists (if it belonged to somebody you deleted, restore them from the Deleted users tab)`, 'duplicate');
  const pw = raw.password ? String(raw.password) : DEFAULT_PASSWORD;
  if (pw.length < 8) throw bad('Password must be at least 8 characters', 'validation');
  const id = await User.create(actor.tenantId, { ...d, passwordHash: await password.hash(pw), mustChange: !raw.password && (await mustForce(actor.tenantId)) }); // the default password must be replaced at first sign-in (when the global parameter is on)
  if (from && d.roles.includes('student')) { await User.setAttendanceFrom(actor.tenantId, id, from); await attendance.startChanged(actor.tenantId, id); }
  return { user: await User.byId(actor.tenantId, id), temporaryPassword: raw.password ? undefined : pw };
}

async function update(actor, id, raw) {
  const { target, scope } = await loadManageable(actor, id);
  const d = await cleanInput(actor.tenantId, { ...raw, regId: target.regId }, { partial: true });
  assertRolesAllowed(actor, d.roles);
  assertDeptsAllowed(scope, d.departmentIds);
  const from = cleanAttendanceFrom(actor, raw.attendanceFrom);
  if (id === actor.id && !d.roles.includes(actor.role)) throw bad('You cannot remove your own active role', 'validation');
  await User.update(actor.tenantId, id, { ...d, email: d.email || target.email, phone: d.phone || target.phone });
  if (from !== undefined && d.roles.includes('student') && from !== (target.attendanceFrom || null)) { await User.setAttendanceFrom(actor.tenantId, id, from); await attendance.startChanged(actor.tenantId, id); }
  return { user: await User.byId(actor.tenantId, id) };
}

async function setActive(actor, id, on) {
  assertCanManage(actor); // the permission is checked before anything else, so a refusal never depends on which account is named
  if (id === actor.id && !on) throw bad('You cannot deactivate your own account', 'validation');
  await loadManageable(actor, id);
  await User.setActive(actor.tenantId, id, on);
  await revocation.revoke(id, { block: !on }); // a deactivated account loses its open sessions at once; reactivation requires a fresh sign-in
  return { active: on };
}

// Deleting hides and locks the person but erases nothing: they leave every list and roster and lose their sessions, and the Deleted users tab can bring them
// back with everything as it was. Subjects they taught become unassigned until then. Deleting for good is purge().
async function remove(actor, id) {
  assertCanManage(actor);
  if (id === actor.id) throw bad('You cannot delete your own account', 'validation');
  const { target } = await loadManageable(actor, id);
  if (target.roles.includes('admin')) {
    const admins = Number((await db.one("SELECT COUNT(*) AS n FROM user_roles WHERE role = 'admin' AND user_id IN (SELECT id FROM students WHERE tenant_id = ? AND deleted_at IS NULL)", [actor.tenantId])).n);
    if (admins <= 1) throw bad('This is the last administrator, so it cannot be deleted', 'validation');
  }
  const taught = await User.softDelete(actor.tenantId, id, actor.id);
  if (!taught) throw notFound('User not found');
  if (taught.length) await cache.del(`browse:${actor.tenantId}`, ...taught.map((c) => `catalog:${c}`)); // the catalogue shows who teaches a subject
  await revocation.revoke(id, { block: true }); // a deleted account loses its open sessions at once and cannot sign in
  return { deleted: true };
}

// The Deleted users tab: the same people the actor could manage, with who deleted them and when.
async function listDeleted(actor, q) {
  assertCanManage(actor);
  const scope = await scopeOf(actor);
  const ok = MANAGES[actor.role];
  const out = await User.listDeleted(actor.tenantId, {
    deptScope: scope, onlyRoles: Array.isArray(ok) && actor.role === 'hod' ? ok : null,
    role: (await uiService.roleKeys(actor.tenantId)).includes(q.role) ? q.role : null, q: q.q ? String(q.q).trim().slice(0, 60) : null, limit: q.limit, offset: q.offset,
  });
  const can = (roles) => ok === '*' || (Array.isArray(ok) && roles.every((r) => ok.includes(r)));
  return { ...out, rows: out.rows.map((r) => ({ ...r, canManage: can(r.roles) })) };
}

// Brings somebody back from the Deleted users tab. They return active or not, exactly as they were when deleted; their old sessions stay ended.
async function restore(actor, id) {
  const { target } = await loadManageable(actor, id, { deleted: true });
  const r = await User.restore(actor.tenantId, id);
  if (!r) throw notFound('That person is not in the deleted list');
  await revocation.revoke(id, { block: !r.active });
  if (r.courseIds.length) await cache.del(`browse:${actor.tenantId}`, ...r.courseIds.map((c) => `catalog:${c}`));
  return { restored: true, regId: target.regId, name: target.name, subjects: r.subjects };
}

// Deleting for good (admin only, and only from the Deleted users tab): the person, their progress, attempts, certificates and the messages they sent go.
async function purge(actor, id) {
  if (actor.role !== 'admin') throw forbidden('Only an administrator can delete people for good', 'forbidden');
  await loadManageable(actor, id, { deleted: true });
  await revocation.revoke(id, { block: true }); // the row outlives the account, so a token that is still around keeps being refused
  const files = await User.remove(actor.tenantId, id, actor.id);
  await Promise.all(files.map((f) => fsp.rm(path.join(env.storageDir, f), { force: true }).catch(() => {})));
  return { purged: true };
}

async function resetPassword(actor, id) {
  await loadManageable(actor, id);
  const pw = DEFAULT_PASSWORD;
  await User.setPassword(actor.tenantId, id, await password.hash(pw), await mustForce(actor.tenantId));
  await revocation.revoke(id);
  return { temporaryPassword: pw };
}

// Bulk provisioning from a parsed CSV/Excel sheet. Rows are validated individually; good rows are created, bad rows reported.
async function bulk(actor, rows) {
  assertCanManage(actor);
  if (!Array.isArray(rows) || !rows.length || rows.length > 2000) throw bad('Send between 1 and 2000 rows', 'validation');
  const scope = await scopeOf(actor);
  const created = [], errors = [], seen = new Set();
  let startMoved = false;
  const force = await mustForce(actor.tenantId);
  const defaultHash = await password.hash(DEFAULT_PASSWORD); // one hash for the whole sheet: every new account starts with the same password
  // hash with limited concurrency: scrypt runs on the libuv thread pool
  const queue = rows.map((raw, i) => ({ raw, i }));
  const worker = async () => {
    for (let item = queue.shift(); item; item = queue.shift()) {
      const { raw, i } = item;
      try {
        const d = await cleanInput(actor.tenantId, raw);
        assertRolesAllowed(actor, d.roles); assertDeptsAllowed(scope, d.departmentIds);
        // optional "attendance from" column: the day attendance starts counting (day-first dates and Excel dates are fine); only the administrator may use it
        const rawFrom = raw.attendanceFrom;
        const from = rawFrom === undefined || rawFrom === null || String(rawFrom).trim() === '' ? undefined : cleanAttendanceFrom(actor, attendance.parseDay(rawFrom));
        if (seen.has(d.regId)) throw conflict('Duplicate ID inside the file', 'duplicate');
        seen.add(d.regId);
        if (await User.regIdExists(actor.tenantId, d.regId)) throw conflict('ID already exists', 'duplicate');
        const pw = DEFAULT_PASSWORD;
        const nid = await User.create(actor.tenantId, { ...d, passwordHash: defaultHash, mustChange: force });
        if (from && d.roles.includes('student')) { await User.setAttendanceFrom(actor.tenantId, nid, from); startMoved = true; }
        created.push({ row: i + 2, regId: d.regId, name: d.name, temporaryPassword: pw });
      } catch (e) { errors.push({ row: i + 2, regId: String(raw.regId || '').toUpperCase(), message: e.message }); }
    }
  };
  await Promise.all([worker(), worker(), worker(), worker()]);
  if (startMoved) await attendance.refresh(actor.tenantId); // the calendar may have to reach back to the earliest start day, then every figure follows
  created.sort((a, b) => a.row - b.row); errors.sort((a, b) => a.row - b.row);
  return { created, errors };
}

module.exports = { cleanAttendanceFrom, list, listDeleted, restore, purge, create, update, setActive, remove, resetPassword, bulk, MANAGES, assertCanManage, assertRolesAllowed, assertDeptsAllowed, scopeOf };
