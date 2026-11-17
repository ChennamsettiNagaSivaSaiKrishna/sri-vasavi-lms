// Navigation model: built-in tabs per role, then the admin overrides (label / icon / order / visibility) and custom pages on top.
const STUDENT_NAV = [
  { to: '/courses', route: 'courses', icon: 'book', label: 'Courses & Resources' },
  { to: '/achievements', route: 'achievements', icon: 'trophy', label: 'Achievements & Rewards' },
  { to: '/profile', route: 'profile', icon: 'user', label: 'Personal Information' },
  { to: '/tests', route: 'tests', icon: 'clipboard', label: 'Tests & Quizzes', pill: 'Live' },
];
const PROFILE = { to: '/profile', route: 'profile', icon: 'user', label: 'My Profile' };
const USERS = { to: '/users', route: 'users', icon: 'users', label: 'Users & Roles' };
const MESSAGES = { to: '/messages', route: 'messages', icon: 'bell', label: 'Messages & Documents' };
const NOTICES = { to: '/notices', route: 'notices', icon: 'megaphone', label: 'Notice Board' };
const DASH = { to: '/', route: '', icon: 'home', label: 'Dashboard' };
const ANALYTICS = { to: '/analytics', route: 'analytics', icon: 'target', label: 'Analytics' };
const PATHS = { to: '/paths', route: 'paths', icon: 'flag', label: 'Learning Paths' };
const QUIZZES = { to: '/quizzes', route: 'quizzes', icon: 'clipboard', label: 'Quizzes & Exams' };
const BOARD = { to: '/leaderboard', route: 'leaderboard', icon: 'trophy', label: 'Leaderboard' };
const SUBJECTS = { to: '/subjects', route: 'subjects', icon: 'book', label: 'Subjects & Faculty' };

export const NAV_BY_ROLE = {
  student: STUDENT_NAV,
  faculty: [
    { to: '/studio', route: 'studio', icon: 'layers', label: 'Course Studio' },
    { to: '/students', route: 'students', icon: 'users', label: 'My Students' },
    BOARD,
    PATHS,
    { to: '/quizzes', route: 'quizzes', icon: 'clipboard', label: 'Quizzes & Exams' },
    { to: '/reports', route: 'reports', icon: 'download', label: 'Reports' },
    { to: '/proctoring', route: 'proctoring', icon: 'camera', label: 'Proctoring Review' },
    MESSAGES, NOTICES, PROFILE,
  ],
  hod: [DASH, ANALYTICS, BOARD, USERS, SUBJECTS, PATHS, QUIZZES, MESSAGES, NOTICES, PROFILE],
  principal: [DASH, ANALYTICS, BOARD, USERS, SUBJECTS, PATHS, MESSAGES, NOTICES, PROFILE],
  management: [DASH, ANALYTICS, BOARD, USERS, MESSAGES, NOTICES, PROFILE],
  admin: [DASH, ANALYTICS, BOARD, USERS, SUBJECTS, PATHS, QUIZZES, { to: '/certificate', route: 'certificate', icon: 'award', label: 'Certificate Template' }, { to: '/builder', route: 'builder', icon: 'sparkles', label: 'UI Builder' }, NOTICES, { to: '/badges', route: 'badges', icon: 'tag', label: 'Badges' }, { to: '/settings', route: 'settings', icon: 'target', label: 'Global Parameters' }, PROFILE],
};
// Roles the admin adds later start with the common tabs; their real screens come from builder pages.
export const DEFAULT_NAV = [DASH, MESSAGES, NOTICES, PROFILE];
export const baseNav = (role) => NAV_BY_ROLE[role] || DEFAULT_NAV;

// What each URL segment maps to in the navigation registry (used by the route guard).
export const ROUTE_KEY = { course: 'courses', exam: 'tests', '': '' };

// The Admin's two hidden tools are not in anyone's navigation until the access code was entered for this sign-in.
export const HIDDEN_TOOLS = ['certificate', 'builder'];

export function buildNav(role, ui, toolsUnlocked = false) {
  const ov = new Map((ui?.nav || []).map((o) => [o.key, o]));
  const items = [...baseNav(role), ...(ui?.pages || []).map((p) => ({ to: `/p/${p.slug}`, route: `page:${p.slug}`, icon: p.icon || 'file', label: p.title }))];
  return items
    .map((it, i) => { const o = ov.get(it.route); return { ...it, label: o?.label || it.label, icon: o?.icon || it.icon, order: o?.position ?? i * 10, visible: o ? o.visible : true }; })
    .filter((it) => it.visible && (toolsUnlocked || !HIDDEN_TOOLS.includes(it.route)))
    .sort((a, b) => a.order - b.order);
}
