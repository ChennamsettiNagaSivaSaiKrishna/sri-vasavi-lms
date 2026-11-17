// The typed words may appear anywhere, in any order and case: "116" finds sai116, ok116ok and 116lkg.
import test from 'node:test';
import assert from 'node:assert/strict';
import { matches } from '../src/utils/search.js';

test('search matches the typed words anywhere in any detail', () => {
  const people = [['sai116', 'Ravi Kumar'], ['ok116ok', 'Anu'], ['116lkg', 'Sita'], ['x999', 'Mohan 116 Rao'], ['y222', 'Nobody']];
  assert.deepEqual(people.filter((p) => matches('116', ...p)).map((p) => p[0]), ['sai116', 'ok116ok', '116lkg', 'x999']);
  assert.ok(matches('', 'anything'), 'nothing typed shows everyone');
  assert.ok(matches('  ', 'anything'));
  assert.ok(matches('SAI cse', 'SAI116', 'Ravi', ['CSE', 'IT']), 'every word, any order, any case, across fields and lists');
  assert.ok(!matches('sai ece', 'SAI116', 'Ravi', ['CSE', 'IT']), 'every word must be found');
  assert.ok(matches('year 3', 'a', 'year 3'));
  assert.ok(matches('x', null, undefined, 'x'), 'missing fields are skipped');
});
