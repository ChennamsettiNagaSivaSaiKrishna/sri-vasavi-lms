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
    DASH,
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

// ---- Phone bar: at most 5 buttons, each with a short word; everything else goes to "More" ----
// The pages each role keeps on the bar, in order (route keys). Messages and the Notice Board live in the top bar on phones, and staff reach their
// profile from the name card in More, so neither is repeated here. A page the admin hid stays hidden; one the admin renamed keeps its new name.
const PHONE_BAR = {
  student: ['', 'courses', 'tests', 'achievements', 'profile'],
  faculty: ['', 'studio', 'quizzes', 'students'], // Proctoring Review is in More; its count shows on Home
  admin: ['', 'users', 'subjects', 'quizzes'],
  hod: ['', 'analytics', 'users', 'quizzes'],
  principal: ['', 'analytics', 'users', 'subjects'],
  management: ['', 'analytics', 'users', 'leaderboard'],
};
const SHORT = { '': 'Home', courses: 'Courses', tests: 'Tests', achievements: 'Rewards', studio: 'Courses', students: 'Students', quizzes: 'Quizzes', proctoring: 'Review', users: 'Users', subjects: 'Subjects', analytics: 'Analytics', leaderboard: 'Leaderboard' };
const IN_TOP_BAR = new Set(['messages', 'notices']);
// nav: the result of buildNav(role, …). Returns { tabs, more }: the bar's buttons (each with a short `tab` label) and the pages for the More sheet.
export function phoneNav(role, nav) {
  const base = new Map(baseNav(role).map((n) => [n.route, n]));
  if (!base.has('')) base.set('', DASH);
  const short = (n) => {
    if (role === 'student' && n.route === 'profile') return 'Me';
    const b = base.get(n.route);
    return b && b.label === n.label && SHORT[n.route] ? SHORT[n.route] : n.label; // a page the admin renamed keeps the admin's name
  };
  const byRoute = new Map(nav.map((n) => [n.route, n]));
  if (role === 'student' && !byRoute.has('')) byRoute.set('', DASH); // students had no Home button
  const wanted = (PHONE_BAR[role] || []).map((r) => byRoute.get(r)).filter(Boolean);
  const topBar = role === 'admin' ? new Set(['messages']) : IN_TOP_BAR; // the admin writes the notices, so the Notice Board also has a tile in More
  const others = nav.filter((n) => !wanted.includes(n) && !topBar.has(n.route) && n.route !== 'profile');
  // a role with no list of its own (one the admin added) or with pages hidden: fill the bar from its other pages
  while (wanted.length < 4 && others.length) wanted.push(others.shift());
  const phoneIcon = (n) => (n.route === 'settings' && n.icon === 'target' ? { ...n, icon: 'sliders' } : n); // it shared the target icon with Analytics
  const withWord = (n) => phoneIcon({ ...n, tab: short(n) });
  // students: five buttons, their profile is the Me tab, Sign out is on that page. Staff: four buttons and always More (the name card, Appearance
  // and Sign out live there, even when no other page does).
  if (role === 'student') { const tabs = [...wanted, ...others].slice(0, 5); return { tabs: tabs.map(withWord), more: [], hasMore: false }; }
  return { tabs: wanted.slice(0, 4).map(withWord), more: [...wanted.slice(4), ...others].map(phoneIcon), hasMore: true };
}

export function buildNav(role, ui, toolsUnlocked = false) {
  const ov = new Map((ui?.nav || []).map((o) => [o.key, o]));
  const items = [...baseNav(role), ...(ui?.pages || []).map((p) => ({ to: `/p/${p.slug}`, route: `page:${p.slug}`, icon: p.icon || 'file', label: p.title }))];
  return items
    .map((it, i) => { const o = ov.get(it.route); return { ...it, label: o?.label || it.label, icon: o?.icon || it.icon, order: o?.position ?? i * 10, visible: o ? o.visible : true }; })
    .filter((it) => it.visible && (toolsUnlocked || !HIDDEN_TOOLS.includes(it.route)))
    .sort((a, b) => a.order - b.order);
}
