// Bulk actions on users: delete many, or change fields of many at once. Every person goes through the same permission rules as the single actions
// (userService): who may manage whom, department scope for HODs, no self-delete, never the last administrator. One problem never stops the rest: the
// answer lists every person as done, unchanged or skipped with the reason. The server re-checks everything; the browser's selection is only a list of ids.
const db = require('../config/db');
const User = require('../models/User');
const uiService = require('./uiService');
const revocation = require('../config/revocation');
const users = require('./userService');
const attendance = require('./attendanceService');
const { bad, forbidden } = require('../utils/errors');

const MAX = 500;
const TEXT = { advisor: ['Advisor', 120], batch: ['Batch', 40], programme: ['Programme', 80] };

function cleanIds(ids) {
  if (!Array.isArray(ids) || !ids.length || ids.length > MAX) throw bad(`Choose between 1 and ${MAX} people`, 'validation');
  const out = [...new Set(ids.map(Number))];
  if (out.some((n) => !Number.isInteger(n) || n < 1)) throw bad('Invalid selection', 'validation');
  return out;
}

// The same test as userService.loadManageable, on a person that is already loaded.
function mayManage(actor, target, scope) {
  users.assertRolesAllowed(actor, target.roles);
  if (scope && !target.departmentIds.some((d) => scope.includes(d))) throw forbidden('That user is outside your departments', 'dept_out_of_scope');
}
const who = (t, id) => ({ id, regId: t ? t.regId : null, name: t ? t.name : null });

// ---------------------------------------------------------------- delete
async function deletePlan(actor, rawIds) {
  users.assertCanManage(actor);
  const ids = cleanIds(rawIds);
  const scope = await users.scopeOf(actor);
  let admins = Number((await db.one("SELECT COUNT(*) AS n FROM user_roles WHERE role = 'admin' AND user_id IN (SELECT id FROM students WHERE tenant_id = ? AND deleted_at IS NULL)", [actor.tenantId])).n);
  const eligible = [], skipped = [];
  for (const id of ids) {
    const t = await User.byId(actor.tenantId, id);
    if (!t) { skipped.push({ ...who(null, id), reason: 'Not found (already deleted?)' }); continue; }
    if (id === actor.id) { skipped.push({ ...who(t, id), reason: 'This is your own account' }); continue; }
    try { mayManage(actor, t, scope); } catch (e) { skipped.push({ ...who(t, id), reason: e.message }); continue; }
    if (t.roles.includes('admin')) {
      if (admins - 1 < 1) { skipped.push({ ...who(t, id), reason: 'It would leave no administrator' }); continue; }
      admins -= 1;
    }
    eligible.push({ ...who(t, id), roles: t.roles });
  }
  return { eligible, skipped };
}

// What deleting these people would remove, so the admin sees the cost before confirming.
async function deleteImpact(actor, rawIds) {
  const { eligible, skipped } = await deletePlan(actor, rawIds);
  const ids = eligible.map((e) => e.id);
  const count = async (sql) => {
    if (!ids.length) return 0;
    const marks = (sql.match(/%IN%/g) || []).length; // the list of ids is used once per %IN% in the query
    return Number((await db.one(sql.replace(/%IN%/g, ids.map(() => '?').join(',')), Array.from({ length: marks }, () => ids).flat())).n);
  };
  const [progress, attempts, certificates, messages, subjects, enrolments] = await Promise.all([
    count('SELECT (SELECT COUNT(*) FROM item_progress WHERE student_id IN (%IN%)) + (SELECT COUNT(*) FROM topic_progress WHERE student_id IN (%IN%)) AS n'),
    count('SELECT COUNT(*) AS n FROM test_attempts WHERE student_id IN (%IN%)'),
    count('SELECT COUNT(*) AS n FROM certificates WHERE student_id IN (%IN%)'),
    count('SELECT COUNT(*) AS n FROM messages WHERE sender_id IN (%IN%)'),
    count('SELECT COUNT(*) AS n FROM courses WHERE owner_id IN (%IN%)'),
    count('SELECT COUNT(*) AS n FROM enrollments WHERE student_id IN (%IN%)'),
  ]);
  return {
    selected: eligible.length + skipped.length, deletable: eligible.length, people: eligible, skipped,
    students: eligible.filter((e) => e.roles.includes('student')).length, staff: eligible.filter((e) => !e.roles.includes('student')).length,
    counts: { progress, attempts, certificates, messages, subjects, enrolments },
  };
}

