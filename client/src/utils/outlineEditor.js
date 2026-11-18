// The logic of the course outline editor (no screen code, so it can be tested on its own).
//
// Two ways in:
//   upload  - the rows of an uploaded CSV / Excel file, grouped into units, for fixing before anything is saved.
//   layout  - the course as it is now, for changing the order of units and topics, moving topics between units, renaming and adding.
//
// The model is plain data:  { mode, units: [{ key, id, title, topics: [{ key, id, title, video, dur, notes, action, existing, orig }] }] }
//   id       the server's id for something that already exists (null for new things); key identifies it on the screen
//   existing a topic that is already in the course (it cannot be deleted from here, only changed, moved and put in order)
//   orig     what an existing topic had, so only what the faculty changed is sent (an unchanged video is never re-saved or flagged "updated" for students)
// Every function returns a NEW model; the screen keeps the earlier ones for undo.

let counter = 0;
const nextKey = (p = 'k') => `${p}${++counter}`;
const norm = (s) => String(s ?? '').trim();

export const MAX_TITLE = 200;
const YT = /^https:\/\/(www\.|m\.)?(youtube\.com\/(watch\?(.*&)?v=|embed\/|shorts\/)|youtu\.be\/)[\w-]{11}/;
const FILE = /^https:\/\/[^\s]+\.(mp4|webm|m3u8)(\?.*)?$/i;

// "750", "12:30" or "1:02:30" -> seconds; NaN when it is none of those; null when empty (the same rule as the server)
export function seconds(v) {
  const s = norm(v);
  if (!s) return null;
  if (/^\d+$/.test(s)) return Number(s);
  const m = s.match(/^(\d+):(\d{1,2})(?::(\d{1,2}))?$/);
  if (!m) return NaN;
  return m[3] !== undefined ? Number(m[1]) * 3600 + Number(m[2]) * 60 + Number(m[3]) : Number(m[1]) * 60 + Number(m[2]);
}
export function clock(sec) {
  if (sec == null || Number.isNaN(sec)) return '';
  const h = Math.floor(sec / 3600), m = Math.floor((sec % 3600) / 60), s = sec % 60;
  return `${h ? `${h}:${String(m).padStart(2, '0')}` : m}:${String(s).padStart(2, '0')}`;
}

export const clone = (m) => JSON.parse(JSON.stringify(m));
const topic = (o = {}) => ({ key: nextKey('t'), id: null, title: '', video: '', dur: '', notes: '', action: 'add', existing: false, orig: null, hint: '', ...o });
const unit = (o = {}) => ({ key: nextKey('u'), id: null, title: '', topics: [], ...o });

// ---------------------------------------------------------------- building a model
// the course as it is now (Studio's units): every topic exists, with its video and notes as they are
export function fromCourse(units) {
  return {
    mode: 'layout',
    units: units.map((u) => unit({
      id: u.id, title: u.title, origTitle: u.title,
      topics: u.topics.map((t) => {
        const v = t.items.find((i) => i.kind === 'video'), n = t.items.find((i) => i.kind === 'note');
        const orig = { title: t.title, video: v ? v.src || '' : '', dur: v ? String(v.duration ?? '') : '', notes: n ? n.body || '' : '' };
        return topic({ id: t.id, title: t.title, video: orig.video, dur: orig.dur, notes: orig.notes, action: 'update', existing: true, orig });
      }),
    })),
  };
}
// the rows of an uploaded file, in file order; units are the unit names in order of first appearance. `plan` (optional) is the server's preview of those rows
export function fromRows(rows, plan) {
  const m = { mode: 'upload', units: [] };
  const by = new Map();
  rows.forEach((r, i) => {
    if (![r.unit, r.topic, r.video, r.notes, r.id, r.action, r.duration].some((x) => norm(x))) return; // a blank line of the sheet (its line number still counts for the plan)
    const name = norm(r.unit) || 'Unit';
    const k = name.toLowerCase();
    let u = by.get(k);
    if (!u) { u = unit({ title: name }); by.set(k, u); m.units.push(u); }
    const p = plan && plan.rows && plan.rows.find((x) => x.line === i + 2);
    u.topics.push(topic({ id: norm(r.id) || null, title: norm(r.topic), video: norm(r.video), dur: norm(r.duration), notes: norm(r.notes), action: norm(r.action).toLowerCase() || 'add', hint: p ? p.status : '', msg: p ? p.message : '' }));
  });
  return m;
}

