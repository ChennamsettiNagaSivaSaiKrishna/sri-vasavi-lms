// Admin creates a subject and assigns a faculty member; the faculty member then builds the course in Course Studio:
// unit -> topic -> video (YouTube and file link), text notes, assignment, study PDF upload -> publish.
const test = require('node:test');
const assert = require('node:assert/strict');
const { ADMIN } = require('../lib/env');
const { newPage, signIn, go, launch, NEW_PW } = require('../lib/ui');
const { select } = require('../lib/flows');
const { PDF } = require('../lib/media');
const state = require('../lib/state');

const R = state.run();
const STAMP = String(Date.now()).slice(-6); // a new subject each run, so the file can be re-run without clearing the database
const SUBJECT = { title: `QA Programming ${STAMP}`, code: `QA${STAMP}` };
let browser;
test.before(async () => { browser = await launch(); });
test.after(async () => { await browser.close(); });

const save = (page) => page.locator('form.unfold', { has: page.getByRole('button', { name: 'Save' }) }).getByRole('button', { name: 'Save' }).click();

test('admin creates a subject and assigns the faculty member', async () => {
  const { people } = state.read();
  const admin = await newPage(browser); await signIn(admin, ADMIN.id, [ADMIN.pw, NEW_PW]);
  await go(admin, '/subjects');
  await admin.getByRole('button', { name: /new subject/i }).click();
  const form = admin.locator('form', { hasText: 'Subject title' });
  await form.getByLabel('Subject title').fill(SUBJECT.title);
  await form.getByLabel('Subject code').fill(SUBJECT.code);
  const cse = await select(form, 'Department').locator('option', { hasText: 'CSE' }).first().innerText();
  await select(form, 'Department').selectOption({ label: cse });
  await select(form, 'Assign faculty').selectOption({ label: `${people.faculty.name} (${people.faculty.regId})` });
  await form.getByRole('button', { name: /create subject/i }).click();
  await admin.getByText(/subject created/i).first().waitFor();
  const row = admin.locator('tr', { hasText: SUBJECT.code });
  await row.waitFor();
  assert.match(await row.innerText(), new RegExp(people.faculty.name));
  await admin.context().close();
});

test('a subject needs a title, a code and a department', async () => {
  const admin = await newPage(browser); await signIn(admin, ADMIN.id, [ADMIN.pw, NEW_PW]);
  await go(admin, '/subjects');
  await admin.getByRole('button', { name: /new subject/i }).click();
  const form = admin.locator('form', { hasText: 'Subject title' });
  await form.getByRole('button', { name: /create subject/i }).click();
  assert.ok(await form.isVisible(), 'form stays open: HTML validation blocks an empty submit');
  await admin.context().close();
});

test('faculty builds the course: unit, topic, two videos, notes, assignment, PDF; then publishes', async () => {
  const { people } = state.read();
  const fac = await newPage(browser); await signIn(fac, people.faculty.regId, [NEW_PW]);
  await go(fac, '/studio');
  await fac.getByRole('link', { name: new RegExp(SUBJECT.title) }).click();
  await fac.waitForURL(/\/studio\/.+/);
  state.write({ courseUrl: new URL(fac.url()).pathname, subject: SUBJECT });

  await fac.getByLabel('New unit title').fill('Unit 1 - Basics'); await fac.getByRole('button', { name: /add unit/i }).click();
  await fac.locator('input.mono').first().waitFor(); assert.equal(await fac.locator('input.mono').first().inputValue(), 'Unit 1 - Basics');
  await fac.getByRole('button', { name: /add topic/i }).click();
  const tform = fac.locator('form', { hasText: 'Topic title' }); await tform.getByLabel('Topic title').fill('Getting started'); await tform.getByRole('button', { name: /^add topic$/i }).click();
  await fac.locator('.topic-title-input').first().waitFor(); assert.equal(await fac.locator('.topic-title-input').first().inputValue(), 'Getting started');

  const addItem = (kind) => fac.locator('.add-bar').getByRole('button', { name: kind }).click();
  await addItem('Video');
  await fac.getByLabel('Title', { exact: true }).fill('Intro (YouTube)'); await fac.getByLabel(/YouTube link/).fill('https://www.youtube.com/watch?v=jNQXAC9IVRw'); await fac.getByLabel(/Duration/).fill('0:19');
  await save(fac); await fac.getByText('Intro (YouTube)').first().waitFor();

  await addItem('Video');
  await fac.getByLabel('Title', { exact: true }).fill('Clip (file link)'); await fac.getByLabel(/YouTube link/).fill('https://qa-media.test/clip.webm'); await fac.getByLabel(/Duration/).fill('0:06');
  await save(fac); await fac.getByText('Clip (file link)').first().waitFor();

  await addItem('Video'); // a link that is not a video is refused with a clear message
  await fac.getByLabel('Title', { exact: true }).fill('Bad link'); await fac.getByLabel(/YouTube link/).fill('https://example.com/page.html'); await fac.getByLabel(/Duration/).fill('1:00');
  await save(fac);
  await fac.getByText(/youtube link or an https video file/i).first().waitFor();
  await fac.locator('form.unfold', { hasText: 'Add video' }).getByRole('button', { name: 'Cancel' }).click();

  await addItem('Text notes'); await fac.getByLabel('Title', { exact: true }).fill('Read me'); await fac.getByLabel('Notes').fill('Variables hold values.'); await save(fac); await fac.getByText('Read me').first().waitFor();
  await addItem('Assignment'); await fac.getByLabel('Title', { exact: true }).fill('Homework 1'); await fac.getByLabel('Assignment brief').fill('Write a loop.'); await save(fac); await fac.getByText('Homework 1').first().waitFor();
  await addItem('Study PDF'); await fac.getByLabel('Title', { exact: true }).fill('Handout'); await save(fac); await fac.getByText('Handout').first().waitFor();
  await fac.locator('.item-row', { hasText: 'Handout' }).locator('input[type=file]').setInputFiles({ name: 'handout.pdf', mimeType: 'application/pdf', buffer: PDF });
  await fac.locator('.item-row', { hasText: 'Handout' }).getByText(/replace pdf/i).waitFor({ timeout: 8000 });

  await fac.getByRole('button', { name: /publish/i }).first().click();
  await fac.getByText('Published').first().waitFor();
  assert.deepEqual(fac.errors || [], []);
  await fac.context().close();
});
