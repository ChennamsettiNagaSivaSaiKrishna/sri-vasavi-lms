// Faculty creates a proctored quiz in Quizzes & Exams (settings, questions typed in one by one, a CSV bank), makes it live,
// and attaches it to a topic of the course in Course Studio.
const test = require('node:test');
const assert = require('node:assert/strict');
const { newPage, signIn, go, launch, NEW_PW } = require('../lib/ui');
const { pick } = require('../lib/flows');
const state = require('../lib/state');

const QUESTIONS = [
  { q: 'Which structure is LIFO?', opts: ['Stack', 'Queue', 'Heap', 'Graph'], answer: 0 },
  { q: 'Which sort is O(n log n) on average?', opts: ['Bubble', 'Insertion', 'Merge', 'Selection'], answer: 2 },
  { q: 'What does SQL SELECT do?', opts: ['Deletes rows', 'Reads rows', 'Drops a table', 'Creates an index'], answer: 1 },
];
const TITLE = `QA Basics Quiz ${String(Date.now()).slice(-6)}`;
let browser, fac, card;
test.before(async () => {
  browser = await launch(); fac = await newPage(browser);
  const { people } = state.read(); await signIn(fac, people.faculty.regId, [NEW_PW]);
});
test.after(async () => { await browser.close(); });

test('faculty creates a quiz, types in three questions and sees them listed', async () => {
  const { subject } = state.read();
  await go(fac, '/quizzes');
  await fac.getByRole('button', { name: /new quiz/i }).click();
  const form = fac.locator('form', { hasText: 'Save quiz' });
  await pick(form.locator('label', { hasText: 'Course (students enrolled' }).locator('select'), subject.title);
  await form.getByLabel('Title', { exact: true }).fill(TITLE);
  await form.getByLabel(/Duration \(minutes\)/).fill('5');
  await form.getByLabel(/Submit locked for first/).fill('0');
  await form.getByRole('button', { name: /save quiz/i }).click();
  state.write({ quizTitle: TITLE });
  card = fac.locator('article', { hasText: TITLE }).first();
  await card.waitFor();
  await card.getByRole('button', { name: /manage questions/i }).click();

  for (const [n, item] of QUESTIONS.entries()) {
    const qf = fac.locator('form', { hasText: 'Add a question' });
    await qf.getByLabel('Add a question').fill(item.q);
    for (let i = 0; i < 4; i++) await qf.locator('label.field', { hasText: `Option ${'ABCD'[i]}` }).locator('input[type=text], input:not([type])').first().fill(item.opts[i]);
    await qf.locator('label.field', { hasText: `Option ${'ABCD'[item.answer]}` }).locator('input[type=radio]').check();
    await qf.getByRole('button', { name: /add question/i }).click();
    await card.locator('li', { hasText: item.q }).waitFor();
    assert.equal(await card.locator('li', { hasText: /answer [ABCD]/ }).count(), n + 1);
  }
  assert.match(await card.locator('li', { hasText: QUESTIONS[0].q }).innerText(), /answer A/);
  assert.match(await card.locator('li', { hasText: QUESTIONS[1].q }).innerText(), /answer C/);
});

test('a question with no options is refused, then the quiz goes live', async () => {
  const qf = fac.locator('form', { hasText: 'Add a question' });
  await qf.getByLabel('Add a question').fill('Incomplete question');
  await qf.getByRole('button', { name: /add question/i }).click();
  assert.equal(await card.locator('li', { hasText: 'Incomplete question' }).count(), 0, 'incomplete question was not saved');
  await card.getByRole('button', { name: /make live/i }).click();
  await card.getByRole('button', { name: /^close$/i }).waitFor();
});

test('the quiz is attached to the first topic of the course', async () => {
  const { courseUrl } = state.read();
  await go(fac, courseUrl);
  await fac.locator('.add-bar').getByRole('button', { name: 'Quiz' }).first().click();
  const f = fac.locator('form.unfold', { hasText: 'Add quiz' });
  await pick(f.locator('select'), TITLE);
  await f.getByRole('button', { name: 'Save' }).click();
  await fac.locator('.item-row', { hasText: 'Quiz' }).first().waitFor();
  assert.deepEqual(fac.errors || [], []);
});
