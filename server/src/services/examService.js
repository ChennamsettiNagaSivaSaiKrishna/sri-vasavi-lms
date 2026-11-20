const db = require('../config/db');
const Test = require('../models/Test');
const Attempt = require('../models/Attempt');
const Student = require('../models/Student');
const Setting = require('../models/Setting');
const badgeEngine = require('./badgeEngine');
const Achievement = require('../models/Achievement');
const progressService = require('./progressService');
const { mulberry32, hashStr, shuffle } = require('../utils/prng');
const { bad, conflict, forbidden, notFound } = require('../utils/errors');

const MAX_VIOLATIONS = 3;
const GRACE_MS = 5000;     // network slack on the server-authoritative deadline
const XP_PER_MARK = 15;    // 10 base x 1.5 streak multiplier
// The open exam page pings every few seconds. Coming back to an open attempt after no ping for the admin's "seconds away" limit (Global Parameters) means the
// student left the exam page (closed it, opened another page, shut the browser) and counts as a violation, like leaving the tab. A quick reload is shorter and costs nothing.
const proctorPolicy = require('./proctorPolicy');
const { right, MAX_TYPED } = require('../utils/answerMatch');
const awayMs = async (tenantId) => Number((await Setting.all(tenantId)).exam_away_seconds) * 1000;

// An attempt ends when its time is up or when the quiz closes (the faculty's last date and time), whichever comes first.
const endsAt = (a, test) => { const own = a.startedAt + test.durationSec * 1000; return test.closesAt ? Math.min(own, Number(test.closesAt)) : own; };

// Per-student randomisation: seeded by student + test, so every reload of the same attempt keeps the same order.
// `opts` lists the ORIGINAL option indexes in the order shown; an answer is stored as the original index, so grading is the same whatever the order.
function buildPaper(studentId, testId, bank, test = {}, attemptNo = 1) {
  const rnd = mulberry32(hashStr(attemptNo > 1 ? `${studentId}:${testId}:${attemptNo}` : `${studentId}:${testId}`)); // a retake gets its own order
  const order = (n) => Array.from({ length: n }, (_, i) => i);
  const inOrder = test.shuffleQuestions === 0 || test.shuffleQuestions === false;
  // "N questions for each student": a random N of the bank, drawn from this student's and this attempt's own seed (so a reload gives the same paper, another
  // student or another attempt a different one). Kept in the bank's order when question shuffling is off.
  const per = Number(test.questionsPerStudent);
  const picked = per > 0 && per < bank.length ? shuffle(order(bank.length), rnd).slice(0, per) : null;
  const questions = picked ? (inOrder ? picked.sort((a, b) => a - b) : picked) : inOrder ? order(bank.length) : shuffle(order(bank.length), rnd);
  // true / false keeps True first; a typed answer has no options (t: 1 marks it, so a saved answer is checked as text)
  return questions.map((qi) => {
    const b = bank[qi], kind = b.kind || 'mcq';
    if (kind === 'typed') return { qi, opts: [], t: 1 };
    return { qi, opts: test.shuffleOptions && kind === 'mcq' ? shuffle(order(b.options.length), rnd) : order(b.options.length) };
  });
}

function validState(state, paper) {
  if (!Array.isArray(state) || state.length !== paper.length) return false;
  return state.every((s, i) => s && typeof s.flag === 'boolean' && typeof s.seen === 'boolean' && (s.ans === null || (paper[i].t
    ? typeof s.ans === 'string' && s.ans.length <= MAX_TYPED
    : Number.isInteger(s.ans) && s.ans >= 0 && s.ans < paper[i].opts.length)));
}

function grade(state, paper, bank) {
  return state.reduce((n, s, i) => n + (s && right(bank[paper[i].qi], paper[i].t && typeof s.ans === 'string' && !s.ans.trim() ? null : s.ans) ? 1 : 0), 0);
}

// Answers are never sent: the client receives question text and options only.
// The browser gets the questions of the student's own paper only (the others stay null, so the positions in `paper` still point at the right place):
// with a random pick from a big bank nobody can read the rest of it from the network.
const publicBank = (bank, paper) => { const mine = paper ? new Set(paper.map((p) => p.qi)) : null; return bank.map((b, i) => (mine && !mine.has(i) ? null : { q: b.q, options: b.kind === 'typed' ? [] : b.options, kind: b.kind || 'mcq' })); };

async function present(attempt, test, bank) {
  const base = { id: attempt.id, testId: attempt.testId, attemptNo: attempt.attemptNo, startedAt: attempt.startedAt, serverNow: attempt.serverNow, durationSec: test.durationSec, minSubmitSec: test.minSubmitSec, cur: attempt.cur,
    violations: attempt.violations, camOk: attempt.camOk, maxViolations: MAX_VIOLATIONS, submitted: !!attempt.submittedAt };
  if (attempt.submittedAt) {
    // a retake earns XP only for the marks above the best earlier score
    const earlier = attempt.attemptNo > 1 ? await Attempt.bestBefore(attempt.testId, attempt.studentId, attempt.attemptNo) : 0;
    return { ...base, result: { score: attempt.score, total: attempt.total, reason: attempt.reason, startedAt: attempt.startedAt, submittedAt: attempt.submittedAt, violations: attempt.violations, xp: Math.max(0, attempt.score - earlier) * XP_PER_MARK, attemptNo: attempt.attemptNo } };
  }
  return { ...base, paper: attempt.paper, state: attempt.state, bank: publicBank(bank, attempt.paper) };
}

