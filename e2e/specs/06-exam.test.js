// The student opens the live quiz from the course, passes the proctoring gate (fake camera), answers all questions and submits.
// Questions and options are shuffled per student, so each answer is chosen by its text, not its position.
const test = require('node:test');
const assert = require('node:assert/strict');
const { WEB } = require('../lib/env');
const { newPage, signIn, go, launch, NEW_PW } = require('../lib/ui');
const state = require('../lib/state');

const ANSWERS = { 'Which structure is LIFO?': 'Stack', 'Which sort is O(n log n) on average?': 'Merge', 'What does SQL SELECT do?': 'Reads rows' };
let browser, stu;
test.before(async () => {
  browser = await launch();
  stu = await newPage(browser, { width: 1280, height: 900 }, { permissions: ['camera'] });
  await signIn(stu, state.read().people.student1.regId, [NEW_PW]);
});
test.after(async () => { await browser.close(); });

test('the quiz opens from the topic and the exam waits for the code-of-conduct tick', async () => {
  const { studentCourseUrl } = state.read();
  await go(stu, studentCourseUrl);
  await stu.locator('.topic-head').first().click();
  await stu.locator('.item-head', { hasText: state.read().quizTitle }).first().click();
  await stu.getByRole('button', { name: /start quiz/i }).click();
  await stu.waitForURL(/\/exam\//);
  const begin = stu.locator('#begin');
  assert.equal(await begin.isDisabled(), true, 'cannot begin before agreeing');
  await stu.locator('#agree').check();
  assert.equal(await begin.isDisabled(), false);
  await begin.click();
  await stu.locator('#qcard').waitFor();
});

test('all three questions are answered by text and the exam is submitted for full marks', async () => {
  for (let n = 0; n < 3; n++) {
    const q = (await stu.locator('.q-text').innerText()).trim();
    const answer = ANSWERS[q];
    assert.ok(answer, `unexpected question: ${q}`);
    await stu.locator('.opt', { hasText: answer }).first().click();
    await stu.locator('#next').click();
    await stu.waitForTimeout(300);
  }
  await stu.locator('#submit').click();
  const dlg = stu.getByRole('dialog');
  if (await dlg.count()) await dlg.getByRole('button', { name: /submit/i }).last().click();
  await stu.locator('h1.display small').waitFor({ timeout: 10000 });
  assert.match(await stu.locator('h1.display').innerText(), /3\s*\/\s*3/);
  assert.match(await stu.locator('body').innerText(), /submitted by you/i);
});

test('the result is kept: reopening the quiz shows the score, not a new attempt', async () => {
  await go(stu, state.read().studentCourseUrl);
  await stu.locator('.topic-head').first().click();
  await stu.locator('.item-head', { hasText: state.read().quizTitle }).first().click();
  await stu.getByRole('button', { name: /see my result/i }).waitFor();
  assert.deepEqual((stu.errors || []).filter((e) => !/net::|ERR_/.test(e)), []);
});
