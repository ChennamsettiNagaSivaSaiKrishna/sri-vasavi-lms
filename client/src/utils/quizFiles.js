// Quiz report files, in three formats (PDF, Excel, Word):
//  - buildStudentReport: a student's own detailed report (score, the questions they missed with the right answer and the explanation, then the ones they got
//    right, with the explanation too).
//  - buildResults: the faculty's sheet for a quiz, one row per student with the letter picked for every question (green right, red wrong, grey skipped),
//    the key row pinned under the headings, time taken, warnings and how it ended, and the enrolled students who did not attempt it.
// Both return { bytes, name, mime }; saveFile() hands it to the browser. PDF libraries load only when a PDF is asked for.
import { buildXlsx, buildDocx, XL, MIME } from './officeFiles.js';

const COLLEGE = 'Sri Vasavi Engineering College';
const LET = 'ABCDEF';
const slug = (s) => String(s || 'quiz').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 50) || 'quiz';
const today = () => new Date().toISOString().slice(0, 10);
const mmss = (sec) => (sec == null ? '–' : `${String(Math.floor(sec / 60)).padStart(2, '0')}:${String(sec % 60).padStart(2, '0')}`);
const when = (ms) => new Date(ms).toLocaleString('en-IN', { day: 'numeric', month: 'short', year: 'numeric', hour: 'numeric', minute: '2-digit' });
const ENDED = { manual: 'Submitted', time: 'Time up', violations: 'Auto-submitted' };
const opt = (q, i) => (i == null || i < 0 ? null : q.kind === 'tf' ? q.options[i] : `${LET[i]}) ${q.options[i]}`);
// the student's answer and the right one, as text: a typed answer is what they typed, and its key the accepted answers
const yours = (q) => (q.kind === 'typed' ? q.typed : opt(q, q.yourIndex));
const keyOf = (q) => (q.kind === 'typed' ? (q.accepted || []).join('  /  ') : opt(q, q.correctIndex));
// a short cell for the results grid: the letter, T / F, or the typed text (cut short)
const short = (t) => (t.length > 18 ? `${t.slice(0, 17)}…` : t);
const cellOf = (q, a) => (q.kind === 'typed' ? short(String(a)) : q.kind === 'tf' ? (a === 0 ? 'T' : 'F') : LET[a]);
const keyCell = (q) => (q.kind === 'typed' ? short((q.accepted || [])[0] || '') : cellOf(q, q.key));

export function saveFile({ bytes, name, mime }) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([bytes], { type: mime }));
  a.download = name; a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1500);
}

// colours shared by the Word and PDF tables (RRGGBB)
const PAL = { ok: ['C6EFCE', '006100'], no: ['FFC7CE', '9C0006'], na: ['EEEEEE', '888888'], sum: ['DDEBF7', '1D1A24'], warn: ['FFEB9C', '7A5B00'], key: ['FFF2CC', '1D1A24'], head: ['217346', 'FFFFFF'], cell: [null, '1D1A24'] };
const rgb = (hex) => [parseInt(hex.slice(0, 2), 16), parseInt(hex.slice(2, 4), 16), parseInt(hex.slice(4, 6), 16)];