async function bulkDelete(actor, rawIds) {
  const { eligible, skipped } = await deletePlan(actor, rawIds);
  const results = skipped.map((s) => ({ ...s, status: 'skipped' }));
  for (const p of eligible) {
    try { await users.remove(actor, p.id); results.push({ id: p.id, regId: p.regId, name: p.name, status: 'deleted' }); } catch (e) { results.push({ id: p.id, regId: p.regId, name: p.name, status: 'skipped', reason: e.message }); }
  }
  return { deleted: results.filter((r) => r.status === 'deleted').length, skipped: results.filter((r) => r.status === 'skipped').length, results };
}

// ---------------------------------------------------------------- restore / delete for good (the Deleted users tab)
// one pass over the chosen ids: each is looked up among the deleted, checked with the same rules as a single action, then done or skipped with a reason
async function bulkOnDeleted(actor, rawIds, act, label) {
  users.assertCanManage(actor);
  const ids = cleanIds(rawIds);
  const scope = await users.scopeOf(actor);
  const results = [];
  for (const id of ids) {
    const t = await User.byId(actor.tenantId, id, { deleted: true });
    if (!t) { results.push({ ...who(null, id), status: 'skipped', reason: 'Not in the deleted list' }); continue; }
    try { mayManage(actor, t, scope); await act(actor, id); results.push({ ...who(t, id), status: label }); } catch (e) { results.push({ ...who(t, id), status: 'skipped', reason: e.message }); }
  }
  const done = results.filter((r) => r.status === label).length;
  return { done, skipped: results.length - done, results };
}
const bulkRestore = (actor, ids) => bulkOnDeleted(actor, ids, users.restore, 'restored');
const bulkPurge = (actor, ids) => bulkOnDeleted(actor, ids, users.purge, 'purged');

// ---------------------------------------------------------------- update fields
// changes: { year, departments: { mode: add | replace | remove, ids }, roles: { add, remove }, active, advisor, batch, programme, attendanceFrom } (only what is present is changed;
// attendanceFrom is a date, or null for "the day the account was created", and only the administrator may change it)
async function cleanChanges(actor, raw) {
  if (!raw || typeof raw !== 'object') throw bad('Choose what to change', 'validation');
  const out = {};
  if ('year' in raw) {
    const y = raw.year === '' || raw.year == null ? null : Number(raw.year);
    if (y !== null && !(Number.isInteger(y) && y >= 1 && y <= 4)) throw bad('Year must be 1-4', 'validation');
    out.year = y;
  }
  const depts = await User.departments(actor.tenantId);
  if (raw.departments) {
    const mode = raw.departments.mode, ids = [...new Set((raw.departments.ids || []).map(Number))];
    if (!['add', 'replace', 'remove'].includes(mode)) throw bad('Choose whether to add, replace or remove departments', 'validation');
    if (!ids.length || ids.some((d) => !depts.some((x) => x.id === d))) throw bad('Choose at least one valid department', 'validation');
    if (mode !== 'remove') users.assertDeptsAllowed(await users.scopeOf(actor), ids);
    out.departments = { mode, ids };
  }
  if (raw.roles) {
    const valid = await uiService.roleKeys(actor.tenantId);
    const clean = (a) => [...new Set((Array.isArray(a) ? a : []).map((r) => String(r).trim().toLowerCase()).filter(Boolean))];
    const add = clean(raw.roles.add), remove = clean(raw.roles.remove);
    if (!add.length && !remove.length) throw bad('Choose roles to add or remove', 'validation');
    if ([...add, ...remove].some((r) => !valid.includes(r))) throw bad('Unknown role', 'validation');
    users.assertRolesAllowed(actor, add);
    out.roles = { add, remove };
  }
  if ('active' in raw) { if (typeof raw.active !== 'boolean') throw bad('Active must be on or off', 'validation'); out.active = raw.active; }
  for (const [k, [label, max]] of Object.entries(TEXT)) {
    if (!(k in raw)) continue;
    const v = String(raw[k] ?? '').trim();
    if (v.length > max) throw bad(`${label} can be up to ${max} characters`, 'validation');
    out[k] = v || '-';
  }
  if ('attendanceFrom' in raw) out.attendanceFrom = users.cleanAttendanceFrom(actor, raw.attendanceFrom === undefined ? null : raw.attendanceFrom);
  if (!Object.keys(out).length) throw bad('Choose at least one field to change', 'validation');
  return { changes: out, depts };
}

