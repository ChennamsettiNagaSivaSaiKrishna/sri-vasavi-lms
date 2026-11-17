// The achievement badge engine: works out how far each student is on every badge, gives levels as they are reached, pays the XP, and tells the
// Achievements page what to draw (the filling glass for a badge not yet earned, the tier look for an earned one, and which unlocks are still to be shown).
//
// Everything is worked out from data the app already keeps; nothing is tracked just for badges. A level is only ever raised, never lowered.
// Runs: when the student opens Achievements (at most every 15 s), a few seconds after something that can earn a badge (an item or quiz finished,
// the first activity of a day, signing in), and once at start-up for students who already qualify (quietly: no XP, no celebration).
const db = require('../config/db');
const Achievement = require('../models/Achievement');
const Setting = require('../models/Setting');
const { BADGES, levelFor, xpForLevel, tierOf } = require('../config/badgeCatalog');
const { bad, forbidden } = require('../utils/errors');

const SNAPSHOT_MS = 15_000, SOON_MS = 2_500;
const clamp = (x) => Math.max(0, Math.min(1, x));

// Every number a badge can count, for one student, in a single round trip. Each line is one metric; the student id fills every `?`.
const METRICS = {
  streak:   "(SELECT COALESCE(GREATEST(best_streak, streak_days), 0) FROM student_xp WHERE student_id = ?)",
  videos:   "(SELECT COUNT(*) FROM item_progress ip JOIN topic_items ti ON ti.id = ip.item_id WHERE ip.student_id = ? AND ip.done = 1 AND ti.kind = 'video')",
  items:    "(SELECT COUNT(*) FROM item_progress WHERE student_id = ? AND done = 1)",
  kinds:    "(SELECT COUNT(DISTINCT ti.kind) FROM item_progress ip JOIN topic_items ti ON ti.id = ip.item_id WHERE ip.student_id = ? AND ip.done = 1)",
  topics:   "(SELECT COUNT(*) FROM topic_progress WHERE student_id = ? AND done = 1)",
  courses:  "(SELECT COUNT(*) FROM certificates WHERE student_id = ? AND path_id IS NULL)",
  paths:    "(SELECT COUNT(*) FROM certificates WHERE student_id = ? AND path_id IS NOT NULL)",
  notes:    "(SELECT COUNT(DISTINCT topic_id) FROM topic_notes WHERE student_id = ?)",
  feedback: "(SELECT COUNT(*) FROM topic_feedback WHERE student_id = ?)",
  present:  "(SELECT COUNT(*) FROM activity_days WHERE student_id = ? AND present = 1)",
  hours:    "(SELECT FLOOR(COALESCE(SUM(active_sec), 0) / 3600) FROM activity_days WHERE student_id = ?)",
  quizzes:  "(SELECT COUNT(*) FROM test_attempts WHERE student_id = ? AND submitted_at IS NOT NULL)",
  ace:      "(SELECT COUNT(*) FROM test_attempts WHERE student_id = ? AND counted = 1 AND submitted_at IS NOT NULL AND total > 0 AND 100 * score / total >= 85)",
  perfect:  "(SELECT COUNT(*) FROM test_attempts WHERE student_id = ? AND counted = 1 AND submitted_at IS NOT NULL AND total >= 5 AND score = total)",
  clean:    "(SELECT COUNT(*) FROM test_attempts WHERE student_id = ? AND counted = 1 AND submitted_at IS NOT NULL AND violations = 0)",
  // a retake that beat the best of the attempts before it by 20 points or more
  comeback: `(SELECT COUNT(*) FROM test_attempts a WHERE a.student_id = ? AND a.submitted_at IS NOT NULL AND a.attempt_no > 1 AND a.total > 0
              AND EXISTS (SELECT 1 FROM test_attempts b WHERE b.test_id = a.test_id AND b.student_id = a.student_id AND b.attempt_no < a.attempt_no AND b.submitted_at IS NOT NULL AND b.total > 0)
              AND 100 * a.score / a.total - (SELECT MAX(100 * b.score / b.total) FROM test_attempts b WHERE b.test_id = a.test_id AND b.student_id = a.student_id AND b.attempt_no < a.attempt_no AND b.submitted_at IS NOT NULL AND b.total > 0) >= 20)`,
  explore:  "(SELECT COUNT(DISTINCT c.department_id) FROM enrollments e JOIN courses c ON c.id = e.course_id WHERE e.student_id = ? AND c.deleted_at IS NULL AND c.department_id IS NOT NULL)",
};
const METRIC_KEYS = Object.keys(METRICS);

