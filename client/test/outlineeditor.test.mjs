// The outline editor's logic: ordering, moving between units, the rules it checks before sending, and exactly what it sends.
import test from 'node:test';
import assert from 'node:assert/strict';
import * as E from '../src/utils/outlineEditor.js';

const course = () => [
  { id: 11, title: 'Unit 1', topics: [
    { id: 'ta', title: 'Alpha', items: [{ kind: 'video', src: 'https://youtu.be/dQw4w9WgXcQ', duration: 600 }, { kind: 'note', body: 'alpha notes' }] },
    { id: 'tb', title: 'Beta', items: [{ kind: 'video', src: 'https://youtu.be/dQw4w9WgXcQ', duration: 60 }] },
    { id: 'tc', title: 'Gamma', items: [{ kind: 'note', body: 'only notes' }] }] },
  { id: 12, title: 'Unit 2', topics: [{ id: 'td', title: 'Delta', items: [{ kind: 'video', src: 'https://youtu.be/dQw4w9WgXcQ', duration: 90 }] }] },
  { id: 13, title: 'Unit 3', topics: [] },
];
const names = (m) => m.units.map((u) => `${u.title}: ${u.topics.map((t) => t.title).join(',')}`);
const keyOf = (m, title) => m.units.flatMap((u) => u.topics).find((t) => t.title === title).key;
const ukey = (m, title) => m.units.find((u) => u.title === title).key;

test('seconds and clock read and write 750, 12:30 and 1:02:30 the way the server does', () => {
  assert.equal(E.seconds('750'), 750); assert.equal(E.seconds('12:30'), 750); assert.equal(E.seconds('1:02:30'), 3750); assert.equal(E.seconds(' 5 '), 5);
  assert.equal(E.seconds(''), null); assert.equal(E.seconds(null), null);
  for (const bad of ['abc', '1:2:3:4', '12:75x', '-5', '1.5', '1:']) assert.ok(Number.isNaN(E.seconds(bad)), bad);
  assert.equal(E.clock(750), '12:30'); assert.equal(E.clock(3750), '1:02:30'); assert.equal(E.clock(5), '0:05'); assert.equal(E.clock(null), '');
});

test('a model built from the course holds everything as it is; one built from file rows groups by unit in file order', () => {
  const m = E.fromCourse(course());
  assert.deepEqual(names(m), ['Unit 1: Alpha,Beta,Gamma', 'Unit 2: Delta', 'Unit 3: ']);
  const a = m.units[0].topics[0];
  assert.equal(a.existing, true); assert.equal(a.id, 'ta'); assert.equal(a.dur, '600'); assert.equal(a.notes, 'alpha notes'); assert.equal(a.video, 'https://youtu.be/dQw4w9WgXcQ');
  assert.equal(m.units[0].id, 11); assert.equal(m.mode, 'layout');
  const rows = [
    { unit: 'Unit 1', topic: 'One', video: 'https://youtu.be/dQw4w9WgXcQ', duration: '60' }, { unit: 'Unit 2', topic: 'Two', notes: 'n' },
    { unit: 'unit 1', topic: 'Three', notes: 'n' }, { unit: '', topic: 'Four', notes: 'n' },
  ];
  const u = E.fromRows(rows);
  assert.deepEqual(names(u), ['Unit 1: One,Three', 'Unit 2: Two', 'Unit: Four'], 'unit names match without regard to capitals; a blank one gets a name');
  assert.equal(u.mode, 'upload'); assert.ok(u.units.every((x) => x.id === null));
  const withPlan = E.fromRows(rows, { rows: [{ line: 2, status: 'skip', message: 'Already exists' }, { line: 3, status: 'create', message: 'New topic' }] });
  assert.equal(withPlan.units[0].topics[0].hint, 'skip');
});

