const Student = require('../models/Student');
const Achievement = require('../models/Achievement');
const certificateService = require('./certificateService');
const badgeEngine = require('./badgeEngine');

const MULTIPLIER = 1.5;
// Staff accounts have no XP row; every screen still gets a well-formed (zero) result instead of an error.
const EMPTY_XP = { current: 0, next: 100, level: 1, tier: 'Novice', streakDays: 0, bestStreak: 0, videos: 0, tests: 0, logins: 0, badges: 0 };
// Nothing stores a level-up: XP is only ever added. A student whose XP has passed the stored target therefore gets level, tier and target from the XP itself.
// Level n starts at 50 x n x (n - 1) XP (100, 300, 600, 1,000 ...). A stored level that still fits the XP (the demo seed) is kept as it is.
const TIER_AT = [[15, 'Grandmaster Scholar'], [8, 'Scholar'], [4, 'Apprentice'], [1, 'Novice']];
const levelFor = (xp) => { let n = 1; while (50 * (n + 1) * n <= xp) n++; return n; };
const settle = (r) => {
  if (!r || r.current < r.next) return r;
  const level = levelFor(r.current);
  return { ...r, level, tier: TIER_AT.find(([from]) => level >= from)[1], next: 50 * (level + 1) * level };
};
const xpOf = async (id) => settle(await Achievement.xp(id)) || EMPTY_XP;

async function overview(user) {
  const me = { id: user.id, tenantId: user.tenantId };
  await certificateService.syncIssued(me);
  const snap = await badgeEngine.snapshot(me); // levels are brought up to date first (and their XP paid), so the figures below include them
  const [xp, certificates] = await Promise.all([xpOf(user.id), Achievement.certificates(user.id)]);
  return {
    xp: { level: xp.level, tier: xp.tier, current: xp.current, next: xp.next, breakdown: { videos: xp.videos, tests: xp.tests, logins: xp.logins, badges: xp.badges } },
    streak: { days: xp.streakDays, best: xp.bestStreak, multiplier: MULTIPLIER },
    badges: snap ? snap.badges : [],
    certificates,
  };
}

// 52 full weeks (Sunday-start columns) ending today. Missing days are returned as zeros so the client only renders.
async function activity(user) {
  const today = new Date(); today.setUTCHours(0, 0, 0, 0);
  const start = new Date(today); start.setUTCDate(start.getUTCDate() - today.getUTCDay() - 51 * 7);
  const from = start.toISOString().slice(0, 10);
  const byDay = new Map((await Achievement.activity(user.id, from)).map((r) => [r.d, r]));
  const days = [];
  for (const d = new Date(start); d <= today; d.setUTCDate(d.getUTCDate() + 1)) {
    const key = d.toISOString().slice(0, 10), r = byDay.get(key);
    days.push({ date: key, login: r ? r.logins : 0, videoMin: r ? r.videoMin : 0, tests: r ? r.tests : 0 });
  }
  return { today: today.toISOString().slice(0, 10), days };
}

// The department leaderboard: everyone, a page at a time (the page asks for more as it is scrolled). Other students are masked server-side: anonymous names
// and their chosen badges never leave the API. The requester's own row keeps the real name plus an `anon` flag so the toggle can apply instantly in the UI.
// Ranks are fair: students with the same XP share a rank. `me` is always returned (with the requester's rank and badges), loaded page or not.
async function leaderboard(user, q = {}) {
  const me = await Student.summary(user.id);
  if (!me.departmentId) return { department: me.department, total: 0, offset: 0, rows: [], me: null };
  const limit = Math.max(1, Math.min(100, Number(q.limit) || 50)), offset = Math.max(0, Number(q.offset) || 0);
  const page = await Achievement.board(user.tenantId, me.departmentId, limit, offset);
  const [xp, shown] = await Promise.all([xpOf(user.id), badgeEngine.showcaseFor([...page.rows.map((r) => r.id), user.id])]);
  let rank = page.rows.length ? (offset === 0 ? 1 : await Achievement.rankOf(user.tenantId, me.departmentId, page.rows[0].xp)) : 0;
  const rows = page.rows.map((r, i) => {
    if (i > 0 && r.xp !== page.rows[i - 1].xp) rank = offset + i + 1;
    const mine = r.id === user.id, hidden = !mine && !!r.anon;
    return {
      rank, name: hidden ? `Anonymous Scholar #${(((offset + i) * 37 + 11) % 90) + 10}` : r.name, xp: r.xp, me: mine, hidden, anon: mine ? !!me.anonymous : undefined,
      badges: hidden ? [] : shown.get(r.id) || [],
    };
  });
  const mine = { rank: await Achievement.rankOf(user.tenantId, me.departmentId, xp.current), name: me.name, xp: xp.current, me: true, hidden: false, anon: !!me.anonymous, badges: shown.get(user.id) || [] };
  return { department: me.department, total: page.total, offset, rows, me: mine };
}

const badgesSeen = (user) => badgeEngine.markSeen(user);
const setShowcase = (user, keys) => badgeEngine.setShowcase(user, keys);

module.exports = { overview, activity, leaderboard, badgesSeen, setShowcase };
