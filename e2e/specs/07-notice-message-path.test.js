// Communication and structure: admin posts a pinned notice to a department, faculty messages one student with a PDF attached,
// faculty bundles the course into a learning path; the student sees all three.
const test = require('node:test');
const assert = require('node:assert/strict');
const { ADMIN } = require('../lib/env');
const { newPage, signIn, go, launch, NEW_PW } = require('../lib/ui');
const { PDF } = require('../lib/media');
const state = require('../lib/state');

const STAMP = String(Date.now()).slice(-6);
const NOTICE = `QA notice ${STAMP}`, SUBJ = `QA message ${STAMP}`, PATH = `QA path ${STAMP}`;
let browser;
test.before(async () => { browser = await launch(); });
test.after(async () => { await browser.close(); });

test('admin publishes a pinned notice for the CSE department', async () => {
  const admin = await newPage(browser); await signIn(admin, ADMIN.id, [ADMIN.pw, NEW_PW]);
  await go(admin, '/notices');
  await admin.getByRole('button', { name: /new notice/i }).click();
  const form = admin.locator('form', { hasText: 'Pin to the top' });
  await form.getByLabel('Title', { exact: true }).fill(NOTICE);
  await form.getByLabel('Notice', { exact: true }).fill('Mid-term revision classes start on Monday.');
  await form.locator('.rolepick label', { hasText: 'CSE' }).first().locator('input').check();
  await form.getByText('Pin to the top').click();
  await form.getByRole('button', { name: /^publish$/i }).click();
  await admin.getByRole('heading', { name: NOTICE }).waitFor();
  await admin.context().close();
});

test('faculty sends a message with a PDF to one student', async () => {
  const { people } = state.read();
  const fac = await newPage(browser); await signIn(fac, people.faculty.regId, [NEW_PW]);
  await go(fac, '/messages');
  await fac.getByRole('tab', { name: /compose|new/i }).or(fac.getByRole('button', { name: /compose|new message/i })).first().click();
  const form = fac.locator('form', { hasText: 'New message' });
  await form.getByLabel(/individual people/i).fill(people.student1.regId);
  await form.getByLabel('Subject', { exact: true }).fill(SUBJ);
  await form.getByLabel('Message', { exact: true }).fill('Please read the attached handout.');
  await form.locator('input[type=file]').setInputFiles({ name: 'handout.pdf', mimeType: 'application/pdf', buffer: PDF });
  await form.getByRole('button', { name: /^send/i }).click();
  await fac.locator('[role=status], .toast').filter({ hasText: /^Sent$/ }).first().waitFor(); // the attachment uploads after the message is created, so wait for the toast
  await fac.context().close();
});

test('faculty bundles the course into a learning path', async () => {
  const { people, subject } = state.read();
  const fac = await newPage(browser); await signIn(fac, people.faculty.regId, [NEW_PW]);
  await go(fac, '/paths');
  await fac.getByRole('button', { name: /new path/i }).click();
  const form = fac.locator('form', { hasText: 'Path title' });
  await form.getByLabel('Path title').fill(PATH);
  await form.getByLabel(/courses you can add/i).fill(subject.title.slice(0, 14));
  await form.locator('li', { hasText: subject.title }).first().locator('input[type=checkbox]').check();
  await form.getByText(/published — students can see/i).click();
  await form.getByRole('button', { name: /save|create|publish/i }).last().click();
  await fac.getByRole('heading', { name: PATH }).waitFor();
  await fac.context().close();
});

test('the student sees the notice, the message with its attachment, and the path', async () => {
  const { people } = state.read();
  const stu = await newPage(browser); await signIn(stu, people.student1.regId, [NEW_PW]);
  await go(stu, '/notices'); await stu.getByRole('heading', { name: NOTICE }).waitFor();
  await go(stu, '/messages'); await stu.getByText(SUBJ).first().waitFor();
  await stu.getByText(SUBJ).first().click();
  await stu.getByRole('dialog').getByText(/handout\.pdf/i).waitFor();
  await go(stu, '/courses'); await stu.getByRole('tab', { name: /learning paths/i }).click();
  await stu.getByRole('heading', { name: PATH }).waitFor();
  assert.deepEqual((stu.errors || []).filter((e) => !/net::|ERR_/.test(e)), []);
  await stu.context().close();
});
