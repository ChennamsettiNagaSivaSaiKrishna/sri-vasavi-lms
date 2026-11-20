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

test('parseDuration: a length read from a video (h:mm:ss) or typed by hand (mm:ss or seconds) becomes seconds', async () => {
  const { parseDuration, fmt } = await import('../src/utils/format.js');
  assert.equal(parseDuration('4:26:52'), 16012, 'a video of more than an hour');
  assert.equal(parseDuration('12:30'), 750);
  assert.equal(parseDuration('750'), 750);
  assert.equal(parseDuration(' 0:10 '), 10);
  assert.equal(parseDuration(fmt(16012)), 16012, 'what the form shows reads back the same');
  for (const bad of ['', 'abc', '12:3x', '1:2:3:4', null, undefined]) assert.ok(Number.isNaN(parseDuration(bad)), String(bad));
});
