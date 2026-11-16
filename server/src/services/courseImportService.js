// Bulk course outline: one row = one topic of a unit, with an optional video and optional text notes.
// Columns: Action (add | update | replace, default add), ID (topic id, from the exported file), Unit, Topic, Video URL, Duration, Notes.
// The same walk produces the preview (apply = false) and does the work (apply = true), so the preview can never promise what the upload will not do.
// Nothing here deletes a topic, a unit or a student's progress: topics and their items are changed in place, so progress stays.
const crypto = require('crypto');
const Author = require('../models/Author');
const cache = require('../config/cache');
const { ownCourse, cleanItem } = require('./authorService');
const { bad } = require('../utils/errors');

const MAX_ROWS = 500;
const ACTIONS = ['add', 'update', 'replace'];
const rid = (p) => p + crypto.randomBytes(5).toString('hex');
const norm = (s) => String(s ?? '').trim();
const key = (s) => norm(s).toLowerCase();

// "750", "12:30" or "1:02:30" -> seconds (NaN when it is none of those, null when empty)
function seconds(v) {
  const s = norm(v);
  if (!s) return null;
  if (/^\d+$/.test(s)) return Number(s);
  const m = s.match(/^(\d+):(\d{1,2})(?::(\d{1,2}))?$/);
  if (!m) return NaN;
  return m[3] !== undefined ? Number(m[1]) * 3600 + Number(m[2]) * 60 + Number(m[3]) : Number(m[1]) * 60 + Number(m[2]);
}

