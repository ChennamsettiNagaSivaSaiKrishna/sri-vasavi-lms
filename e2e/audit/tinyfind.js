process.env.E2E_WEB = process.env.E2E_WEB || 'http://localhost:5175';
const { launch, WEB } = require('../lib/env');
const T = [['hod', 'HOD001', ['/']], ['student', 'VA22CSE1047', ['/achievements', '/profile']]];
(async () => {
  const b = await launch();
  for (const [role, id, routes] of T) {
    const ctx = await b.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true, reducedMotion: 'reduce' }); const p = await ctx.newPage(); p.setDefaultNavigationTimeout(60000);
    await p.goto(WEB + '/login'); await p.locator('input').first().fill(id); await p.locator('input[type=password]').fill('veda@123'); await p.getByRole('button', { name: /^sign in/i }).click(); await p.locator('#sidebar, nav').first().waitFor().catch(() => {}); await p.waitForTimeout(800);
    for (const r of routes) {
      await p.goto(WEB + r); await p.waitForTimeout(1800);
      const out = await p.evaluate(() => [...document.querySelectorAll('body *')].filter((e) => e.offsetParent && [...e.childNodes].some((n) => n.nodeType === 3 && n.textContent.trim().length > 1) && parseFloat(getComputedStyle(e).fontSize) < 12).slice(0, 6).map((e) => `${e.tagName}.${e.className && e.className.baseVal === undefined ? e.className : ''} <- ${e.parentElement.tagName}.${e.parentElement.className} | ${getComputedStyle(e).fontSize} "${e.textContent.trim().slice(0, 25)}"`));
      console.log(role, r, JSON.stringify(out, null, 1));
    }
    await ctx.close();
  }
  await b.close();
})();
