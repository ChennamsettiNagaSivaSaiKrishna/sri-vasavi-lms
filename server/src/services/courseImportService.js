// Bulk course outline: one row = one topic of a unit, with an optional video and optional text notes.
// Columns: Action (add | update | replace, default add), ID (topic id, from the exported file), Unit, Topic, Video URL, Duration, Notes.
// The same walk produces the preview (apply = false) and does the work (apply = true), so the preview can never promise what the upload will not do.
// Nothing here deletes a topic, a unit or a student's progress: topics and their items are changed in place, so progress stays.
//
// Layout mode (the editor's "Edit order & units"): `layout = { units: [{ id, title }] }` says which units the course has, in which order, with which names
// (id = null for a new unit), and the ROWS, in order, say which topics each unit holds. Existing topics are matched by ID, so a topic can be renamed,
// moved to another unit and put in a new position; its items and every student's progress stay attached to it. A layout must list EVERY unit and EVERY topic
// of the course (nothing is dropped by leaving it out), and it is all or nothing: if any row has a problem nothing is changed.
const crypto = require('crypto');
const db = require('../config/db');
const Author = require('../models/Author');
const cache = require('../config/cache');
const { ownCourse, cleanItem } = require('./authorService');
const { bad } = require('../utils/errors');

const MAX_ROWS = 500;
const MAX_LAYOUT_ROWS = 1500;
const TEMP = 30000; // positions are unique per unit / course, so a reorder first parks everything at TEMP + n, then writes the final positions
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

// The units the editor sends, checked against the course: every existing unit exactly once, new units by title, titles 2-200 characters and all different.
function checkLayoutUnits(raw, state) {
  const list = raw && raw.units;
  if (!Array.isArray(list) || !list.length) throw bad('A layout needs the list of units', 'validation');
  if (list.length > 200) throw bad('A course can have at most 200 units', 'validation');
  const seen = new Set(), titles = new Set(), out = [];
  for (const u of list) {
    const title = norm(u && u.title);
    if (title.length < 2 || title.length > 200) throw bad('Every unit name must be 2-200 characters', 'validation');
    if (titles.has(key(title))) throw bad(`Two units are called "${title}": give them different names`, 'validation');
    titles.add(key(title));
    const id = u.id === null || u.id === undefined || u.id === '' ? null : String(u.id);
    if (id !== null) {
      if (!state.some((s) => String(s.id) === id)) throw bad('A unit in the layout does not belong to this course', 'validation');
      if (seen.has(id)) throw bad('A unit is listed twice', 'validation');
      seen.add(id);
    }
    out.push({ id, title });
  }
  const missing = state.filter((s) => !seen.has(String(s.id)));
  if (missing.length) throw bad(`A layout must list every unit of the course: "${missing[0].title}" is missing`, 'validation');
  return out;
}