async function finalize(user, attempt, test, reason, state) {
  const bank = await Test.bank(test.id);
  const finalState = validState(state, attempt.paper) ? state : attempt.state;
  const score = grade(finalState, attempt.paper, bank);
  const r = await Attempt.finalize(attempt.id, score, finalState.length, reason, finalState);
  if (r.affectedRows) { // only the winner of a concurrent submit awards XP
    const gain = Math.max(0, score - (attempt.attemptNo > 1 ? await Attempt.bestBefore(test.id, user.id, attempt.attemptNo) : 0)); // XP only for marks above the best earlier attempt
    await Attempt.recount(test.id, user.id); // the best attempt is the one every report counts
    const me = await Student.summary(user.id);
    await Promise.all([Achievement.addXp(user.id, gain * XP_PER_MARK, 'xp_tests'), Achievement.addTestActivity(user.id), Achievement.invalidateBoard(user.tenantId, me.departmentId)]);
    await progressService.onQuizSubmitted(user, test.id).catch(() => {}); // the quiz item inside a course topic is now done
    badgeEngine.soon(user); // a quiz was submitted: check the badges in a moment
  }
  return Attempt.byId(attempt.id);
}

async function loadOwned(user, attemptId) {
  const attempt = await Attempt.byId(attemptId);
  if (!attempt || attempt.studentId !== user.id) throw notFound('Attempt not found');
  const test = await Test.findCached(attempt.testId);
  return { attempt, test };
}

// Lazily closes attempts whose server deadline has passed (covers closed tabs and dropped connections).
async function expireIfNeeded(user, attempt, test) {
  if (!attempt.submittedAt && attempt.serverNow > endsAt(attempt, test) + GRACE_MS) return finalize(user, attempt, test, 'time');
  return attempt;
}

// An open attempt is being opened again: if the student was gone for a while, record it (three violations submit the paper). Returns the attempt as it now is,
// and how long they were away when that cost a violation.
async function welcomeBack(user, attempt, test) {
  if (attempt.submittedAt) return { attempt, away: 0 };
  const away = await Attempt.returned(attempt.id, await awayMs(user.tenantId), 'left the exam page');
  if (!away) return { attempt, away: 0 };
  attempt = await Attempt.byId(attempt.id);
  if (attempt.violations >= MAX_VIOLATIONS) attempt = await finalize(user, attempt, test, 'violations');
  return { attempt, away };
}

// What the exam page is sent: the attempt, and (when coming back cost a violation) how long they were away.
async function resumed(user, attempt, test) {
  attempt = await expireIfNeeded(user, attempt, test);
  const back = await welcomeBack(user, attempt, test);
  const out = await present(back.attempt, test, back.attempt.submittedAt ? [] : await Test.bank(test.id));
  return back.away ? { ...out, away: { sec: Math.round(back.away / 1000) } } : out;
}

async function start(user, testId, camOk) {
  const test = await Test.findForStudent(user.id, testId);
  if (!test) throw notFound('Test not found');
  let attempt = await Attempt.find(testId, user.id);
  const used = Number(test.attemptsUsed), allowed = Number(test.attemptsAllowed);
  // a first attempt, or the next one once the last is submitted and the student still has attempts left (the quiz's limit + any extra staff gave them)
  if (!attempt || (attempt.submittedAt && used < allowed)) {
    if (test.status !== 'live') throw forbidden('This test is not open', 'test_closed');
    const bank = await Test.bank(testId);
    if (!bank.length) throw conflict('This test has no questions yet', 'empty_bank');
    const pol = await proctorPolicy.policy(user.tenantId);
    if (proctorPolicy.isProctored(pol, test) && pol.cameraRequired && !camOk) throw forbidden('This quiz needs your camera. Allow camera access and try again.', 'camera_required');
    const paper = buildPaper(user.id, testId, bank, test, used + 1);
    const state = paper.map((_, i) => ({ ans: null, flag: false, seen: i === 0 }));
    await Attempt.create(testId, user.id, paper, state, !!camOk, allowed);
    attempt = await Attempt.find(testId, user.id);
    if (!attempt) throw forbidden('You have no attempts left for this quiz. Ask your faculty if you need another.', 'no_attempts');
  }
  return resumed(user, attempt, test);
}

// Opening the exam page again. An open attempt is handed over only after the "were you away?" check above.
async function current(user, testId) {
  const test = await Test.findForStudent(user.id, testId);
  if (!test) throw notFound('Test not found');
  const attempt = await Attempt.find(testId, user.id);
  if (!attempt) return null;
  return resumed(user, attempt, test);
}

