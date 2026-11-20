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
const Setting = require('../models/Setting');
const { MAX_TYPED } = require('../utils/answerMatch');
const { bad, forbidden, notFound, conflict } = require('../utils/errors');

const STATUS = ['draft', 'live', 'upcoming', 'completed'];

// ---- question types: multiple choice, true / false, typed answer. The admin switches types on (Global Parameters); each quiz uses some of those.
const TYPE_NAME = { mcq: 'Multiple choice', tf: 'True / False', typed: 'Typed answer' };
const MAX_ACCEPTED = 20;
const allowedTypes = async (tenantId) => Setting.questionTypes(await Setting.all(tenantId));
const parseTypes = (v) => { const l = String(v || 'mcq').split(','); return Setting.QTYPES.filter((k) => l.includes(k)); };
const typesOf = async (id) => parseTypes((await db.one('SELECT question_types AS t FROM tests WHERE id = ?', [id]) || {}).t);
// the types a quiz is saved with: only types the admin allows, except one the quiz already had (it keeps it while its questions use it), and never
// without a type its questions use. A new quiz without a choice starts with multiple choice (or the first type the admin allows).
async function cleanTypes(tenantId, raw, cur = [], used = {}) {
  const allow = await allowedTypes(tenantId);
  if (raw === undefined || raw === null) return cur.length ? undefined : [allow.includes('mcq') ? 'mcq' : allow[0] || 'mcq'];
  const asked = (Array.isArray(raw) ? raw : String(raw).split(',')).map((x) => String(x).trim());
  const list = Setting.QTYPES.filter((k) => asked.includes(k));
  if (!list.length) throw bad('Choose at least one question type for this quiz', 'validation');
  const off = list.find((k) => !allow.includes(k) && !cur.includes(k));
  if (off) throw bad(`${TYPE_NAME[off]} questions are switched off by the admin`, 'validation');
  const missing = Object.keys(used).find((k) => used[k] && !list.includes(k));
  if (missing) throw bad(`${used[missing]} ${used[missing] === 1 ? 'question is' : 'questions are'} ${TYPE_NAME[missing]}: delete or change ${used[missing] === 1 ? 'it' : 'them'} before taking this type off`, 'validation');
  return list;
}
// the types a question may be added (or changed to) in this quiz: the quiz's types that the admin still allows
const addableTypes = async (user, id) => { const [mine, allow] = await Promise.all([typesOf(id), allowedTypes(user.tenantId)]); return mine.filter((k) => allow.includes(k)); };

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
const shape = (t) => ({ ...t, allowReport: !!t.allowReport, maxAttempts: Number(t.maxAttempts), proctored: Number(t.proctored) !== 0, proctorMode: proctorPolicy.NAME[Number(t.proctored)] || 'full', selectedCount: Number(t.selectedCount), questionsPerStudent: t.questionsPerStudent == null ? null : Number(t.questionsPerStudent), questionTypes: parseTypes(t.questionTypes), createdAt: t.createdAt == null ? null : Number(t.createdAt), submitted: Number(t.submitted), attempts: Number(t.attempts), deletedAt: t.deletedAt == null ? null : Number(t.deletedAt), deletedById: t.deletedById == null ? null : Number(t.deletedById) });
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
  const types = await cleanTypes(user.tenantId, raw.questionTypes);
  await Test.create(user.tenantId, { id, courseId: raw.courseId, createdBy: user.id, ...c });
  await Test.setQuestionTypes(id, types);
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
  const types = raw.questionTypes === undefined ? undefined : await cleanTypes(user.tenantId, raw.questionTypes, await typesOf(id), await Test.kindsUsed(id));
  if (c.visibility === 'selected') { // the chosen students are replaced when a list is sent; a quiz made for chosen students always keeps at least one
    if (Array.isArray(raw.studentIds)) await audience.setAudience(user, id, raw.studentIds);
    else if (!Number((await db.one('SELECT COUNT(*) AS n FROM test_audience WHERE test_id = ?', [id])).n)) throw bad('Choose at least one student for this quiz', 'validation');
  }
  await Test.update(id, c); if (custom !== undefined) await Test.setProctorCustom(id, custom); if (types) await Test.setQuestionTypes(id, types);
  await cache.del(`tmeta:${id}`); await bustCourses(id); return { ok: true }; } // tmeta: a running attempt reads the test settings from a 10 s cache
// submitted: how many attempts were submitted. Each one remembers its questions by their place in the list, so once there is one, moving or deleting a
// question (or changing its correct answer or number of options) would put a student's answers under the wrong question in their report and results.
async function bank(user, id) { await assertOwn(user, id); const [questions, submitted] = await Promise.all([Test.bankRows(id), Test.submittedCount(id)]); return { questions, submitted }; }
const LOCKED = 'Students have already submitted this quiz, so the order of the questions, their correct answers and their options are locked (their reports depend on them). You can still fix the wording.';

