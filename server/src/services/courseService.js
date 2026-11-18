const Course = require('../models/Course');
const Progress = require('../models/Progress');
const Setting = require('../models/Setting');
const cache = require('../config/cache');
const { forbidden, notFound } = require('../utils/errors');

const pctOf = (done, total) => (total ? Math.round((done / total) * 100) : 0);

// Institution-wide parameters (admin editable). unlockAt: % of unit N needed to open unit N+1; mandatory: fraction of a video that must be watched.
async function thresholds(tenantId) {
  const s = await Setting.all(tenantId);
  return { unlockAt: s.unit_unlock_pct, mandatory: s.video_threshold_pct / 100 };
}

// Merge the shared (cached) catalogue with one student's progress. Pure function: no I/O.
// progress = { items: Map(itemId -> { watched, resume, done }), topics: Set(done topic ids) }. A topic with no items yet is left out of the percentages.
// Content added in the last 7 days that the student has not finished yet is flagged `isNew` (item, topic and course).
const NEW_MS = 7 * 86400000;
function compose(catalog, progress, { includeSrc = true, unlockAt = 90, opened = new Set() } = {}) {
  const now = Date.now();
  let newItems = 0;
  let videos = 0, materials = 0, quizzes = 0, total = 0, done = 0;
  const units = catalog.units.map((u, index) => ({ ...u, index }));
  units.forEach((u) => {
    u.done = 0; u.counted = 0;
    u.topics = u.topics.map((t) => {
      const items = t.items.map((it) => {
        const p = progress.items.get(it.id);
        if (it.kind === 'video') videos++; else if (it.kind === 'quiz') quizzes++; else materials++;
        const isNew = !p?.done && !!it.createdAt && now - it.createdAt < NEW_MS;
        if (isNew) newItems++;
        // UPDATED: finished earlier, then the faculty changed the content. RESUME: started but not finished.
        const isUpdated = !!p?.done && !!it.updatedAt && !!p.at && it.updatedAt > p.at;
        const isResume = !p?.done && ((p?.watched || 0) > 0 || (p?.resume || 0) > 0);
        return { ...it, done: !!p?.done, isNew, isUpdated, isResume, watched: p?.watched || 0, resume: p?.resume || 0 };
      });
      const isDone = items.length > 0 && progress.topics.has(t.id);
      if (items.length) { total++; u.counted++; }
      if (isDone) { done++; u.done++; }
      return { ...t, items, done: isDone, isNew: items.some((i) => i.isNew), isUpdated: items.some((i) => i.isUpdated), isResume: !isDone && items.some((i) => i.isResume) };
    });
    u.pct = u.counted ? pctOf(u.done, u.counted) : 100; // a unit with nothing to do never blocks the next one
  });
  units.forEach((u, i) => {
    u.unlocked = i === 0 || units[i - 1].pct >= unlockAt || opened.has(u.id); // a unit that was ever opened stays open
    // Never hand out media URLs or texts for locked units.
    if (!u.unlocked || !includeSrc) u.topics.forEach((t) => t.items.forEach((it) => { it.src = null; it.body = null; }));
    delete u.done; delete u.counted;
  });
  return { ...catalog, units, pct: pctOf(done, total), newItems, updatedItems: units.reduce((n, u) => n + u.topics.filter((t) => t.isUpdated).length, 0), inProgress: units.some((u) => u.topics.some((t) => t.isResume)), counts: { videos, materials, quizzes, units: units.length } };
}

// A submitted attempt finishes a quiz item. Quizzes can be taken before or after they are added to a topic, so the first time we see a submitted
// attempt for a quiz item that is not marked yet, mark it (and the topic, when that was the last item).
// `known` lets the course list pass what it already loaded for all courses ({ submitted, prog }), so nothing is queried per course again.
async function healQuizzes(user, catalog, known = {}) {
  const items = catalog.units.flatMap((u) => u.topics.flatMap((t) => t.items.filter((it) => it.kind === 'quiz' && it.testId)));
  if (!items.length) return false;
  const submitted = known.submitted || await Progress.submittedTests(user.id, [...new Set(items.map((i) => i.testId))]);
  let changed = false;
  for (const it of items.filter((i) => submitted.has(i.testId))) {
    if (known.prog) { const p = known.prog.items.get(it.id); if (p && p.done) continue; }
    const meta = await Course.item(it.id);
    if (!meta) continue;
    const before = known.prog ? null : await Progress.forItem(user.id, it.id);
    if (before && before.done) continue;
    await Progress.markItemDone(user.id, meta);
    if (await Progress.rollupTopic(user.id, meta)) changed = true;
  }
  return changed;
}

// Course cards are cached per student for 10 s (every page visit loads them); the entry is dropped whenever the
// student's own progress changes, so a finished video shows on the next visit. Enrolment changes appear within 10 s.
const listKey = (userId) => `courses:${userId}`;
const dropList = (userId) => cache.del(listKey(userId));
// A list shorter than the student's enrolments (a course outline that could not be read at that moment) is shown but not remembered, so the next visit rebuilds it.
const listCourses = (user) => cache.wrap(listKey(user.id), 10, () => buildList(user), (rows) => !rows.incomplete);

