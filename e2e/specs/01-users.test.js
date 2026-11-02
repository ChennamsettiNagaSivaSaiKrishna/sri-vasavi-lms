// Admin creates one of every kind of account through the Users & Roles screen, then each person signs in with the shown temporary
// password, is forced to choose their own, and lands on their own dashboard.
const test = require('node:test');
const assert = require('node:assert/strict');
const { ADMIN } = require('../lib/env');
const { newPage, signIn, go, launch, NEW_PW } = require('../lib/ui');
const { createUser } = require('../lib/flows');
const state = require('../lib/state');

const R = state.run();
const PEOPLE = [
  { key: 'principal', regId: `QA-PRN-${R}`, name: 'QA Principal', roles: ['principal'], dept: 'CSE', expect: /principal/i },
  { key: 'management', regId: `QA-MGT-${R}`, name: 'QA Management', roles: ['management'], dept: 'CSE', expect: /management/i },
  { key: 'hod', regId: `QA-HOD-${R}`, name: 'QA Head CSE', roles: ['hod', 'faculty'], dept: 'CSE', expect: /head|hod/i },
  { key: 'faculty', regId: `QA-FAC-${R}`, name: 'QA Faculty One', roles: ['faculty'], dept: 'CSE', expect: /faculty/i },
  { key: 'faculty2', regId: `QA-FAD-${R}`, name: 'QA Faculty Two', roles: ['faculty'], dept: 'IT', expect: /faculty/i },
  { key: 'student1', regId: `QA-S1-${R}`, name: 'QA Student One', roles: ['student'], dept: 'CSE', year: 3, expect: /student/i },
  { key: 'student2', regId: `QA-S2-${R}`, name: 'QA Student Two', roles: ['student'], dept: 'IT', year: 2, expect: /student/i },
  { key: 'student3', regId: `QA-S3-${R}`, name: 'QA Student Three', roles: ['student'], dept: 'ECE', year: 1, expect: /student/i },
];

let browser, admin;
test.before(async () => {
  browser = await launch(); admin = await newPage(browser);
  await signIn(admin, ADMIN.id, [ADMIN.pw, NEW_PW]);
});
test.after(async () => { await browser.close(); });

test('admin creates every role from the Add user form and sees each in the directory', async () => {
  const people = {};
  for (const p of PEOPLE) {
    const pw = await createUser(admin, p);
    assert.ok(pw.length >= 8, `temporary password shown for ${p.regId}`);
    people[p.key] = { ...p, tempPw: pw };
  }
  state.write({ people });
  await go(admin, '/users');
  for (const p of PEOPLE) {
    await admin.getByLabel(/search roll number/i).fill(p.regId);
    await admin.waitForTimeout(500);
    assert.ok(await admin.locator('tr, .card, li', { hasText: p.regId }).first().isVisible(), `${p.regId} listed`);
  }
});

test('the form refuses duplicates and incomplete input', async () => {
  const first = PEOPLE[0];
  await go(admin, '/users');
  await admin.getByRole('button', { name: /add user/i }).click();
  const form = admin.locator('form', { hasText: 'Add a user' });
  assert.equal(await form.getByRole('button', { name: /create user/i }).isDisabled(), true, 'cannot save without a department');
  await form.getByLabel('ID / Roll number').fill(first.regId);
  await form.getByLabel('Full name').fill('Duplicate');
  await form.locator('.rolepick label', { hasText: /^\s*student/i }).locator('input').uncheck();
  await form.locator('.rolepick label', { hasText: /^\s*principal/i }).locator('input').check();
  await form.locator('label', { hasText: 'Department' }).locator('select').first().selectOption({ index: 1 });
  await form.getByRole('button', { name: /create user/i }).click();
  await admin.getByText(/already|exists|taken|duplicate/i).first().waitFor({ timeout: 6000 });
});

test('every new account must replace the default password, then reaches its own dashboard', async () => {
  const { people } = state.read();
  for (const p of Object.values(people)) {
    const page = await newPage(browser);
    const used = await signIn(page, p.regId, [p.tempPw]);
    assert.equal(used, NEW_PW, `${p.regId} was forced to choose a password`);
    await go(page, '/');
    await page.locator('#sidebar').waitFor();
    assert.match(await page.locator('body').innerText(), PEOPLE.find((x) => x.key === p.key).expect, `${p.regId} sees the ${p.key} role`);
    assert.deepEqual(page.errors || [], [], `no console errors for ${p.regId}`);
    await page.context().close();
  }
});

test('wrong password and deactivated users are refused', async () => {
  const { people } = state.read(); const s3 = people.student3;
  const bad = await newPage(browser);
  await bad.goto(require('../lib/env').WEB + '/login');
  await bad.locator('input').first().fill(s3.regId); await bad.locator('input[type=password]').fill('Wrong-pass-1');
  await bad.getByRole('button', { name: /^sign in/i }).click();
  await bad.locator('.err, [role=alert]').first().waitFor({ timeout: 6000 });
  await bad.context().close();

  await go(admin, '/users');
  await admin.getByLabel(/search roll number/i).fill(s3.regId); await admin.waitForTimeout(600);
  await admin.getByRole('button', { name: /deactivate/i }).first().click();
  const dlg = admin.getByRole('dialog'); if (await dlg.count()) await dlg.getByRole('button').last().click();
  await admin.waitForTimeout(800);
  const gone = await newPage(browser);
  await gone.goto(require('../lib/env').WEB + '/login');
  await gone.locator('input').first().fill(s3.regId); await gone.locator('input[type=password]').fill(NEW_PW);
  await gone.getByRole('button', { name: /^sign in/i }).click();
  await gone.locator('.err, [role=alert]').first().waitFor({ timeout: 6000 });
  await gone.context().close();
});