async function run(user, courseId, rawRows, apply, layoutIn = null) {
  await ownCourse(user, courseId);
  const layout = !!layoutIn;
  if (!Array.isArray(rawRows) || !rawRows.length) throw bad('The file has no rows', 'validation');
  if (rawRows.length > (layout ? MAX_LAYOUT_ROWS : MAX_ROWS)) throw bad(`Upload at most ${layout ? MAX_LAYOUT_ROWS : MAX_ROWS} rows at a time`, 'validation');

  const { units } = await Author.structure(courseId);
  let state = units.map((u) => ({
    id: u.id, title: u.title,
    topics: u.topics.map((t) => ({ id: t.id, title: t.title, video: t.items.find((i) => i.kind === 'video') || null, note: t.items.find((i) => i.kind === 'note') || null })),
  }));
  const byId = new Map();
  state.forEach((u) => u.topics.forEach((t) => byId.set(t.id, { u, t })));

  // ---- layout set-up: units in the order and with the names the editor sent; every existing topic must be listed
  const before = { units: new Map(state.map((u, i) => [String(u.id), i])), topics: new Map() };
  state.forEach((u) => u.topics.forEach((t, i) => before.topics.set(t.id, `${u.id}:${i}`)));
  const renamed = [];
  let seq = null;
  if (layout) {
    const listed = new Set(rawRows.map((r) => norm(r.id)).filter(Boolean));
    const missing = [...byId.keys()].filter((id) => !listed.has(id));
    if (missing.length) throw bad(`A layout must list every topic of the course: ${missing.length} missing (for example "${byId.get(missing[0]).t.title}"). Open the editor again.`, 'validation');
    const lu = checkLayoutUnits(layoutIn, state);
    const old = new Map(state.map((u) => [String(u.id), u]));
    state = lu.map((l) => {
      if (l.id === null) return { id: null, title: l.title, isNew: true, topics: [] };
      const u = old.get(l.id);
      if (u.title !== l.title) renamed.push({ id: u.id, from: u.title, to: l.title });
      u.title = l.title;
      return u;
    });
    seq = [];
  } else if (rawRows.some((r) => norm(r.unitId))) throw bad('Unit ids are only used by the layout editor', 'validation');

  const touched = [];
  const out = [];
  const seenIds = new Set();

  // a new unit is created at once when this is the real run (an empty one in the layout too), so rows can point at it
  if (layout && apply) for (const u of state) if (u.id === null) u.id = await Author.addUnit(courseId, u.title);

  for (const [n, r] of rawRows.entries()) {
    const line = n + 2; // the row number the faculty sees in their sheet (row 1 is the header)
    const row = { action: key(r.action) || 'add', id: norm(r.id), unitId: norm(r.unitId), unit: norm(r.unit), topic: norm(r.topic), video: norm(r.video), duration: norm(r.duration), notes: norm(r.notes) };
    if (!row.unit && !row.topic && !row.video && !row.notes && !row.id && !row.unitId && !norm(r.action)) continue; // blank line
    const res = { line, action: row.action, unit: row.unit, topic: row.topic, status: 'error', message: '' };
    out.push(res);
    const fail = (m) => { res.status = 'error'; res.message = m; };
    try {
      if (!ACTIONS.includes(row.action)) { fail('Action must be add, update or replace'); continue; }
      let found = null;
      if (row.id) {
        found = byId.get(row.id);
        if (!found) { fail('ID does not belong to this course'); continue; }
        if (layout) {
          if (seenIds.has(row.id)) { fail('This topic is listed twice'); continue; }
          seenIds.add(row.id);
        }
      }
      let unit;
      let moved = false;
      if (layout) {
        // the unit is named by its id (an existing unit, even renamed) or by its title (any unit of the layout, including a new one)
        unit = row.unitId ? state.find((u) => u.id !== null && String(u.id) === row.unitId) : state.find((u) => key(u.title) === key(row.unit));
        if (!unit) { fail(row.unitId ? 'Unit does not belong to this course' : 'Unit is not part of the layout'); continue; }
        row.unit = unit.title; res.unit = unit.title;
        if (found) {
          if (!row.topic) row.topic = found.t.title;
          res.topic = row.topic;
          if (found.u !== unit) { // the working copy follows the move, so later rows see this topic in its new unit
            found.u.topics.splice(found.u.topics.indexOf(found.t), 1); unit.topics.push(found.t); found.u = unit; moved = true;
          }
        }
      } else {
        if (found) {
          if (row.unit && key(row.unit) !== key(found.u.title)) { fail("Unit differs from the topic's unit (moving a topic between units is done in the Studio)"); continue; }
          res.unit = found.u.title; row.unit = found.u.title;
          if (!row.topic) row.topic = found.t.title;
          res.topic = row.topic;
        }
        if (row.unit.length < 2 || row.unit.length > 200) { fail('Unit must be 2-200 characters'); continue; }
        unit = found ? found.u : state.find((u) => key(u.title) === key(row.unit));
      }
      if (row.topic.length < 2 || row.topic.length > 200) { fail('Topic must be 2-200 characters'); continue; }
      let topic = found ? found.t : unit && unit.topics.find((t) => key(t.title) === key(row.topic));
      const ent = layout ? { unit, topic: found ? found.t : null } : null; // a topic is placed by its ID; a row without one places the topic it creates
      if (ent) seq.push(ent);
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
        if (layout) res.message = unit.isNew ? 'New topic in a new unit' : 'New topic';
      } else if (row.action === 'update') {
        if (!topic) { fail('Nothing to update: this topic does not exist'); continue; }
        const changes = !!row.video || dur !== null || !!row.notes || row.topic !== topic.title || moved;
        if (!changes) { res.status = 'skip'; res.message = 'Nothing to change (blank cells keep what is there)'; continue; }
        res.status = 'update'; res.message = moved ? 'Moved to another unit' : 'Blank cells keep the current value';
      } else { // replace
        if (!video) { fail('Replace needs a video link and duration'); continue; }
        res.status = topic ? 'update' : 'create'; res.message = topic ? 'Overwritten; blank notes remove the notes' : 'New topic';
      }

      if (!apply) {
        // keep the working copy in step so later rows of the same file see this one
        if (!unit) { unit = { id: null, title: row.unit, topics: [] }; state.push(unit); }
        if (!topic) { topic = { id: null, title: row.topic, video: video ? { id: null } : null, note: row.notes ? { id: null } : null }; unit.topics.push(topic); }
        else if (row.topic !== topic.title) topic.title = row.topic;
        if (ent) { ent.topic = topic; ent.unit = unit; }
        continue;
      }

      // ---- apply
      if (!unit) { unit = { id: await Author.addUnit(courseId, row.unit), title: row.unit, topics: [] }; state.push(unit); }
      if (!topic) {
        const id = rid('t');
        await Author.addTopic({ id: unit.id, courseId }, id, row.topic);
        topic = { id, title: row.topic, video: null, note: null }; unit.topics.push(topic); byId.set(id, { u: unit, t: topic });
      } else if (row.topic !== topic.title) { await Author.renameTopic(topic.id, row.topic); topic.title = row.topic; }
      if (ent) ent.topic = topic;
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

  const summary = { create: 0, update: 0, skip: 0, error: 0 };
  out.forEach((r) => { summary[r.status]++; });
  const result = { applied: !!apply, summary, rows: out };

  if (layout) {
    // the order of units is the layout's; the order of topics in a unit is the order of the rows
    const placed = new Map(), once = new Set();
    seq.forEach((e) => {
      if (!e.topic || once.has(e.topic)) return; // a topic is placed once, where its first row put it
      once.add(e.topic);
      if (!placed.has(e.unit)) placed.set(e.unit, []);
      placed.get(e.unit).push(e.topic);
    });
    const desired = state.map((u) => ({ unit: u, topics: placed.get(u) || [] }));
    // what changed, counted against the topics and units that already existed (new ones in between do not count as moving the others)
    const oldOrder = [...before.units.keys()];
    const newOrder = state.filter((u) => !u.isNew).map((u) => String(u.id));
    const existingTopics = desired.flatMap((d) => d.topics.filter((t) => before.topics.has(t.id)).map((t, i) => ({ t, key: `${d.unit.id}:${i}` })));
    result.layout = {
      units: state.length,
      newUnits: state.filter((u) => u.isNew).length,
      renamed: renamed.length,
      unitsMoved: newOrder.filter((id, i) => oldOrder[i] !== id).length,
      topicsMoved: existingTopics.filter((x) => String(before.topics.get(x.t.id)).split(':')[0] !== x.key.split(':')[0]).length,
      topicsReordered: existingTopics.filter((x) => before.topics.get(x.t.id) !== x.key).length,
    };
    if (apply && summary.error) { // a layout is all or nothing; the dry run in front of an apply has already refused, this covers a change made in between
      result.applied = false; result.blocked = true; return result;
    }
    if (apply) {
      await db.tx(async (t) => {
        for (const [i, d] of desired.entries()) await t.query('UPDATE units SET position = ? WHERE id = ?', [TEMP + i, d.unit.id]);
        for (const [i, d] of desired.entries()) await t.query('UPDATE units SET position = ?, title = ? WHERE id = ?', [i, d.unit.title, d.unit.id]);
        const all = desired.flatMap((d) => d.topics.map((tp) => ({ id: tp.id, unitId: d.unit.id })));
        for (const [k, x] of all.entries()) await t.query('UPDATE topics SET position = ? WHERE id = ?', [TEMP + k, x.id]);
        const next = new Map();
        for (const x of all) { const p = next.get(x.unitId) || 0; next.set(x.unitId, p + 1); await t.query('UPDATE topics SET unit_id = ?, position = ? WHERE id = ?', [x.unitId, p, x.id]); }
      });
    }
  }

  if (apply) {
    const ids = layout ? [...(await Author.topicIds(courseId)), ...(await Author.itemIds(courseId))] : touched.map((i) => `${i}`);
    await cache.del(`catalog:${courseId}`, ...ids.map((i) => `item:${i}`)); // positions and units of every topic changed in a layout, so every cached item goes
  }
  return result;
}

// The layout editor: the dry run first; the real run only when the dry run found nothing wrong.
async function runLayout(user, courseId, rows, units, apply) {
  const layout = { units };
  if (!apply) return run(user, courseId, rows, false, layout);
  const dry = await run(user, courseId, rows, false, layout);
  if (dry.summary.error) return { ...dry, applied: false, blocked: true };
  return run(user, courseId, rows, true, layout);
}

module.exports = { run, runLayout, seconds };
