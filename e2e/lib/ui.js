// Small helpers shared by the specs: signing in (including the forced first-password screen), toasts, and page contexts.
const { WEB, launch } = require('./env');

const NEW_PW = 'QaPass@2026';

async function newPage(browser, viewport = { width: 1280, height: 900 }, extra = {}) {
  const ctx = await browser.newContext({ viewport, reducedMotion: 'reduce', ...extra });
  const page = await ctx.newPage();
  page.setDefaultTimeout(12000);
  page.on('pageerror', (e) => { (page.errors ||= []).push(String(e)); });
  page.on('console', (m) => { if (m.type() === 'error' && !/favicon|Failed to load resource/.test(m.text())) (page.errors ||= []).push(m.text()); });
  return page;
}

// Signs in with the first password that works; if the account still has the default password it sets NEW_PW on the forced screen.
async function signIn(page, regId, passwords) {
  const list = [].concat(passwords);
  for (const pw of list) {
    await page.goto(WEB + '/login');
    await page.locator('input').first().fill(regId);
    await page.locator('input[type=password]').fill(pw);
    await page.getByRole('button', { name: /^sign in/i }).click();
    const outcome = await Promise.race([
      page.getByRole('heading', { name: /choose your own password/i }).waitFor({ timeout: 8000 }).then(() => 'force'),
      page.locator('#sidebar').waitFor({ timeout: 8000 }).then(() => 'ok'),
      page.locator('.err, [role=alert]').first().waitFor({ timeout: 8000 }).then(() => 'bad'),
    ]).catch(() => 'bad');
    if (outcome === 'force') {
      const f = page.locator('input[type=password]');
      await f.nth(0).fill(pw); await f.nth(1).fill(NEW_PW); await f.nth(2).fill(NEW_PW);
      await page.getByRole('button', { name: /save and continue/i }).click();
      await page.locator('#sidebar').waitFor({ timeout: 8000 });
      return NEW_PW;
    }
    if (outcome === 'ok') return pw;
  }
  throw new Error(`could not sign in as ${regId}`);
}

const go = async (page, path) => { await page.goto(WEB + path); await page.waitForLoadState('networkidle').catch(() => {}); };
const toast = (page, re) => page.locator('[role=status], .toast, [role=alert]').filter({ hasText: re }).first();

module.exports = { newPage, signIn, go, toast, NEW_PW, launch };
