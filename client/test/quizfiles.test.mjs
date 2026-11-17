// The quiz report files: Excel, Word and PDF, for the faculty's results and the student's own report. Built from sample data, then read back.
import test from 'node:test';
import assert from 'node:assert/strict';
import { unzipSync, strFromU8 } from 'fflate';
import * as XLSX from 'xlsx';
import { buildResults, buildStudentReport, resultsModel } from '../src/utils/quizFiles.js';

const questions = [
  { n: 1, q: 'What does len([1, 2, 3]) return?', options: ['2', '3', '4', 'Error'], key: 1, explanation: 'len() counts the items.', correctPercent: 100 },
  { n: 2, q: 'Which keyword defines a function?', options: ['class', 'def', 'func', 'lambda'], key: 1, explanation: '', correctPercent: 50 },
  { n: 3, q: 'What is 2 ** 3 & more <tags>?', options: ['6', '8', '9', '5'], key: 1, explanation: 'Power, not product.', correctPercent: 50 },
];
const rows = [
  { roll: '22A81A0501', name: 'Asha Reddy', status: 'submitted', answers: [1, 0, 1], score: 2, total: 3, answered: 3, skipped: 0, seconds: 1100, violations: 0, ended: 'manual' },
  { roll: '22A81A0502', name: 'Bharat Kumar', status: 'submitted', answers: [1, 1, null], score: 2, total: 3, answered: 2, skipped: 1, seconds: 1800, violations: 4, ended: 'violations' },
  { roll: '22A81A0503', name: 'Charan Teja', status: 'in_progress', answers: [1, null, null], score: null, total: 3, answered: 1, skipped: 2, seconds: null, violations: 1, ended: null },
  { roll: '22A81A0504', name: 'Divya Sree', status: 'not_attempted', answers: [null, null, null], score: null, total: 3, answered: 0, skipped: 3, seconds: null, violations: 0, ended: null },
];
const results = { quiz: { id: 'q1', title: 'Python basics quiz', course: 'Python', code: 'PY101', questionCount: 3 }, questions, summary: { enrolled: 4, submitted: 2, inProgress: 1, notAttempted: 1, average: 2 }, rows };
const report = {
  quiz: { title: 'Python basics quiz', course: 'Python' }, student: { name: 'Asha Reddy', roll: '22A81A0501' },
  summary: { score: 2, total: 3, percent: 66.7, startedAt: 1760000000000, submittedAt: 1760001100000, seconds: 1100, violations: 0, reason: 'manual' },
  questions: [
    { n: 1, q: 'What does len([1, 2, 3]) return?', options: ['2', '3', '4', 'Error'], yourIndex: 1, correctIndex: 1, correct: true, explanation: 'len() counts the items.' },
    { n: 2, q: 'Which keyword defines a function?', options: ['class', 'def', 'func', 'lambda'], yourIndex: 0, correctIndex: 1, correct: false, explanation: 'def starts a function; class defines a class.' },
    { n: 3, q: 'What is 2 ** 3 & more <tags>?', options: ['6', '8', '9', '5'], yourIndex: null, correctIndex: 1, correct: false, explanation: '' },
  ],
};

// every tag opened is closed (a quick well-formedness check, no XML library needed)
const balanced = (xml) => { const st = []; for (const m of xml.matchAll(/<(\/?)([\w:]+)[^>]*?(\/?)>/g)) { if (m[0].startsWith('<?') || m[3]) continue; if (m[1]) { if (st.pop() !== m[2]) return false; } else st.push(m[2]); } return st.length === 0; };

test('faculty results model: letters per question, key row, and a row for students who did not attempt', () => {
  const m = resultsModel(results);
  assert.equal(m.head.length, 2 + 3 + 8); // + the Attempts column
  assert.deepEqual(m.keyRow.slice(2, 5).map((c) => c.t), ['B', 'B', 'B']);
  const [a, b, c, d] = m.rows;
  assert.deepEqual(a.slice(2, 5).map((x) => [x.t, x.k]), [['B', 'ok'], ['A', 'no'], ['B', 'ok']]);
  assert.deepEqual(b.slice(2, 5).map((x) => [x.t, x.k]), [['B', 'ok'], ['B', 'ok'], ['–', 'na']]);
  assert.equal(b.at(-1).t, 'Auto-submitted'); assert.equal(b.at(-1).k, 'no');
  assert.equal(c.at(-1).t, 'Not submitted');
  assert.equal(d.at(-1).t, 'Not attempted'); assert.ok(d.slice(2, 5).every((x) => x.k === 'na'));
});