// ---------------------------------------------------------------- finding things
export function find(m, key) {
  for (const u of m.units) { const i = u.topics.findIndex((t) => t.key === key); if (i >= 0) return { u, i, t: u.topics[i] }; }
  return null;
}
const unitIndex = (m, key) => m.units.findIndex((u) => u.key === key);
export const countTopics = (m) => m.units.reduce((n, u) => n + u.topics.length, 0);

// ---------------------------------------------------------------- changes (each returns a new model)
function edit(m, fn) { const c = clone(m); fn(c); return c; }

// put a topic into a unit at a position (the unit may be another one)
export function moveTopic(m, key, toUnitKey, index) {
  return edit(m, (c) => {
    const f = find(c, key), to = c.units.find((u) => u.key === toUnitKey);
    if (!f || !to) return;
    const [t] = f.u.topics.splice(f.i, 1);
    let at = index == null ? to.topics.length : index;
    if (f.u === to && at > f.i) at--; // the topic left its old slot, so the later slots moved up by one
    to.topics.splice(Math.max(0, Math.min(at, to.topics.length)), 0, t);
    t.hint = ''; t.msg = '';
  });
}
// one step up or down; at the edge of a unit it crosses into the neighbouring unit (the end of the one above, the start of the one below)
export function shiftTopic(m, key, dir) {
  const f = find(m, key);
  if (!f) return m;
  const ui = unitIndex(m, f.u.key);
  if (dir < 0) {
    if (f.i > 0) return moveTopic(m, key, f.u.key, f.i - 1);
    return ui > 0 ? moveTopic(m, key, m.units[ui - 1].key, null) : m;
  }
  if (f.i < f.u.topics.length - 1) return moveTopic(m, key, f.u.key, f.i + 2);
  return ui < m.units.length - 1 ? moveTopic(m, key, m.units[ui + 1].key, 0) : m;
}
export function shiftUnit(m, ukey, dir) {
  const i = unitIndex(m, ukey), j = i + (dir < 0 ? -1 : 1);
  if (i < 0 || j < 0 || j >= m.units.length) return m;
  return edit(m, (c) => { [c.units[i], c.units[j]] = [c.units[j], c.units[i]]; });
}
export function addUnit(m, title) {
  return edit(m, (c) => { c.units.push(unit({ title: title || `Unit ${c.units.length + 1}: New unit` })); });
}
export function addTopic(m, ukey, title = 'New topic') {
  return edit(m, (c) => { const u = c.units.find((x) => x.key === ukey); if (u) u.topics.push(topic({ title, open: true })); });
}
export function duplicateTopic(m, key) {
  return edit(m, (c) => {
    const f = find(c, key); if (!f) return;
    f.u.topics.splice(f.i + 1, 0, topic({ title: `${f.t.title} (copy)`.slice(0, MAX_TITLE), video: f.t.video, dur: f.t.dur, notes: f.t.notes, action: 'add' }));
  });
}
export const canRemoveTopic = (t) => !t.existing; // a topic that is already in the course is deleted in the Studio, not here
export function removeTopics(m, keys) {
  const set = new Set(keys);
  return edit(m, (c) => { c.units.forEach((u) => { u.topics = u.topics.filter((t) => !(set.has(t.key) && canRemoveTopic(t))); }); });
}
// a unit can go only when nothing in it already exists in the course (an upload can drop its own units; a layout cannot delete a real one)
export const canRemoveUnit = (u) => u.id === null && u.topics.every(canRemoveTopic);
export function removeUnit(m, ukey) {
  return edit(m, (c) => { c.units = c.units.filter((u) => !(u.key === ukey && canRemoveUnit(u))); });
}
export function setUnitTitle(m, ukey, title) {
  return edit(m, (c) => { const u = c.units.find((x) => x.key === ukey); if (u) u.title = title; });
}
export function setTopic(m, key, patch) {
  return edit(m, (c) => { const f = find(c, key); if (f) { Object.assign(f.t, patch); if (!('hint' in patch)) { f.t.hint = ''; f.t.msg = ''; } f.t.serverErr = ''; } });
}
// several topics at once into one unit (end of it), in the order they are on the screen
export function moveMany(m, keys, toUnitKey) {
  const set = new Set(keys);
  const order = m.units.flatMap((u) => u.topics.filter((t) => set.has(t.key)).map((t) => t.key));
  return order.reduce((acc, k) => moveTopic(acc, k, toUnitKey, null), m);
}
export function sortTopics(m, ukey) {
  return edit(m, (c) => { const u = c.units.find((x) => x.key === ukey); if (u) u.topics.sort((a, b) => a.title.localeCompare(b.title, undefined, { numeric: true, sensitivity: 'base' })); });
}