test('moving: within a unit, between units, to the end, onto an empty unit; the original model is never changed', () => {
  const m = E.fromCourse(course());
  const before = JSON.stringify(m);
  const a = keyOf(m, 'Alpha'), c = keyOf(m, 'Gamma');
  assert.deepEqual(names(E.moveTopic(m, a, ukey(m, 'Unit 1'), 3)), ['Unit 1: Beta,Gamma,Alpha', 'Unit 2: Delta', 'Unit 3: '], 'to the end of its own unit');
  assert.deepEqual(names(E.moveTopic(m, c, ukey(m, 'Unit 1'), 0)), ['Unit 1: Gamma,Alpha,Beta', 'Unit 2: Delta', 'Unit 3: ']);
  assert.deepEqual(names(E.moveTopic(m, a, ukey(m, 'Unit 1'), 1)), names(m), 'to where it already is');
  assert.deepEqual(names(E.moveTopic(m, a, ukey(m, 'Unit 2'), 0)), ['Unit 1: Beta,Gamma', 'Unit 2: Alpha,Delta', 'Unit 3: ']);
  assert.deepEqual(names(E.moveTopic(m, a, ukey(m, 'Unit 2'))), ['Unit 1: Beta,Gamma', 'Unit 2: Delta,Alpha', 'Unit 3: '], 'no position means the end');
  assert.deepEqual(names(E.moveTopic(m, a, ukey(m, 'Unit 3'), 0)), ['Unit 1: Beta,Gamma', 'Unit 2: Delta', 'Unit 3: Alpha'], 'onto an empty unit');
  assert.deepEqual(names(E.moveTopic(m, 'nokey', ukey(m, 'Unit 3'), 0)), names(m), 'an unknown topic changes nothing');
  assert.deepEqual(names(E.moveTopic(m, a, 'nounit', 0)), names(m), 'an unknown unit changes nothing');
  assert.equal(JSON.stringify(m), before, 'the model that was passed in is untouched (undo depends on it)');
});

test('the arrows: one step, and across the edge of a unit', () => {
  const m = E.fromCourse(course());
  const a = keyOf(m, 'Alpha'), b = keyOf(m, 'Beta'), c = keyOf(m, 'Gamma'), d = keyOf(m, 'Delta');
  assert.deepEqual(names(E.shiftTopic(m, b, -1)), ['Unit 1: Beta,Alpha,Gamma', 'Unit 2: Delta', 'Unit 3: ']);
  assert.deepEqual(names(E.shiftTopic(m, b, 1)), ['Unit 1: Alpha,Gamma,Beta', 'Unit 2: Delta', 'Unit 3: ']);
  assert.deepEqual(names(E.shiftTopic(m, a, -1)), names(m), 'the very first topic cannot go up');
  assert.deepEqual(names(E.shiftTopic(m, d, 1)), ['Unit 1: Alpha,Beta,Gamma', 'Unit 2: ', 'Unit 3: Delta'], 'the last topic of a unit goes to the start of the next unit');
  assert.deepEqual(names(E.shiftTopic(m, c, 1)), ['Unit 1: Alpha,Beta', 'Unit 2: Gamma,Delta', 'Unit 3: '], 'down from the last topic of Unit 1 into Unit 2');
  assert.deepEqual(names(E.shiftTopic(m, d, -1)), ['Unit 1: Alpha,Beta,Gamma,Delta', 'Unit 2: ', 'Unit 3: '], 'up from the first topic of Unit 2 to the end of Unit 1');
  // walking one topic through everything and back ends where it started
  let x = m; for (let i = 0; i < 4; i++) x = E.shiftTopic(x, a, 1);
  assert.deepEqual(names(x), ['Unit 1: Beta,Gamma', 'Unit 2: Delta,Alpha', 'Unit 3: '], 'three steps down cross into Unit 2; the fourth goes below Delta');
  for (let i = 0; i < 4; i++) x = E.shiftTopic(x, a, -1);
  assert.deepEqual(names(x), names(m));
});

