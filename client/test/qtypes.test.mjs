import test from 'node:test';
import assert from 'node:assert/strict';
import { templateFor, readQuestionRows } from '../src/utils/qtypes.js';

test('template: one type has no Type column and only its own columns; several types get a Type column and a row each', () => {
  assert.deepEqual(templateFor(['mcq']).columns, ['Question', 'Option A', 'Option B', 'Option C', 'Option D', 'Answer (A-D)', 'Explanation (optional)']);
  assert.deepEqual(templateFor(['tf']).columns, ['Question', 'Answer (True / False)', 'Explanation (optional)']);
  assert.deepEqual(templateFor(['typed']).columns, ['Question', 'Accepted answers (separate with |)', 'Explanation (optional)']);
  const two = templateFor(['typed', 'mcq']);
  assert.deepEqual(two.columns, ['Type', 'Question', 'Option A', 'Option B', 'Option C', 'Option D', 'Answer', 'Explanation (optional)']);
  assert.deepEqual(two.rows.map((r) => r[0]), ['Multiple choice', 'Typed answer']);
  assert.deepEqual(templateFor(['tf', 'typed']).columns, ['Type', 'Question', 'Answer', 'Explanation (optional)']);
});

test('reading a file: every template reads back as the questions it shows', () => {
  for (const types of [['mcq'], ['tf'], ['typed'], ['mcq', 'tf'], ['mcq', 'typed'], ['tf', 'typed'], ['mcq', 'tf', 'typed']]) {
    const t = templateFor(types);
    const { questions, skipped } = readQuestionRows([t.columns, ...t.rows], types);
    assert.equal(skipped.length, 0, JSON.stringify({ types, skipped }));
    assert.equal(questions.length, t.rows.length);
    assert.ok(questions.every((q) => types.includes(q.kind)));
  }
});

test('reading a file: answers, old files, and rows that are skipped with the reason', () => {
  const head = ['Type', 'Question', 'Option A', 'Option B', 'Option C', 'Option D', 'Answer', 'Explanation'];
  const { questions, skipped } = readQuestionRows([head,
    ['Multiple choice', 'LIFO?', 'Queue', '', 'Stack', '', 'C', ''],
    ['True / False', 'FIFO queue?', '', '', '', '', 'false', 'why'],
    ['typed', 'Binary search?', '', '', '', '', ' O(log n) | log n |log n ', ''],
    ['True / False', 'Bad answer', '', '', '', '', 'maybe', ''],
    ['Essay', 'Write one', '', '', '', '', '', ''],
    [],
  ], ['mcq', 'tf', 'typed']);
  assert.deepEqual(questions[0], { kind: 'mcq', q: 'LIFO?', options: ['Queue', 'Stack'], answer: 1, explanation: '' });
  assert.deepEqual(questions[1], { kind: 'tf', q: 'FIFO queue?', options: ['True', 'False'], answer: 1, explanation: 'why' });
  assert.deepEqual(questions[2].accepted, ['O(log n)', 'log n']);
  assert.deepEqual(skipped.map((x) => x.row), [5, 6]);
  // a type not chosen for this quiz
  assert.match(readQuestionRows([head, ['True / False', 'x?', '', '', '', '', 'True', '']], ['mcq']).skipped[0].reason, /not chosen/);
  // an old file without a Type column is multiple choice
  const old = readQuestionRows([['Question', 'Option A', 'Option B', 'Option C', 'Option D', 'Answer', 'Explanation (optional)'], ['Q?', 'a', 'b', '', '', 'B', '']], ['mcq', 'typed']);
  assert.equal(old.questions[0].kind, 'mcq');
  assert.equal(old.questions[0].answer, 1);
});

test('results and the student report with True / False and typed answers', async () => {
  const { resultsModel, buildStudentReport, buildResults } = await import('../src/utils/quizFiles.js');
  const questions = [
    { n: 1, kind: 'tf', q: 'A queue is FIFO.', options: ['True', 'False'], key: 0, accepted: [], explanation: '', correctPercent: 50 },
    { n: 2, kind: 'typed', q: 'Binary search time?', options: [], key: null, accepted: ['O(log n)', 'log n'], explanation: 'Halves each step', correctPercent: 50 },
  ];
  const rows = [
    { roll: 'R1', name: 'Asha', status: 'submitted', answers: [0, 'o(LOG N)'], right: [true, true], score: 2, total: 2, answered: 2, skipped: 0, seconds: 60, violations: 0, ended: 'manual' },
    { roll: 'R2', name: 'Bharat', status: 'submitted', answers: [1, 'O(n) because it scans every single item'], right: [false, false], score: 0, total: 2, answered: 2, skipped: 0, seconds: 90, violations: 0, ended: 'manual' },
  ];
  const data = { quiz: { id: 'q', title: 'Types', course: 'DSA', code: 'DS', questionCount: 2 }, questions, summary: { enrolled: 2, submitted: 2, inProgress: 0, notAttempted: 0, average: 1 }, rows };
  const m = resultsModel(data);
  const flat = JSON.stringify(m);
  assert.ok(flat.includes('"T"') && flat.includes('"F"'), 'true / false as T and F');
  assert.ok(flat.includes('o(LOG N)'), 'the typed text');
  assert.ok(flat.includes('O(n) because it s…') && !flat.includes('every single item"'), 'long text is cut short in the grid');
  await buildResults(data, 'xlsx');
  const rep = {
    quiz: { title: 'Types', course: 'DSA' }, student: { name: 'Asha', roll: 'R1' },
    summary: { score: 1, total: 2, percent: 50, startedAt: 1, submittedAt: 60001, seconds: 60, violations: 0, reason: 'manual' },
    questions: [
      { n: 1, kind: 'tf', q: 'A queue is FIFO.', options: ['True', 'False'], yourIndex: 1, correctIndex: 0, correct: false, explanation: '' },
      { n: 2, kind: 'typed', q: 'Binary search time?', options: [], typed: 'log n', accepted: ['O(log n)', 'log n'], yourIndex: null, correctIndex: null, correct: true, explanation: '' },
    ],
  };
  for (const f of ['xlsx', 'docx', 'pdf']) { const out = await buildStudentReport(rep, f); assert.ok(out.bytes.length > 500, f); }
});