async function buildList(user) {
  const [ids, th] = await Promise.all([Course.enrolledIds(user.id), thresholds(user.tenantId)]);
  // Catalogues are shared and cached; the student's own progress and submitted quizzes are read once for ALL their courses (3 queries, however many courses).
  const cats = (await Promise.all(ids.map((id) => Course.catalog(id)))).filter(Boolean);
  const incomplete = cats.length < ids.length;
  const testIds = [...new Set(cats.flatMap((c) => c.units.flatMap((u) => u.topics.flatMap((t) => t.items.filter((it) => it.kind === 'quiz' && it.testId).map((it) => it.testId)))))];
  const [progs, submitted] = await Promise.all([Progress.forCourses(user.id, cats.map((c) => c.id)), Progress.submittedTests(user.id, testIds)]);
  const rows = await Promise.all(cats.map(async (cat) => {
    let prog = progs.get(cat.id);
    if (await healQuizzes(user, cat, { submitted, prog })) prog = await Progress.forCourse(user.id, cat.id); // a newly submitted quiz just finished an item
    return { cat, prog };
  }));
  const list = rows.map(({ cat, prog }) => {
    const c = compose(cat, prog, { includeSrc: false, unlockAt: th.unlockAt });
    return { id: c.id, code: c.code, title: c.title, instructor: c.instructor, department: c.department, hue: c.hue, glyph: c.glyph, pct: c.pct, newItems: c.newItems, updatedItems: c.updatedItems, inProgress: c.inProgress, counts: c.counts };
  });
  if (incomplete) Object.defineProperty(list, 'incomplete', { value: true }); // not enumerable: never sent to the browser
  return list;
}

// The catalogue: every published subject of every department. Students enrol themselves; enrolments are kept even if the subject is unpublished later.
async function browse(user, opts) {
  const [{ total, rows }, departments] = await Promise.all([Course.browse(user.tenantId, user.id, opts), Course.catalogDepartments(user.tenantId)]);
  return {
    courses: rows.map((r) => ({ id: r.id, code: r.code, title: r.title, instructor: r.instructor, department: r.department, hue: [r.hue1, r.hue2], glyph: r.glyph, topics: Number(r.topics), students: Number(r.students), enrolled: !!r.enrolled })),
    total, page: opts.page, limit: opts.limit, pages: Math.max(1, Math.ceil(total / opts.limit)), departments,
  };
}

async function enrol(user, courseId) {
  if (!(await Course.isPublished(user.tenantId, courseId))) throw notFound('Course not found or not open for enrolment');
  await Course.enrol(user.id, courseId);
  await dropList(user.id);
  return { enrolled: true };
}

async function getCourse(user, courseId) {
  if (!(await Course.isEnrolled(user.id, courseId))) throw notFound('Course not found');
  const [cat, th] = await Promise.all([Course.catalog(courseId), thresholds(user.tenantId)]);
  if (!cat) throw notFound('Course not found');
  // independent reads run together; progress is read after the quiz check, which may mark an item done
  const [healed, opened, fb] = await Promise.all([healQuizzes(user, cat), Course.unlockedUnits(user.id, courseId), require('./feedbackService').mineFor(user.id, courseId)]);
  if (healed) await dropList(user.id);
  const prog = await Progress.forCourse(user.id, courseId);
  const out = compose(cat, prog, { unlockAt: th.unlockAt, opened });
  out.units.forEach((u) => u.topics.forEach((t) => { t.feedback = fb.get(t.id) || null; }));
  await Course.rememberUnlocks(user.id, courseId, out.units.filter((u) => u.unlocked && !opened.has(u.id)).map((u) => u.id));
  const now = Date.now();
  out.units.forEach((u) => u.topics.forEach((t) => t.items.forEach((it) => { if (it.quiz) it.quiz = { ...it.quiz, closed: it.quiz.status === 'completed' || (it.quiz.closesAt != null && it.quiz.closesAt <= now) }; })));
  return out;
}

// Shared guard for every progress write and file read: enrolment and sequential unit unlock are enforced server-side.
// The id may be an item id or (for single-content topics) a topic id.
async function assertItemAccessible(user, id) {
  const item = await Course.item(id);
  if (!item) throw notFound('Topic not found');
  if (!(await Course.isEnrolled(user.id, item.courseId))) throw forbidden('Not enrolled in this course', 'not_enrolled');
  const { unlockAt, mandatory } = await thresholds(user.tenantId);
  if (item.unitPos > 0 && !(await Course.isUnitUnlocked(user.id, item.unitId)) && (await Course.previousUnitDone(user.id, item.courseId, item.unitPos)) < unlockAt) {
    throw forbidden(`Reach ${unlockAt}% in the previous unit first`, 'unit_locked');
  }
  return { item, mandatory };
}

module.exports = { listCourses, browse, enrol, dropList, getCourse, assertItemAccessible, assertTopicAccessible: assertItemAccessible, compose, pctOf, thresholds };