test('units: move, add, rename, remove only what is new', () => {
  const m = E.fromCourse(course());
  assert.deepEqual(E.shiftUnit(m, ukey(m, 'Unit 1'), 1).units.map((u) => u.title), ['Unit 2', 'Unit 1', 'Unit 3']);
  assert.deepEqual(E.shiftUnit(m, ukey(m, 'Unit 1'), -1).units.map((u) => u.title), ['Unit 1', 'Unit 2', 'Unit 3'], 'the first unit cannot go up');
  assert.deepEqual(E.shiftUnit(m, ukey(m, 'Unit 3'), 1).units.map((u) => u.title), ['Unit 1', 'Unit 2', 'Unit 3']);
  const withNew = E.addUnit(m);
  assert.equal(withNew.units.length, 4); assert.equal(withNew.units[3].id, null); assert.match(withNew.units[3].title, /^Unit 4/);
  assert.equal(E.addUnit(m, 'Revision').units[3].title, 'Revision');
  assert.equal(E.setUnitTitle(m, ukey(m, 'Unit 2'), 'Second').units[1].title, 'Second');
  assert.equal(E.setUnitTitle(m, ukey(m, 'Unit 2'), 'Second').units[1].id, 12, 'a renamed unit is still the same unit');
  assert.equal(E.canRemoveUnit(m.units[2]), false, 'a real unit cannot be deleted here, even an empty one');
  assert.equal(E.removeUnit(m, ukey(m, 'Unit 3')).units.length, 3);
  assert.equal(E.removeUnit(withNew, withNew.units[3].key).units.length, 3, 'a unit made in the editor can go');
  const filled = E.addTopic(withNew, withNew.units[3].key);
  assert.equal(E.canRemoveUnit(filled.units[3]), true, 'with only new topics in it');
  const mixed = E.moveTopic(filled, keyOf(filled, 'Alpha'), filled.units[3].key, 0);
  assert.equal(E.canRemoveUnit(mixed.units[3]), false, 'but not once a real topic is inside');
  assert.equal(E.removeUnit(mixed, mixed.units[3].key).units.length, 4);
});

test('topics: add, duplicate, edit, remove only the new ones, move many, sort', () => {
  let m = E.fromCourse(course());
  const u1 = ukey(m, 'Unit 1');
  m = E.addTopic(m, u1, 'Fresh topic');
  const fresh = keyOf(m, 'Fresh topic');
  assert.equal(E.find(m, fresh).t.existing, false); assert.equal(E.find(m, fresh).u.topics.at(-1).title, 'Fresh topic');
  m = E.setTopic(m, fresh, { title: 'Fresh 2', notes: 'hello' });
  assert.equal(E.find(m, fresh).t.title, 'Fresh 2');
  m = E.duplicateTopic(m, fresh);
  assert.deepEqual(m.units[0].topics.map((t) => t.title), ['Alpha', 'Beta', 'Gamma', 'Fresh 2', 'Fresh 2 (copy)']);
  const dup = m.units[0].topics[4];
  assert.equal(dup.id, null); assert.equal(dup.notes, 'hello'); assert.equal(dup.existing, false);
  // duplicating a real topic makes a NEW one (no id), never a second claim on the real one
  const dupReal = E.duplicateTopic(E.fromCourse(course()), 'x');
  assert.deepEqual(names(dupReal), names(E.fromCourse(course())), 'an unknown key does nothing');
  const real = E.fromCourse(course()); const copy = E.duplicateTopic(real, keyOf(real, 'Beta')).units[0].topics[2];
  assert.equal(copy.id, null); assert.equal(copy.existing, false); assert.equal(copy.orig, null);
  // removal: real topics stay
  assert.equal(E.canRemoveTopic(E.find(m, keyOf(m, 'Alpha')).t), false);
  const removed = E.removeTopics(m, [keyOf(m, 'Alpha'), fresh, dup.key]);
  assert.deepEqual(removed.units[0].topics.map((t) => t.title), ['Alpha', 'Beta', 'Gamma'], 'new ones went, the real one stayed');
  // several at once keep their on-screen order
  const moved = E.moveMany(E.fromCourse(course()), [keyOf(m, 'Gamma'), keyOf(m, 'Alpha')].map((k, i) => keyOf(E.fromCourse(course()), ['Gamma', 'Alpha'][i])), 'x');
  assert.ok(moved);
  const base = E.fromCourse(course());
  const mm = E.moveMany(base, [keyOf(base, 'Gamma'), keyOf(base, 'Alpha')], ukey(base, 'Unit 3'));
  assert.deepEqual(names(mm), ['Unit 1: Beta', 'Unit 2: Delta', 'Unit 3: Alpha,Gamma'], 'Alpha comes before Gamma as on the screen, whatever order they were ticked in');
  const sorted = E.sortTopics(E.setTopic(base, keyOf(base, 'Alpha'), { title: 'Topic 10' }), ukey(base, 'Unit 1'));
  assert.deepEqual(sorted.units[0].topics.map((t) => t.title), ['Beta', 'Gamma', 'Topic 10']);
  const nat = E.fromRows([{ unit: 'U', topic: 'Topic 10', notes: 'n' }, { unit: 'U', topic: 'Topic 9', notes: 'n' }, { unit: 'U', topic: 'Topic 2', notes: 'n' }]);
  assert.deepEqual(E.sortTopics(nat, nat.units[0].key).units[0].topics.map((t) => t.title), ['Topic 2', 'Topic 9', 'Topic 10'], 'numbers sort as numbers');
});

