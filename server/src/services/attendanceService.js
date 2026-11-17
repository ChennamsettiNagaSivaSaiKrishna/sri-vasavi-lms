const db = require('../config/db');
const cache = require('../config/cache');
const Setting = require('../models/Setting');
const { bad } = require('../utils/errors');
const badgeEngine = require('./badgeEngine');

// Automatic attendance (students only). The signed-in student app sends a heartbeat every ~2 minutes while the tab is visible.
// A student is PRESENT for a day once the counted online time reaches the admin-set minutes (default 10).
//
// How the percentage is worked out:
//   * The college calendar (table college_days) holds every working day: the working week set by the Admin (5, 6 or 7 days) minus the
//     holidays the Admin declared. It is built from the calendar, NOT from who showed up, so a day nobody attended still counts as a day.
//   * A student is measured only from the day attendance starts for them: the day the admin set (students.attendance_from) or, when none was set,
//     the day their account was created (students.created_at), over at most the last 60 college days.
//   * attendance % = days present / college days in that range. Today counts only once the student is present, so it never lowers the figure
//     in the morning; a day only counts against a student once it is over. Until the first college day is counted the figure is empty (NULL).
const WINDOW_DAYS = 60;
const MAX_STEP_SEC = 300; // one ping can add at most 5 minutes, so scripted pings cannot fast-forward the clock
const CALENDAR_BACK_DAYS = 150;

const presentCache = new Map(); // studentId -> 'YYYY-MM-DD' already confirmed present today (skips all queries afterwards)
const synced = new Map();       // tenantId -> 'YYYY-MM-DD' the calendar was last brought up to date
const ymd = (d) => d.toISOString().slice(0, 10);
const today = () => ymd(new Date());
const addDays = (s, n) => { const d = new Date(`${s}T00:00:00Z`); d.setUTCDate(d.getUTCDate() + n); return ymd(d); };
const ph = (n) => Array(n).fill('?').join(',');

const holidayDays = (tenantId) => cache.wrap(`holidays:${tenantId}`, 60, async () => (await db.query("SELECT DATE_FORMAT(day, '%Y-%m-%d') AS d FROM college_holidays WHERE tenant_id = ?", [tenantId])).map((r) => r.d));

// Is this date a college day? weekdays: 5 = Mon-Fri, 6 = Mon-Sat, 7 = every day.
function isCollegeDay(date, workingDays, holidays) {
  const dow = new Date(`${date}T00:00:00Z`).getUTCDay(); // 0 = Sunday
  const open = workingDays >= 7 || (dow >= 1 && dow <= (workingDays >= 6 ? 6 : 5));
  return open && !holidays.has(date);
}

// Brings college_days up to date: every working day from the first account (at most 150 days back) to today. Missing days are added;
// days that stopped being college days (a new holiday, a shorter working week) are removed. Cheap: a few hundred dates at most.
async function syncCalendar(tenantId) {
  const first = (await db.one("SELECT DATE_FORMAT(MIN(COALESCE(attendance_from, DATE(created_at))), '%Y-%m-%d') AS d FROM students WHERE tenant_id = ?", [tenantId])).d;
  if (!first) return;
  const end = today(), floor = addDays(end, -CALENDAR_BACK_DAYS), start = first > floor ? first : floor;
  const { working_days: wd } = await Setting.all(tenantId);
  const hol = new Set(await holidayDays(tenantId));
  const want = [];
  for (let d = start; d <= end; d = addDays(d, 1)) if (isCollegeDay(d, wd, hol)) want.push(d);
  const have = (await db.query("SELECT DATE_FORMAT(day, '%Y-%m-%d') AS d FROM college_days WHERE tenant_id = ? AND day BETWEEN ? AND ?", [tenantId, start, end])).map((r) => r.d);
  const wantSet = new Set(want), haveSet = new Set(have);
  const add = want.filter((d) => !haveSet.has(d)), drop = have.filter((d) => !wantSet.has(d));
  if (add.length) await db.query(`INSERT IGNORE INTO college_days (tenant_id, day) VALUES ${add.map(() => '(?,?)').join(',')}`, add.flatMap((d) => [tenantId, d]));
  if (drop.length) await db.query(`DELETE FROM college_days WHERE tenant_id = ? AND day IN (${ph(drop.length)})`, [tenantId, ...drop]);
  synced.set(tenantId, end);
}

