// Everything the admin can control in the UI. The client renders these keys; the server only accepts known keys.

const BUILTIN_ROLES = ['management', 'principal', 'hod', 'faculty', 'student', 'admin'];

// Tabs (sidebar items). '' is the dashboard / home. Custom pages are addressed as page:<slug>.
const NAV_ITEMS = {
  '': 'Dashboard / Home', courses: 'Courses & Resources', achievements: 'Achievements & Rewards', leaderboard: 'Leaderboard', profile: 'Personal Information', tests: 'Tests & Quizzes',
  students: 'My Students', analytics: 'Analytics', certificate: 'Certificate Template', paths: 'Learning Paths', studio: 'Course Studio', quizzes: 'Quizzes & Exams', reports: 'Reports', proctoring: 'Proctoring Review', users: 'Users & Roles', subjects: 'Subjects & Faculty',
  messages: 'Messages & Documents', notices: 'Notice Board', builder: 'UI Builder', settings: 'Global Parameters',
};

// Parts of built-in screens that can be shown/hidden per role.
const BLOCKS = [
  ['topbar.roleswitch', 'Header', 'Role switcher'], ['topbar.notices', 'Header', 'Notice board button'], ['topbar.messages', 'Header', 'Messages bell'], ['topbar.theme', 'Header', 'Theme and accent switcher'],
  ['sidebar.attendance', 'Sidebar', 'Attendance badge'], ['sidebar.profile', 'Sidebar', 'Mini profile'], ['sidebar.signout', 'Sidebar', 'Sign out button'],
  ['home.continue', 'Student home', 'Continue learning card'], ['home.streak', 'Student home', 'Streak card'], ['home.live', 'Student home', 'Live test card'], ['home.attendance', 'Student home', 'Attendance card'],
  ['courses.certificate', 'Courses', 'Certificate download button'],
  ['ach.streak', 'Achievements', 'Streak flame card'], ['ach.xp', 'Achievements', 'XP and tier card'], ['ach.heatmap', 'Achievements', 'Activity heatmap'],
  ['ach.badges', 'Achievements', 'Badges'], ['ach.leaderboard', 'Achievements', 'Leaderboard'], ['ach.certificates', 'Achievements', 'Certificate vault'],
  ['profile.hero', 'Personal information', 'Profile header'], ['profile.records', 'Personal information', 'Institutional records'], ['profile.personal', 'Personal information', 'Personal details form'],
  ['profile.avatars', 'Personal information', 'Avatar selector'], ['profile.badges', 'Personal information', 'Badges on my profile'], ['profile.password', 'Personal information', 'Change password'],
  ['dash.notices', 'Leadership dashboard', 'Latest notices panel'], ['users.bulk', 'Users', 'Bulk provisioning panel'],
].map(([key, group, label]) => ({ key, group, label }));
const BLOCK_KEYS = new Set(BLOCKS.map((b) => b.key));

const ICONS = ['home', 'book', 'trophy', 'user', 'users', 'clipboard', 'file', 'layers', 'star', 'flag', 'bell', 'megaphone', 'target', 'award', 'zap', 'sparkles', 'notes', 'mail', 'phone', 'video', 'camera', 'shield', 'clock', 'download', 'upload'];

module.exports = { BUILTIN_ROLES, NAV_ITEMS, BLOCKS, BLOCK_KEYS, ICONS };
