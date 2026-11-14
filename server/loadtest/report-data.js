// Turns the scale test's raw result files (results/scale-*.json) into four small CSV files for the report.
//   node report-data.js <out-dir>
const fs = require('fs');
const path = require('path');

const OUT = process.argv[2] || path.join(__dirname, 'results', 'report');
// the first run is read from results/before-fixes when it is there (the files that sit directly in results/ are the same run)
const R = (f, dir = '') => JSON.parse(fs.readFileSync(path.join(__dirname, 'results', dir, f), 'utf8'));
const PHASES = [
  ['authoring', 'Quiz authoring (100 faculty)', 'scale-1-author-quizzes.json', 100],
  ['signin', 'Sign-in storm', 'scale-2-login.json', 10000],
  ['enrol', 'Catalogue and enrolment storm', 'scale-3-enrol.json', 10000],
  ['retry', 'Retry at a calm moment', 'scale-3b-retry.json', 1290],
  ['exam', '10,000 students take quizzes', 'scale-4-exam-10000-students.json', 10000],
  ['watch', '10,000 students watch videos', 'scale-5-watch-10000-students.json', 10000],
];
const LABEL = {
  'faculty-login': 'Faculty sign-in', 'author-create-quiz': 'Create quiz', 'author-add-question': 'Add a question', 'author-add-quiz-topic': 'Attach quiz to unit',
  login: 'Sign-in (incl. busy retries)', 'landing-courses': 'Home: my courses', 'landing-layout': 'Home: layout', 'landing-ui-config': 'Home: settings', 'landing-unread': 'Home: unread count',
  catalogue: 'Course catalogue', enrol: 'Enrol in a course', 'my-courses': 'My courses', 'retry-login': 'Sign-in retry', 'retry-enrol': 'Enrol retry',
  'quiz-list': 'Tests list', 'quiz-open': 'Open quiz', 'quiz-start': 'Start attempt', 'quiz-autosave': 'Save an answer', 'quiz-submit': 'Submit quiz', 'quiz-result-list': 'Results list',
  'unread-poll': 'Unread check (every 60 s)', 'presence-ping': 'Presence ping (every 120 s)', 'course-open': 'Open course page', 'video-sync': 'Video progress sync (every 12 s)', 'health-probe': 'Health probe (every 2 s)',
};
const failedOf = (status) => Object.entries(status).filter(([s]) => s === '0' || (Number(s) >= 400 && s !== '503')).reduce((a, [, c]) => a + c, 0);
const csv = (rows) => {
  const cols = Object.keys(rows[0]);
  const cell = (v) => (typeof v === 'string' && /[,"]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v);
  return [cols.join(','), ...rows.map((r) => cols.map((c) => cell(r[c])).join(','))].join('\n') + '\n';
};

const phases = [], latency = [], timeline = [];
for (const [id, label, file, users] of PHASES) {
  const j = R(file), real = j.rows.filter((r) => r.group !== 'health-probe');
  phases.push({ phase_id: id, phase: label, users, duration_s: Math.round(j.seconds), requests: real.reduce((a, r) => a + r.n, 0), failed_requests: real.reduce((a, r) => a + failedOf(r.status), 0),
    peak_rps: Number.isFinite(j.peakRps) ? j.peakRps : Math.max(...j.timeline.map((t) => t.rps).filter(Number.isFinite)), peak_cpu_pct: j.peakCpuPct, peak_db_connections: j.peakDbConns });
  for (const r of j.rows) latency.push({ phase_id: id, request: r.group, label: LABEL[r.group] || r.group, count: r.n, failed: failedOf(r.status), busy_replies: r.status['503'] || 0,
    p50_s: +(r.p50 / 1000).toFixed(2), p95_s: +(r.p95 / 1000).toFixed(2), p99_s: +(r.p99 / 1000).toFixed(2), max_s: +(r.max / 1000).toFixed(2) });
  for (const t of j.timeline) if (Number.isFinite(t.rps)) timeline.push({ phase_id: id, t_s: t.t, requests_per_s: t.rps, cpu_pct: t.cpuPct });
}

const ex = R('scale-4-exam-10000-students.json'), w = R('scale-5-watch-10000-students.json'), li = R('scale-2-login.json'), v = R('scale-verify.json'), re = R('scale-3b-retry.json');
const cat = R('scale-3-enrol.json').rows.find((r) => r.group === 'catalogue');
const facts = [
  ['outcome', 'faculty', 'Faculty accounts', v.faculty], ['outcome', 'students', 'Student accounts', v.students], ['outcome', 'courses', 'Courses (Telusko playlists)', v.courses],
  ['outcome', 'units', 'Units', v.units], ['outcome', 'topics', 'Video topics', v.content.topics], ['outcome', 'telusko_videos', 'Distinct Telusko videos used', v.distinctTeluskoVideos],
  ['outcome', 'content_load_s', 'Seconds to load all content', v.content.seconds], ['outcome', 'quizzes', 'Quizzes', v.quizzes], ['outcome', 'questions', 'Questions', v.questions],
  ['outcome', 'signin_ok_first', 'Students signed in during the storm', li.ok], ['outcome', 'signin_timeout', 'Students whose sign-in timed out', li.fail],
  ['outcome', 'signins_per_s', 'Sign-ins per second', li.signInsPerSec], ['outcome', 'signin_retry_ok', 'Timed-out students signed in on retry', re.signedIn],
  ['outcome', 'catalogue_kb', 'Catalogue download per student (KB, compressed)', cat.avgKB],
  ['outcome', 'exam_submitted', 'Quizzes submitted', ex.submitted], ['outcome', 'exam_scores_correct', 'Scores matching the answers given', ex.scoreCorrect],
  ['outcome', 'exam_answers', 'Answers saved', ex.answers], ['outcome', 'exam_save_failed', 'Answer saves that failed', ex.saveFailed],
  ['outcome', 'exam_minutes_median', 'Median exam length (minutes)', ex.examMinutesMedian], ['outcome', 'exam_think_min_s', 'Fastest think time per question (s)', ex.thinkSec[0]],
  ['outcome', 'exam_think_max_s', 'Slowest think time per question (s)', ex.thinkSec[1]], ['outcome', 'avg_score', 'Average score (out of 100)', Number(v.avgScore)],
  ['outcome', 'watchers', 'Students who finished watching', w.watchers], ['outcome', 'watch_sec', 'Seconds of video each', w.watchSecEach],
  ['outcome', 'video_syncs', 'Progress syncs', w.syncs], ['outcome', 'video_sync_failed', 'Progress syncs that failed', w.syncFailed],
  ['outcome', 'avg_saved_sec', 'Average seconds saved per student', w.avgSavedSec],
  ['outcome', 'db_size_mb', 'Database size after the test (MB)', Number(v.dbSizeMB)], ['outcome', 'enrolments', 'Enrolments', v.enrolments],
  ['setup', 'cpu_threads', 'Logical CPU threads (i5-11300H laptop)', 8], ['setup', 'ram_gb', 'RAM (GB)', 24], ['setup', 'api_workers', 'API worker processes', 4],
  ['setup', 'db_buffer_gb', 'Database memory cache (GB)', 4], ['setup', 'sync_every_s', 'Video sync interval (s), as the real player', 12],
  ['setup', 'unread_every_s', 'Unread check interval (s)', 60], ['setup', 'presence_every_s', 'Presence ping interval (s)', 120],
].map(([group, key, label, value]) => ({ group, key, label, value }));

// the runs after the speed and cost fixes (results/after-fixes, after-fixes-2, shared-courses), when they exist
const tryR = (f, dir) => { try { return R(f, dir); } catch { return null; } };
const a1 = { login: tryR('scale-2-login.json', 'after-fixes'), enrol: tryR('scale-3-enrol.json', 'after-fixes') };
const a2 = { exam: tryR('scale-4-exam-10000-students.json', 'after-fixes-2'), retry: tryR('scale-3b-retry.json', 'after-fixes-2'), login: tryR('scale-2-login.json', 'after-fixes-2') };
const sh = tryR('scale-5-watch-10000-students.json', 'shared-courses');
if (a1.login && a2.exam && sh) {
  const shRows = Object.fromEntries(sh.rows.map((r) => [r.group, r]));
  const e2 = (g) => a2.exam.rows.find((r) => r.group === g);
  const catAfter = a1.enrol.rows.find((r) => r.group === 'catalogue');
  const bad = (r) => Object.entries(r.status).filter(([k]) => k === '0' || (Number(k) >= 400 && k !== '503')).reduce((x, [, c]) => x + c, 0);
  facts.push(
    ...[
      ['after', 'catalogue_kb_after', 'Catalogue download per student after paging (KB)', catAfter.avgKB],
      ['after', 'catalogue_failed_after', 'Catalogue requests that failed after paging', catAfter.err],
      ['after', 'signin_after_ok', 'Signed in during the rush, run 2', a1.login.ok], ['after', 'signin_after_fail', 'Timed out during the rush, run 2', a1.login.fail],
      ['after', 'signin_run3_ok', 'Signed in during the rush, run 3', a2.login.ok], ['after', 'signin_run3_fail', 'Timed out during the rush, run 3', a2.login.fail],
      ['after', 'retry_after_ok', 'Timed-out students who signed in on retry', a2.retry.signedIn], ['after', 'retry_after_s', 'Seconds the retry took for all of them', a2.retry.seconds],
      ['after', 'exam2_submitted', 'Quizzes submitted (budget setup)', a2.exam.submitted], ['after', 'exam2_scores_correct', 'Scores matching the answers given (budget setup)', a2.exam.scoreCorrect],
      ['after', 'exam2_errors', 'Failed quiz requests of every kind (budget setup)', a2.exam.rows.filter((r) => r.group !== 'health-probe').reduce((x, r) => x + bad(r), 0)],
      ['after', 'exam2_seconds', 'Seconds the quiz test took (budget setup)', a2.exam.seconds],
      ['after', 'exam2_save_p50_s', 'Typical answer save (s, budget setup)', +(e2('quiz-autosave').p50 / 1000).toFixed(2)],
      ['after', 'watch_shared_watchers', 'Students who finished watching (class courses)', sh.watchers], ['after', 'watch_shared_syncs', 'Progress syncs (class courses)', sh.syncs],
      ['after', 'watch_shared_busy', 'Syncs that met a busy reply (class courses)', shRows['video-sync'].status['503'] || 0],
      ['after', 'watch_shared_saved', 'Average seconds saved per student (class courses)', sh.avgSavedSec],
      ['after', 'watch_shared_open_failed', 'Students who could not open their course (class courses)', sh.courseOpenFailed],
      ['after', 'watch_shared_open_p50_s', 'Typical course open (s, class courses)', +(shRows['course-open'].p50 / 1000).toFixed(1)],
      ['budget', 'budget_workers', 'API workers (default)', 3], ['budget', 'budget_pool', 'Database connections per worker (default)', 20], ['budget', 'budget_db_cache_mb', 'Database cache (MB)', 512],
      ['budget', 'budget_api_mb', 'API memory when idle (MB, measured)', 265], ['budget', 'budget_db_mb', 'Database memory with a 512 MB cache (MB, measured)', 700],
      ['budget', 'budget_cost_low', 'Monthly estimate, low ($)', 9], ['budget', 'budget_cost_high', 'Monthly estimate, high ($)', 12], ['budget', 'budget_limit', 'Included usage and hard limit ($)', 20],
    ].map(([group, key, label, value]) => ({ group, key, label, value })),
  );
}

fs.mkdirSync(OUT, { recursive: true });
fs.writeFileSync(path.join(OUT, 'phases.csv'), csv(phases));
fs.writeFileSync(path.join(OUT, 'latency.csv'), csv(latency));
fs.writeFileSync(path.join(OUT, 'timeline.csv'), csv(timeline));
fs.writeFileSync(path.join(OUT, 'facts.csv'), csv(facts));
console.log(`phases ${phases.length}, latency ${latency.length}, timeline ${timeline.length}, facts ${facts.length} -> ${OUT}`);
console.log(csv(phases));