async function bulkUpdate(actor, rawIds, rawChanges, { dryRun = false } = {}) {
  users.assertCanManage(actor);
  const ids = cleanIds(rawIds);
  const { changes: c, depts } = await cleanChanges(actor, rawChanges);
  const scope = await users.scopeOf(actor);
  const code = (id) => (depts.find((d) => d.id === id) || {}).code || String(id);
  const results = [];
  let startMoved = false;
  for (const id of ids) {
    const t = await User.byId(actor.tenantId, id);
    if (!t) { results.push({ ...who(null, id), status: 'skipped', reason: 'Not found', changes: [] }); continue; }
    const out = (status, extra = {}) => results.push({ ...who(t, id), status, changes: [], ...extra });
    try { mayManage(actor, t, scope); } catch (e) { out('skipped', { reason: e.message }); continue; }

    let roles = [...t.roles], deptIds = [...t.departmentIds], year = t.year, active = t.active;
    const diff = [];
    let reason = null;
    if (c.roles) {
      roles = roles.filter((r) => !c.roles.remove.includes(r));
      c.roles.add.forEach((r) => { if (!roles.includes(r)) roles.push(r); });
      if (id === actor.id && !roles.includes(actor.role)) reason = 'You cannot remove your own active role';
      else if (!roles.length) reason = 'A person must keep at least one role';
      else { try { users.assertRolesAllowed(actor, roles); } catch (e) { reason = e.message; } }
      if (!reason && roles.slice().sort().join() !== t.roles.slice().sort().join()) diff.push({ field: 'Roles', from: t.roles.join(', '), to: roles.join(', ') });
    }
    if (!reason && c.departments) {
      const { mode, ids: dd } = c.departments;
      deptIds = mode === 'replace' ? [...dd] : mode === 'add' ? [...new Set([...deptIds, ...dd])] : deptIds.filter((d) => !dd.includes(d));
      if (!deptIds.length) reason = 'A person must keep at least one department';
      else if (deptIds.slice().sort().join() !== t.departmentIds.slice().sort().join()) diff.push({ field: 'Departments', from: t.departmentIds.map(code).join(', '), to: deptIds.map(code).join(', ') });
    }
    if (!reason && 'year' in c && roles.includes('student') && c.year !== t.year) { year = c.year; diff.push({ field: 'Year', from: t.year == null ? '–' : `Year ${t.year}`, to: c.year == null ? '–' : `Year ${c.year}` }); }
    if (!reason && 'active' in c && c.active !== t.active) {
      if (id === actor.id && !c.active) reason = 'You cannot deactivate your own account';
      else { active = c.active; diff.push({ field: 'Status', from: t.active ? 'Active' : 'Inactive', to: c.active ? 'Active' : 'Inactive' }); }
    }
    const textNow = { advisor: t.advisor, batch: t.batch, programme: t.programme }, text = {};
    if (!reason) for (const k of Object.keys(TEXT)) if (k in c && c[k] !== textNow[k]) { text[k] = c[k]; diff.push({ field: TEXT[k][0], from: textNow[k] || '–', to: c[k] }); }
    let startDay;
    if (!reason && 'attendanceFrom' in c && roles.includes('student') && (c.attendanceFrom || null) !== (t.attendanceFrom || null)) {
      const created = `${t.joined} (account created)`;
      startDay = c.attendanceFrom || null;
      diff.push({ field: 'Attendance counted from', from: t.attendanceFrom || created, to: startDay || created });
    }
    if (reason) { out('skipped', { reason }); continue; }
    if (!diff.length) { out('unchanged'); continue; }
    if (dryRun) { out('will_update', { changes: diff }); continue; }

    try {
      const structural = diff.some((d) => ['Roles', 'Departments', 'Year'].includes(d.field));
      if (structural) await User.update(actor.tenantId, id, { name: t.name, roles, departmentIds: deptIds, year, email: t.email, phone: t.phone });
      if (active !== t.active) { await User.setActive(actor.tenantId, id, active); await revocation.revoke(id, { block: !active }); }
      else if (diff.some((d) => d.field === 'Roles') && t.roles.some((r) => !roles.includes(r))) await revocation.revoke(id); // a lost role stops working at once
      if (Object.keys(text).length) await User.setFields(actor.tenantId, id, text);
      if (diff.some((d) => d.field === 'Attendance counted from')) { await User.setAttendanceFrom(actor.tenantId, id, startDay); startMoved = true; }
      out('updated', { changes: diff });
    } catch (e) { out('skipped', { reason: e.message }); }
  }
  if (startMoved) await attendance.refresh(actor.tenantId); // the calendar may have to reach further back, then every figure follows
  const n = (s) => results.filter((r) => r.status === s).length;
  return { dryRun, summary: { change: n(dryRun ? 'will_update' : 'updated'), unchanged: n('unchanged'), skipped: n('skipped') }, results };
}

module.exports = { deleteImpact, bulkDelete, bulkUpdate, MAX, bulkRestore, bulkPurge };