// Recomputes the figure of every student (or of one student). One statement: per student, the college days since they joined (inside the
// 60-day window) and the ones they were present on; today is added to both only when they are present today.
async function recompute(tenantId, onlyId) {
  const w = await db.one("SELECT DATE_FORMAT(day, '%Y-%m-%d') AS d FROM college_days WHERE tenant_id = ? AND day < CURDATE() ORDER BY day DESC LIMIT 1 OFFSET ?", [tenantId, WINDOW_DAYS - 1]);
  const from = w ? w.d : '1970-01-01';
  const r = await db.query(
    `UPDATE students s JOIN (
       SELECT st.id,
         (SELECT COUNT(*) FROM college_days c WHERE c.tenant_id = st.tenant_id AND c.day >= GREATEST(COALESCE(st.attendance_from, DATE(st.created_at)), CAST(? AS DATE)) AND c.day < CURDATE()) AS e0,
         (SELECT COUNT(*) FROM activity_days a JOIN college_days c ON c.tenant_id = st.tenant_id AND c.day = a.day
            WHERE a.student_id = st.id AND a.present = 1 AND a.day >= GREATEST(COALESCE(st.attendance_from, DATE(st.created_at)), CAST(? AS DATE)) AND a.day < CURDATE()) AS p0,
         (SELECT COUNT(*) FROM activity_days a JOIN college_days c ON c.tenant_id = st.tenant_id AND c.day = a.day
            WHERE a.student_id = st.id AND a.present = 1 AND a.day = CURDATE()) AS pt
         FROM students st WHERE st.tenant_id = ? AND EXISTS (SELECT 1 FROM user_roles r WHERE r.user_id = st.id AND r.role = 'student')${onlyId ? ' AND st.id = ?' : ''}
     ) x ON x.id = s.id
     SET s.attendance = IF(x.e0 + x.pt = 0, NULL, ROUND(100 * LEAST(1, (x.p0 + x.pt) / (x.e0 + x.pt)), 2))`,
    [from, from, tenantId, ...(onlyId ? [onlyId] : [])]);
  return r.affectedRows;
}

// Calendar first, then everyone's figure. Runs at start-up, hourly, and whenever the Admin changes the working week or a holiday.
const refresh = async (tenantId) => { await syncCalendar(tenantId); return recompute(tenantId); };
const recomputeAll = refresh;
const recomputeOne = async (studentId, tenantId) => { await recompute(tenantId, studentId); };
// after the admin moves somebody's start day: the calendar may have to reach further back, then the figure follows
const startChanged = async (tenantId, studentId) => { await syncCalendar(tenantId); await recompute(tenantId, studentId); };

async function ping(user) {
  const day = today();
  if (presentCache.get(user.id) === day) return { present: true };
  if (synced.get(user.tenantId) !== day) await syncCalendar(user.tenantId); // the first heartbeat of a new day makes sure today is on the calendar
  const { attendance_min_minutes: mins } = await Setting.all(user.tenantId);
  const need = mins * 60;
  await db.query(
    `INSERT INTO activity_days (student_id, day, logins, online_sec, last_ping, present) VALUES (?, CURDATE(), 1, 0, NOW(), 0)
     ON DUPLICATE KEY UPDATE logins = 1,
       online_sec = online_sec + IF(last_ping IS NULL, 0, LEAST(?, TIMESTAMPDIFF(SECOND, last_ping, NOW()))),
       last_ping = NOW(),
       present = IF(present = 1 OR online_sec >= ?, 1, 0)`, [user.id, MAX_STEP_SEC, need]);
  const row = await db.one('SELECT online_sec AS sec, present FROM activity_days WHERE student_id = ? AND day = CURDATE()', [user.id]);
  if (row.present) {
    presentCache.set(user.id, day);
    badgeEngine.soon(user); // present today: counts towards Always Present, Video Marathon and the streak badges
    await recompute(user.tenantId, user.id);
    return { present: true };
  }
  return { present: false, onlineSec: Number(row.sec), needSec: need };
}