test('faculty results Excel: colours, pinned key row and name columns, Summary and Questions sheets', async () => {
  const f = await buildResults(results, 'xlsx');
  assert.match(f.name, /^python-basics-quiz-results-\d{4}-\d{2}-\d{2}\.xlsx$/);
  const z = unzipSync(f.bytes);
  assert.match(strFromU8(z['xl/worksheets/sheet1.xml']), /<pane xSplit="2" ySplit="2" topLeftCell="C3" activePane="bottomRight" state="frozen"\/>/);
  const styles = strFromU8(z['xl/styles.xml']);
  assert.ok(/FFC6EFCE/.test(styles) && /FFFFC7CE/.test(styles) && /FFFFF2CC/.test(styles), 'green, red and key colours');
  for (const p of Object.keys(z).filter((k) => k.endsWith('.xml') || k.endsWith('.rels'))) assert.ok(balanced(strFromU8(z[p])), p);
  const wb = XLSX.read(f.bytes, { type: 'array' });
  assert.deepEqual(wb.SheetNames, ['Results', 'Summary', 'Questions']);
  const sh = XLSX.utils.sheet_to_json(wb.Sheets.Results, { header: 1 });
  assert.equal(sh[0][0], 'Roll no'); assert.equal(sh[1][0], 'KEY'); assert.deepEqual(sh[1].slice(2, 5), ['B', 'B', 'B']);
  assert.equal(sh[2][1], 'Asha Reddy'); assert.deepEqual(sh[2].slice(2, 5), ['B', 'A', 'B']); assert.equal(sh[2][5], '2/3');
  assert.equal(sh[5][1], 'Divya Sree'); assert.equal(sh.at(-1).at(-1), 'Not attempted');
  const q = XLSX.utils.sheet_to_json(wb.Sheets.Questions, { header: 1 });
  assert.equal(q[3][1], 'What is 2 ** 3 & more <tags>?'); assert.equal(q[1][8], 'len() counts the items.');
});

test('faculty results Word and PDF', async () => {
  const w = await buildResults(results, 'docx');
  const z = unzipSync(w.bytes); const doc = strFromU8(z['word/document.xml']);
  assert.ok(balanced(doc)); assert.match(w.name, /\.docx$/);
  assert.equal((doc.match(/<w:tblHeader\/>/g) || []).length, 2, 'the heading row and the key row repeat on every page');
  assert.ok(doc.includes('Asha Reddy') && doc.includes('Not attempted') && doc.includes('orient="landscape"'));
  const p = await buildResults(results, 'pdf');
  assert.equal(strFromU8(p.bytes.slice(0, 5)), '%PDF-'); assert.match(p.name, /\.pdf$/);
});

test('student report: Excel, Word and PDF carry the answers, the correct answers and the explanations', async () => {
  const x = await buildStudentReport(report, 'xlsx');
  const sh = XLSX.utils.sheet_to_json(XLSX.read(x.bytes, { type: 'array' }).Sheets.Report, { header: 1 });
  const header = sh.findIndex((r) => r[0] === '#');
  assert.deepEqual(sh[header + 1].slice(2, 5), ['B) 3', 'B) 3', 'Correct']);
  assert.deepEqual(sh[header + 2].slice(2, 5), ['A) class', 'B) def', 'Wrong']);
  assert.deepEqual(sh[header + 3].slice(2, 5), ['Not answered', 'B) 8', 'Not answered']);
  assert.equal(sh[header + 1][5], 'len() counts the items.', 'the explanation is there for a correct answer too');
  assert.equal(sh[header + 3][5], 'No explanation added by the faculty.');
  const w = await buildStudentReport(report, 'docx');
  const doc = strFromU8(unzipSync(w.bytes)['word/document.xml']);
  assert.ok(balanced(doc));
  for (const t of ['To revise (2)', 'Answered correctly (1)', 'len() counts the items.', 'Explanation: def starts a function; class defines a class.', 'No explanation added by the faculty.', 'Your answer: ' ]) if (t !== 'Your answer: ') assert.ok(doc.includes(t.replace(/&/g, '&amp;')), t);
  assert.ok(doc.includes('2 ** 3 &amp; more &lt;tags&gt;?'), 'text is escaped');
  const p = await buildStudentReport(report, 'pdf');
  assert.equal(strFromU8(p.bytes.slice(0, 5)), '%PDF-'); assert.ok(p.bytes.length > 3000);
});

