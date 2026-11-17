// One rule for every search box in the app: the typed words may appear ANYWHERE in a person's (or subject's) details, in any order, in any case.
//   "116"      finds sai116, ok116ok and 116lkg
//   "sai cse"  finds everybody with "sai" somewhere AND "cse" somewhere (name, roll number, email, phone, department, role ...)
// Each typed word must be found; LIKE wildcards typed by the user (% and _) are plain characters.
const MAX_WORDS = 6, MAX_WORD = 60;
const esc = (t) => String(t).replace(/[\\%_]/g, '\\$&');
const words = (text) => String(text == null ? '' : text).toLowerCase().split(/\s+/).map((w) => w.slice(0, MAX_WORD)).filter(Boolean).slice(0, MAX_WORDS);

// SQL for "every typed word is somewhere in `haystack`" (a text expression, usually CONCAT_WS(' ', ...)); null when nothing was typed.
function matchAll(text, haystack) {
  const ws = words(text);
  if (!ws.length) return null;
  return { sql: `(${ws.map(() => `${haystack} LIKE ?`).join(' AND ')})`, params: ws.map((w) => `%${esc(w)}%`) };
}

// Adds the condition to a query being built (`where` is the list of conditions, `params` its values).
function add(where, params, text, haystack) {
  const m = matchAll(text, haystack);
  if (m) { where.push(m.sql); params.push(...m.params); }
  return !!m;
}

// Everything a person can be found by: roll number, name, programme, batch, department codes and names, roles, and (for people who may already see them)
// email and phone. `a` is the alias of the students table in the query. Sub-selects only, so it works with or without any join.
// { contact: false } leaves email and phone out: a search that does not show them must not let anybody work them out digit by digit (the quiz student picker).
const person = (a = 's', { contact = true } = {}) => `CONCAT_WS(' ', ${a}.reg_id, ${a}.name, ${a}.programme, ${a}.batch,
  ${contact ? `(SELECT CONCAT_WS(' ', pp.email, NULLIF(pp.phone, '0000000000')) FROM student_profiles pp WHERE pp.student_id = ${a}.id),` : "NULL,"}
  (SELECT GROUP_CONCAT(CONCAT_WS(' ', d.code, d.name) SEPARATOR ' ') FROM user_departments ud JOIN departments d ON d.id = ud.department_id WHERE ud.user_id = ${a}.id),
  (SELECT GROUP_CONCAT(r.role SEPARATOR ' ') FROM user_roles r WHERE r.user_id = ${a}.id))`;

// Everything a subject can be found by (`a` = alias of the courses table).
const subject = (a = 'c') => `CONCAT_WS(' ', ${a}.code, ${a}.title, ${a}.instructor, ${a}.department)`;

module.exports = { words, matchAll, add, person, subject };
