// Phone scroll-performance probe for the landing page (the hero is scroll-driven and was flickering on Android).
//   node audit/perf-hero.js [url] [label]       default url http://localhost:5190 (a production build: `npm run build` + `npx vite preview --port 5190`)
// Emulates a 393x851 phone at 2.75x with the CPU slowed 4x and scrolls the whole page down and back up. It reports
//   - promoted elements: everything that gets its own compositor layer (will-change, filters, blends, backdrop blur, sticky/fixed), with the graphics memory
//     those layers need (visible area in device pixels x 4 bytes). Phones evict tiles when this gets high, which shows up as blank rectangles while scrolling.
//   - frame times while scrolling: share of frames over 20 / 33 / 50 ms
// Absolute numbers depend on this machine (software rendering); compare a run before a change with a run after it.
const { launch } = require('../lib/env');

const URL = process.argv[2] || 'http://localhost:5190';
const LABEL = process.argv[3] || 'run';
const VW = 393, VH = 851, DPR = 2.75;

const probe = ([vw, vh, dpr]) => {
  const out = [];
  for (const e of document.querySelectorAll('body *')) {
    const cs = getComputedStyle(e);
    const why = [];
    if (cs.willChange !== 'auto') why.push('will-change');
    if (cs.filter !== 'none') why.push('filter');
    if (cs.backdropFilter && cs.backdropFilter !== 'none') why.push('backdrop');
    if (cs.mixBlendMode !== 'normal') why.push('blend');
    if (cs.position === 'sticky' || cs.position === 'fixed') why.push(cs.position);
    if (/matrix3d|perspective/.test(cs.transform) || cs.transformStyle === 'preserve-3d') why.push('3d');
    if (!why.length) continue;
    const r = e.getBoundingClientRect();
    const w = Math.max(0, Math.min(r.right, vw * 1.5) - Math.max(r.left, -vw * 0.5)), h = Math.max(0, Math.min(r.bottom, vh * 1.5) - Math.max(r.top, -vh * 0.5));
    if (w * h < 400) continue;
    out.push({ el: `${e.tagName.toLowerCase()}${e.className && typeof e.className === 'string' ? '.' + e.className.trim().split(/\s+/)[0] : ''}`, why: why.join('+'), mb: (w * h * dpr * dpr * 4) / 1048576 });
  }
  return out;
};

(async () => {
  const browser = await launch();
  const ctx = await browser.newContext({ viewport: { width: VW, height: VH }, deviceScaleFactor: DPR, isMobile: true, hasTouch: true });
  const page = await ctx.newPage();
  const cdp = await ctx.newCDPSession(page);
  await cdp.send('Emulation.setCPUThrottlingRate', { rate: 4 });
  await page.goto(URL, { waitUntil: 'load' });
  await page.waitForTimeout(4000);

  const memory = [];
  const sample = async (tag) => {
    await page.waitForTimeout(500);
    const items = await page.evaluate(probe, [VW, VH, DPR]);
    const total = items.reduce((a, i) => a + i.mb, 0);
    const top = items.sort((a, b) => b.mb - a.mb).slice(0, 6).map((i) => `${i.el} [${i.why}] ${Math.round(i.mb)}MB`);
    memory.push({ at: tag, promoted: items.length, totalMB: Math.round(total), top });
  };

  await page.evaluate(() => { window.__ft = []; let last = performance.now(); const loop = (t) => { window.__ft.push(t - last); last = t; requestAnimationFrame(loop); }; requestAnimationFrame(loop); });
  await sample('top of page');

  // drive the scroll from the page itself, one frame at a time at ~900 px/s (a firm flick), down the hero and beyond, then back up
  const total = await page.evaluate(() => document.documentElement.scrollHeight - innerHeight);
  const run = (to) => page.evaluate((goal) => new Promise((resolve) => {
    const target = Math.max(0, Math.min(goal, document.documentElement.scrollHeight - innerHeight)); // short pages stop at their bottom
    const speed = 900; let last = performance.now();
    const step = (t) => { const dt = (t - last) / 1000; last = t; const dir = Math.sign(target - scrollY); scrollBy(0, dir * speed * dt); if ((dir > 0 && scrollY >= target) || (dir < 0 && scrollY <= target) || dir === 0) resolve(); else requestAnimationFrame(step); };
    requestAnimationFrame(step);
  }), to);
  await page.evaluate(() => { window.__ft.length = 0; });
  await run(VH * 1.2); await sample('hero, mid walk-in');
  await run(VH * 1.8); await sample('hero, welcome card');
  await run(total * 0.45); await sample('middle of the page');
  await run(total); await sample('bottom');
  await run(0);

  const ft = (await page.evaluate(() => window.__ft)).slice(3).sort((a, b) => a - b);
  const share = (ms) => +(100 * ft.filter((d) => d > ms).length / ft.length).toFixed(1);
  const images = await page.evaluate(() => performance.getEntriesByType('resource').filter((r) => /\.(webp|png|jpg)/.test(r.name)).map((r) => `${r.name.split('/').pop()} ${Math.round((r.encodedBodySize || 0) / 1024)}KB`));
  console.log(JSON.stringify({ label: LABEL, pageHeight: total + VH, images, memory, frames: { count: ft.length, median: +ft[Math.floor(ft.length / 2)].toFixed(1), p95: +ft[Math.floor(ft.length * 0.95)].toFixed(1), max: +ft[ft.length - 1].toFixed(1), over20: share(20), over33: share(33), over50: share(50) } }, null, 1));
  await browser.close();
})().catch((e) => { console.error(e); process.exit(1); });