// ============================================================ faculty results
export function resultsModel(data) {
  const n = data.quiz.questionCount;
  const per = data.quiz.perStudent || n; // with "N random questions for each student" a student is marked out of N, not out of the whole bank
  const key = data.questions.map((q) => q.key);
  const head = ['Roll no', 'Student', ...key.map((_, i) => `Q${i + 1}`), 'Score', '%', 'Attempted', 'Skipped', 'Time taken', 'Warnings', 'Attempts', 'How it ended'];
  const keyRow = [{ t: 'KEY', k: 'key' }, { t: 'Correct answers', k: 'key', left: true }, ...data.questions.map((q) => ({ t: keyCell(q), k: 'key' })), { t: per, k: 'key', num: true }, { t: 100, k: 'key', pct: true }, ...Array(6).fill({ t: '', k: 'key' }), { t: '', k: 'key' }];
  const rows = data.rows.map((r) => {
    const submitted = r.status === 'submitted';
    const ans = r.answers.map((a, i) => (r.given && r.given[i] === false ? { t: '·', k: 'na' } : a == null ? { t: '–', k: 'na' } : { t: cellOf(data.questions[i], a), k: (r.right ? r.right[i] : a === key[i]) ? 'ok' : 'no' })); // · = this question was not in the student's random set
    const tot = r.total || per;
    const state = r.status === 'not_attempted' ? 'Not attempted' : submitted ? ENDED[r.ended] || 'Submitted' : 'Not submitted';
    const stateKind = r.status === 'not_attempted' ? 'na' : !submitted ? 'warn' : r.ended === 'violations' ? 'no' : r.ended === 'time' ? 'warn' : 'cell';
    return [
      { t: r.roll, k: 'fixed' }, { t: r.name, k: 'fixed' }, ...ans,
      submitted ? { t: `${r.score}/${tot}`, k: 'sum' } : { t: '–', k: 'na' },
      submitted ? { t: tot ? Math.round((r.score / tot) * 1000) / 10 : 0, k: 'sum', pct: true } : { t: '–', k: 'na' },
      r.status === 'not_attempted' ? { t: '–', k: 'na' } : { t: `${r.answered}/${tot}`, k: 'cell' },
      r.status === 'not_attempted' ? { t: '–', k: 'na' } : { t: r.skipped, k: 'cell', num: true },
      submitted ? { t: mmss(r.seconds), k: 'cell' } : { t: '–', k: 'na' },
      r.status === 'not_attempted' ? { t: '–', k: 'na' } : { t: r.violations, k: r.violations >= 3 ? 'no' : r.violations ? 'warn' : 'cell', num: true },
      { t: `${r.attempts || 0}/${r.allowed || 1}`, k: 'cell' }, // attempts used / allowed (the best attempt is the one shown)
      { t: state, k: stateKind },
    ];
  });
  return { head, keyRow, rows, n, per };
}

function resultsXlsx(data) {
  const m = resultsModel(data);
  const sty = { ok: XL.ok, no: XL.no, na: XL.na, sum: XL.sum, warn: XL.warn, key: XL.key, cell: XL.cell, fixed: XL.fixed };
  const cell = (c) => ({ v: c.t, s: c.pct ? XL.pct : c.left ? XL.keyL : sty[c.k] || XL.cell });
  const results = {
    name: 'Results', freeze: { rows: 2, cols: 2 },
    cols: [14, 22, ...m.head.slice(2, 2 + m.n).map(() => 5.5), 9, 8, 11, 9, 11, 10, 16],
    heights: { 0: 30 },
    rows: [m.head.map((h, i) => ({ v: h, s: i === 1 ? XL.headL : XL.head })), m.keyRow.map(cell), ...m.rows.map((r) => r.map(cell))],
  };
  const s = data.summary;
  const legend = (t, st) => [{ v: t, s: st }];
  const summary = { name: 'Summary', cols: [30, 40], landscape: false, rows: [
    [{ v: data.quiz.title, s: XL.title }], [{ v: `${data.quiz.course || ''}${data.quiz.code ? ` (${data.quiz.code})` : ''}`, s: XL.sub }], [{ v: `Generated ${when(Date.now())}`, s: XL.sub }], [],
    [{ v: 'Students it was open to', s: XL.label }, s.enrolled], [{ v: 'Submitted', s: XL.label }, s.submitted], [{ v: 'Started but not submitted', s: XL.label }, s.inProgress], [{ v: 'Not attempted', s: XL.label }, s.notAttempted],
    [{ v: 'Average score', s: XL.label }, s.average == null ? '–' : `${s.average} / ${data.quiz.perStudent || data.quiz.questionCount}`], [],
    [{ v: 'Colours on the Results sheet', s: XL.label }], legend('Green: the answer was right', XL.ok), legend('Red: the answer was wrong', XL.no), legend('Grey: skipped, or the student did not attempt the quiz', XL.na), legend('Amber: warnings, time up, or started but not submitted', XL.warn),
    [{ v: 'The yellow KEY row shows the correct letters and stays under the headings while you scroll; the roll number and name stay on the left.', s: XL.note }],
  ] };
  const maxOpts = Math.max(2, ...data.questions.map((q) => q.options.length));
  const questions = { name: 'Questions', cols: [6, 50, ...Array(maxOpts).fill(22), 9, 10, 50], rows: [
    ['Q#', 'Question', ...LET.slice(0, maxOpts).split('').map((l) => `Option ${l}`), 'Correct', '% correct', 'Explanation'].map((h, i) => ({ v: h, s: i === 1 || i === maxOpts + 4 ? XL.headL : XL.head })),
    ...data.questions.map((q) => [{ v: q.n, s: XL.cell }, { v: q.q, s: XL.wrap }, ...Array.from({ length: maxOpts }, (_, i) => ({ v: q.options[i] || '', s: XL.wrap })), { v: q.kind === 'typed' ? (q.accepted || []).join(' / ') : q.kind === 'tf' ? q.options[q.key] : LET[q.key], s: XL.key }, q.correctPercent == null ? { v: '–', s: XL.na } : { v: q.correctPercent, s: XL.pct }, { v: q.explanation, s: XL.wrap }]),
  ] };
  return buildXlsx([results, summary, questions]);
}