// ---- holidays (Admin) ----
const holidays = async (tenantId) => db.query("SELECT DATE_FORMAT(day, '%Y-%m-%d') AS day, label FROM college_holidays WHERE tenant_id = ? ORDER BY day DESC LIMIT 500", [tenantId]);
async function addHoliday(tenantId, day, label) {
  const d = String(day || '');
  if (!/^\d{4}-\d{2}-\d{2}$/.test(d) || ymd(new Date(`${d}T00:00:00Z`)) !== d) throw bad('Choose a valid date', 'validation');
  const text = String(label || '').replace(/[\u0000-\u001f]/g, ' ').trim().slice(0, 80);
  await db.query('INSERT INTO college_holidays (tenant_id, day, label) VALUES (?,?,?) ON DUPLICATE KEY UPDATE label = VALUES(label)', [tenantId, d, text]);
  await cache.del(`holidays:${tenantId}`);
  refresh(tenantId).catch(() => {});
  return { day: d, label: text };
}
// Many holidays from a sheet. Each row: a date, an optional "to" date (a break of several days) and a reason. Dates can be 2026-11-12, 12/11/2026,
// 12-11-2026, 12.11.2026 or an Excel date (a serial number). One bad row never stops the others; the answer lists every problem with its row number.
const MAX_HOLIDAY_ROWS = 500, MAX_BREAK_DAYS = 31, MAX_HOLIDAY_DAYS = 400;
function parseDay(v) {
  if (v === null || v === undefined || v === '') return null;
  let d = null;
  if (typeof v === 'number') { if (v > 20000 && v < 80000) d = ymd(new Date(Date.UTC(1899, 11, 30) + Math.floor(v) * 86400000)); }
  else {
    const s = String(v).trim();
    let m = /^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})$/.exec(s);
    if (m) d = `${m[1]}-${m[2].padStart(2, '0')}-${m[3].padStart(2, '0')}`;
    else if ((m = /^(\d{1,2})[-/.](\d{1,2})[-/.](\d{4})$/.exec(s))) d = `${m[3]}-${m[2].padStart(2, '0')}-${m[1].padStart(2, '0')}`; // day first, as in India
    else if (/^\d{5}$/.test(s)) return parseDay(Number(s));
  }
  if (!d || Number.isNaN(new Date(`${d}T00:00:00Z`).getTime()) || ymd(new Date(`${d}T00:00:00Z`)) !== d || d < '2000-01-01' || d > '2100-12-31') throw bad(`"${v}" is not a date (use 2026-11-12 or 12/11/2026)`, 'validation');
  return d;
}
async function addHolidaysBulk(tenantId, rows) {
  if (!Array.isArray(rows) || !rows.length || rows.length > MAX_HOLIDAY_ROWS) throw bad(`Send between 1 and ${MAX_HOLIDAY_ROWS} rows`, 'validation');
  const days = new Map(), errors = [];
  rows.forEach((r, i) => {
    const row = i + 2; // the sheet's row number: row 1 is the heading
    try {
      const from = parseDay(r && r.day), to = parseDay(r && r.to) || from;
      if (!from) throw bad('The date is empty', 'validation');
      if (to < from) throw bad('The "to" date is before the first date', 'validation');
      const n = Math.round((new Date(`${to}T00:00:00Z`) - new Date(`${from}T00:00:00Z`)) / 86400000) + 1;
      if (n > MAX_BREAK_DAYS) throw bad(`A break can be up to ${MAX_BREAK_DAYS} days`, 'validation');
      const label = String((r && r.label) || '').replace(/[\u0000-\u001f]/g, ' ').trim().slice(0, 80);
      for (let k = 0; k < n; k++) days.set(addDays(from, k), label);
    } catch (e) { errors.push({ row, message: e.message }); }
  });
  if (days.size > MAX_HOLIDAY_DAYS) throw bad(`That is ${days.size} days: upload at most ${MAX_HOLIDAY_DAYS} at a time`, 'validation');
  let added = 0, updated = 0;
  if (days.size) {
    const list = [...days.keys()];
    const have = new Set((await db.query(`SELECT DATE_FORMAT(day, '%Y-%m-%d') AS d FROM college_holidays WHERE tenant_id = ? AND day IN (${ph(list.length)})`, [tenantId, ...list])).map((r) => r.d));
    added = list.filter((d) => !have.has(d)).length; updated = list.length - added;
    await db.query(`INSERT INTO college_holidays (tenant_id, day, label) VALUES ${list.map(() => '(?,?,?)').join(',')} ON DUPLICATE KEY UPDATE label = VALUES(label)`, list.flatMap((d) => [tenantId, d, days.get(d)]));
    await cache.del(`holidays:${tenantId}`);
    await refresh(tenantId); // the calendar and every student's figure, once for the whole sheet
  }
  return { added, updated, days: days.size, errors };
}
async function removeHoliday(tenantId, day) {
  await db.query('DELETE FROM college_holidays WHERE tenant_id = ? AND day = ?', [tenantId, String(day)]);
  await cache.del(`holidays:${tenantId}`);
  refresh(tenantId).catch(() => {});
  return { ok: true };
}

// Absent days lower everyone who did not show up, so the whole tenant is refreshed regularly.
function startScheduler() {
  const run = async () => {
    try { for (const t of await db.query('SELECT id FROM tenants')) await refresh(t.id); } catch (e) { console.error('attendance refresh failed:', e.message); }
  };
  setTimeout(run, 30_000).unref();
  setInterval(run, 3600_000).unref();
}

module.exports = { parseDay, ping, refresh, startChanged, recomputeOne, recomputeAll, startScheduler, holidays, addHoliday, addHolidaysBulk, removeHoliday, isCollegeDay, WINDOW_DAYS };
