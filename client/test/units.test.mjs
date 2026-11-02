// Unit tests for the pure helpers the video player and pages rely on (no browser, no server).
import test from 'node:test';
import assert from 'node:assert/strict';
import { youtubeId } from '../src/utils/youtube.js';
import { fmt, esc, parseDay } from '../src/utils/format.js';
import { YT_ERRORS, fileError } from '../src/utils/videoErrors.js';

test('youtubeId reads the id from every common link shape', () => {
  for (const u of ['https://www.youtube.com/watch?v=jNQXAC9IVRw', 'https://youtu.be/jNQXAC9IVRw', 'https://www.youtube.com/embed/jNQXAC9IVRw', 'https://www.youtube.com/shorts/jNQXAC9IVRw', 'https://www.youtube.com/watch?list=x&v=jNQXAC9IVRw']) assert.equal(youtubeId(u), 'jNQXAC9IVRw', u);
});
test('youtubeId ignores everything else', () => {
  for (const u of ['https://example.com/clip.mp4', '', null, undefined, 'https://www.youtube.com/watch?v=short']) assert.equal(youtubeId(u), null, String(u));
});
test('fmt shows m:ss and h:mm:ss', () => {
  assert.equal(fmt(0), '0:00'); assert.equal(fmt(59.9), '0:59'); assert.equal(fmt(61), '1:01'); assert.equal(fmt(3661), '1:01:01'); assert.equal(fmt(-5), '0:00'); assert.equal(fmt(undefined), '0:00');
});
test('esc neutralises markup', () => { assert.equal(esc('<img src=x onerror="a()">'), '&lt;img src=x onerror=&quot;a()&quot;&gt;'); });
test('parseDay is the local calendar day, not UTC midnight', () => { const d = parseDay('2026-03-01'); assert.deepEqual([d.getFullYear(), d.getMonth(), d.getDate()], [2026, 2, 1]); });

test('every YouTube error code a teacher can trigger has a plain explanation', () => {
  for (const c of [2, 5, 100, 101, 150, 153]) assert.ok(YT_ERRORS[c] && YT_ERRORS[c].length > 20, `code ${c}`);
});
const video = (code, hls = false) => ({ error: code ? { code } : null, canPlayType: () => (hls ? 'maybe' : '') });
test('fileError tells apart an unplayable link, a damaged file, an HLS stream and a plain network failure', () => {
  assert.match(fileError(video(4), 'https://x.test/a.mp4'), /not a playable video file/i);
  assert.match(fileError(video(3), 'https://x.test/a.mp4'), /damaged|codec/i);
  assert.match(fileError(video(4), 'https://x.test/live.m3u8'), /HLS/);
  assert.doesNotMatch(fileError(video(4, true), 'https://x.test/live.m3u8'), /HLS/, 'Safari can play HLS natively');
  assert.match(fileError(video(2), 'https://x.test/a.mp4'), /check your connection/i);
});