function resultsDocx(data) {
  const m = resultsModel(data);
  const cell = (c) => { const [fill, color] = PAL[c.k] || PAL.cell; return { t: String(c.t), fill: c.k === 'fixed' ? 'F3F6F3' : fill, color, b: ['ok', 'no', 'sum', 'key', 'warn'].includes(c.k), align: c.left || c.k === 'fixed' ? 'left' : 'center', size: 8 }; };
  const hcell = (h, i) => ({ t: h, fill: PAL.head[0], color: PAL.head[1], b: true, align: i === 1 ? 'left' : 'center', size: 8 });
  const q = m.n;
  return buildDocx({ landscape: true, blocks: [
    { type: 'p', runs: [{ t: COLLEGE, b: true, size: 14 }], after: 0 }, { type: 'p', runs: [{ t: `${data.quiz.title} · Results`, b: true, size: 12 }], after: 0 },
    { type: 'p', runs: [{ t: `${data.quiz.course || ''} · ${data.summary.submitted} submitted, ${data.summary.notAttempted} not attempted, ${data.summary.inProgress} not submitted · average ${data.summary.average == null ? '–' : `${data.summary.average}/${q}`} · ${when(Date.now())}`, color: '666666', size: 9 }], after: 120 },
    { type: 'table', weights: [2.2, 3.2, ...Array(q).fill(0.8), 1.2, 1, 1.4, 1.2, 1.4, 1.2, 2.2], header: [m.head.map(hcell), m.keyRow.map((c) => ({ ...cell(c), t: String(c.t) }))], rows: m.rows.map((r) => r.map((c) => cell({ ...c, t: c.pct ? `${c.t}%` : c.t }))) },
    { type: 'p', runs: [{ t: 'Green: right · Red: wrong · Grey: skipped or not attempted · Amber: warnings, time up or not submitted. The yellow key row repeats on every page.', i: true, color: '666666', size: 8 }] },
  ] });
}

