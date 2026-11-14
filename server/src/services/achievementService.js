const Student = require('../models/Student');
const Achievement = require('../models/Achievement');
const certificateService = require('./certificateService');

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
  const [xp, badges, certificates] = await Promise.all([xpOf(user.id), Achievement.badges(user.id), Achievement.certificates(user.id)]);
  return {
    xp: { level: xp.level, tier: xp.tier, current: xp.current, next: xp.next, breakdown: { videos: xp.videos, tests: xp.tests, logins: xp.logins, badges: xp.badges } },
    streak: { days: xp.streakDays, best: xp.bestStreak, multiplier: MULTIPLIER },
    badges: badges.map((b) => ({ name: b.name, desc: b.description, icon: b.icon, tone: b.tone, earned: !!b.earned })),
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

// Other students are masked server-side: anonymous names never leave the API. The requester own row keeps the real name
// plus an `anon` flag so the toggle can apply instantly in the UI.
async function leaderboard(user) {
  const me = await Student.summary(user.id);
  if (!me.departmentId) return { department: me.department, rows: [] };
  const rows = await Achievement.board(user.tenantId, me.departmentId, 8);
  const out = rows.map((r, i) => {
    const mine = r.id === user.id;
    const hidden = !mine && !!r.anon;
    return { rank: i + 1, name: hidden ? `Anonymous Scholar #${((i * 37 + 11) % 90) + 10}` : r.name, xp: r.xp, me: mine, hidden, anon: mine ? !!me.anonymous : undefined };
  });
  if (!out.some((r) => r.me)) {
    const xp = await xpOf(user.id);
    out.push({ rank: await Achievement.rankOf(user.tenantId, me.departmentId, xp.current), name: me.name, xp: xp.current, me: true, hidden: false, anon: !!me.anonymous });
  }
  return { department: me.department, rows: out };
}

module.exports = { overview, activity, leaderboard };
