// The faculty Course scholars screen: formatting, filters and sort orders.
import test from 'node:test';
import assert from 'node:assert/strict';
import { clock, hours, ago, unitLabel, FILTERS, filterBy, SORTS } from '../src/utils/scholarView.js';

const S = (o) => ({ regId: 'R1', done: 0, watched: 0, waiting: 0, last: null, days: null, quizAvg: null, ...o });

test('clock and hours', () => {
  assert.equal(clock(321), '5:21'); assert.equal(clock(59), '0:59'); assert.equal(clock(3725), '1:02:05'); assert.equal(clock(undefined), '0:00'); assert.equal(clock(-5), '0:00');
  assert.equal(hours(1800), '30 min'); assert.equal(hours(32040), '8.9 h'); assert.equal(hours(0), '0 min');
});

test('ago: never, today, yesterday, days', () => {
  const now = new Date(2026, 10, 18, 16, 0);
  assert.equal(ago(null, now), 'never');
  assert.match(ago(new Date(2026, 10, 18, 9, 5).toISOString(), now), /^today /);
  assert.equal(ago(new Date(2026, 10, 17, 23, 59).toISOString(), now), 'yesterday');   // calendar days, not 24-hour blocks
  assert.equal(ago(new Date(2026, 10, 13, 8, 0).toISOString(), now), '5 days ago');
});

test('filters: each one picks exactly the right students', () => {
  const list = [
    S({ regId: 'never' }),
    S({ regId: 'part', last: '2026-11-18T10:00:00Z', days: 0, watched: 17 }),
    S({ regId: 'noteleft', last: '2026-11-18T10:00:00Z', days: 0, watched: 33, waiting: 1 }),
    S({ regId: 'quiet', last: '2026-11-10T10:00:00Z', days: 8, watched: 10 }),
    S({ regId: 'lowquiz', last: '2026-11-18T10:00:00Z', days: 0, quizAvg: 40, done: 1 }),
    S({ regId: 'finished', last: '2026-11-18T10:00:00Z', days: 0, done: 3, quizAvg: 90, watched: 100 }),
  ];
  const ids = (k) => filterBy(k, list, 3).map((s) => s.regId);
  assert.deepEqual(ids('all').length, 6);
  assert.deepEqual(ids('never'), ['never']);
  assert.deepEqual(ids('progress'), ['part', 'noteleft', 'quiet', 'lowquiz']);   // opened something, not completed
  assert.deepEqual(ids('waiting'), ['noteleft']);
  assert.deepEqual(ids('quiet'), ['quiet']);                                     // 8 days; 'never' is not "quiet"
  assert.deepEqual(ids('lowquiz'), ['lowquiz']);
  assert.deepEqual(ids('done'), ['finished']);
  assert.deepEqual(filterBy('nonsense', list, 3).length, 6, 'an unknown key shows everyone');
  assert.deepEqual(filterBy('done', [S({ done: 0 })], 0), [], 'a course with no topics has no completed students');
  assert.equal(FILTERS.length, 7);
});

test('sorting: stable by roll number inside ties, never-opened is the longest ago', () => {
  const a = S({ regId: 'B2', watched: 50, done: 1 }), b = S({ regId: 'A10', watched: 50, done: 1 }), c = S({ regId: 'A9', watched: 10, done: 2, last: '2026-11-18T10:00:00Z' }), d = S({ regId: 'C1', watched: 90, done: 0, last: '2026-11-01T10:00:00Z' });
  const run = (k) => [a, b, c, d].sort(SORTS[k]).map((s) => s.regId);
  assert.deepEqual(run('roll'), ['A9', 'A10', 'B2', 'C1'], 'natural order: A9 before A10');
  assert.deepEqual(run('watchedLow'), ['A9', 'A10', 'B2', 'C1']);
  assert.deepEqual(run('watchedHigh'), ['C1', 'A10', 'B2', 'A9']);
  assert.deepEqual(run('lastOld'), ['A10', 'B2', 'C1', 'A9']);
  assert.deepEqual(run('topics'), ['A9', 'A10', 'B2', 'C1']);
});

test('unit label: the number is not written twice', () => {
  assert.equal(unitLabel(2, 'Unit 2: Loops'), 'Unit 2: Loops'); assert.equal(unitLabel(2, '  unit 2 - Loops'), 'unit 2 - Loops'); assert.equal(unitLabel(3, 'Loops'), 'Unit 3: Loops');
  assert.equal(unitLabel(1, 'Unity of purpose'), 'Unit 1: Unity of purpose');
});