async function resultsPdf(data) {
  const m = resultsModel(data);
  const [{ jsPDF }, { default: autoTable }] = await Promise.all([import('jspdf'), import('jspdf-autotable')]);
  const doc = new jsPDF({ orientation: 'landscape', unit: 'pt', format: 'a4' });
  doc.setFont('helvetica', 'bold'); doc.setFontSize(14); doc.text(COLLEGE, 36, 34);
  doc.setFontSize(11); doc.text(`${data.quiz.title} · Results`, 36, 50);
  doc.setFont('helvetica', 'normal'); doc.setFontSize(8.5); doc.setTextColor(100);
  doc.text(`${data.quiz.course || ''} · ${data.summary.submitted} submitted, ${data.summary.notAttempted} not attempted, ${data.summary.inProgress} not submitted · average ${data.summary.average == null ? '–' : `${data.summary.average}/${m.per}`} · ${when(Date.now())}`, 36, 63);
  doc.setTextColor(0);
  const flat = (c) => ({ content: c.pct ? `${c.t}%` : String(c.t), kind: c.k });
  const headRow = m.head.map((h) => ({ content: h, kind: 'head' }));
  autoTable(doc, {
    head: [headRow, m.keyRow.map(flat)], body: m.rows.map((r) => r.map(flat)), startY: 74, margin: { left: 36, right: 36, top: 36, bottom: 30 },
    styles: { fontSize: 7, cellPadding: 2.5, halign: 'center', valign: 'middle', lineColor: [191, 200, 191], lineWidth: 0.4, overflow: 'ellipsize' },
    columnStyles: { 0: { halign: 'left', cellWidth: 62 }, 1: { halign: 'left', cellWidth: 96 } },
    showHead: 'everyPage',
    didParseCell: (h) => {
      const raw = h.cell.raw; const kind = raw && raw.kind;
      const [fill, color] = PAL[kind] || PAL.cell;
      if (fill) h.cell.styles.fillColor = rgb(fill);
      h.cell.styles.textColor = rgb(color);
      if (['ok', 'no', 'sum', 'key', 'head', 'warn'].includes(kind)) h.cell.styles.fontStyle = 'bold';
      if (kind === 'fixed') { h.cell.styles.fillColor = [243, 246, 243]; h.cell.styles.halign = 'left'; }
      if (h.section === 'head' && h.row.index === 1 && h.column.index === 1) h.cell.styles.halign = 'left';
    },
    didDrawPage: () => { doc.setFontSize(7.5); doc.setTextColor(120); doc.text(`${COLLEGE} · ${data.quiz.title}`, 36, doc.internal.pageSize.getHeight() - 16); doc.setTextColor(0); },
  });
  return new Uint8Array(doc.output('arraybuffer'));
}

// ============================================================ student report
const unanswered = (q) => (q.kind === 'typed' ? q.typed == null : q.yourIndex == null);
const statusOf = (q) => (q.correct ? 'Correct' : unanswered(q) ? 'Not answered' : 'Wrong');
const isSkipped = (q) => !q.correct && unanswered(q);
const counts = (rep) => { const skipped = rep.questions.filter(isSkipped).length, correct = rep.questions.filter((q) => q.correct).length; return { correct, skipped, wrong: rep.questions.length - correct - skipped }; };
const GREY = '9CA3AF';

function studentXlsx(rep) {
  const s = rep.summary;
  const sheet = {
    name: 'Report', cols: [6, 52, 30, 30, 14, 56], landscape: true,
    merges: ['A1:F1', 'A2:F2', 'A3:F3'],
    rows: [
      [{ v: `${rep.quiz.title} · Report`, s: XL.title }], [{ v: `${rep.student.name} (${rep.student.roll}) · ${rep.quiz.course || ''}`, s: XL.sub }],
      [{ v: `Score ${s.score}/${s.total} (${s.percent}%) · ${counts(rep).correct} correct, ${counts(rep).wrong} wrong${counts(rep).skipped ? `, ${counts(rep).skipped} not answered` : ''} · submitted ${when(s.submittedAt)} · time ${mmss(s.seconds)}`, s: XL.label }], [],
      ['#', 'Question', 'Your answer', 'Correct answer', 'Result', 'Explanation'].map((h, i) => ({ v: h, s: i === 1 || i >= 2 ? XL.headL : XL.head })),
      ...rep.questions.map((q) => [{ v: q.n, s: XL.cell }, { v: q.q, s: XL.wrap }, { v: yours(q) || 'Not answered', s: XL.wrap }, { v: keyOf(q), s: XL.wrap },
        { v: statusOf(q), s: q.correct ? XL.ok : unanswered(q) ? XL.na : XL.no }, { v: q.explanation || 'No explanation added by the faculty.', s: q.explanation ? XL.wrap : { ...XL.wrap, italic: true, color: '888888' } }]),
    ],
  };
  return buildXlsx([sheet]);
}

