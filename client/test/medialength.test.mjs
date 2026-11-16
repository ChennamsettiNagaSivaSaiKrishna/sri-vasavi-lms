import test from 'node:test';
import assert from 'node:assert/strict';
import { lengthIssue } from '../src/utils/mediaLength.js';

test('lengthIssue: a duration longer than the real video can never be reached, a shorter one lets students stop early', () => {
  assert.equal(lengthIssue(600, 220), 'long');
  assert.equal(lengthIssue(120, 220), 'short');
  assert.equal(lengthIssue(220, 220), null);
  assert.equal(lengthIssue(222, 220), null, 'a couple of seconds of rounding is fine');
  assert.equal(lengthIssue(225, 220), null);
  assert.equal(lengthIssue(240, 220), 'long');
  assert.equal(lengthIssue(100, 90), 'long');
  assert.equal(lengthIssue('x', 220), null);
  assert.equal(lengthIssue(300, null), null, 'unknown real length: no verdict');
});
