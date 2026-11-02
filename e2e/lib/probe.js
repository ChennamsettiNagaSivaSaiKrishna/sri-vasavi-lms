// node lib/probe.js path [roleId]  -> prints headings, buttons and inputs of a page (signed in as the admin)
const { ADMIN } = require('./env');
const { newPage, signIn, go, launch } = require('./ui');
(async () => {
  const b = await launch(); const p = await newPage(b, { width: Number(process.env.W || 1280), height: 900 });
  const who = process.env.AS || ADMIN.id; await signIn(p, who, [ADMIN.pw, require('./ui').NEW_PW]);
  for (const path of process.argv.slice(2)) { await go(p, '/' + path); await p.waitForTimeout(1000);
  const out = await p.evaluate(() => {
    const t = (e) => (e.getAttribute('aria-label') || e.innerText || e.placeholder || e.name || '').trim().replace(/\s+/g, ' ').slice(0, 50);
    const q = (s) => [...document.querySelectorAll(s)].filter((e) => e.offsetParent).map(t);
    return { url: location.pathname, h: q('h1,h2,h3').slice(0, 14), buttons: q('button, a.btn, nav a, aside a').slice(0, 70), inputs: [...document.querySelectorAll('input,textarea,select')].filter((e) => e.offsetParent).map((e) => `${e.tagName.toLowerCase()}[${e.type}] ${(e.closest('label')?.innerText || e.placeholder || e.name || '').trim().replace(/\s+/g, ' ').slice(0, 40)}`).slice(0, 40) };
  });
  console.log(JSON.stringify(out)); }
  await b.close();
})().catch((e) => { console.error(e.message); process.exit(1); });
