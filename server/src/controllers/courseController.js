const courseService = require('../services/courseService');
const progressService = require('../services/progressService');
const Note = require('../models/Note');
const { wrap, bad } = require('../utils/errors');

exports.list = wrap(async (req, res) => res.json({ courses: await courseService.listCourses(req.user) }));

// ?page=1&limit=24&q=java&dept=Computer+Science (all optional). A page is at most 48 courses.
exports.browse = wrap(async (req, res) => {
  const int = (v, d, min, max) => { const n = Math.floor(Number(v)); return Number.isFinite(n) ? Math.min(max, Math.max(min, n)) : d; };
  const text = (v, max) => String(v == null ? '' : v).trim().slice(0, max);
  res.json(await courseService.browse(req.user, { page: int(req.query.page, 1, 1, 100000), limit: int(req.query.limit, 24, 1, 48), q: text(req.query.q, 40), dept: text(req.query.dept, 80) }));
});

exports.enrol = wrap(async (req, res) => res.json(await courseService.enrol(req.user, req.params.courseId)));

exports.get = wrap(async (req, res) => res.json({ course: await courseService.getCourse(req.user, req.params.courseId) }));

const secs = (v, max) => (typeof v === 'number' && Number.isFinite(v) && v >= 0 ? Math.min(v, max) : null);

exports.syncProgress = wrap(async (req, res) => {
  const watched = secs(req.body.watched, 86400), position = secs(req.body.position, 86400);
  if (watched === null || position === null) throw bad('watched and position must be non-negative numbers', 'validation');
  res.json(await progressService.syncWatch(req.user, req.params.topicId, watched, position));
});

exports.completeMaterial = wrap(async (req, res) => res.json(await progressService.completeMaterial(req.user, req.params.topicId)));

// Notes belong to a video item; the id in the URL may also be a single-content topic's id.
exports.listNotes = wrap(async (req, res) => {
  const item = await progressService.resolveItem(req.params.topicId);
  res.json({ notes: item ? (await Note.list(req.user.id, item.id)).map((n) => ({ ...n, t: Number(n.t) })) : [] });
});

exports.addNote = wrap(async (req, res) => {
  const { t, text } = req.body || {};
  if (typeof text !== 'string' || !text.trim() || text.length > 1000) throw bad('Note text must be 1-1000 characters', 'validation');
  const ts = secs(t, 86400);
  if (ts === null) throw bad('Invalid timestamp', 'validation');
  const topic = await progressService.resolveItem(req.params.topicId);
  if (!topic) throw bad('Unknown topic', 'validation');
  const id = await Note.add(req.user.id, topic.id, Math.round(ts * 10) / 10, text.trim());
  res.status(201).json({ note: { id, t: Math.round(ts * 10) / 10, text: text.trim() } });
});

exports.deleteNote = wrap(async (req, res) => { await Note.remove(req.user.id, Number(req.params.noteId)); res.status(204).end(); });

// Returns (issuing on first request) the certificate of a fully completed course.
exports.certificate = wrap(async (req, res) => {
  const { forbidden } = require('../utils/errors');
  const Achievement = require('../models/Achievement');
  await courseService.getCourse(req.user, req.params.courseId); // enrolment check
  const complete = await require('../services/certificateService').issueIfComplete({ id: req.user.id, tenantId: req.user.tenantId }, req.params.courseId);
  if (!complete) throw forbidden('Certificate unlocks at 100% completion', 'not_complete');
  const cert = (await Achievement.certificates(req.user.id)).find((c) => c.cid === req.params.courseId);
  res.json({ certificate: cert });
});