// ---------------------------------------------------------------- checking (the same rules the server applies, so most mistakes show before sending)
// returns ['err'|'new'|'upd'|'ok', message]
export function check(t, mode) {
  const title = norm(t.title), d = seconds(t.dur), video = norm(t.video), notes = norm(t.notes);
  if (title.length < 2) return ['err', 'Give the topic a name (at least 2 characters)'];
  if (title.length > MAX_TITLE) return ['err', `The name is longer than ${MAX_TITLE} characters`];
  if (Number.isNaN(d)) return ['err', 'Duration must be seconds, mm:ss or h:mm:ss'];
  if (video && !(YT.test(video) || FILE.test(video))) return ['err', 'Enter a YouTube link or an https video file link'];
  if (d !== null && (d < 5 || d > 86400)) return ['err', 'Duration must be from 5 seconds to 24 hours'];
  if (notes.length > 20000) return ['err', 'Notes are longer than 20000 characters'];
  const hadVideo = !!(t.orig && t.orig.video);
  if (t.existing && hadVideo && !video) return ['err', 'This topic has a video: change it here, or remove it in the Studio'];
  if (t.existing && t.orig.notes && !notes) return ['err', 'The notes can be changed here, not emptied: remove them in the Studio'];
  if (video && d === null && !hadVideo) return ['err', 'A video needs its duration'];
  if (!video && d !== null && !hadVideo) return ['err', 'A duration needs a video link'];
  if (!t.existing && !video && !notes) return ['err', 'Give the new topic a video or notes'];
  if (t.existing) return ['upd', changedFields(t).length ? 'Already in the course: your changes will be saved' : 'Already in the course'];
  if (mode === 'upload' && t.hint === 'skip') return ['ok', t.msg || 'Already exists: this row will be skipped'];
  if (mode === 'upload' && t.hint === 'update') return ['upd', t.msg || 'Updates a topic that is already in the course'];
  return ['new', 'New topic'];
}
export function changedFields(t) {
  if (!t.orig) return [];
  const out = [];
  if (norm(t.title) !== norm(t.orig.title)) out.push('title');
  if (norm(t.video) !== norm(t.orig.video)) out.push('video');
  if (norm(t.dur) !== norm(t.orig.dur)) out.push('dur');
  if (norm(t.notes) !== norm(t.orig.notes)) out.push('notes');
  return out;
}
export function problems(m) {
  return m.units.flatMap((u) => u.topics.map((t) => ({ u, t, c: check(t, m.mode) }))).filter((x) => x.c[0] === 'err');
}
export function unitProblems(m) {
  const seen = new Map(), out = [];
  m.units.forEach((u) => {
    const k = norm(u.title).toLowerCase();
    if (norm(u.title).length < 2) out.push([u, 'Give the unit a name (at least 2 characters)']);
    else if (norm(u.title).length > MAX_TITLE) out.push([u, `The name is longer than ${MAX_TITLE} characters`]);
    else if (seen.has(k)) out.push([u, 'Another unit has the same name']);
    seen.set(k, true);
  });
  return out;
}