test('checking: the same rules the server applies', () => {
  const t = (o) => E.check({ title: 'A topic', video: '', dur: '', notes: '', existing: false, orig: null, hint: '', ...o }, 'upload');
  assert.equal(t({ notes: 'x' })[0], 'new');
  assert.match(t({ title: 'x', notes: 'x' })[1], /at least 2/); assert.match(t({ title: 'x'.repeat(201), notes: 'x' })[1], /longer than 200/);
  assert.match(t({})[1], /video or notes/);
  assert.match(t({ video: 'https://youtu.be/dQw4w9WgXcQ' })[1], /needs its duration/);
  assert.match(t({ dur: '60', notes: 'x' })[1], /needs a video link/);
  assert.match(t({ video: 'http://youtu.be/dQw4w9WgXcQ', dur: '60' })[1], /YouTube link or an https/);
  assert.match(t({ video: 'https://youtu.be/short', dur: '60' })[1], /YouTube link or an https/);
  assert.match(t({ video: 'https://evil.example.com/x', dur: '60' })[1], /YouTube link or an https/);
  assert.match(t({ video: 'https://youtu.be/dQw4w9WgXcQ', dur: 'abc' })[1], /seconds, mm:ss/);
  assert.match(t({ video: 'https://youtu.be/dQw4w9WgXcQ', dur: '4' })[1], /5 seconds to 24 hours/); assert.match(t({ video: 'https://youtu.be/dQw4w9WgXcQ', dur: '86401' })[1], /24 hours/);
  assert.equal(t({ video: 'https://youtu.be/dQw4w9WgXcQ', dur: '12:30' })[0], 'new'); assert.equal(t({ video: 'https://cdn.example.com/a.mp4', dur: '60' })[0], 'new');
  assert.match(t({ notes: 'x'.repeat(20001) })[1], /20000/);
  assert.equal(t({ notes: 'x', hint: 'skip', msg: 'Already exists' })[0], 'ok', 'a row the server will skip is not a problem');
  // an existing topic: only changes are checked, nothing can be emptied
  const m = E.fromCourse(course()), alpha = E.find(m, keyOf(m, 'Alpha')).t;
  assert.equal(E.check(alpha, 'layout')[0], 'upd');
  assert.match(E.check({ ...alpha, video: '' }, 'layout')[1], /has a video/); assert.match(E.check({ ...alpha, notes: '' }, 'layout')[1], /not emptied/);
  assert.match(E.check({ ...alpha, dur: '2' }, 'layout')[1], /5 seconds/);
  const gamma = E.find(m, keyOf(m, 'Gamma')).t;
  assert.match(E.check({ ...gamma, video: 'https://youtu.be/dQw4w9WgXcQ' }, 'layout')[1], /needs its duration/, 'adding a video to a notes-only topic needs its length');
  assert.equal(E.check({ ...gamma, video: 'https://youtu.be/dQw4w9WgXcQ', dur: '60' }, 'layout')[0], 'upd');
  // unit names
  const u = E.addUnit(E.addUnit(m, 'Same'), 'same');
  assert.equal(E.unitProblems(u).length, 1); assert.match(E.unitProblems(u)[0][1], /same name/);
  assert.equal(E.unitProblems(E.setUnitTitle(m, m.units[0].key, 'x')).length, 1);
  assert.equal(E.unitProblems(m).length, 0);
  assert.equal(E.problems(E.addTopic(m, m.units[0].key)).length, 1, 'a new empty topic is a problem until it has a video or notes');
});

