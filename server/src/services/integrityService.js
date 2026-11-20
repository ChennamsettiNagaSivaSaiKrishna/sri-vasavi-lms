const db = require('../config/db');
const Test = require('../models/Test');
const { forbidden, notFound } = require('../utils/errors');
const { right, same: sameAnswer } = require('../utils/answerMatch');

// Exam integrity report for one quiz: puts everything the proctoring HUD recorded (focus-loss violations, camera check, photos) next to answer timing
// and answer similarity, and turns it into a short "needs review" list with the reasons spelled out. It flags; a person decides.
const MAX_FOR_PAIRS = 600;

const level = (points) => (points >= 6 ? 'High' : points >= 3 ? 'Medium' : points >= 1 ? 'Low' : 'Clear');

async function report(user, testId) {
  const t = await Test.owner(testId);
  if (!t || t.tenantId !== user.tenantId) throw notFound('Quiz not found');
  if (!(await require('./quizService').canManage(user, t))) throw forbidden('This quiz belongs to another faculty member', 'not_owner');
  const test = await db.one('SELECT id, title, duration_sec AS durationSec FROM tests WHERE id = ?', [testId]);
  const bank = await Test.bank(testId);
  const pp = require('./proctorPolicy'), pol = await pp.policy(user.tenantId), tmeta = await Test.findCached(testId), proctored = pp.isProctored(pol, tmeta), mode = pp.modeOf(pol, tmeta);

  const rows = await db.query(
    `SELECT a.id, a.student_id AS studentId, s.reg_id AS roll, s.name, a.paper, a.state, a.violations, a.cam_ok AS camOk, a.reason, a.score, a.total,
            UNIX_TIMESTAMP(a.started_at) AS startedAt, UNIX_TIMESTAMP(a.submitted_at) AS submittedAt,
            (SELECT GROUP_CONCAT(d.code ORDER BY d.code) FROM user_departments ud JOIN departments d ON d.id = ud.department_id WHERE ud.user_id = s.id) AS dept,
            (SELECT COUNT(*) FROM proctor_captures pc WHERE pc.attempt_id = a.id) AS captures,
            (SELECT COUNT(*) FROM proctor_events pe WHERE pe.attempt_id = a.id AND pe.kind = 'fullscreen_exit') AS fsExits,
            (SELECT COUNT(*) FROM proctor_events pe WHERE pe.attempt_id = a.id AND pe.kind = 'copy_attempt') AS copyTries
       FROM test_attempts a JOIN students s ON s.id = a.student_id WHERE a.test_id = ? AND a.counted = 1 AND a.submitted_at IS NOT NULL ORDER BY s.reg_id LIMIT 3000`, [testId]);
  // the on-device face checks: episodes per attempt, each with how long it lasted ("12s"); only a fully proctored quiz has any
  const faceBy = new Map();
  if (rows.length) {
    const ev = await db.query(`SELECT attempt_id AS id, kind, detail FROM proctor_events WHERE attempt_id IN (${rows.map(() => '?').join(',')}) AND kind LIKE 'face\_%'`, rows.map((r) => r.id));
    for (const e of ev) {
      const f = faceBy.get(e.id) || { none: { n: 0, sec: 0 }, multi: { n: 0, sec: 0 }, away: { n: 0, sec: 0 }, phone: { n: 0, sec: 0 }, weak: false, weakPhone: false };
      if (e.kind === 'face_weak') { if (e.detail === 'phone') f.weakPhone = true; else f.weak = true; }
      else { const k = e.kind.slice(5); if (f[k]) { f[k].n++; f[k].sec += parseInt(e.detail, 10) || 0; } }
      faceBy.set(e.id, f);
    }
  }
  const attempts = rows.map((r) => ({ ...r, paper: typeof r.paper === 'string' ? JSON.parse(r.paper) : r.paper, state: typeof r.state === 'string' ? JSON.parse(r.state) : r.state }));

  // each answer as the original option index per ORIGINAL question (the paper may be shuffled per student)
  const answers = attempts.map((a) => {
    const byQ = new Map();
    a.paper.forEach((p, i) => { const s = a.state[i]; byQ.set(p.qi, s && s.ans != null ? s.ans : null); });
    return byQ;
  });

  // pairs of students who gave the same WRONG answers on several questions: the classic copying signal
  const pairs = [];
  const flagged = new Map(); // attempt index -> pair partners
  if (attempts.length >= 2 && attempts.length <= MAX_FOR_PAIRS && bank.length >= 4) {
    for (let i = 0; i < attempts.length; i++) {
      for (let j = i + 1; j < attempts.length; j++) {
        let bothWrong = 0, sameWrong = 0, same = 0;
        for (let q = 0; q < bank.length; q++) {
          const x = answers[i].get(q), y = answers[j].get(q);
          if (x != null && x === y) same++;
          if (x != null && y != null && !right(bank[q], x) && !right(bank[q], y)) { bothWrong++; if (sameAnswer(bank[q], x, y)) sameWrong++; }
        }
        if (sameWrong >= 3 && bothWrong > 0 && sameWrong / bothWrong >= 0.6) {
          pairs.push({ a: { roll: attempts[i].roll, name: attempts[i].name }, b: { roll: attempts[j].roll, name: attempts[j].name }, sameWrong, identical: same, questions: bank.length });
          for (const [x, y] of [[i, j], [j, i]]) { if (!flagged.has(x)) flagged.set(x, []); flagged.get(x).push(attempts[y].roll); }
        }
      }
    }
  }

  const out = attempts.map((a, i) => {
    const flags = [];
    let points = 0;
    const total = Number(a.total) || bank.length || 1, pct = Math.round((Number(a.score) / total) * 100);
    const seconds = a.submittedAt && a.startedAt ? Math.max(0, a.submittedAt - a.startedAt) : null;
    if (a.violations >= 3 || a.reason === 'violations') { points += 4; flags.push(`${a.violations} focus-loss violations (auto-submitted)`); }
    else if (a.violations >= 1) { points += a.violations >= 2 ? 3 : 2; flags.push(`${a.violations} focus-loss violation${a.violations > 1 ? 's' : ''}`); }
    if (proctored && !a.camOk) { points += 2; flags.push('camera was not confirmed'); }
    if (Number(a.fsExits) > 0) { points += Math.min(2, Number(a.fsExits)); flags.push(`left fullscreen ${a.fsExits} time${a.fsExits > 1 ? 's' : ''}`); }
    if (Number(a.copyTries) > 0) { points += Math.min(2, Math.ceil(Number(a.copyTries) / 3)); flags.push(`tried to copy, paste or use the right-click menu ${a.copyTries} time${a.copyTries > 1 ? 's' : ''}`); }
    const fc = faceBy.get(a.id) || { none: { n: 0, sec: 0 }, multi: { n: 0, sec: 0 }, away: { n: 0, sec: 0 }, phone: { n: 0, sec: 0 }, weak: false, weakPhone: false };
    const times = (n) => (n === 1 ? 'once' : `${n} times`);
    if (fc.phone.n) { points += Math.min(4, fc.phone.n * 2); flags.push(`a phone was in view ${times(fc.phone.n)} (${fc.phone.sec} s in total)`); }
    if (fc.multi.n) { points += Math.min(4, fc.multi.n * 2); flags.push(`a second face was in view ${times(fc.multi.n)} (${fc.multi.sec} s in total)`); }
    if (fc.none.n) { points += Math.min(3, fc.none.n); flags.push(`face out of view ${times(fc.none.n)} (${fc.none.sec} s in total)`); }
    if (fc.away.n) { points += Math.min(2, Math.ceil(fc.away.n / 2)); flags.push(`looked away from the screen ${times(fc.away.n)} (${fc.away.sec} s in total)`); }
    if (fc.weak) flags.push('the face check could not run on this device, so only the basic presence check was used');
    if (fc.weakPhone) flags.push('the phone check could not run on this device');
    if (Number(a.captures) > 0) { points += Math.min(3, Number(a.captures)); flags.push(`${a.captures} proctoring photo${a.captures > 1 ? 's' : ''} taken`); }
    if (seconds != null && pct >= 75 && total >= 4 && seconds / total < 6) { points += 3; flags.push(`finished in ${Math.max(1, Math.round(seconds / 60))} min with ${pct}% (under 6 s per question)`); }
    if (flagged.has(i)) { points += 3; flags.push(`same wrong answers as ${[...new Set(flagged.get(i))].join(', ')}`); }
    return { attemptId: a.id, roll: a.roll, name: a.name, dept: a.dept || '', score: Number(a.score), total, percent: pct, minutes: seconds == null ? null : Math.round((seconds / 60) * 10) / 10,
      violations: a.violations, captures: Number(a.captures), camOk: !!a.camOk, reason: a.reason, points, risk: level(points), flags, face: fc };
  }).sort((x, y) => y.points - x.points || x.roll.localeCompare(y.roll));

  const avg = out.length ? Math.round(out.reduce((s, r) => s + r.percent, 0) / out.length) : 0;
  return {
    test: { id: test.id, title: test.title, questions: bank.length, proctorMode: mode },
    summary: { attempts: out.length, avgPercent: avg, needsReview: out.filter((r) => r.risk === 'High' || r.risk === 'Medium').length, high: out.filter((r) => r.risk === 'High').length, withViolations: out.filter((r) => r.violations > 0).length, similarPairs: pairs.length, pairsChecked: attempts.length <= MAX_FOR_PAIRS },
    rows: out, pairs,
  };
}

module.exports = { report };
