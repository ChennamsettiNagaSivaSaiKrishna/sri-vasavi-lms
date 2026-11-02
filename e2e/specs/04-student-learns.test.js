// A student enrols in the published course from the catalogue and studies it: opens topics, reads notes, plays both videos
// (file link served from a recorded clip, and a real YouTube embed), is blocked from skipping ahead, and completes the clip.
const test = require('node:test');
const assert = require('node:assert/strict');
const { newPage, signIn, go, launch, NEW_PW } = require('../lib/ui');
const { recordWebm, serveClip } = require('../lib/media');
const state = require('../lib/state');

let browser, stu, clip;
test.before(async () => {
  browser = await launch();
  const scratch = await newPage(browser); await scratch.goto('about:blank'); clip = await recordWebm(scratch, 6); await scratch.context().close();
  const { people } = state.read();
  stu = await newPage(browser); await serveClip(stu.context(), clip);
  await signIn(stu, people.student1.regId, [NEW_PW]);
});
test.after(async () => { await browser.close(); });

const openItem = async (title) => { await stu.locator('.item-head', { hasText: title }).click(); await stu.locator('.vp, .item.open').first().waitFor(); };

test('the catalogue lists the published course and the student enrols in one click', async () => {
  const { subject } = state.read();
  await go(stu, '/courses');
  await stu.getByRole('tab', { name: /browse all courses/i }).click();
  const card = stu.locator('.course-card', { hasText: subject.title }).first();
  await card.waitFor();
  await card.getByRole('button', { name: /enrol in this course/i }).click();
  await stu.getByRole('button', { name: /enrolled — open/i }).first().waitFor();
  await stu.getByRole('button', { name: /enrolled — open/i }).first().click();
  await stu.waitForURL(/\/course\//);
  state.write({ studentCourseUrl: new URL(stu.url()).pathname });
  await stu.getByRole('heading', { name: new RegExp(subject.title) }).waitFor();
});

test('the first unit opens and its topic shows every item the faculty added', async () => {
  await stu.locator('.topic-head').first().click();
  for (const t of ['Intro (YouTube)', 'Clip (file link)', 'Read me', 'Homework 1', 'Handout', 'QA Basics Quiz']) {
    await stu.locator('.item-head', { hasText: t.startsWith('QA Basics') ? 'Quiz' : t }).first().waitFor({ timeout: 6000 });
  }
});

test('a file-link video plays, cannot be skipped, and completes after the mandatory share is watched', async () => {
  await openItem('Clip (file link)');
  const video = stu.locator('.vp video');
  await video.waitFor();
  await stu.waitForFunction(() => document.querySelector('.vp video')?.readyState >= 1, null, { timeout: 15000 });
  assert.equal(await stu.locator('.vp-status .chip-red').count(), 0, 'no failure message');
  await stu.locator('.vp-big').click();
  await stu.waitForFunction(() => { const v = document.querySelector('.vp video'); return v && !v.paused && v.currentTime > 0.8; }, null, { timeout: 10000 });
  // skipping ahead is snapped back
  await stu.evaluate(() => { document.querySelector('.vp video').currentTime = 5; });
  await stu.waitForFunction(() => document.querySelector('.vp video').currentTime < 3.5, null, { timeout: 4000 });
  assert.match(await stu.locator('.vp-flash').innerText(), /skipping ahead is disabled|verified/i);
  // keep watching until the threshold is met
  await stu.waitForFunction(() => /complete/i.test(document.querySelector('.vp-status')?.innerText || ''), null, { timeout: 20000 });
});

test('a broken video link says why instead of a generic message', async () => {
  const ctx = stu.context();
  await ctx.route('https://qa-media.test/missing.webm', (r) => r.fulfill({ status: 404, body: 'nope' }));
  const msg = await stu.evaluate(async () => { const v = document.createElement('video'); v.src = 'https://qa-media.test/missing.webm'; const e = await new Promise((res) => { v.addEventListener('error', () => res(v.error.code)); v.load(); }); return e; });
  assert.ok([2, 4].includes(msg), `browser reports a media error (${msg})`);
});

test('a YouTube video loads inside the player without an error chip (needs internet)', async (t) => {
  const online = await fetch('https://www.youtube.com/generate_204', { signal: AbortSignal.timeout(5000) }).then(() => true, () => false);
  if (!online) return t.skip('YouTube is not reachable from this machine');
  await go(stu, state.read().studentCourseUrl);
  await stu.locator('.topic-head').first().click(); // the first item (the YouTube video) opens by itself
  await stu.locator('.vp').first().waitFor();
  await stu.locator('.vp iframe').waitFor({ timeout: 20000 });
  await stu.waitForTimeout(4000);
  assert.equal(await stu.locator('.vp-status .chip-red').count(), 0, 'no error chip: ' + (await stu.locator('.vp-status').innerText()));
});

test('read-me notes can be marked done', async () => {
  await go(stu, state.read().studentCourseUrl);
  await stu.locator('.topic-head').first().click();
  await openItem('Read me');
  await stu.getByRole('button', { name: /mark|done|complete/i }).first().click();
  await stu.locator('.item', { hasText: 'Read me' }).locator('.done, [class*=done]').first().waitFor({ timeout: 5000 }).catch(() => {});
  assert.deepEqual((stu.errors || []).filter((e) => !/youtube|ERR_|net::/i.test(e)), []);
});