function studentDocx(rep) {
  const s = rep.summary;
  const wrong = rep.questions.filter((q) => !q.correct), right = rep.questions.filter((q) => q.correct), c = counts(rep);
  const expl = (q) => (q.explanation ? { t: `Explanation: ${q.explanation}`, fill: 'FFF8E1', size: 9 } : { t: 'No explanation added by the faculty.', fill: 'F3F3F3', color: '888888', i: true, size: 9 });
  const h = (t, color) => ({ type: 'p', runs: [{ t, b: true, size: 12, color }], before: 160, after: 60 });
  const blocks = [
    { type: 'p', runs: [{ t: COLLEGE, b: true, size: 15 }], after: 0 },
    { type: 'p', runs: [{ t: `Quiz report · ${rep.quiz.title}`, b: true, size: 12 }], after: 0 },
    { type: 'p', runs: [{ t: `${rep.student.name} · ${rep.student.roll} · ${rep.quiz.course || ''} · ${when(s.submittedAt)}`, color: '555555', size: 9.5 }], after: 120 },
    { type: 'table', weights: c.skipped ? [1, 1, 1, 1, 1] : [1, 1, 1, 1], header: [], rows: [[{ t: `${s.score}/${s.total}\nScore`, fill: 'F3EFE8', align: 'center', b: true, size: 11 }, { t: `${s.percent}%\nPercent`, fill: 'F3EFE8', align: 'center', b: true, size: 11 }, { t: `${c.correct}\nCorrect`, fill: 'C6EFCE', color: '006100', align: 'center', b: true, size: 11 }, { t: `${c.wrong}\nWrong`, fill: 'FFC7CE', color: '9C0006', align: 'center', b: true, size: 11 }, ...(c.skipped ? [{ t: `${c.skipped}\nNot answered`, fill: 'E5E7EB', color: '555555', align: 'center', b: true, size: 11 }] : [])]] },
    { type: 'table', weights: rep.questions.map(() => 1), header: [], rows: [rep.questions.map((q) => ({ t: String(q.n), fill: q.correct ? '2E9D5B' : isSkipped(q) ? GREY : 'D62828', color: 'FFFFFF', align: 'center', b: true, size: 8 }))] },
    h(`To revise (${wrong.length})`, 'D62828'),
  ];
  if (!wrong.length) blocks.push({ type: 'p', runs: [{ t: 'Nothing to revise: every answer was right.', i: true, color: '555555' }] });
  wrong.forEach((q) => {
    blocks.push({ type: 'p', runs: [{ t: `${q.n}. ${q.q}`, b: true }], before: 80, after: 30 });
    blocks.push({ type: 'table', weights: [1, 1], header: [], rows: [[{ t: `Your answer\n${yours(q) || 'Not answered'}`, fill: isSkipped(q) ? 'E5E7EB' : 'FDECEB', color: isSkipped(q) ? '555555' : '9C0006', size: 9.5 }, { t: `${q.kind === 'typed' ? 'Accepted answers' : 'Correct answer'}\n${keyOf(q)}`, fill: 'E9F7EE', color: '006100', size: 9.5 }], [{ ...expl(q), span: 2 }]] });
  });
  blocks.push(h(`Answered correctly (${right.length})`, '1F9D55'));
  right.forEach((q) => {
    blocks.push({ type: 'p', runs: [{ t: `${q.n}. ${q.q}`, b: true }], before: 60, after: 30 });
    blocks.push({ type: 'table', weights: [1, 1], header: [], rows: [[{ t: `Your answer (correct)\n${q.kind === 'typed' ? q.typed : keyOf(q)}`, fill: 'E9F7EE', color: '006100', size: 9.5 }, expl(q)]] });
  });
  return buildDocx({ blocks });
}

