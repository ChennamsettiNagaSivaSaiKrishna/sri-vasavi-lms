// Visits every screen of every role at phone / tablet / laptop / large-monitor sizes and records layout problems + a screenshot.
//   node audit/responsive.js [roleFilter] [sizeFilter]        (needs the demo stack: API :4200, Vite :5175, database seeded with `npm run seed`)
// Output: audit/out/report.json and audit/out/<role>/<size>/<route>.jpg
process.env.E2E_WEB = process.env.E2E_WEB || 'http://localhost:5175';
const fs = require('fs');
const path = require('path');
const { launch, WEB } = require('../lib/env');

const PASSWORD = 'veda@123';
const ROLES = { student: 'VA22CSE1047', faculty: 'FAC1001', hod: 'HOD001', principal: 'PRIN001', management: 'MGT001', admin: 'ADMIN01' };
const SIZES = { 'phone-320': [320, 640], 'phone-390': [390, 844], 'tablet-768': [768, 1024], 'laptop-1440': [1440, 900], 'monitor-2560': [2560, 1440] };
const OUT = path.join(__dirname, 'out');

const probe = () => {
  const vw = window.innerWidth, vis = (e) => { const r = e.getBoundingClientRect(); const cs = getComputedStyle(e); return r.width > 0 && r.height > 0 && cs.visibility !== 'hidden' && cs.display !== 'none' && cs.opacity !== '0'; };
  const name = (e) => `${e.tagName.toLowerCase()}${e.id ? '#' + e.id : ''}${e.className && typeof e.className === 'string' ? '.' + e.className.trim().split(/\s+/).slice(0, 2).join('.') : ''}`;
  const clipped = (e) => { for (let p = e.parentElement; p; p = p.parentElement) { const o = getComputedStyle(p).overflowX; if ((o === 'auto' || o === 'scroll' || o === 'hidden' || o === 'clip') && p.scrollWidth > p.clientWidth) return true; if (p === document.body) break; } return false; };
  const all = [...document.querySelectorAll('body *')].filter(vis);
  const wide = all.filter((e) => { const r = e.getBoundingClientRect(); return (r.right > vw + 1 || r.left < -1) && !clipped(e) && !e.closest('svg') && !e.closest('.lp-back, .al-scene'); });
  const textEls = all.filter((e) => [...e.childNodes].some((n) => n.nodeType === 3 && n.textContent.trim().length > 1));
  const tiny = textEls.filter((e) => parseFloat(getComputedStyle(e).fontSize) < 12);
  const targets = all.filter((e) => e.matches('button, a[href], input:not([type=hidden]), select, textarea, [role=button], [role=tab]') && !e.closest('svg'));
  const small = targets.filter((e) => { const r = e.getBoundingClientRect(); return r.height < 40 || r.width < 40; });
  const clippedText = textEls.filter((e) => e.scrollWidth > e.clientWidth + 2 && ['hidden', 'clip'].includes(getComputedStyle(e).overflowX) && getComputedStyle(e).textOverflow !== 'ellipsis');
  const broken = [...document.images].filter((i) => i.complete && i.naturalWidth === 0 && vis(i));
  const err = document.body.innerText.match(/(something went wrong|undefined|NaN|\[object Object\]|error:)/i);
  return {
    docOverflow: document.documentElement.scrollWidth - vw,
    wide: wide.slice(0, 6).map(name), wideCount: wide.length,
    tiny: tiny.slice(0, 5).map((e) => `${name(e)} ${getComputedStyle(e).fontSize} "${e.textContent.trim().slice(0, 24)}"`), tinyCount: tiny.length,
    smallTargets: small.slice(0, 6).map((e) => `${name(e)} ${Math.round(e.getBoundingClientRect().width)}x${Math.round(e.getBoundingClientRect().height)} "${(e.getAttribute('aria-label') || e.textContent || '').trim().slice(0, 20)}"`), smallCount: small.length,
    clippedText: clippedText.slice(0, 4).map(name), brokenImages: broken.length, badText: err ? err[0] : null,
    charts: document.querySelectorAll('svg').length, height: document.documentElement.scrollHeight,
  };
};

(async () => {
  const only = process.argv[2] && process.argv[2] !== 'all' ? process.argv[2].split(',') : Object.keys(ROLES);
  const sizes = process.argv[3] ? process.argv[3].split(',') : Object.keys(SIZES);
  fs.mkdirSync(OUT, { recursive: true });
  const report = []; const browser = await launch();
  for (const role of only) for (const size of sizes) {
    const [w, h] = SIZES[size];
    const ctx = await browser.newContext({ viewport: { width: w, height: h }, reducedMotion: 'reduce', hasTouch: w < 800, isMobile: w < 500, deviceScaleFactor: 1 });
    const page = await ctx.newPage(); page.setDefaultTimeout(15000); page.setDefaultNavigationTimeout(60000);
    const errors = []; page.on('pageerror', (e) => errors.push(String(e).slice(0, 200))); page.on('console', (m) => { if (m.type() === 'error' && !/favicon/.test(m.text())) errors.push(m.text().slice(0, 200)); });
    await page.goto(`${WEB}/login`); await page.locator('input').first().fill(ROLES[role]); await page.locator('input[type=password]').fill(PASSWORD); await page.getByRole('button', { name: /^sign in/i }).click();
    await page.locator('#sidebar, .bottom-nav, nav').first().waitFor({ timeout: 15000 }).catch(() => {});
    await page.waitForTimeout(800);
    const links = await page.evaluate(() => [...new Set([...document.querySelectorAll('a[href^="/"]')].map((a) => a.getAttribute('href')).filter((h) => !h.startsWith('/login')))]);
    const routes = [...new Set(['/', ...links])].slice(0, 18);
    if (role === 'student') routes.push('/course/c2');
    for (const route of routes) {
      errors.length = 0;
      await page.goto(WEB + route, { waitUntil: 'load' }).catch(() => {}); await page.waitForTimeout(1800);
      const res = await page.evaluate(probe).catch((e) => ({ probeError: String(e) }));
      const dir = path.join(OUT, role, size); fs.mkdirSync(dir, { recursive: true });
      const file = `${route === '/' ? 'home' : route.replace(/^\//, '').replace(/[\/?=&]/g, '_')}.jpg`;
      await page.screenshot({ path: path.join(dir, file), fullPage: true, type: 'jpeg', quality: 55 }).catch(() => {});
      report.push({ role, size, route, file: `${role}/${size}/${file}`, errors: [...errors], ...res });
      process.stdout.write(`${role} ${size} ${route} ov=${res.docOverflow} wide=${res.wideCount} tiny=${res.tinyCount} small=${res.smallCount} err=${errors.length}\n`);
    }
    await ctx.close();
    fs.writeFileSync(path.join(OUT, 'report.json'), JSON.stringify(report, null, 1));
  }
  await browser.close();
})().catch((e) => { console.error(e); process.exit(1); });