test('what is sent: layout rows carry only what changed, new rows carry everything, the order is the screen order', () => {
  let m = E.fromCourse(course());
  // nothing changed: every existing topic as a bare "update" row in order, so students see no "updated" badge
  const same = E.toRows(m);
  assert.equal(same.rows.length, 4);
  assert.deepEqual(same.rows.map((r) => r.id), ['ta', 'tb', 'tc', 'td']);
  assert.ok(same.rows.every((r) => r.action === 'update' && r.video === '' && r.duration === '' && r.notes === ''), JSON.stringify(same.rows));
  assert.deepEqual(same.rows.map((r) => r.unitId), [11, 11, 11, 12]);
  assert.deepEqual(E.toLayoutUnits(m), [{ id: 11, title: 'Unit 1' }, { id: 12, title: 'Unit 2' }, { id: 13, title: 'Unit 3' }]);
  // edits
  m = E.setTopic(m, keyOf(m, 'Alpha'), { title: 'Alpha 2', dur: '700' });
  m = E.setTopic(m, keyOf(m, 'Gamma'), { video: 'https://youtu.be/dQw4w9WgXcQ', dur: '30' });
  m = E.setTopic(m, keyOf(m, 'Beta'), { notes: 'now with notes' });
  m = E.addTopic(m, ukey(m, 'Unit 3'), 'Brand new'); m = E.setTopic(m, keyOf(m, 'Brand new'), { video: 'https://youtu.be/dQw4w9WgXcQ', dur: '1:00', notes: 'n' });
  m = E.addUnit(m, 'Unit 4'); m = E.setUnitTitle(m, ukey(m, 'Unit 2'), 'Second unit');
  m = E.shiftTopic(m, keyOf(m, 'Delta'), -1);        // Delta goes to the end of Unit 1
  const { rows, refs } = E.toRows(m);
  assert.deepEqual(rows.map((r) => r.topic), ['Alpha 2', 'Beta', 'Gamma', 'Delta', 'Brand new']);
  assert.equal(refs.length, rows.length);
  const by = Object.fromEntries(rows.map((r) => [r.topic, r]));
  assert.deepEqual([by['Alpha 2'].video, by['Alpha 2'].duration, by['Alpha 2'].notes], ['', '700', ''], 'only the duration changed, so only it is sent');
  assert.deepEqual([by.Gamma.video, by.Gamma.duration, by.Gamma.notes], ['https://youtu.be/dQw4w9WgXcQ', '30', ''], 'a new video travels with its length, notes stay as they are');
  assert.deepEqual([by.Beta.video, by.Beta.duration, by.Beta.notes], ['', '', 'now with notes']);
  assert.equal(by.Delta.unitId, 11, 'Delta now belongs to Unit 1'); assert.equal(by.Delta.unit, 'Unit 1');
  assert.deepEqual([by['Brand new'].action, by['Brand new'].id, by['Brand new'].unitId, by['Brand new'].unit], ['add', '', 13, 'Unit 3']);
  assert.equal(by['Brand new'].duration, '1:00');
  assert.deepEqual(E.toLayoutUnits(m).map((u) => [u.id, u.title]), [[11, 'Unit 1'], [12, 'Second unit'], [13, 'Unit 3'], [null, 'Unit 4']]);
  // a new unit's rows point at it by name
  const m2 = E.addTopic(E.addUnit(E.fromCourse(course()), 'Revision'), E.addUnit(E.fromCourse(course()), 'Revision').units[3].key);
  assert.equal(m2.units.length, 4);
  let m3 = E.addUnit(E.fromCourse(course()), 'Revision'); m3 = E.addTopic(m3, m3.units[3].key, 'Recap'); m3 = E.setTopic(m3, keyOf(m3, 'Recap'), { notes: 'x' });
  const last = E.toRows(m3).rows.at(-1);
  assert.deepEqual([last.unit, last.unitId, last.action], ['Revision', '', 'add']);
  // upload mode keeps the file's own action and id
  const up = E.fromRows([{ action: 'update', id: 'ta', unit: 'Unit 1', topic: 'Alpha', notes: 'x' }, { unit: 'Unit 1', topic: 'New one', notes: 'y' }]);
  assert.deepEqual(E.toRows(up).rows.map((r) => [r.action, r.id, r.unit, r.topic]), [['update', 'ta', 'Unit 1', 'Alpha'], ['add', '', 'Unit 1', 'New one']]);
  assert.ok(E.toRows(up).rows.every((r) => !('unitId' in r)), 'unit ids belong to the layout editor only');
});

