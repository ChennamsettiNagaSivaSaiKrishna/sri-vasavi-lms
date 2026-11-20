const crypto = require('crypto');
const fsp = require('fs/promises');
const path = require('path');
const env = require('../config/env');
const db = require('../config/db');
const cache = require('../config/cache');
const Test = require('../models/Test');
const User = require('../models/User');
const { ownCourse } = require('./authorService');
const audience = require('./quizAudienceService');
const proctorPolicy = require('./proctorPolicy');
const { bad, forbidden, notFound, conflict } = require('../utils/errors');

const STATUS = ['draft', 'live', 'upcoming', 'completed'];

// Who may edit a quiz's settings and questions: the admin (every quiz), the faculty member who published it (quizzes made before this was
// recorded: the faculty member the subject is assigned to) and the HOD of the department the quiz's subject belongs to.
async function canManage(user, t) {
  if (user.role === 'admin') return true;
  if (user.role === 'faculty') return t.createdBy ? t.createdBy === user.id : t.ownerId === user.id;
  if (user.role === 'hod') return !!t.departmentId && (await User.departmentIds(user.id)).includes(t.departmentId);
  return false;
}
// A deleted quiz can only be restored or deleted forever ({ deleted: true }); everything else waits until it is restored.
async function assertOwn(user, testId, { deleted = false } = {}) {
  const t = await Test.owner(testId);
  if (!t || t.tenantId !== user.tenantId) throw notFound('Test not found');
  if (deleted && !t.deletedAt) throw notFound('That quiz is not in Deleted');
  if (!deleted && t.deletedAt) throw notFound('This quiz is in Deleted. Restore it first.');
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
  // who may see and take the quiz: 'enrolled' = only students enrolled in its course (the default), 'all' = every student of the college (or of one department / year),
  // 'selected' = only the students chosen for it; left out on an edit = unchanged
  const visibility = raw.visibility === undefined ? undefined : raw.visibility === 'all' ? 'all' : raw.visibility === 'selected' ? 'selected' : 'enrolled';
  // how many times each student may take the quiz (the best score counts); left out on an edit = unchanged
  const maxAttempts = raw.maxAttempts === undefined || raw.maxAttempts === '' || raw.maxAttempts === null ? undefined : Number(raw.maxAttempts);
  if (maxAttempts !== undefined && !(Number.isInteger(maxAttempts) && maxAttempts >= 1 && maxAttempts <= 10)) throw bad('Attempts allowed must be 1 to 10', 'validation');
  // whether students may download their detailed report after submitting (off by default); left out on an edit = unchanged
  // audience of an "All students" quiz: one department and/or one year of study; empty = every department / every year. Only used with visibility 'all' (the model clears them otherwise).
  const num = (v) => (v === '' || v == null ? null : Number(v));
  const targetDepartmentId = visibility === 'all' ? num(raw.targetDepartmentId) : null, targetYear = visibility === 'all' ? num(raw.targetYear) : null;
  if (targetDepartmentId !== null && !(Number.isInteger(targetDepartmentId) && targetDepartmentId > 0)) throw bad('Choose a department from the list', 'validation');
  if (targetYear !== null && !(Number.isInteger(targetYear) && targetYear >= 1 && targetYear <= 4)) throw bad('Year must be 1 to 4', 'validation');
  const allowReport = raw.allowReport === undefined ? undefined : !!raw.allowReport;
  // how many questions each student gets, picked at random from the bank: empty / 0 = every question; left out on an edit = unchanged
  let questionsPerStudent;
  if (raw.questionsPerStudent !== undefined) {
    const n = raw.questionsPerStudent === '' || raw.questionsPerStudent === null ? 0 : Number(raw.questionsPerStudent);
    if (!Number.isInteger(n) || n < 0 || n > 500) throw bad('Questions for each student must be a whole number from 1 to 500 (leave it empty to give every question)', 'validation');
    questionsPerStudent = n || null;
  }
  // proctoring: one of off / warn / full (see proctorPolicy), stored as 0 / 2 / 1; `proctored` true / false is still understood (true = full); left out on an edit = unchanged
  let proctored;
  if (raw.proctorMode !== undefined) { if (!Object.prototype.hasOwnProperty.call(proctorPolicy.CODE, raw.proctorMode)) throw bad('Choose No proctoring, Warnings only or Full proctoring', 'validation'); proctored = proctorPolicy.CODE[raw.proctorMode]; }
  else if (raw.proctored !== undefined) proctored = raw.proctored ? proctorPolicy.CODE.full : proctorPolicy.CODE.off;
  return { title, durationSec, minSubmitSec, status, windowLabel, closesAt, shuffleQuestions, shuffleOptions, visibility, targetDepartmentId, targetYear, allowReport, maxAttempts, questionsPerStudent, proctored };
}

