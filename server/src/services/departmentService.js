const db = require('../config/db');
const { bad, forbidden, notFound, conflict } = require('../utils/errors');

// Departments belong to the institution: Admin, Principal and Management create, rename and delete them.
const DEPT_MANAGERS = ['admin', 'principal', 'management'];

const assertDeptManager = (actor) => { if (!DEPT_MANAGERS.includes(actor.role)) throw forbidden('Your current role cannot change departments', 'role_not_allowed'); };
const plural = (n, w) => `${n} ${w}${n === 1 ? '' : 's'}`;

function cleanDept(raw) {
  const code = String(raw.code || '').trim().toUpperCase(), name = String(raw.name || '').trim().replace(/\s+/g, ' ');
  if (!/^[A-Z0-9]{2,12}$/.test(code)) throw bad('Code must be 2-12 letters or digits (for example CSE)', 'validation');
  if (name.length < 3 || name.length > 120) throw bad('Name must be 3-120 characters', 'validation');
  return { code, name };
}

async function listDepartments(actor) {
  const rows = await db.query(
    `SELECT d.id, d.code, d.name,
            (SELECT COUNT(*) FROM user_departments ud WHERE ud.department_id = d.id) AS people,
            (SELECT COUNT(*) FROM courses c WHERE c.department_id = d.id AND c.deleted_at IS NULL) AS subjects
       FROM departments d WHERE d.tenant_id = ? ORDER BY d.code`, [actor.tenantId]);
  return { departments: rows.map((r) => ({ ...r, people: Number(r.people), subjects: Number(r.subjects) })) };
}

async function createDepartment(actor, raw) {
  assertDeptManager(actor);
  const { code, name } = cleanDept(raw);
  try {
    const r = await db.query('INSERT INTO departments (tenant_id, code, name) VALUES (?,?,?)', [actor.tenantId, code, name]);
    return { id: r.insertId, code, name };
  } catch (e) { if (e.code === 'ER_DUP_ENTRY') throw conflict(`A department with the code ${code} already exists`, 'duplicate'); throw e; }
}

async function updateDepartment(actor, id, raw) {
  assertDeptManager(actor);
  const cur = await db.one('SELECT id, name FROM departments WHERE id = ? AND tenant_id = ?', [id, actor.tenantId]);
  if (!cur) throw notFound('Department not found');
  const { code, name } = cleanDept(raw);
  try {
    await db.tx(async (t) => {
      await t.query('UPDATE departments SET code = ?, name = ? WHERE id = ?', [code, name, id]);
      if (name !== cur.name) { // the display name is also stored on people and subjects
        await t.query('UPDATE students SET department = ? WHERE tenant_id = ? AND department = ?', [name, actor.tenantId, cur.name]);
        await t.query('UPDATE courses SET department = ? WHERE tenant_id = ? AND department = ?', [name, actor.tenantId, cur.name]);
      }
    });
  } catch (e) { if (e.code === 'ER_DUP_ENTRY') throw conflict(`A department with the code ${code} already exists`, 'duplicate'); throw e; }
  return { id, code, name };
}

// A department that still has people or subjects cannot be deleted: say what is attached so it can be moved first.
async function removeDepartment(actor, id) {
  assertDeptManager(actor);
  const d = await db.one('SELECT id, code FROM departments WHERE id = ? AND tenant_id = ?', [id, actor.tenantId]);
  if (!d) throw notFound('Department not found');
  const c = (await listDepartments(actor)).departments.find((x) => x.id === id);
  const parts = [c.people && (c.people === 1 ? '1 person' : `${c.people} people`), c.subjects && plural(c.subjects, 'subject')].filter(Boolean);
  if (parts.length) throw conflict(`${d.code} still has ${parts.join(' and ')}. Move or remove them first.`, 'in_use');
  await db.query('DELETE FROM departments WHERE id = ?', [id]);
  return { deleted: true };
}

module.exports = { DEPT_MANAGERS, listDepartments, createDepartment, updateDepartment, removeDepartment };
