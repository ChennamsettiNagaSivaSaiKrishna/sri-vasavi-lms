const Achievement = require('../models/Achievement');
const Progress = require('../models/Progress');
const Course = require('../models/Course');
const { hashStr } = require('../utils/prng');

const codeFor = (studentId, courseId, salt = 0) => `VA-CERT-${new Date().getUTCFullYear()}-${String((hashStr(`${studentId}:${courseId}:${salt}`) % 9000) + 1000)}`;

// Issues a certificate for every fully completed course that has none yet (INSERT IGNORE on the unique key keeps this idempotent).
async function syncIssued(student) {
  const done = await Progress.completedCourses(student.id);
  if (!done.length) return;
  const existing = new Set((await Achievement.certificates(student.id)).map((c) => c.cid).filter(Boolean));
  for (const c of done) if (!existing.has(c.id)) await Achievement.issueCertificate(student.tenantId, student.id, c, codeFor(student.id, c.id));
}

async function issueIfComplete(student, courseId) {
  const counts = await Progress.courseCounts(student.id, courseId);
  if (!counts.total || Number(counts.done) < counts.total) return false;
  const cat = await Course.catalog(courseId);
  const existing = (await Achievement.certificates(student.id)).find((c) => c.cid === courseId);
  if (!existing) await Achievement.issueCertificate(student.tenantId, student.id, { id: courseId, title: cat.title, instructor: cat.instructor }, codeFor(student.id, courseId));
  await require('./pathService').onCourseComplete(student, courseId).catch(() => {}); // a finished course may complete a learning path
  return true;
}

module.exports = { syncIssued, issueIfComplete, codeFor };
