const svc = require('../services/authorService');
const Author = require('../models/Author');
const { assertItemAccessible } = require('../services/courseService');
const { wrap, notFound } = require('../utils/errors');

const id = (req) => Number(req.params.id);
// the browser sends the file name percent-encoded; a malformed one is ignored instead of failing the request
function fileNameOf(req) { try { return decodeURIComponent(req.headers['x-file-name'] || 'material.pdf'); } catch { return 'material.pdf'; } }
exports.courses = wrap(async (req, res) => res.json({ courses: await svc.listCourses(req.user) }));
exports.course = wrap(async (req, res) => res.json(await svc.getCourse(req.user, req.params.courseId)));
exports.setPublished = wrap(async (req, res) => res.json(await svc.setPublished(req.user, req.params.courseId, !!(req.body && req.body.published))));

exports.addUnit = wrap(async (req, res) => res.status(201).json(await svc.addUnit(req.user, req.params.courseId, req.body && req.body.title)));
exports.renameUnit = wrap(async (req, res) => res.json(await svc.renameUnit(req.user, id(req), req.body && req.body.title)));
exports.deleteUnit = wrap(async (req, res) => res.json(await svc.deleteUnit(req.user, id(req))));
exports.moveUnit = wrap(async (req, res) => res.json(await svc.moveUnit(req.user, id(req), Number(req.body && req.body.dir))));

const pid = (req) => req.params.itemId || req.params.topicId;
exports.addTopic = wrap(async (req, res) => res.status(201).json(await svc.addTopic(req.user, id(req), req.body || {})));
exports.renameTopic = wrap(async (req, res) => res.json(await svc.renameTopic(req.user, req.params.topicId, req.body || {})));
exports.deleteTopic = wrap(async (req, res) => res.json(await svc.deleteTopic(req.user, req.params.topicId)));
exports.moveTopic = wrap(async (req, res) => res.json(await svc.moveTopic(req.user, req.params.topicId, Number(req.body && req.body.dir))));

exports.addItem = wrap(async (req, res) => res.status(201).json(await svc.addItem(req.user, req.params.topicId, req.body || {})));
exports.updateItem = wrap(async (req, res) => res.json(await svc.updateItem(req.user, req.params.itemId, req.body || {})));
exports.deleteItem = wrap(async (req, res) => res.json(await svc.deleteItem(req.user, req.params.itemId)));
exports.moveItem = wrap(async (req, res) => res.json(await svc.moveItem(req.user, req.params.itemId, Number(req.body && req.body.dir))));
exports.uploadFile = wrap(async (req, res) => res.json(await svc.saveFile(req.user, pid(req), req.body, fileNameOf(req))));

// Download of a PDF. Students: enrolment and unit lock are enforced like every other progress read.
// Faculty and admin: the subject must be theirs (so they can preview what they uploaded).
exports.downloadFile = wrap(async (req, res) => {
  let item;
  if (req.user.role === 'faculty' || req.user.role === 'admin') item = await svc.resolveItem(req.user, req.params.topicId);
  else item = await Author.item((await assertItemAccessible(req.user, req.params.topicId)).item.id);
  if (!item || !item.filePath || !svc.exists(svc.absolute(item.filePath))) throw notFound('No file attached here');
  res.download(svc.absolute(item.filePath), item.fileName || 'material.pdf');
});

// Bulk outline upload: { rows, apply }. Without apply it only reports what would happen (the preview).
const importer = require('../services/courseImportService');
exports.importOutline = wrap(async (req, res) => {
  const b = req.body || {};
  // layout: the editor's "Edit order & units" (see courseImportService); without it, the ordinary add / update / replace upload
  res.json(b.layout ? await importer.runLayout(req.user, req.params.courseId, b.rows, b.units, !!b.apply) : await importer.run(req.user, req.params.courseId, b.rows, !!b.apply));
});