async function studentPdf(rep) {
  const { jsPDF } = await import('jspdf');
  const doc = new jsPDF({ unit: 'pt', format: 'a4' });
  const M = 40, W = 515, LIMIT = 800;
  let y = 42;
  const ensure = (h) => { if (y + h > LIMIT) { doc.addPage(); y = 42; } };
  const lines = (t, w, size) => { doc.setFontSize(size); return doc.splitTextToSize(String(t), w); };
  const fill = (hex, x, yy, w, h, r = 4) => { doc.setFillColor(...rgb(hex)); doc.roundedRect(x, yy, w, h, r, r, 'F'); };
  const s = rep.summary;
  // header
  doc.setFont('helvetica', 'bold'); doc.setFontSize(15); doc.setTextColor(29, 26, 36); doc.text(COLLEGE, M, y);
  doc.setFontSize(10.5); doc.text(`Quiz report · ${rep.quiz.title}`, M, y + 15);
  doc.setFont('helvetica', 'normal'); doc.setFontSize(9); doc.setTextColor(90);
  doc.text(rep.quiz.course || '', M, y + 28);
  doc.setFont('helvetica', 'bold'); doc.setTextColor(29, 26, 36); doc.text(rep.student.name, M + W, y, { align: 'right' });
  doc.setFont('helvetica', 'normal'); doc.setTextColor(90); doc.text(`${rep.student.roll}`, M + W, y + 13, { align: 'right' }); doc.text(when(s.submittedAt), M + W, y + 26, { align: 'right' });
  y += 38; doc.setDrawColor(29, 26, 36); doc.setLineWidth(1.5); doc.line(M, y, M + W, y); y += 14;
  // summary boxes
  const c = counts(rep);
  const boxes = [[`${s.score}/${s.total}`, 'Score', 'F3EFE8', '1D1A24'], [`${s.percent}%`, 'Percent', 'F3EFE8', '1D1A24'], [String(c.correct), 'Correct', 'C6EFCE', '006100'], [String(c.wrong), 'Wrong', 'FFC7CE', '9C0006'], ...(c.skipped ? [[String(c.skipped), 'Not answered', 'E5E7EB', '555555']] : [])];
  const bw = (W - (boxes.length - 1) * 8) / boxes.length;
  boxes.forEach(([v, l, bg, fg], i) => {
    const x = M + i * (bw + 8); fill(bg, x, y, bw, 46, 8);
    doc.setFont('helvetica', 'bold'); doc.setFontSize(18); doc.setTextColor(...rgb(fg)); doc.text(v, x + bw / 2, y + 22, { align: 'center' });
    doc.setFontSize(8); doc.setFont('helvetica', 'normal'); doc.text(l.toUpperCase(), x + bw / 2, y + 36, { align: 'center' });
  });
  y += 58;
  // strip: one cell per question
  const n = rep.questions.length, gap = n > 40 ? 1 : 2, cw = Math.min(26, (W - (n - 1) * gap) / n);
  const per = Math.max(1, Math.floor((W + gap) / (cw + gap)));
  rep.questions.forEach((q, i) => {
    const row = Math.floor(i / per), col = i % per, x = M + col * (cw + gap), yy = y + row * 18;
    fill(q.correct ? '2E9D5B' : isSkipped(q) ? GREY : 'D62828', x, yy, cw, 14, 3);
    if (cw >= 12) { doc.setFont('helvetica', 'bold'); doc.setFontSize(7); doc.setTextColor(255); doc.text(String(q.n), x + cw / 2, yy + 9.5, { align: 'center' }); }
  });
  y += Math.ceil(n / per) * 18 + 8;

  const explainBox = (q, w, x) => {
    const has = !!q.explanation;
    const t = lines(has ? `Explanation: ${q.explanation}` : 'No explanation added by the faculty.', w - 16, 8.5);
    const h = t.length * 11 + 10;
    return { h, draw: (yy) => { fill(has ? 'FFF8E1' : 'F3F3F3', x, yy, w, h, 4); if (has) { doc.setFillColor(224, 160, 0); doc.rect(x, yy, 3, h, 'F'); } doc.setFont('helvetica', has ? 'normal' : 'italic'); doc.setFontSize(8.5); doc.setTextColor(has ? 60 : 136); doc.text(t, x + 9, yy + 12); } };
  };
  const section = (title, color, count) => { ensure(40); doc.setFont('helvetica', 'bold'); doc.setFontSize(12); doc.setTextColor(...rgb(color)); doc.text(`${title} (${count})`, M, y + 10); y += 20; };

  const wrong = rep.questions.filter((q) => !q.correct), right = rep.questions.filter((q) => q.correct);
  section('To revise', 'D62828', wrong.length);
  if (!wrong.length) { doc.setFont('helvetica', 'italic'); doc.setFontSize(9); doc.setTextColor(90); doc.text('Nothing to revise: every answer was right.', M, y + 8); y += 18; }
  wrong.forEach((q) => {
    const title = lines(`${q.n}. ${q.q}`, W - 20, 10), colW = (W - 18) / 2;
    const you = lines(`Your answer: ${yours(q) || 'Not answered'}`, colW - 14, 9), key = lines(`${q.kind === 'typed' ? 'Accepted answers' : 'Correct answer'}: ${keyOf(q)}`, colW - 14, 9);
    const ex = explainBox(q, W - 16, M + 8);
    const boxH = Math.max(you.length, key.length) * 12 + 10, total = title.length * 13 + 8 + boxH + 6 + ex.h + 12;
    ensure(total);
    const skip = isSkipped(q);
    fill(skip ? 'F6F6F7' : 'FFFAFA', M, y, W, total - 4, 6); doc.setFillColor(...(skip ? rgb(GREY) : [214, 40, 40])); doc.rect(M, y, 4, total - 4, 'F');
    doc.setFont('helvetica', 'bold'); doc.setFontSize(10); doc.setTextColor(29, 26, 36); doc.text(title, M + 12, y + 14);
    let yy = y + 8 + title.length * 13;
    fill(skip ? 'E5E7EB' : 'FDECEB', M + 8, yy, colW, boxH, 4); fill('E9F7EE', M + 8 + colW + 2, yy, colW, boxH, 4);
    doc.setFont('helvetica', 'normal'); doc.setFontSize(9); doc.setTextColor(...(skip ? [85, 85, 85] : [156, 0, 6])); doc.text(you, M + 15, yy + 12); doc.setTextColor(0, 97, 0); doc.text(key, M + 17 + colW, yy + 12);
    ex.draw(yy + boxH + 6); y += total;
  });
  y += 4;
  section('Answered correctly', '1F9D55', right.length);
  right.forEach((q) => {
    const title = lines(`${q.n}. ${q.q}`, W - 20, 10), key = lines(`${q.kind === 'typed' ? 'Your answer' : 'Correct answer'}: ${q.kind === 'typed' ? q.typed : keyOf(q)}`, W - 30, 9), ex = explainBox(q, W - 16, M + 8);
    const total = title.length * 13 + 6 + key.length * 12 + 6 + ex.h + 12;
    ensure(total);
    fill('F8FCF9', M, y, W, total - 4, 6); doc.setFillColor(31, 157, 85); doc.rect(M, y, 4, total - 4, 'F');
    doc.setFont('helvetica', 'bold'); doc.setFontSize(10); doc.setTextColor(29, 26, 36); doc.text(title, M + 12, y + 14);
    let yy = y + 6 + title.length * 13;
    doc.setFont('helvetica', 'normal'); doc.setFontSize(9); doc.setTextColor(0, 97, 0); doc.text(key, M + 12, yy + 10);
    yy += key.length * 12 + 6; ex.draw(yy); y += total;
  });
  // page footers
  const pages = doc.getNumberOfPages();
  for (let i = 1; i <= pages; i++) { doc.setPage(i); doc.setFont('helvetica', 'normal'); doc.setFontSize(7.5); doc.setTextColor(130); doc.text(`${COLLEGE} · ${rep.student.name} · ${rep.quiz.title}`, M, 822); doc.text(`Page ${i} of ${pages}`, M + W, 822, { align: 'right' }); }
  return new Uint8Array(doc.output('arraybuffer'));
}

// ============================================================ entry points
export const FORMATS = { pdf: ['PDF', 'pdf'], xlsx: ['Excel', 'xlsx'], docx: ['Word', 'docx'] };

export async function buildStudentReport(rep, format = 'pdf') {
  const bytes = format === 'xlsx' ? studentXlsx(rep) : format === 'docx' ? studentDocx(rep) : await studentPdf(rep);
  return { bytes, name: `${slug(rep.quiz.title)}-my-report-${today()}.${FORMATS[format][1]}`, mime: MIME[FORMATS[format][1]] };
}

export async function buildResults(data, format = 'xlsx') {
  const bytes = format === 'docx' ? resultsDocx(data) : format === 'pdf' ? await resultsPdf(data) : resultsXlsx(data);
  return { bytes, name: `${slug(data.quiz.title)}-results-${today()}.${FORMATS[format][1]}`, mime: MIME[FORMATS[format][1]] };
}
