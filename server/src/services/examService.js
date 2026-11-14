const Test = require('../models/Test');
const Attempt = require('../models/Attempt');
const Student = require('../models/Student');
const Achievement = require('../models/Achievement');
const progressService = require('./progressService');
const { mulberry32, hashStr, shuffle } = require('../utils/prng');
const { bad, conflict, forbidden, notFound } = require('../utils/errors');

const MAX_VIOLATIONS = 3;
const GRACE_MS = 5000;     // network slack on the server-authoritative deadline
const XP_PER_MARK = 15;    // 10 base x 1.5 streak multiplier

// An attempt ends when its time is up or when the quiz closes (the faculty's last date and time), whichever comes first.
const endsAt = (a, test) => { const own = a.startedAt + test.durationSec * 1000; return test.closesAt ? Math.min(own, Number(test.closesAt)) : own; };

// Per-student randomisation: seeded by student + test, so every reload of the same attempt keeps the same order.
// `opts` lists the ORIGINAL option indexes in the order shown; an answer is stored as the original index, so grading is the same whatever the order.
function buildPaper(studentId, testId, bank, test = {}) {
  const rnd = mulberry32(hashStr(`${studentId}:${testId}`));
  const order = (n) => Array.from({ length: n }, (_, i) => i);
  const questions = test.shuffleQuestions === 0 || test.shuffleQuestions === false ? order(bank.length) : shuffle(order(bank.length), rnd);
  return questions.map((qi) => ({ qi, opts: test.shuffleOptions ? shuffle(order(bank[qi].options.length), rnd) : order(bank[qi].options.length) }));
}

function validState(state, paper) {
  if (!Array.isArray(state) || state.length !== paper.length) return false;
  return state.every((s, i) => s && typeof s.flag === 'boolean' && typeof s.seen === 'boolean' && (s.ans === null || (Number.isInteger(s.ans) && s.ans >= 0 && s.ans < paper[i].opts.length)));
}

function grade(state, paper, bank) {
  return state.reduce((n, s, i) => n + (s.ans != null && s.ans === bank[paper[i].qi].answer ? 1 : 0), 0);
}

// Answers are never sent: the client receives question text and options only.
const publicBank = (bank) => bank.map(({ q, options }) => ({ q, options }));

async function present(attempt, test, bank) {
  const base = { id: attempt.id, testId: attempt.testId, startedAt: attempt.startedAt, serverNow: attempt.serverNow, durationSec: test.durationSec, minSubmitSec: test.minSubmitSec, cur: attempt.cur,
    violations: attempt.violations, camOk: attempt.camOk, maxViolations: MAX_VIOLATIONS, submitted: !!attempt.submittedAt };
  if (attempt.submittedAt) return { ...base, result: { score: attempt.score, total: attempt.total, reason: attempt.reason, startedAt: attempt.startedAt, submittedAt: attempt.submittedAt, violations: attempt.violations, xp: attempt.score * XP_PER_MARK } };
  return { ...base, paper: attempt.paper, state: attempt.state, bank: publicBank(bank) };
}

async function finalize(user, attempt, test, reason, state) {
  const bank = await Test.bank(test.id);
  const finalState = validState(state, attempt.paper) ? state : attempt.state;
  const score = grade(finalState, attempt.paper, bank);
  const r = await Attempt.finalize(attempt.id, score, finalState.length, reason, finalState);
  if (r.affectedRows) { // only the winner of a concurrent submit awards XP
    const me = await Student.summary(user.id);
    await Promise.all([Achievement.addXp(user.id, score * XP_PER_MARK, 'xp_tests'), Achievement.addTestActivity(user.id), Achievement.invalidateBoard(user.tenantId, me.departmentId)]);
    await progressService.onQuizSubmitted(user, test.id).catch(() => {}); // the quiz item inside a course topic is now done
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

async function start(user, testId, camOk) {
  const test = await Test.findForStudent(user.id, testId);
  if (!test) throw notFound('Test not found');
  let attempt = await Attempt.find(testId, user.id);
  if (!attempt) {
    if (test.status !== 'live') throw forbidden('This test is not open', 'test_closed');
    const bank = await Test.bank(testId);
    if (!bank.length) throw conflict('This test has no questions yet', 'empty_bank');
    const paper = buildPaper(user.id, testId, bank, test);
    const state = paper.map((_, i) => ({ ans: null, flag: false, seen: i === 0 }));
    await Attempt.create(testId, user.id, paper, state, !!camOk);
    attempt = await Attempt.find(testId, user.id);
  }
  attempt = await expireIfNeeded(user, attempt, test);
  return present(attempt, test, attempt.submittedAt ? [] : await Test.bank(testId));
}

async function current(user, testId) {
  const test = await Test.findForStudent(user.id, testId);
  if (!test) throw notFound('Test not found');
  let attempt = await Attempt.find(testId, user.id);
  if (!attempt) return null;
  attempt = await expireIfNeeded(user, attempt, test);
  return present(attempt, test, attempt.submittedAt ? [] : await Test.bank(testId));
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

module.exports = { start, current, save, violation, submit, reset, MAX_VIOLATIONS };
