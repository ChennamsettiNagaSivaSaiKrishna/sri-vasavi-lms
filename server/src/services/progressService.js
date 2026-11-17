const Progress = require('../models/Progress');
const Course = require('../models/Course');
const { assertItemAccessible, dropList } = require('./courseService');
const certificateService = require('./certificateService');
const badgeEngine = require('./badgeEngine');
const { bad } = require('../utils/errors');

// After an item changes: finish the topic when all its items are done, and the course certificate when all its topics are.
async function afterItemDone(student, item) {
  const topicDone = await Progress.rollupTopic(student.id, item);
  badgeEngine.soon(student); // an item was finished: check the badges in a moment
  let courseComplete = false;
  if (topicDone) { await dropList(student.id); courseComplete = await certificateService.issueIfComplete(student, item.courseId); }
  return { topicDone, courseComplete };
}

// Verified-watch sync. The client reports how far it has verifiably watched and where it stopped; the database clamps watch time to real elapsed time.
async function syncWatch(student, itemId, watched, position) {
  const { item, mandatory } = await assertItemAccessible(student, itemId);
  if (item.kind !== 'video') throw bad('Not a video');
  const threshold = Math.ceil(item.duration * mandatory);
  const before = await Progress.forItem(student.id, item.id);
  await Progress.syncWatch(student.id, item, Math.min(watched, item.duration), Math.min(position, item.duration), threshold);
  const after = await Progress.forItem(student.id, item.id);
  const gained = Math.round(Number(after.watched) - Number(before ? before.watched : 0));
  if (gained > 0) await Progress.addActive(student.id, gained);
  const justCompleted = !!after.done && !(before && before.done);
  let topicDone = false, courseComplete = false;
  if (justCompleted) ({ topicDone, courseComplete } = await afterItemDone(student, item));
  return { watched: Number(after.watched), resume: Number(after.resume), done: !!after.done, threshold, justCompleted, topicDone, courseComplete };
}

// A video finishes when the verified watch time reaches the mandatory share of the duration the FACULTY entered. When that duration was too long for the real
// video (the video is shorter than entered), students watched all of it and still could not finish. When the faculty corrects the duration, everyone who has
// already watched enough is completed at once (the topic, the course and the certificate follow), instead of having to replay the video.
async function releaseReached(tenantId, item, duration) {
  const db = require('../config/db');
  const { mandatory } = await require('./courseService').thresholds(tenantId);
  const need = Math.ceil(Number(duration) * mandatory);
  if (!(need > 0)) return 0;
  const rows = await db.query('SELECT student_id AS id FROM item_progress WHERE item_id = ? AND done = 0 AND watched_sec >= ?', [item.id, need]);
  for (const r of rows) {
    await db.query('UPDATE item_progress SET done = 1, updated_at = NOW(3) WHERE student_id = ? AND item_id = ? AND done = 0', [r.id, item.id]);
    await afterItemDone({ id: r.id, tenantId }, item);
  }
  return rows.length;
}

// Study material, notes and assignments are confirmed by the student. Videos finish by watching, quizzes by submitting an attempt.
async function completeItem(student, itemId) {
  const { item } = await assertItemAccessible(student, itemId);
  if (item.kind === 'video') throw bad('Videos complete by watching');
  if (item.kind === 'quiz') throw bad('A quiz completes when you submit it');
  await Progress.markItemDone(student.id, item);
  const { topicDone, courseComplete } = await afterItemDone(student, item);
  await dropList(student.id);
  return { done: true, topicDone, courseComplete };
}

// Called when a quiz attempt is submitted: every quiz item that points at this test (in courses the student is enrolled in) becomes done.
async function onQuizSubmitted(student, testId) {
  const db = require('../config/db');
  const rows = await db.query(
    `SELECT i.id FROM topic_items i JOIN enrollments e ON e.course_id = i.course_id AND e.student_id = ? WHERE i.kind = 'quiz' AND i.test_id = ?`, [student.id, testId]);
  for (const r of rows) {
    const item = await Course.item(r.id);
    if (!item) continue;
    await Progress.markItemDone(student.id, item);
    await afterItemDone(student, item);
  }
  if (rows.length) await dropList(student.id);
}

// Resolves an item (or single-content topic) id for notes and the like; null when it does not exist.
const resolveItem = (id) => Course.item(id);

module.exports = { releaseReached, syncWatch, completeItem, completeMaterial: completeItem, onQuizSubmitted, resolveItem, topicInfo: resolveItem };