const scope = async (user) => (user.role === 'admin' ? null : user.role === 'hod' ? { deptIds: await User.departmentIds(user.id) } : { userId: user.id });
const shape = (t) => ({ ...t, allowReport: !!t.allowReport, maxAttempts: Number(t.maxAttempts), proctored: Number(t.proctored) !== 0, proctorMode: proctorPolicy.NAME[Number(t.proctored)] || 'full', selectedCount: Number(t.selectedCount), questionsPerStudent: t.questionsPerStudent == null ? null : Number(t.questionsPerStudent), submitted: Number(t.submitted), attempts: Number(t.attempts), deletedAt: t.deletedAt == null ? null : Number(t.deletedAt), deletedById: t.deletedById == null ? null : Number(t.deletedById) });
// proctorCustom: the quiz's own changes as stored (for the form); customised: how many of them apply now (0 while the admin does not allow them)
const withCustom = (pol) => (t) => ({ ...shape(t), proctorCustom: proctorPolicy.parseCustom(t.proctorCustom), customised: Number(t.proctored) === 0 ? 0 : proctorPolicy.rulesFor(pol, t).changed });
const list = async (user) => { const pol = await proctorPolicy.policy(user.tenantId); return (await Test.listOwned(user.tenantId, await scope(user))).map(withCustom(pol)); };
const listDeleted = async (user) => { const pol = await proctorPolicy.policy(user.tenantId); return (await Test.listOwned(user.tenantId, await scope(user), true)).map(withCustom(pol)); };

// Delete moves the quiz to Deleted: students stop seeing it at once (a student in the middle of it can still finish); nothing is erased.
async function remove(user, testId) {
  await assertOwn(user, testId);
  await Test.softDelete(testId, user.id);
  await bustCourse(testId);
  return { ok: true };
}
// Restore brings it back as a draft, with its questions and attempts, so it never goes live again by surprise.
async function restore(user, testId) {
  await assertOwn(user, testId, { deleted: true });
  await Test.restore(testId);
  await bustCourse(testId);
  return { ok: true };
}
// Delete forever (only from Deleted): the quiz, its questions, attempts, results and proctoring photos are erased.
async function purge(user, testId) {
  await assertOwn(user, testId, { deleted: true });
  const files = await Test.purge(testId);
  await Promise.all(files.map((f) => fsp.rm(path.join(env.storageDir, f), { force: true }).catch(() => {})));
  return { ok: true };
}
// a course page that links the quiz shows it as no longer available while it is deleted
async function bustCourse(testId) {
  const items = await db.query('SELECT id, course_id AS courseId FROM topic_items WHERE test_id = ?', [testId]);
  await cache.del(`tmeta:${testId}`, ...items.flatMap((i) => [`item:${i.id}`, `catalog:${i.courseId}`]));
}

