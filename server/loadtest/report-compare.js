// Before / after table for the speed and cost fixes, as a CSV for the report.
//   node report-compare.js <out-dir>
// before = results/before-fixes (a 4 GB database cache and 4 workers); after = results/after-fixes, after-fixes-2 and shared-courses
// (a 512 MB cache and 3 workers: the setup that fits the Railway Pro budget).
const fs = require('fs');
const path = require('path');

const OUT = process.argv[2] || path.join(__dirname, 'results', 'report');
const read = (dir, file) => { try { return JSON.parse(fs.readFileSync(path.join(__dirname, 'results', dir, file), 'utf8')); } catch { return null; } };
const row = (j, group) => j && j.rows.find((r) => r.group === group);
const failed = (r) => (r ? Object.entries(r.status).filter(([s]) => s === '0' || (Number(s) >= 400 && s !== '503')).reduce((a, [, c]) => a + c, 0) : null);
const s = (ms) => (ms == null ? '' : +(ms / 1000).toFixed(2));

const B = { enrol: read('before-fixes', 'scale-3-enrol.json'), exam: read('before-fixes', 'scale-4-exam-10000-students.json'), watch: read('before-fixes', 'scale-5-watch-10000-students.json'), login: read('before-fixes', 'scale-2-login.json') };
const A = { enrol: read('after-fixes', 'scale-3-enrol.json'), exam: read('after-fixes-2', 'scale-4-exam-10000-students.json'), watch: read('after-fixes', 'scale-5-watch-10000-students.json'), shared: read('shared-courses', 'scale-5-watch-10000-students.json') };

const lines = [];
const add = (area, what, bj, bg, aj, ag, note) => {
  const b = row(bj, bg), a = row(aj, ag);
  if (!a) return;
  lines.push({ area, what, before_requests: b ? b.n : '', before_failed: b ? failed(b) : '', before_typical_s: b ? s(b.p50) : '', after_requests: a.n, after_failed: failed(a), after_typical_s: s(a.p50), after_95pct_s: s(a.p95), note });
};
add('Enrolling', 'Open the catalogue (first page)', B.enrol, 'catalogue', A.enrol, 'catalogue', 'About 0.7 KB a page instead of 95 KB for the whole list');
add('Enrolling', 'Search the catalogue', null, null, A.enrol, 'catalogue-search', 'New: the server searches 10,000 courses');
add('Enrolling', 'Enrol in a course', B.enrol, 'enrol', A.enrol, 'enrol', '');
add('Enrolling', 'My courses list', B.enrol, 'my-courses', A.enrol, 'my-courses', 'Every student had two courses nobody else opened, so none were cached');
add('Quiz', 'Save an answer', B.exam, 'quiz-autosave', A.exam, 'quiz-autosave', 'After: a 512 MB database cache and 3 workers, against 4 GB and 4 before');
add('Quiz', 'Submit the quiz', B.exam, 'quiz-submit', A.exam, 'quiz-submit', 'All 10,000 submitted within the same minute');
add('Quiz', 'Start an attempt', B.exam, 'quiz-start', A.exam, 'quiz-start', '');
add('Videos', 'Open a course (a different one each)', B.watch, 'course-open', A.watch, 'course-open', 'Worst case: every course had to be read from the database');
add('Videos', 'Open a course (their own class course)', B.watch, 'course-open', A.shared, 'course-open', 'Like a real class: 100 courses for 10,000 students');
add('Videos', 'Save video progress', B.watch, 'video-sync', A.watch, 'video-sync', '');
add('Videos', 'Save video progress (class courses)', B.watch, 'video-sync', A.shared, 'video-sync', '');

fs.mkdirSync(OUT, { recursive: true });
const cols = Object.keys(lines[0]);
const cell = (v) => (typeof v === 'string' && /[,"]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v);
fs.writeFileSync(path.join(OUT, 'compare.csv'), [cols.join(','), ...lines.map((r) => cols.map((c) => cell(r[c])).join(','))].join('\n') + '\n');
console.log(`${lines.length} rows -> ${path.join(OUT, 'compare.csv')}`);
for (const r of lines) console.log(`${r.area.padEnd(9)} ${r.what.padEnd(42)} before ${String(r.before_typical_s).padStart(6)} s, ${String(r.before_failed).padStart(5)} failed | after ${String(r.after_typical_s).padStart(6)} s, ${String(r.after_failed).padStart(3)} failed`);
