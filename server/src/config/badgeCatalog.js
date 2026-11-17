// The achievement badges: what each one is, what it counts, and when each level is reached. This file is the single source of truth; the
// `badges` table only mirrors names and icons (see badgeEngine.ensureCatalog) so older code that lists them keeps working.
//
// Two kinds:
//   tiered: a ladder of 18 levels. Bronze I, II, III, Silver I ... Legendary III (6 tiers x 3 levels). T[i] is the value of the metric
//           that reaches level i + 1. Reaching a level never goes back, even if the metric later falls (a streak that ends).
//   once:   earned a single time when the metric reaches `goal`.
// `metric` names a number worked out from data the app already keeps (see badgeEngine.METRICS).

const TIERS = ['Bronze', 'Silver', 'Gold', 'Platinum', 'Diamond', 'Legendary'];
const ROMAN = ['I', 'II', 'III'];

// XP given for reaching each step of a tiered ladder (per level, by tier) and for a one-time badge
const TIER_XP = [25, 40, 60, 90, 130, 200];
const ONCE_XP = 50;

const BADGES = [
  { id: 1,  key: 'first_light',   name: 'First Light',       icon: 'sparkles',  tone: '#f2a541', kind: 'once',   metric: 'topics',   goal: 1, unit: 'topics',          descr: 'Complete your first topic' },
  { id: 2,  key: 'unskippable',   name: 'Unskippable',       icon: 'video',     tone: '#8e7cf0', kind: 'tiered', metric: 'videos',   unit: 'videos watched',    descr: 'Watch videos to the required level', T: [5, 10, 20, 35, 50, 75, 100, 150, 200, 300, 400, 500, 650, 800, 1000, 1250, 1500, 2000] },
  { id: 3,  key: 'streak_keeper', name: 'Streak Keeper',     icon: 'flame',     tone: '#ee6b4d', kind: 'tiered', metric: 'streak',   unit: 'days in a row',     descr: 'Keep your learning streak going', T: [3, 5, 7, 10, 14, 21, 30, 45, 60, 90, 120, 150, 200, 250, 300, 330, 365, 400] },
  { id: 4,  key: 'clean_proctor', name: 'Clean Proctor',     icon: 'shield',    tone: '#3fae8c', kind: 'tiered', metric: 'clean',    unit: 'clean exams',       descr: 'Finish exams with zero violations', T: [1, 2, 3, 5, 7, 10, 15, 20, 25, 30, 40, 50, 60, 75, 90, 100, 125, 150] },
  { id: 5,  key: 'course_finisher', name: 'Course Finisher', icon: 'award',     tone: '#e2a33a', kind: 'tiered', metric: 'courses',  unit: 'courses finished',  descr: 'Finish whole courses', T: [1, 2, 3, 4, 5, 6, 8, 10, 12, 15, 18, 21, 24, 28, 32, 36, 40, 45] },
  { id: 6,  key: 'top_dept',      name: 'Top of Department', icon: 'trophy',    tone: '#d9a441', kind: 'once',   metric: 'topRank',  goal: 1, unit: 'time at #1',      descr: 'Reach #1 on your department leaderboard' },
  { id: 7,  key: 'first_steps',   name: 'First Steps',       icon: 'play',      tone: '#2f9fd0', kind: 'once',   metric: 'items',    goal: 1, unit: 'items',           descr: 'Finish your first item' },
  { id: 8,  key: 'perfect_score', name: 'Perfect Score',     icon: 'star',      tone: '#b03ab5', kind: 'tiered', metric: 'perfect',  unit: 'perfect quizzes',   descr: '100% in a quiz of 5 or more questions', T: [1, 2, 3, 4, 6, 8, 10, 13, 16, 20, 25, 30, 40, 50, 60, 75, 90, 100] },
  { id: 9,  key: 'quiz_starter',  name: 'Quiz Starter',      icon: 'clipboard', tone: '#5b6fd6', kind: 'once',   metric: 'quizzes',  goal: 1, unit: 'quizzes',         descr: 'Submit your first quiz' },
  { id: 10, key: 'quiz_ace',      name: 'Quiz Ace',          icon: 'target',    tone: '#1f9d55', kind: 'tiered', metric: 'ace',      unit: 'quizzes at 85%+',   descr: 'Score 85% or more in quizzes', T: [1, 2, 3, 5, 7, 10, 15, 20, 30, 40, 50, 65, 80, 100, 125, 150, 200, 250] },
  { id: 11, key: 'always_present', name: 'Always Present',   icon: 'check',     tone: '#0e8f8f', kind: 'tiered', metric: 'present',  unit: 'days present',      descr: 'Be present on college days', T: [5, 10, 20, 30, 45, 60, 90, 120, 150, 200, 250, 300, 350, 400, 450, 500, 600, 700] },
  { id: 12, key: 'note_taker',    name: 'Note Taker',        icon: 'notes',     tone: '#c98a06', kind: 'tiered', metric: 'notes',    unit: 'topics with notes', descr: 'Write your own notes while you learn', T: [1, 3, 5, 10, 15, 20, 30, 40, 50, 75, 100, 125, 150, 200, 250, 300, 400, 500] },
  { id: 13, key: 'helpful_voice', name: 'Helpful Voice',     icon: 'megaphone', tone: '#d6336c', kind: 'tiered', metric: 'feedback', unit: 'topics rated',      descr: 'Rate topics to help your faculty', T: [1, 3, 5, 8, 12, 16, 20, 30, 40, 50, 65, 80, 100, 125, 150, 200, 250, 300] },
  { id: 14, key: 'video_marathon', name: 'Video Marathon',   icon: 'clock',     tone: '#7a5c3e', kind: 'tiered', metric: 'hours',    unit: 'hours watched',     descr: 'Hours of verified video watching', T: [1, 2, 3, 5, 8, 12, 20, 30, 40, 50, 75, 100, 125, 150, 200, 250, 300, 400] },
  { id: 15, key: 'path_walker',   name: 'Path Walker',       icon: 'flag',      tone: '#2f6fdb', kind: 'once',   metric: 'paths',    goal: 1, unit: 'paths',           descr: 'Complete a learning path' },
  { id: 16, key: 'comeback_kid',  name: 'Comeback Kid',      icon: 'rotate',    tone: '#e0662a', kind: 'once',   metric: 'comeback', goal: 1, unit: 'comebacks',       descr: 'Beat your own earlier quiz score by 20 points or more on a retake' },
  { id: 17, key: 'explorer',      name: 'Explorer',          icon: 'network',   tone: '#3d6a7a', kind: 'once',   metric: 'explore',  goal: 3, unit: 'departments',     descr: 'Enrol in courses from 3 different departments' },
  { id: 18, key: 'all_rounder',   name: 'All-Rounder',       icon: 'layers',    tone: '#8f2a3c', kind: 'once',   metric: 'kinds',    goal: 4, unit: 'kinds of item',   descr: 'Finish items of 4 different kinds (video, material, note, assignment, quiz)' },
];

// the level a metric value has reached: 0 (none) up to 18 for a tiered badge, 0 or 1 for a one-time badge
function levelFor(b, value) {
  const v = Number(value) || 0;
  if (b.kind === 'once') return v >= b.goal ? 1 : 0;
  let lv = 0;
  for (const t of b.T) { if (v >= t) lv++; else break; }
  return lv;
}

// XP for reaching `level` (1-based) of badge b
const xpForLevel = (b, level) => (b.kind === 'once' ? ONCE_XP : TIER_XP[Math.floor((level - 1) / 3)]);

// the look of a level: { tier: 0..5, tierName, step: 1..3 } (null for a one-time badge, which has one look)
function tierOf(b, level) {
  if (b.kind === 'once' || level < 1) return null;
  const i = Math.floor((level - 1) / 3);
  return { tier: i, tierName: TIERS[i], step: ((level - 1) % 3) + 1, stepName: ROMAN[(level - 1) % 3] };
}

module.exports = { BADGES, TIERS, ROMAN, TIER_XP, ONCE_XP, levelFor, xpForLevel, tierOf };
