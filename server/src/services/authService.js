const db = require('../config/db');
const Student = require('../models/Student');
const Achievement = require('../models/Achievement');
const Setting = require('../models/Setting');
const uiService = require('./uiService');
const password = require('../utils/password');
const { sign } = require('../middleware/auth');
const revocation = require('../config/revocation');
const { unauthorized, forbidden, bad, busy } = require('../utils/errors');
const crypto = require('crypto');
const env = require('../config/env');

// Password checking (scrypt) is deliberately CPU-heavy, so a sign-in burst (a whole college at the first bell) can only be served at a fixed rate.
// Each worker therefore holds a bounded number of sign-ins; beyond it the answer is an immediate 503 + Retry-After, which the sign-in page retries by itself.
// Without the bound every request queued, the wait grew to minutes, and the queue starved the students who were already working.
const MAX_SIGNINS = Number(process.env.LOGIN_MAX_INFLIGHT) || 120;
let signins = 0;

let dummyHash; // verified against when the account does not exist, so response time does not reveal valid IDs
const getDummy = async () => (dummyHash ||= await password.hash('not-a-real-password'));

// Order roles so the user primary role comes first (that is the role active after sign-in).
const orderRoles = (roles, primary) => [primary, ...roles.filter((r) => r !== primary)].filter((r) => roles.includes(r));

// The user object every screen needs: profile + roles + departments + the tenant global parameters.
async function present(id, activeRole, tools = false) {
  const [u, roles, departments] = await Promise.all([Student.summary(id), Student.roles(id), Student.departments(id)]);
  const [settings, roleLabels] = await Promise.all([Setting.all(u.tenantId), uiService.roleLabels(u.tenantId)]);
  const ordered = orderRoles(roles, u.role);
  return { ...u, toolsUnlocked: !!tools, mustChangePassword: !!u.mustChangePassword, roles: ordered, roleLabels, activeRole: ordered.includes(activeRole) ? activeRole : ordered[0], departments,
    settings: { videoThresholdPct: settings.video_threshold_pct, unitUnlockPct: settings.unit_unlock_pct, attendanceThresholdPct: settings.attendance_threshold_pct, attendanceMinMinutes: settings.attendance_min_minutes } };
}

async function login(tenantSlug, regId, pw) {
  if (signins >= MAX_SIGNINS) throw busy('Many people are signing in - retrying shortly');
  signins++;
  try { return await doLogin(tenantSlug, regId, pw); } finally { signins--; }
}

async function doLogin(tenantSlug, regId, pw) {
  const row = await Student.findByReg(tenantSlug || 'veda', String(regId).trim().toUpperCase());
  const ok = await password.verify(pw, row ? row.password_hash : await getDummy());
  if (!row || !ok) throw unauthorized('Invalid registration ID or password');
  if (!row.active) throw forbidden('This account is deactivated - contact the administrator', 'inactive');
  const user = await present(row.id);
  await db.query('UPDATE students SET last_login_at = NOW() WHERE id = ?', [row.id]).catch(() => {}); // never blocks a sign-in (e.g. before the migration ran)
  // Student logins count towards the activity heatmap and streak (recomputed only on the first login of the day).
  if (user.roles.includes('student') && (await Achievement.recordLogin(row.id))) { await Achievement.recomputeStreak(row.id); require('./badgeEngine').soon({ id: row.id, tenantId: row.tenant_id }); }
  return { token: sign(row, user.roles, user.activeRole, !!row.must_change_password), user };
}

// Instant role switch: validates the role against the database and returns a new token with it active.
async function switchRole(authUser, role) {
  const user = await present(authUser.id, role, authUser.tools);
  if (!user.roles.includes(role)) throw bad('You do not hold that role', 'validation');
  return { token: sign({ id: user.id, tenantId: user.tenantId }, user.roles, role, !!authUser.mustChange, !!authUser.tools), user };
}

const POLICY = 'Use 8-72 characters with at least one letter and one number';
// Passwords that are written in the documentation or the demo data, or that everybody tries first: never accepted as a new password.
const COMMON = new Set(['srivasavi@123', 'srivasavi123', 'veda@123', 'password1', 'password123', 'password@123', 'qwerty123', 'qwerty@123', 'abcd1234', 'abc12345', 'abc@12345', '12345678a', 'admin123', 'admin@123', 'welcome1', 'welcome@123', 'india@123', 'test@123', 'letmein123']);

// Self-service password change. Every other session of the account ends; the caller gets a fresh token so this one carries on.
async function changePassword(authUser, current, next) {
  if (typeof current !== 'string' || typeof next !== 'string' || !current || !next) throw bad('Current and new password are required', 'validation');
  if (next.length < 8 || next.length > 72 || !/[A-Za-z]/.test(next) || !/\d/.test(next)) throw bad(POLICY, 'validation');
  if (next === current) throw bad('Choose a password different from the current one', 'validation');
  if (COMMON.has(next.toLowerCase())) throw bad('That password is too easy to guess - choose another', 'validation');
  const row = await Student.credentials(authUser.id);
  if (!row || !(await password.verify(current, row.password_hash))) throw bad('Current password is incorrect', 'wrong_password');
  await Student.setPassword(authUser.id, await password.hash(next));
  await revocation.revoke(authUser.id);
  const user = await present(authUser.id, authUser.role);
  return { token: sign({ id: user.id, tenantId: user.tenantId }, user.roles, user.activeRole, false), user }; // setPassword cleared the flag
}

// The Admin's two hidden tools. A right access code returns a fresh token that carries the "tools" claim; a wrong one answers { unlocked: false } and nothing else.
const digest = (s) => crypto.createHash('sha256').update(String(s)).digest();
async function unlockTools(authUser, phrase) {
  if (!env.toolsPhrase || typeof phrase !== 'string' || !phrase.trim() || !crypto.timingSafeEqual(digest(phrase.trim()), digest(env.toolsPhrase))) return { unlocked: false };
  const user = await present(authUser.id, authUser.role, true);
  return { unlocked: true, token: sign({ id: user.id, tenantId: user.tenantId }, user.roles, user.activeRole, !!authUser.mustChange, true), user };
}
async function lockTools(authUser) {
  const user = await present(authUser.id, authUser.role, false);
  return { token: sign({ id: user.id, tenantId: user.tenantId }, user.roles, user.activeRole, !!authUser.mustChange, false), user };
}

module.exports = { login, switchRole, changePassword, present, unlockTools, lockTools };
