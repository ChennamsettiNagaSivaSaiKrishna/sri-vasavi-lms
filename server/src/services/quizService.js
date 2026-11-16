const crypto = require('crypto');
const db = require('../config/db');
const cache = require('../config/cache');
const Test = require('../models/Test');
const User = require('../models/User');
const { ownCourse } = require('./authorService');
const { bad, forbidden, notFound } = require('../utils/errors');

const STATUS = ['live', 'upcoming', 'completed'];

// Who may edit a quiz's settings and questions: the admin (every quiz), the faculty member who published it (quizzes made before this was
// recorded: the faculty member the subject is assigned to) and the HOD of the department the quiz's subject belongs to.
async function canManage(user, t) {
  if (user.role === 'admin') return true;
  if (user.role === 'faculty') return t.createdBy ? t.createdBy === user.id : t.ownerId === user.id;
  if (user.role === 'hod') return !!t.departmentId && (await User.departmentIds(user.id)).includes(t.departmentId);
  return false;
}
async function assertOwn(user, testId) {
  const t = await Test.owner(testId);
  if (!t || t.tenantId !== user.tenantId) throw notFound('Test not found');
  if (!(await canManage(user, t))) throw forbidden(user.role === 'hod' ? 'This quiz belongs to another department' : 'Only the faculty member who published this quiz, the HOD of its department or the admin can manage it', 'not_owner');
  return t;
}

function clean(raw) {
  const title = String(raw.title || '').trim();
  if (title.length < 3 || title.length > 200) throw bad('Title must be 3-200 characters', 'validation');
  const durationSec = Number(raw.durationSec), minSubmitSec = Number(raw.minSubmitSec || 0);
  if (!Number.isInteger(durationSec) || durationSec < 60 || durationSec > 14400) throw bad('Duration must be 1-240 minutes', 'validation');
  if (!Number.isInteger(minSubmitSec) || minSubmitSec < 0 || minSubmitSec > durationSec) throw bad('Submit lock must be between 0 and the duration', 'validation');
  const status = STATUS.includes(raw.status) ? raw.status : 'upcoming';
  const windowLabel = String(raw.windowLabel || 'Scheduled by faculty').trim().slice(0, 80);
  // last date and time (a UTC instant, sent as ISO text or epoch milliseconds); empty = no deadline
  let closesAt = null;
  if (raw.closesAt !== undefined && raw.closesAt !== null && raw.closesAt !== '') {
    const ms = typeof raw.closesAt === 'number' ? raw.closesAt : Date.parse(String(raw.closesAt));
    if (!Number.isFinite(ms) || ms < Date.UTC(2020, 0, 1) || ms > Date.UTC(2100, 0, 1)) throw bad('Choose a valid closing date and time', 'validation');
    closesAt = new Date(ms);
  }
  // question order is shuffled per student unless switched off; options keep the faculty's order unless shuffling is switched on
  const shuffleQuestions = raw.shuffleQuestions === undefined ? true : !!raw.shuffleQuestions;
  const shuffleOptions = raw.shuffleOptions === undefined ? false : !!raw.shuffleOptions;
  // who may see and take the quiz: 'enrolled' = only students enrolled in its course (the default), 'all' = every student of the college; left out on an edit = unchanged
  const visibility = raw.visibility === undefined ? undefined : raw.visibility === 'all' ? 'all' : 'enrolled';
  // whether students may download their detailed report after submitting (off by default); left out on an edit = unchanged
  // audience of an "All students" quiz: one department and/or one year of study; empty = every department / every year. Only used with visibility 'all' (the model clears them otherwise).
  const num = (v) => (v === '' || v == null ? null : Number(v));
  const targetDepartmentId = visibility === 'all' ? num(raw.targetDepartmentId) : null, targetYear = visibility === 'all' ? num(raw.targetYear) : null;
  if (targetDepartmentId !== null && !(Number.isInteger(targetDepartmentId) && targetDepartmentId > 0)) throw bad('Choose a department from the list', 'validation');
  if (targetYear !== null && !(Number.isInteger(targetYear) && targetYear >= 1 && targetYear <= 4)) throw bad('Year must be 1 to 4', 'validation');
  const allowReport = raw.allowReport === undefined ? undefined : !!raw.allowReport;
  return { title, durationSec, minSubmitSec, status, windowLabel, closesAt, shuffleQuestions, shuffleOptions, visibility, targetDepartmentId, targetYear, allowReport };
}

const list = async (user) => (await Test.listOwned(user.tenantId, user.role === 'admin' ? null : user.role === 'hod' ? { deptIds: await User.departmentIds(user.id) } : { userId: user.id })).map((t) => ({ ...t, allowReport: !!t.allowReport }));

// the department of a targeted quiz must be one of this college's
async function checkDepartment(user, c) {
  if (c.targetDepartmentId && !(await User.departments(user.tenantId)).some((d) => d.id === c.targetDepartmentId)) throw bad('Choose a department from the list', 'validation');
}
async function create(user, raw) {
  await ownCourse(user, String(raw.courseId || ''));
  const id = 'q' + crypto.randomBytes(5).toString('hex');
  const c = clean(raw);
  await checkDepartment(user, c);
  await Test.create(user.tenantId, { id, courseId: raw.courseId, createdBy: user.id, ...c });
  return { id };
}
// course pages cache their structure (including a quiz's title and closing time), so they are refreshed when a quiz changes
const bustCourses = async (id) => { const rows = await db.query('SELECT DISTINCT course_id AS c FROM topic_items WHERE test_id = ?', [id]); if (rows.length) await cache.del(...rows.map((r) => `catalog:${r.c}`)); };
async function update(user, id, raw) { await assertOwn(user, id); const c = clean(raw); await checkDepartment(user, c); await Test.update(id, c); await cache.del(`tmeta:${id}`); await bustCourses(id); return { ok: true }; } // tmeta: a running attempt reads the test settings from a 10 s cache
async function bank(user, id) { await assertOwn(user, id); return { questions: await Test.bankRows(id) }; }

async function addQuestion(user, id, raw) {
  await assertOwn(user, id);
  const q = String(raw.q || '').trim();
  const options = (Array.isArray(raw.options) ? raw.options : []).map((o) => String(o).trim());
  const filled = options.filter(Boolean);
  const answer = Number(raw.answer);
  if (!q || q.length > 1000) throw bad('Enter the question (up to 1000 characters)', 'validation');
  if (filled.length < 2 || filled.length > 6 || filled.some((o) => o.length > 300)) throw bad('Give 2-6 options (up to 300 characters each)', 'validation');
  // answer is an index into the non-blank options
  if (!Number.isInteger(answer) || answer < 0 || answer >= filled.length) throw bad('Mark the correct option', 'validation');
  const explanation = String(raw.explanation || '').trim();
  if (explanation.length > 1000) throw bad('The explanation can be up to 1000 characters', 'validation');
  await Test.addQuestion(id, q, filled, answer, explanation);
  return { ok: true };
}
async function deleteQuestion(user, id, qid) { await assertOwn(user, id); await Test.deleteQuestion(id, qid); return { ok: true }; }

module.exports = { canManage, assertOwn, list, create, update, bank, addQuestion, deleteQuestion };