test('a long student report breaks across pages without error', async () => {
  const many = { ...report, summary: { ...report.summary, total: 60, score: 30, percent: 50 }, questions: Array.from({ length: 60 }, (_, i) => ({ n: i + 1, q: `Question number ${i + 1}: ` + 'a fairly long question text that has to wrap onto more than one line. '.repeat(3), options: ['one', 'two', 'three', 'four'], yourIndex: i % 2 ? 0 : 1, correctIndex: 1, correct: i % 2 === 0, explanation: i % 3 ? 'Because that is how it works, and here is a longer sentence so the box wraps. '.repeat(2) : '' })) };
  const p = await buildStudentReport(many, 'pdf');
  assert.equal(strFromU8(p.bytes.slice(0, 5)), '%PDF-');
  const pages = (strFromU8(p.bytes, true).match(/\/Type\s*\/Page[^s]/g) || []).length;
  assert.ok(pages >= 5, `${pages} pages`);
});

test('a question the student did not answer is grey and counted apart from wrong answers (Word, Excel)', async () => {
  const w = await buildStudentReport(report, 'docx');
  const doc = strFromU8(unzipSync(w.bytes)['word/document.xml']);
  assert.ok(doc.includes('w:fill="9CA3AF"'), 'the strip cell of the unanswered question is grey');
  assert.ok(doc.includes('w:fill="E5E7EB"'), 'its "Your answer" box and the Not answered count are grey');
  assert.equal((doc.match(/Not answered/g) || []).length >= 2, true);
  assert.ok(doc.includes('w:fill="D62828"'), 'the genuinely wrong question is still red');
  const x = XLSX.utils.sheet_to_json(XLSX.read((await buildStudentReport(report, 'xlsx')).bytes, { type: 'array' }).Sheets.Report, { header: 1 });
  assert.match(String(x[2][0]), /1 correct, 1 wrong, 1 not answered/);
  const p = await buildStudentReport(report, 'pdf');
  assert.equal(strFromU8(p.bytes.slice(0, 5)), '%PDF-');
});

test('random questions per student: marked out of what each student was given, questions not given are shown as such', () => {
  const sub = { ...results, quiz: { ...results.quiz, questionCount: 3, perStudent: 2 },
    rows: [
      { roll: '22A81A0501', name: 'Asha Reddy', status: 'submitted', answers: [1, null, 0], given: [true, false, true], score: 1, total: 2, answered: 2, skipped: 0, seconds: 600, violations: 0, ended: 'manual', attempts: 1, allowed: 1 },
      { roll: '22A81A0504', name: 'Divya Sree', status: 'not_attempted', answers: [null, null, null], given: null, score: null, total: 2, answered: 0, skipped: 2, seconds: null, violations: 0, ended: null, attempts: 0, allowed: 1 },
    ] };
  const m = resultsModel(sub);
  assert.equal(m.per, 2);
  assert.equal(m.keyRow.find((c) => c.num).t, 2, 'the key row is out of what each student gets');
  const [a, d] = m.rows;
  assert.deepEqual(a.slice(2, 5).map((x) => [x.t, x.k]), [['B', 'ok'], ['·', 'na'], ['A', 'no']], 'the question that was not in the set shows a dot, not a wrong/unanswered cell');
  assert.equal(a.find((c) => c.k === 'sum').t, '1/2');
  assert.equal(a.find((c) => c.pct).t, 50);
  assert.ok(d.slice(2, 5).every((x) => x.t === '–'), 'a student who did not attempt shows the usual dashes');
});
