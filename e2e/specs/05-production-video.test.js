// Regression for "Video failed to load — check your connection" on the hosted app.
// Runs the BUILT app from a production-mode server (the same security headers as Render) and checks that a YouTube lesson loads
// (no CSP violation, no error chip) and that a file-link lesson still plays. Needs `npm run build` first and internet for YouTube.
const PORT = 4120 + Math.floor(Math.random() * 9);
process.env.E2E_WEB = `http://localhost:${PORT}`;

const test = require('node:test');
const assert = require('node:assert/strict');
const { spawn } = require('node:child_process');
const path = require('node:path');
const fs = require('node:fs');
const { newPage, signIn, go, launch, NEW_PW } = require('../lib/ui');
const { recordWebm, serveClip } = require('../lib/media');
const state = require('../lib/state');

const ROOT = path.join(__dirname, '..', '..');
let server, browser, stu, csp;

test.before(async (t) => {
  if (!fs.existsSync(path.join(ROOT, 'client', 'dist', 'index.html'))) return t.skip('run `npm run build` first');
  server = spawn(process.execPath, [path.join(ROOT, 'server', 'src', 'server.js')], {
    env: { ...process.env, NODE_ENV: 'production', PORT: String(PORT), JWT_SECRET: 'e2e-production-secret-not-default', CLIENT_ORIGIN: process.env.E2E_WEB, DB_NAME: process.env.E2E_DB || 'veda_qa', STORAGE_DIR: process.env.E2E_STORAGE || path.join(ROOT, '.qa_storage') }, stdio: 'ignore',
  });
  for (let i = 0; i < 160; i++) { try { if ((await fetch(`${process.env.E2E_WEB}/api/health`)).ok) break; } catch { /* starting */ } await new Promise((r) => setTimeout(r, 250)); }
  browser = await launch();
  const scratch = await newPage(browser); await scratch.goto('about:blank'); const clip = await recordWebm(scratch, 6); await scratch.context().close();
  const { people } = state.read();
  stu = await newPage(browser); await serveClip(stu.context(), clip);
  csp = []; stu.on('console', (m) => { if (/content security policy|refused to/i.test(m.text())) csp.push(m.text().slice(0, 160)); });
  await signIn(stu, people.student1.regId, [NEW_PW]);
});
test.after(async () => { await browser?.close(); server?.kill(); });

test('production page sends a CSP that allows YouTube', async (t) => {
  if (!server) return t.skip('not built');
  const r = await fetch(`${process.env.E2E_WEB}/`);
  assert.match(r.headers.get('content-security-policy'), /youtube/);
});

test('a YouTube lesson loads in the production build (no CSP violation, no error chip)', async (t) => {
  if (!server) return t.skip('not built');
  const online = await fetch('https://www.youtube.com/generate_204', { signal: AbortSignal.timeout(5000) }).then(() => true, () => false);
  if (!online) return t.skip('YouTube is not reachable from this machine');
  await go(stu, state.read().studentCourseUrl);
  await stu.locator('.topic-head').first().click();
  await stu.locator('.vp').first().waitFor();
  await stu.locator('.vp iframe').waitFor({ timeout: 20000 });
  await stu.waitForTimeout(4000);
  assert.deepEqual(csp, [], 'no Content-Security-Policy violations');
  assert.equal(await stu.locator('.vp-status .chip-red').count(), 0, `no error chip: ${await stu.locator('.vp-status').innerText()}`);
});

test('a file-link lesson plays in the production build', async (t) => {
  if (!server) return t.skip('not built');
  await go(stu, state.read().studentCourseUrl);
  await stu.locator('.topic-head').first().click();
  await stu.locator('.item-head', { hasText: 'Clip (file link)' }).click();
  await stu.waitForFunction(() => document.querySelector('.vp video')?.readyState >= 1, null, { timeout: 15000 });
  assert.equal(await stu.locator('.vp-status .chip-red').count(), 0);
});
