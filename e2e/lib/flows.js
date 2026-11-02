// Reusable UI flows (everything goes through the screens a person would use).
const { go } = require('./ui');

const select = (page, label) => page.locator('label', { hasText: label }).locator('select').first();

// Admin or HOD: Users & Roles -> Add user. Returns the temporary password shown in the dialog.
async function createUser(page, { regId, name, roles = ['student'], dept = 'CSE', year, email, phone }) {
  await go(page, '/users');
  await page.getByRole('button', { name: /add user/i }).click();
  const form = page.locator('form', { hasText: 'Add a user' });
  await form.getByLabel('ID / Roll number').fill(regId);
  await form.getByLabel('Full name').fill(name);
  if (email) await form.getByLabel('Email').fill(email);
  if (phone) await form.getByLabel('Phone').fill(phone);
  const all = ['management', 'principal', 'hod', 'faculty', 'student', 'admin'];
  for (const r of all) {
    const box = form.locator('.rolepick label', { hasText: new RegExp(`^\s*${r === 'hod' ? 'Head of Department|HOD' : r}`, 'i') }).locator('input');
    if (await box.count() === 0) continue;
    const want = roles.includes(r); if ((await box.isChecked()) !== want && await box.isEnabled()) await box.setChecked(want);
  }
  const code = async (sel) => sel.selectOption({ label: new RegExp(`^${dept} —`) }).catch(async () => sel.selectOption({ index: 1 }));
  if (roles.includes('student')) { await form.locator('label', { hasText: 'Department' }).locator('select').first().selectOption({ label: await optionLabel(form, dept) }); if (year) await form.locator('label', { hasText: 'Year of study' }).locator('select').selectOption(String(year)); }
  else await form.locator('label', { hasText: 'Department' }).locator('select').first().selectOption({ label: await optionLabel(form, dept) });
  await form.getByRole('button', { name: /create user/i }).click();
  const dlg = page.getByRole('dialog');
  await dlg.waitFor({ timeout: 8000 });
  const pw = (await dlg.locator('.mono').first().innerText()).trim();
  await dlg.getByRole('button').last().click();
  return pw;
}
async function optionLabel(form, code) {
  const opts = await form.locator('label', { hasText: 'Department' }).locator('select').first().locator('option').allInnerTexts();
  const hit = opts.find((o) => o.startsWith(`${code} —`) || o.startsWith(`${code} -`)); if (!hit) throw new Error(`no department ${code} in ${opts}`); return hit;
}

// choose the option of a <select> whose text contains `sub`
const pick = async (sel, sub) => { const t = await sel.locator('option', { hasText: sub }).first().innerText(); await sel.selectOption({ label: t }); return t; };

module.exports = { select, createUser, pick };