// a question as typed or uploaded -> what is stored, or why not. `types`: the types this quiz may get (undefined: any).
//  mcq:   2-6 options, answer = index into the filled ones
//  tf:    the options are always True, False; answer 0 (True) or 1 (False); "true" / "false" are accepted too
//  typed: 1-20 accepted answers (up to 300 characters each), matchCase: capital letters must match
function cleanQuestion(raw, types) {
  const kind = raw.kind === undefined || raw.kind === null || raw.kind === '' ? 'mcq' : String(raw.kind);
  if (!TYPE_NAME[kind]) throw bad('Unknown question type', 'validation');
  if (types && !types.includes(kind)) throw bad(`${TYPE_NAME[kind]} is not one of the question types of this quiz`, 'validation');
  const q = String(raw.q || '').trim();
  if (!q || q.length > 1000) throw bad('Enter the question (up to 1000 characters)', 'validation');
  const explanation = String(raw.explanation || '').trim();
  if (explanation.length > 1000) throw bad('The explanation can be up to 1000 characters', 'validation');
  if (kind === 'tf') {
    const a = String(raw.answer).trim().toLowerCase();
    const answer = a === '0' || a === 'true' ? 0 : a === '1' || a === 'false' ? 1 : -1;
    if (answer < 0) throw bad('Mark True or False as the correct answer', 'validation');
    return { kind, q, options: ['True', 'False'], answer, accepted: [], matchCase: false, explanation };
  }
  if (kind === 'typed') {
    const seen = new Set();
    const accepted = (Array.isArray(raw.accepted) ? raw.accepted : []).map((x) => String(x == null ? '' : x).trim()).filter((x) => x && !seen.has(x) && seen.add(x));
    if (!accepted.length) throw bad('Add at least one accepted answer', 'validation');
    if (accepted.length > MAX_ACCEPTED || accepted.some((x) => x.length > MAX_TYPED)) throw bad(`Up to ${MAX_ACCEPTED} accepted answers, ${MAX_TYPED} characters each`, 'validation');
    return { kind, q, options: [], answer: null, accepted, matchCase: !!raw.matchCase, explanation };
  }
  const filled = (Array.isArray(raw.options) ? raw.options : []).map((o) => String(o == null ? '' : o).trim()).filter(Boolean);
  const answer = Number(raw.answer);
  if (filled.length < 2 || filled.length > 6 || filled.some((o) => o.length > 300)) throw bad('Give 2-6 options (up to 300 characters each)', 'validation');
  if (!Number.isInteger(answer) || answer < 0 || answer >= filled.length) throw bad('Mark the correct option', 'validation');
  return { kind, q, options: filled, answer, accepted: [], matchCase: false, explanation };
}
// the same question for students who already submitted: same type, and the same key (options count and right option, or accepted answers)
const sameShape = (a, b) => a.kind === b.kind && (a.kind === 'typed'
  ? JSON.stringify(a.accepted) === JSON.stringify(b.accepted) && !!a.matchCase === !!b.matchCase
  : a.options.length === b.options.length && Number(a.answer) === Number(b.answer));
async function addQuestion(user, id, raw) {
  await assertOwn(user, id);
  const c = cleanQuestion(raw, await addableTypes(user, id));
  await Test.addQuestion(id, c);
  return { ok: true };
}
async function editQuestion(user, id, qid, raw) {
  await assertOwn(user, id);
  const cur = (await Test.bankRows(id)).find((r) => r.id === qid);
  if (!cur) throw notFound('Question not found');
  const addable = await addableTypes(user, id);
  const c = cleanQuestion(raw, addable.includes(cur.kind) ? addable : [...addable, cur.kind]); // a question keeps its own type even if the admin has switched it off since
  const same = sameShape(cur, c);
  if (!same && (await Test.submittedCount(id))) throw conflict(LOCKED, 'locked');
  await Test.editQuestion(id, qid, c, !same);
  return { ok: true };
}
// a whole bank from a file (rows: questions as objects, or the older [question, A, B, C, D, answer letter, explanation] arrays): every row is checked,
// and a row of a type this quiz does not use is refused with its row number
async function replaceBank(user, id, rows) {
  await assertOwn(user, id);
  if (!Array.isArray(rows) || !rows.length || rows.length > 500) throw bad('Provide between 1 and 500 questions', 'validation');
  const types = await addableTypes(user, id);
  const clean = rows.map((r, i) => {
    try {
      if (Array.isArray(r)) {
        const opts = r.slice(1, 5).map((o) => String(o == null ? '' : o).trim()), letter = String(r[5] == null ? '' : r[5]).trim().toUpperCase();
        const at = 'ABCD'.indexOf(letter);
        if (letter.length !== 1 || at < 0 || !opts[at]) throw bad('The answer must point at a filled option', 'validation');
        return cleanQuestion({ kind: 'mcq', q: r[0], options: opts, answer: opts.slice(0, at).filter(Boolean).length, explanation: r[6] }, types);
      }
      return cleanQuestion(r || {}, types);
    } catch (e) { e.message = `Row ${i + 1}: ${e.message.charAt(0).toLowerCase()}${e.message.slice(1)}`; throw e; }
  });
  await Test.replaceBank(id, clean, true);
  return { questions: clean.length };
}
// the quiz's question types on their own (the chips above its questions): saved at once, so questions of a newly ticked type can be added straight away
async function setTypes(user, id, raw) {
  await assertOwn(user, id);
  const types = await cleanTypes(user.tenantId, raw === undefined ? [] : raw, await typesOf(id), await Test.kindsUsed(id));
  await Test.setQuestionTypes(id, types);
  return { questionTypes: types };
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

module.exports = { canManage, assertOwn, list, listDeleted, remove, restore, purge, create, update, publish, unpublish, bank, addQuestion, editQuestion, reorderQuestions, deleteQuestion, replaceBank, cleanQuestion, allowedTypes, setTypes, TYPE_NAME };