async function metrics(studentId, xp) {
  const row = await db.one(`SELECT ${METRIC_KEYS.map((k) => `${METRICS[k]} AS ${k}`).join(', ')}`, METRIC_KEYS.map((k) => (METRICS[k].match(/\?/g) || []).length).flatMap((n) => Array(n).fill(studentId)));
  const out = Object.fromEntries(METRIC_KEYS.map((k) => [k, Number(row[k]) || 0]));
  // reaching #1 in the department (a student with no XP yet is not "first")
  out.topRank = xp.department_id && xp.xp > 0 && (await Achievement.rankOf(xp.tenant_id, xp.department_id, xp.xp)) === 1 ? 1 : 0;
  return out;
}

// the badges table only mirrors names and icons: write the catalogue into it once per process
let catalogue = null;
function ensureCatalog() {
  if (!catalogue) catalogue = db.query(
    `INSERT INTO badges (id, name, descr, icon, tone) VALUES ${BADGES.map(() => '(?,?,?,?,?)').join(',')}
     ON DUPLICATE KEY UPDATE name = VALUES(name), descr = VALUES(descr), icon = VALUES(icon), tone = VALUES(tone)`, BADGES.flatMap((b) => [b.id, b.name, b.descr, b.icon, b.tone])).catch((e) => { catalogue = null; throw e; });
  return catalogue;
}

// what the page needs for one badge
function view(b, level, seen, value, pos = null) {
  const next = b.kind === 'once' ? (level >= 1 ? null : b.goal) : (level >= 18 ? null : b.T[level]);
  const prev = b.kind === 'once' || level === 0 ? 0 : b.T[level - 1];
  const t = tierOf(b, level), nt = b.kind === 'tiered' && level < 18 ? tierOf(b, level + 1) : null;
  return {
    id: b.id, key: b.key, name: b.name, desc: b.descr, icon: b.icon, tone: b.tone, kind: b.kind, unit: b.unit,
    level, earned: level >= 1, isNew: level > seen, value, next, maxed: next === null, pos: pos || null,
    pct: next === null ? 100 : Math.round(clamp((value - prev) / (next - prev)) * 100),
    tier: t ? t.tier : null, tierName: t ? t.tierName : null, step: t ? t.step : null, stepName: t ? t.stepName : null,
    nextName: nt ? `${nt.tierName} ${nt.stepName}` : null,
  };
}

const chain = new Map();   // studentId -> the evaluation in progress (they run one after another per student)
const recent = new Map();  // studentId -> { at, result }
const timers = new Map();

async function run(user, silent) {
  const xp = await db.one('SELECT tenant_id, department_id, xp FROM student_xp WHERE student_id = ?', [user.id]);
  if (!xp) return null; // staff have no XP and no badges
  await ensureCatalog();
  const m = await metrics(user.id, xp);
  const have = new Map((await db.query('SELECT badge_id AS id, level, seen_level AS seen, showcase FROM student_badges WHERE student_id = ?', [user.id])).map((r) => [r.id, { level: Number(r.level), seen: Number(r.seen), pos: r.showcase }]));
  let gainedXp = 0; const unlocked = [];
  for (const b of BADGES) {
    const now = levelFor(b, m[b.metric]), old = have.get(b.id) || { level: 0, seen: 0 };
    if (now > old.level) {
      const seen = silent ? now : old.seen;
      const r = have.has(b.id)
        ? await db.query('UPDATE student_badges SET level = ?, seen_level = ? WHERE student_id = ? AND badge_id = ? AND level < ?', [now, Math.max(seen, old.seen), user.id, b.id, now])
        : await db.query('INSERT IGNORE INTO student_badges (student_id, badge_id, level, seen_level) VALUES (?,?,?,?)', [user.id, b.id, now, seen]);
      if (r.affectedRows) {
        if (!silent) { for (let lv = old.level + 1; lv <= now; lv++) gainedXp += xpForLevel(b, lv); unlocked.push({ name: b.name, level: now }); }
        have.set(b.id, { level: now, seen: Math.max(seen, old.seen) });
      }
    }
  }
  if (gainedXp > 0) { await Achievement.addXp(user.id, gainedXp, 'xp_badges'); await Achievement.invalidateBoard(xp.tenant_id, xp.department_id).catch(() => {}); }
  const badges = BADGES.map((b) => { const h = have.get(b.id) || { level: 0, seen: 0 }; return view(b, h.level, h.seen, m[b.metric], h.pos); });
  return { badges, unlocked, gainedXp };
}

// Works out and records the badges. `silent` is for the start-up catch-up: levels are given but no XP and no celebration.
function evaluate(user, { silent = false } = {}) {
  const prev = chain.get(user.id) || Promise.resolve();
  const p = prev.catch(() => {}).then(() => run(user, silent)).then((res) => { if (res) recent.set(user.id, { at: Date.now(), result: res }); return res; });
  chain.set(user.id, p); p.finally(() => { if (chain.get(user.id) === p) chain.delete(user.id); }).catch(() => {});
  return p;
}