// ---------------------------------------------------------------- sending
// the rows for the server, in the order of the screen (the order of rows is the order of topics), and which topic each row came from
export function toRows(m) {
  const rows = [], refs = [];
  m.units.forEach((u) => u.topics.forEach((t) => {
    if (m.mode === 'layout' && t.existing) {
      const ch = changedFields(t);
      rows.push({ action: 'update', id: t.id, unitId: u.id ?? '', unit: u.title, topic: norm(t.title), video: ch.includes('video') ? norm(t.video) : '', duration: ch.includes('dur') || ch.includes('video') ? norm(t.dur) : '', notes: ch.includes('notes') ? norm(t.notes) : '' });
    } else if (m.mode === 'layout') {
      rows.push({ action: 'add', id: '', unitId: u.id ?? '', unit: u.title, topic: norm(t.title), video: norm(t.video), duration: norm(t.dur), notes: norm(t.notes) });
    } else {
      rows.push({ action: t.action || 'add', id: t.id || '', unit: norm(u.title), topic: norm(t.title), video: norm(t.video), duration: norm(t.dur), notes: norm(t.notes) });
    }
    refs.push(t.key);
  }));
  return { rows, refs };
}
export const toLayoutUnits = (m) => m.units.map((u) => ({ id: u.id ?? null, title: norm(u.title) }));

// has anything changed against the starting point (to warn before throwing edits away)
export const dirty = (m, start) => JSON.stringify(strip(m)) !== JSON.stringify(strip(start));
const strip = (m) => m.units.map((u) => [u.id, u.title, u.topics.map((t) => [t.id, t.title, t.video, t.dur, t.notes])]);

// a short account of what the editor holds / has changed, for the footer
export function summarize(m, start) {
  const topics = countTopics(m);
  const bad = problems(m).length + unitProblems(m).length;
  const all = m.units.flatMap((u) => u.topics);
  const out = { units: m.units.length, topics, newTopics: all.filter((t) => !t.existing && !['skip'].includes(t.hint)).length, problems: bad };
  if (m.mode === 'layout' && start) {
    const was = new Map(); start.units.forEach((u) => u.topics.forEach((t, i) => was.set(t.id, `${u.id}:${i}`)));
    out.moved = 0; out.reordered = 0;
    m.units.forEach((u) => u.topics.filter((t) => t.existing).forEach((t, i) => {
      const w = String(was.get(t.id) || ':').split(':');
      if (w[0] !== String(u.id)) out.moved++; else if (Number(w[1]) !== i) out.reordered++;
    }));
    out.renamed = m.units.filter((u) => u.id !== null && u.origTitle !== undefined && norm(u.title) !== norm(u.origTitle)).length;
    out.newUnits = m.units.filter((u) => u.id === null).length;
    out.changedTopics = all.filter((t) => t.existing && changedFields(t).length).length;
  }
  return out;
}
// the server's answer (rows by line number) written back onto the topics: its verdict and message show next to each topic
export function applyPlan(m, refs, plan) {
  const by = new Map((plan.rows || []).map((r) => [r.line, r]));
  return edit(m, (c) => {
    const keyAt = new Map(refs.map((k, i) => [k, i + 2]));
    c.units.forEach((u) => u.topics.forEach((t) => {
      const r = by.get(keyAt.get(t.key));
      t.serverErr = r && r.status === 'error' ? r.message : '';
      if (r && c.mode === 'upload' && r.status !== 'error') { t.hint = r.status; t.msg = r.message; }
    }));
  });
}
