// The question types, in one place: the admin's switches (Global Parameters), the quiz's own choice, the question form and the Excel / CSV template.
export const QTYPES = [
  { key: 'mcq', label: 'Multiple choice', short: 'Choice', icon: 'qMcq', help: 'Pick the right option from 2 to 6.', setting: 'qtypeMcq' },
  { key: 'tf', label: 'True / False', short: 'True / False', icon: 'qTf', help: 'Two big buttons: True or False.', setting: 'qtypeTf' },
  { key: 'typed', label: 'Typed answer', short: 'Typed', icon: 'qTyped', help: 'The student types a short answer, marked automatically.', setting: 'qtypeTyped' },
];
export const QTYPE = Object.fromEntries(QTYPES.map((t) => [t.key, t]));

// ---- the Excel / CSV template follows the quiz's types: one type, no Type column; several, a Type column first and one sample row per type
const SAMPLE = {
  mcq: [
    { q: 'Which structure is LIFO?', options: ['Stack', 'Queue', 'Heap', 'Graph'], answer: 'A', explanation: 'A stack removes the item added last, so it is Last In First Out.' },
    { q: 'What does range(3) produce?', options: ['1, 2, 3', '0, 1, 2', '0, 1, 2, 3', '1, 2'], answer: 'B', explanation: 'range starts at 0 and stops before 3.' },
  ],
  tf: [
    { q: 'A queue is First In First Out.', answer: 'True', explanation: 'The first item added is the first one removed.' },
    { q: 'Python lists cannot be changed.', answer: 'False', explanation: 'Lists can be changed; tuples cannot.' },
  ],
  typed: [
    { q: 'Time complexity of binary search?', answer: 'O(log n) | log n', explanation: 'It halves the list each step.' },
    { q: 'Which keyword defines a function in Python?', answer: 'def', explanation: '' },
  ],
};
const ANSWER_HEAD = { mcq: 'Answer (A-D)', tf: 'Answer (True / False)', typed: 'Accepted answers (separate with |)' };
export function templateFor(types) {
  const list = QTYPES.map((t) => t.key).filter((k) => types.includes(k));
  const multi = list.length > 1, choice = list.includes('mcq');
  const columns = [...(multi ? ['Type'] : []), 'Question', ...(choice ? ['Option A', 'Option B', 'Option C', 'Option D'] : []), multi ? 'Answer' : ANSWER_HEAD[list[0]], 'Explanation (optional)'];
  const rows = (multi ? list.map((k) => [k, SAMPLE[k][0]]) : SAMPLE[list[0]].map((x) => [list[0], x])).map(([k, x]) => [
    ...(multi ? [QTYPE[k].label] : []), x.q, ...(choice ? (k === 'mcq' ? x.options : ['', '', '', '']) : []), x.answer, x.explanation,
  ]);
  const note = multi ? `Type: ${list.map((k) => QTYPE[k].label).join(', ')}. Answer: a letter A-D for multiple choice, True or False, or the accepted answers separated by |.` : '';
  return { columns, rows, note, name: multi ? 'question_template' : `question_template_${list[0]}` };
}

// ---- reading an uploaded file: the header row says which column is which, so old files (no Type column) keep working
const norm = (h) => String(h || '').toLowerCase().replace(/[^a-z]/g, '');
const kindOf = (v) => { const t = norm(v); return !t ? null : /^(mcq|multiplechoice|choice|multiple)/.test(t) ? 'mcq' : /^(tf|truefalse|trueorfalse|boolean)/.test(t) ? 'tf' : /^(typed|typedanswer|text|short|shortanswer)/.test(t) ? 'typed' : 'bad'; };
// rows: the sheet as arrays, the first one the header. types: the quiz's types. -> { questions, skipped: [{ row, reason }] }
export function readQuestionRows(rows, types) {
  const [head = [], ...body] = rows;
  const h = head.map(norm);
  const at = (test) => h.findIndex(test);
  const cType = at((x) => x === 'type' || x === 'questiontype'), cQ = at((x) => x.startsWith('question') && x !== 'questiontype');
  const cOpt = ['a', 'b', 'c', 'd'].map((l) => at((x) => x === `option${l}` || x === l));
  const cAns = at((x) => x.startsWith('answer') || x.startsWith('accepted') || x === 'correct'), cExp = at((x) => x.startsWith('explanation'));
  const single = types.length === 1 ? types[0] : null;
  const questions = [], skipped = [];
  body.forEach((r, n) => {
    const cell = (c) => (c < 0 ? '' : String(r[c] ?? '').trim());
    const row = n + 2, q = cell(cQ < 0 ? 0 : cQ);
    if (!q && !r.some((x) => String(x ?? '').trim())) return; // an empty row
    let kind = cType >= 0 ? kindOf(cell(cType)) : null;
    if (kind === 'bad') { skipped.push({ row, reason: `“${cell(cType)}” is not a question type` }); return; }
    if (!kind) kind = single || (cOpt.some((c) => c >= 0 && cell(c)) ? 'mcq' : null);
    if (!kind) { skipped.push({ row, reason: 'the Type column is empty' }); return; }
    if (!types.includes(kind)) { skipped.push({ row, reason: `${QTYPE[kind].label} is not chosen for this quiz` }); return; }
    if (!q) { skipped.push({ row, reason: 'the question is empty' }); return; }
    const ans = cell(cAns), explanation = cell(cExp);
    if (kind === 'mcq') {
      const opts = cOpt.map(cell), letter = ans.toUpperCase(), i = 'ABCD'.indexOf(letter);
      const filled = opts.map((o, k) => ({ o, k })).filter((x) => x.o);
      if (filled.length < 2) { skipped.push({ row, reason: 'fill in at least two options' }); return; }
      if (letter.length !== 1 || i < 0 || !opts[i]) { skipped.push({ row, reason: 'the answer must be the letter of a filled option' }); return; }
      questions.push({ kind, q, options: filled.map((x) => x.o), answer: filled.findIndex((x) => x.k === i), explanation });
    } else if (kind === 'tf') {
      const v = ans.toLowerCase();
      if (!['true', 'false', 't', 'f'].includes(v)) { skipped.push({ row, reason: 'the answer must be True or False' }); return; }
      questions.push({ kind, q, options: ['True', 'False'], answer: v.startsWith('t') ? 0 : 1, explanation });
    } else {
      const accepted = [...new Set(ans.split('|').map((x) => x.trim()).filter(Boolean))];
      if (!accepted.length) { skipped.push({ row, reason: 'add at least one accepted answer' }); return; }
      questions.push({ kind, q, options: [], accepted, matchCase: false, explanation });
    }
  });
  return { questions, skipped };
}