// the department of a targeted quiz must be one of this college's
async function checkDepartment(user, c) {
  if (c.targetDepartmentId && !(await User.departments(user.tenantId)).some((d) => d.id === c.targetDepartmentId)) throw bad('Choose a department from the list', 'validation');
}
async function create(user, raw) {
  await ownCourse(user, String(raw.courseId || ''));
  const id = 'q' + crypto.randomBytes(5).toString('hex');
  const c = clean({ ...raw, status: raw.status === undefined ? 'draft' : raw.status }); const pol = await proctorPolicy.policy(user.tenantId);
  if (c.proctored === undefined) c.proctored = proctorPolicy.CODE[pol.defaultMode];
  else if (!pol.modes[proctorPolicy.NAME[c.proctored]]) throw bad('That proctoring choice is not available. Pick one from the list.', 'validation'); // a new quiz is a draft: students see nothing until it is published
  await checkDepartment(user, c);
  if (c.visibility === 'selected' && !(Array.isArray(raw.studentIds) && raw.studentIds.length)) throw bad('Choose at least one student for this quiz', 'validation');
  const custom = raw.proctorCustom === undefined ? null : proctorPolicy.cleanCustom(pol, raw.proctorCustom, null); // checked before anything is saved
  await Test.create(user.tenantId, { id, courseId: raw.courseId, createdBy: user.id, ...c });
  if (custom) await Test.setProctorCustom(id, custom);
  if (c.visibility === 'selected') {
    try { await audience.setAudience(user, id, raw.studentIds); } catch (e) { await db.query('DELETE FROM tests WHERE id = ?', [id]); throw e; } // no half-made quiz: it is only kept when its students were accepted
  }
  return { id };
}
// course pages cache their structure (including a quiz's title and closing time), so they are refreshed when a quiz changes
const bustCourses = async (id) => { const rows = await db.query('SELECT DISTINCT course_id AS c FROM topic_items WHERE test_id = ?', [id]); if (rows.length) await cache.del(...rows.map((r) => `catalog:${r.c}`)); };
// What must be true before students can see a quiz: it has questions, somebody to take it (a quiz for chosen students needs at least one), and it has not
// already closed. The same check guards the Publish button and any other way of moving a draft to live / upcoming.
async function assertPublishable(id) {
  const t = await db.one('SELECT visibility, closes_at AS closesAt FROM tests WHERE id = ?', [id]);
  if (!Number((await db.one('SELECT COUNT(*) AS n FROM questions WHERE test_id = ?', [id])).n)) throw bad('Add at least one question before publishing', 'not_ready');
  if (t.visibility === 'selected' && !Number((await db.one('SELECT COUNT(*) AS n FROM test_audience WHERE test_id = ?', [id])).n)) throw bad('Choose at least one student before publishing', 'not_ready');
  if (t.closesAt && new Date(t.closesAt).getTime() <= Date.now()) throw bad('The last date of this quiz has already passed: change it before publishing', 'not_ready');
}
async function publish(user, id) {
  await assertOwn(user, id); await assertPublishable(id);
  await db.query("UPDATE tests SET status = 'live' WHERE id = ?", [id]);
  await cache.del(`tmeta:${id}`); await bustCourses(id);
  return { ok: true, status: 'live' };
}
// back to a draft: students no longer see it (attempts already taken are kept, and a student who is in the middle of one can still finish it)
async function unpublish(user, id) {
  await assertOwn(user, id);
  await db.query("UPDATE tests SET status = 'draft' WHERE id = ?", [id]);
  await cache.del(`tmeta:${id}`); await bustCourses(id);
  return { ok: true, status: 'draft' };
}
async function update(user, id, raw) {
  await assertOwn(user, id); const c = clean(raw); await checkDepartment(user, c);
  if (c.proctored !== undefined) { // a quiz keeps the choice it has even when the admin stops offering it; only a CHANGE has to be to something that is offered
    const pol = await proctorPolicy.policy(user.tenantId), was = Number((await db.one('SELECT proctored FROM tests WHERE id = ?', [id])).proctored);
    if (c.proctored !== was && !pol.modes[proctorPolicy.NAME[c.proctored]]) throw bad('That proctoring choice is not available. Pick one from the list.', 'validation');
  }
  if (c.status !== 'draft' && (await db.one('SELECT status FROM tests WHERE id = ?', [id])).status === 'draft') await assertPublishable(id); // Make live / Upcoming from a draft is a publish
  // the quiz's own proctoring rules: checked here, saved with the rest; left out = unchanged
  const custom = raw.proctorCustom === undefined ? undefined : proctorPolicy.cleanCustom(await proctorPolicy.policy(user.tenantId), raw.proctorCustom, await Test.proctorCustom(id));
  if (c.visibility === 'selected') { // the chosen students are replaced when a list is sent; a quiz made for chosen students always keeps at least one
    if (Array.isArray(raw.studentIds)) await audience.setAudience(user, id, raw.studentIds);
    else if (!Number((await db.one('SELECT COUNT(*) AS n FROM test_audience WHERE test_id = ?', [id])).n)) throw bad('Choose at least one student for this quiz', 'validation');
  }
  await Test.update(id, c); if (custom !== undefined) await Test.setProctorCustom(id, custom);
  await cache.del(`tmeta:${id}`); await bustCourses(id); return { ok: true }; } // tmeta: a running attempt reads the test settings from a 10 s cache
// submitted: how many attempts were submitted. Each one remembers its questions by their place in the list, so once there is one, moving or deleting a
// question (or changing its correct answer or number of options) would put a student's answers under the wrong question in their report and results.
async function bank(user, id) { await assertOwn(user, id); const [questions, submitted] = await Promise.all([Test.bankRows(id), Test.submittedCount(id)]); return { questions, submitted }; }
const LOCKED = 'Students have already submitted this quiz, so the order of the questions, their correct answers and their options are locked (their reports depend on them). You can still fix the wording.';

function cleanQuestion(raw) {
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
  return { q, options: filled, answer, explanation };
}
async function addQuestion(user, id, raw) {
  await assertOwn(user, id);
  const c = cleanQuestion(raw);
  await Test.addQuestion(id, c.q, c.options, c.answer, c.explanation);
  return { ok: true };
}
async function editQuestion(user, id, qid, raw) {
  await assertOwn(user, id);
  const c = cleanQuestion(raw);
  const cur = (await Test.bankRows(id)).find((r) => r.id === qid);
  if (!cur) throw notFound('Question not found');
  const sameShape = cur.options.length === c.options.length && Number(cur.answer) === c.answer;
  if (!sameShape && (await Test.submittedCount(id))) throw conflict(LOCKED, 'locked');
  await Test.editQuestion(id, qid, c.q, c.options, c.answer, c.explanation, !sameShape);
  return { ok: true };
}
async function reorderQuestions(user, id, ids) {
  await assertOwn(user, id);
  const rows = await Test.bankRows(id), have = new Set(rows.map((r) => r.id));
  const list = Array.isArray(ids) ? ids.map(Number) : [];
  if (list.length !== rows.length || new Set(list).size !== list.length || !list.every((x) => have.has(x))) throw bad('Send every question of this quiz once, in the new order', 'validation');
  if (await Test.submittedCount(id)) throw conflict(LOCKED, 'locked');
  await Test.reorderQuestions(id, list);
  return { ok: true };
}
async function deleteQuestion(user, id, qid) {
  await assertOwn(user, id);
  if (await Test.submittedCount(id)) throw conflict(LOCKED, 'locked');
  await Test.deleteQuestion(id, qid); return { ok: true };
}

module.exports = { canManage, assertOwn, list, listDeleted, remove, restore, purge, create, update, publish, unpublish, bank, addQuestion, editQuestion, reorderQuestions, deleteQuestion };