// The exam page is still open. Also ends an attempt whose time is up even if the page never noticed.
async function ping(user, attemptId) {
  let { attempt, test } = await loadOwned(user, attemptId);
  if (!attempt.submittedAt) attempt = await expireIfNeeded(user, attempt, test);
  if (attempt.submittedAt) return { submitted: true, result: (await present(attempt, test, [])).result };
  await Attempt.touch(attemptId);
  return { ok: true };
}

async function save(user, attemptId, state, cur) {
  let { attempt, test } = await loadOwned(user, attemptId);
  if (attempt.submittedAt) throw conflict('Already submitted', 'already_submitted');
  attempt = await expireIfNeeded(user, attempt, test);
  if (attempt.submittedAt) return { submitted: true, result: (await present(attempt, test, [])).result };
  if (!validState(state, attempt.paper)) throw bad('Invalid answer state', 'validation');
  await Attempt.save(attemptId, state, Math.max(0, Math.min(Number(cur) | 0, state.length - 1)));
  return { savedAt: Date.now() };
}

async function violation(user, attemptId, why) {
  let { attempt, test } = await loadOwned(user, attemptId);
  if (attempt.submittedAt) return { violations: attempt.violations, submitted: true, result: (await present(attempt, test, [])).result };
  await Attempt.addViolation(attemptId, why || 'window lost focus');
  attempt = await Attempt.byId(attemptId);
  if (attempt.violations >= MAX_VIOLATIONS) {
    const done = await finalize(user, attempt, test, 'violations');
    return { violations: done.violations, submitted: true, result: (await present(done, test, [])).result };
  }
  return { violations: attempt.violations, submitted: false };
}

// Things the exam page noticed that are not violations: left fullscreen, tried to copy / paste / open the right-click menu, and the on-device face checks (no face, another
// face, looking away, a phone in view: one event per episode with how long it lasted, e.g. "12s"; face_weak = a camera check could not run on this device, its detail says
// which: "face" or "phone"). Recorded ONLY for a quiz with
// full proctoring (warnings-only and plain quizzes keep nothing), at most 40 a attempt (and 60 face episodes), so nobody can fill the database.
const FACE_KINDS = { face_none: 'none', face_multi: 'multi', face_away: 'away', face_phone: 'phone' };
const EVENT_KINDS = new Set(['fullscreen_exit', 'copy_attempt', 'face_weak', ...Object.keys(FACE_KINDS)]);
const MAX_EVENTS = 40, MAX_FACE_EVENTS = 60;
async function event(user, attemptId, kind, detail) {
  if (!EVENT_KINDS.has(kind)) throw bad('Unknown event', 'validation');
  const { attempt, test } = await loadOwned(user, attemptId);
  if (attempt.submittedAt) return { logged: false };
  const pol = await proctorPolicy.policy(user.tenantId);
  if (!proctorPolicy.isFull(pol, test)) return { logged: false };
  const face = kind.startsWith('face_'), rules = proctorPolicy.rulesFor(pol, test); // the quiz may switch a check off for itself
  if (FACE_KINDS[kind] && !rules.face[FACE_KINDS[kind]].on) return { logged: false }; // that check is switched off
  if (kind === 'face_weak' && !Object.values(rules.face).some((f) => f.on)) return { logged: false };
  const { n } = await db.one(`SELECT COUNT(*) AS n FROM proctor_events WHERE attempt_id = ? AND kind ${face ? 'LIKE' : 'NOT LIKE'} 'face\\_%' AND kind <> 'violation'`, [attemptId]);
  if (Number(n) >= (face ? MAX_FACE_EVENTS : MAX_EVENTS)) return { logged: false };
  if (kind === 'face_weak') { // said once for each check that could not run
    detail = detail === 'phone' ? 'phone' : 'face';
    if (Number((await db.one("SELECT COUNT(*) AS n FROM proctor_events WHERE attempt_id = ? AND kind = 'face_weak' AND detail = ?", [attemptId, detail])).n)) return { logged: false };
  }
  await Attempt.logEvent(attemptId, kind, detail);
  return { logged: true };
}

async function submit(user, attemptId, state) {
  let { attempt, test } = await loadOwned(user, attemptId);
  if (attempt.submittedAt) return { submitted: true, result: (await present(attempt, test, [])).result };
  const elapsed = (attempt.serverNow - attempt.startedAt) / 1000;
  let reason = 'manual';
  if (attempt.serverNow >= endsAt(attempt, test) - 1000) reason = 'time';
  else if (attempt.violations >= MAX_VIOLATIONS) reason = 'violations';
  else if (elapsed < test.minSubmitSec) throw forbidden(`Submit unlocks after ${test.minSubmitSec}s`, 'submit_locked');
  attempt = await finalize(user, attempt, test, reason, state);
  return { submitted: true, result: (await present(attempt, test, [])).result };
}

async function reset(user, testId) {
  await Attempt.remove(testId, user.id);
}

module.exports = { start, current, ping, save, violation, event, submit, reset, MAX_VIOLATIONS };