// For the Achievements page: a result at most 15 s old (several open tabs or quick refreshes share one calculation)
async function snapshot(user) {
  const r = recent.get(user.id);
  if (r && Date.now() - r.at < SNAPSHOT_MS) return r.result;
  return evaluate(user);
}

// Something that can earn a badge just happened: check in a moment (several events in a row are one check). Never throws; never delays the request.
function soon(user) {
  if (!user || !user.id) return;
  clearTimeout(timers.get(user.id));
  const t = setTimeout(() => { timers.delete(user.id); recent.delete(user.id); evaluate({ id: user.id, tenantId: user.tenantId }).catch(() => {}); }, SOON_MS);
  t.unref(); timers.set(user.id, t);
}

// The student has watched the unlock(s): the pop will not play again
async function markSeen(user) {
  await db.query('UPDATE student_badges SET seen_level = level WHERE student_id = ?', [user.id]);
  const r = recent.get(user.id); if (r) r.result.badges.forEach((b) => { b.isNew = false; });
  return { ok: true };
}

// ---- the badges a student shows next to their name ----
const MAX_SHOWCASE = 5;
const BY_KEY = new Map(BADGES.map((b) => [b.key, b]));

// Saves the student's choice: at most 5 badges they have actually earned, in the order given. Anything else is refused.
async function setShowcase(user, rawKeys) {
  if (!Array.isArray(rawKeys)) throw bad('Send the list of badges to show', 'validation');
  const keys = rawKeys.map((k) => String(k));
  if (keys.length > MAX_SHOWCASE) throw bad(`You can show up to ${MAX_SHOWCASE} badges`, 'validation');
  if (new Set(keys).size !== keys.length) throw bad('A badge can be chosen once', 'validation');
  if (keys.some((k) => !BY_KEY.has(k))) throw bad('Unknown badge', 'validation');
  const earned = new Set((await db.query('SELECT badge_id AS id FROM student_badges WHERE student_id = ? AND level >= 1', [user.id])).map((r) => r.id));
  const notYet = keys.find((k) => !earned.has(BY_KEY.get(k).id));
  if (notYet) throw forbidden(`${BY_KEY.get(notYet).name} is not earned yet, so it cannot be shown`, 'not_earned');
  await db.tx(async (t) => {
    await t.query('UPDATE student_badges SET showcase = NULL WHERE student_id = ?', [user.id]);
    for (let i = 0; i < keys.length; i++) await t.query('UPDATE student_badges SET showcase = ? WHERE student_id = ? AND badge_id = ?', [i + 1, user.id, BY_KEY.get(keys[i]).id]);
  });
  recent.delete(user.id);
  return { ok: true, keys };
}

// The chosen badges of many students at once (a page of the leaderboard): Map studentId -> [{ key, name, icon, tone, kind, tier, tierName, stepName, level }] in the student's order
async function showcaseFor(studentIds) {
  const out = new Map();
  if (!studentIds.length) return out;
  const ids = BADGES.map((b) => [b.id, b]);
  const byId = new Map(ids);
  const rows = await db.query(`SELECT student_id AS sid, badge_id AS bid, level FROM student_badges WHERE showcase IS NOT NULL AND level >= 1 AND student_id IN (${studentIds.map(() => '?').join(',')}) ORDER BY student_id, showcase`, studentIds);
  for (const r of rows) {
    const b = byId.get(r.bid); if (!b) continue;
    const t = tierOf(b, Number(r.level));
    const list = out.get(r.sid) || []; if (list.length >= MAX_SHOWCASE) continue;
    list.push({ key: b.key, name: b.name, icon: b.icon, tone: b.tone, kind: b.kind, level: Number(r.level), tier: t ? t.tier : null, tierName: t ? t.tierName : null, stepName: t ? t.stepName : null });
    out.set(r.sid, list);
  }
  return out;
}

// Start-up catch-up, once per college: students who already qualify get their levels quietly (no XP, no pop), so nobody starts from zero
async function backfill() {
  for (const t of await db.query('SELECT id FROM tenants')) {
    if ((await Setting.all(t.id)).badges_backfilled) continue;
    const ids = (await db.query('SELECT student_id AS id FROM student_xp WHERE tenant_id = ?', [t.id])).map((r) => r.id);
    for (const id of ids) { await evaluate({ id, tenantId: t.id }, { silent: true }).catch(() => {}); recent.delete(id); }
    await Setting.set(t.id, { badges_backfilled: 1 });
  }
}
function startBackfill() {
  const t = setTimeout(() => backfill().catch((e) => console.error('badge catch-up failed:', e.message)), 45_000);
  t.unref();
}

module.exports = { evaluate, snapshot, soon, markSeen, setShowcase, showcaseFor, MAX_SHOWCASE, backfill, startBackfill, ensureCatalog, METRICS };