async function run(user, courseId, rawRows, apply) {
  await ownCourse(user, courseId);
  if (!Array.isArray(rawRows) || !rawRows.length) throw bad('The file has no rows', 'validation');
  if (rawRows.length > MAX_ROWS) throw bad(`Upload at most ${MAX_ROWS} rows at a time`, 'validation');

  const { units } = await Author.structure(courseId);
  const state = units.map((u) => ({
    id: u.id, title: u.title,
    topics: u.topics.map((t) => ({ id: t.id, title: t.title, video: t.items.find((i) => i.kind === 'video') || null, note: t.items.find((i) => i.kind === 'note') || null })),
  }));
  const byId = new Map();
  state.forEach((u) => u.topics.forEach((t) => byId.set(t.id, { u, t })));
  const touched = [];
  const out = [];

  for (const [n, r] of rawRows.entries()) {
    const line = n + 2; // the row number the faculty sees in their sheet (row 1 is the header)
    const row = { action: key(r.action) || 'add', id: norm(r.id), unit: norm(r.unit), topic: norm(r.topic), video: norm(r.video), duration: norm(r.duration), notes: norm(r.notes) };
    if (!row.unit && !row.topic && !row.video && !row.notes && !row.id && !norm(r.action)) continue; // blank line
    const res = { line, action: row.action, unit: row.unit, topic: row.topic, status: 'error', message: '' };
    out.push(res);
    const fail = (m) => { res.status = 'error'; res.message = m; };
    try {
      if (!ACTIONS.includes(row.action)) { fail('Action must be add, update or replace'); continue; }
      let found = null;
      if (row.id) {
        found = byId.get(row.id);
        if (!found) { fail('ID does not belong to this course'); continue; }
        if (row.unit && key(row.unit) !== key(found.u.title)) { fail("Unit differs from the topic's unit (moving a topic between units is done in the Studio)"); continue; }
        res.unit = found.u.title; row.unit = found.u.title;
        if (!row.topic) row.topic = found.t.title;
        res.topic = row.topic;
      }
      if (row.unit.length < 2 || row.unit.length > 200) { fail('Unit must be 2-200 characters'); continue; }
      if (row.topic.length < 2 || row.topic.length > 200) { fail('Topic must be 2-200 characters'); continue; }
      let unit = found ? found.u : state.find((u) => key(u.title) === key(row.unit));
      let topic = found ? found.t : unit && unit.topics.find((t) => key(t.title) === key(row.topic));
      if (row.notes.length > 20000) { fail('Notes are longer than 20000 characters'); continue; }
      const dur = seconds(row.duration);
      if (Number.isNaN(dur)) { fail('Duration must be seconds, mm:ss or h:mm:ss'); continue; }
      const keepsVideo = row.action === 'update' && topic && topic.video; // an update may change only the duration of the video that is there
      if (row.video && dur === null && !keepsVideo) { fail('A video needs its duration'); continue; }
      let video = null;
      if (row.video) {
        try { video = await cleanItem(user, { title: row.topic, src: row.video, duration: dur !== null ? dur : topic.video.duration }, 'video'); } catch (e) { fail(e.message); continue; }
      } else if (dur !== null && !keepsVideo) { fail('A duration needs a video link'); continue; }

      // ---- decide
      if (row.action === 'add') {
        if (topic) { res.status = 'skip'; res.message = 'Already exists (use update or replace to change it)'; continue; }
        if (!video && !row.notes) { fail('Give the new topic a video or notes'); continue; }
        res.status = 'create'; res.message = unit ? 'New topic' : 'New unit and topic';
      } else if (row.action === 'update') {
        if (!topic) { fail('Nothing to update: this topic does not exist'); continue; }
        const changes = !!row.video || dur !== null || !!row.notes || row.topic !== topic.title;
        if (!changes) { res.status = 'skip'; res.message = 'Nothing to change (blank cells keep what is there)'; continue; }
        res.status = 'update'; res.message = 'Blank cells keep the current value';
      } else { // replace
        if (!video) { fail('Replace needs a video link and duration'); continue; }
        res.status = topic ? 'update' : 'create'; res.message = topic ? 'Overwritten; blank notes remove the notes' : 'New topic';
      }

      if (!apply) {
        // keep the working copy in step so later rows of the same file see this one
        if (!unit) { unit = { id: null, title: row.unit, topics: [] }; state.push(unit); }
        if (!topic) unit.topics.push({ id: null, title: row.topic, video: video ? { id: null } : null, note: row.notes ? { id: null } : null });
        continue;
      }

      // ---- apply
      if (!unit) { unit = { id: await Author.addUnit(courseId, row.unit), title: row.unit, topics: [] }; state.push(unit); }
      if (!topic) {
        const id = rid('t');
        await Author.addTopic({ id: unit.id, courseId }, id, row.topic);
        topic = { id, title: row.topic, video: null, note: null }; unit.topics.push(topic); byId.set(id, { u: unit, t: topic });
      } else if (row.topic !== topic.title) { await Author.renameTopic(topic.id, row.topic); topic.title = row.topic; }
      touched.push(topic.id);
      if (video) {
        if (topic.video && topic.video.id) {
          const v = topic.video;
          await Author.updateItem(v.id, { title: v.title, src: video.src, duration: video.duration, pages: v.pages ?? null, body: v.body ?? null, testId: null });
          Object.assign(v, { src: video.src, duration: video.duration }); touched.push(v.id);
          await require('./progressService').releaseReached(user.tenantId, { id: v.id, topicId: topic.id, courseId }, video.duration);
        } else {
          const id = rid('i');
          await Author.addItem({ id: topic.id, courseId }, id, { kind: 'video', title: row.topic, src: video.src, duration: video.duration, pages: null, body: null, testId: null });
          topic.video = { id, title: row.topic, src: video.src, duration: video.duration }; touched.push(id);
        }
      } else if (dur !== null && topic.video && topic.video.id) { // update: only the duration of the video that is there
        const v = topic.video;
        await cleanItem(user, { title: v.title, src: v.src, duration: dur }, 'video');
        await Author.updateItem(v.id, { title: v.title, src: v.src, duration: dur, pages: v.pages ?? null, body: v.body ?? null, testId: null });
        v.duration = dur; touched.push(v.id);
        await require('./progressService').releaseReached(user.tenantId, { id: v.id, topicId: topic.id, courseId }, dur);
      }
      if (row.notes) {
        if (topic.note && topic.note.id) {
          const x = topic.note;
          await Author.updateItem(x.id, { title: x.title, src: null, duration: null, pages: null, body: row.notes, testId: null }); x.body = row.notes; touched.push(x.id);
        } else {
          const id = rid('i');
          await Author.addItem({ id: topic.id, courseId }, id, { kind: 'note', title: 'Notes', src: null, duration: null, pages: null, body: row.notes, testId: null });
          topic.note = { id, title: 'Notes', body: row.notes }; touched.push(id);
        }
      } else if (row.action === 'replace' && topic.note && topic.note.id) {
        const x = topic.note;
        await Author.deleteItem({ id: x.id, topicId: topic.id }); touched.push(x.id); topic.note = null;
      }
    } catch (e) { fail(e.message || 'Could not apply this row'); }
  }

  if (apply) await cache.del(`catalog:${courseId}`, ...touched.map((i) => `item:${i}`));
  const summary = { create: 0, update: 0, skip: 0, error: 0 };
  out.forEach((r) => { summary[r.status]++; });
  return { applied: !!apply, summary, rows: out };
}

module.exports = { run, seconds };