test('the server\'s answer is written back to the rows it was about; edits clear it; dirty and summary count what changed', () => {
  let m = E.fromRows([{ unit: 'U1', topic: 'One', notes: 'a' }, { unit: 'U1', topic: 'Two', video: 'http://bad', duration: '5' }, { unit: 'U2', topic: 'Three', notes: 'c' }]);
  const start = E.clone(m);
  const { refs } = E.toRows(m);
  m = E.applyPlan(m, refs, { rows: [{ line: 2, status: 'create', message: 'New topic' }, { line: 3, status: 'error', message: 'Enter a YouTube link or an https video file URL' }, { line: 4, status: 'skip', message: 'Already exists' }] });
  assert.equal(m.units[0].topics[1].serverErr, 'Enter a YouTube link or an https video file URL'); assert.equal(m.units[0].topics[0].serverErr, '');
  assert.equal(m.units[1].topics[0].hint, 'skip');
  m = E.setTopic(m, m.units[0].topics[1].key, { video: 'https://youtu.be/dQw4w9WgXcQ' });
  assert.equal(m.units[0].topics[1].serverErr, '', 'editing a row clears the server\'s complaint about it');
  assert.equal(E.dirty(m, start), true); assert.equal(E.dirty(start, E.clone(start)), false);
  // layout summary
  const lay = E.fromCourse(course());
  let x = E.shiftTopic(lay, keyOf(lay, 'Beta'), -1);                            // reordered: Beta and Alpha swap
  x = E.moveTopic(x, keyOf(x, 'Delta'), ukey(x, 'Unit 3'), 0);                  // moved to another unit
  x = E.setUnitTitle(x, ukey(x, 'Unit 1'), 'Unit One'); x = E.addUnit(x, 'Extra');
  x = E.setTopic(x, keyOf(x, 'Gamma'), { title: 'Gamma 2' });
  const s = E.summarize(x, lay);
  assert.deepEqual([s.moved, s.reordered, s.renamed, s.newUnits, s.changedTopics], [1, 2, 1, 1, 1]);
  assert.equal(E.summarize(lay, lay).moved + E.summarize(lay, lay).reordered, 0);
});

test('blank lines of a sheet are left out of the editor but the server\'s line numbers still match the rows that remain', () => {
  const rows = [{ unit: 'U', topic: 'First', notes: 'a' }, { unit: '', topic: '', notes: '' }, { unit: 'U', topic: 'Third', notes: 'c' }];
  const m = E.fromRows(rows, { rows: [{ line: 2, status: 'create', message: 'New topic' }, { line: 4, status: 'skip', message: 'Already exists' }] });
  assert.deepEqual(m.units[0].topics.map((t) => [t.title, t.hint]), [['First', 'create'], ['Third', 'skip']]);
  assert.equal(E.toRows(m).rows.length, 2, 'only real rows are sent back');
});
