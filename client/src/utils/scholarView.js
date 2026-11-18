// Pure helpers for the faculty "Course scholars" screen: formatting, the student filters and the sort orders. No React, so the rules can be tested on their own.

export const clock = (sec) => {
  const s = Math.max(0, Math.round(Number(sec) || 0)), h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), x = s % 60;
  return h ? `${h}:${String(m).padStart(2, '0')}:${String(x).padStart(2, '0')}` : `${m}:${String(x).padStart(2, '0')}`;
};
export const hours = (sec) => { const s = Number(sec) || 0; return s >= 3600 ? `${(s / 3600).toFixed(1)} h` : `${Math.round(s / 60)} min`; };

const dayStart = (d) => new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
// "today 10:42", "yesterday", "5 days ago", "never"; `now` is injectable for tests
export function ago(iso, now = new Date()) {
  if (!iso) return 'never';
  const d = new Date(iso), n = Math.round((dayStart(now) - dayStart(d)) / 864e5);
  if (n <= 0) return `today ${d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}`;
  return n === 1 ? 'yesterday' : `${n} days ago`;
}

// units are often already titled "Unit 1: Getting Started"; do not write the number twice
export const unitLabel = (n, title) => (/^\s*unit\s*\d+/i.test(String(title)) ? String(title).trim() : `Unit ${n}: ${title}`);

export const tone = (p) => (p >= 70 ? 'var(--green)' : p >= 35 ? 'var(--amber, #e0a02a)' : 'var(--red)');

// The filter chips over the student list. `s` is one scholar from the server; `total` is how many topics the course has.
export const FILTERS = [
  { key: 'all', label: 'All', test: () => true },
  { key: 'never', label: 'Not started', test: (s) => !s.last },
  { key: 'progress', label: 'In progress', test: (s, total) => !!s.last && !(total > 0 && s.done >= total) },
  { key: 'waiting', label: 'Topic begun, not finished', test: (s) => s.waiting > 0 },
  { key: 'quiet', label: 'Quiet for 4+ days', test: (s) => s.days != null && s.days > 3 },
  { key: 'lowquiz', label: 'Quiz under 50%', test: (s) => s.quizAvg != null && s.quizAvg < 50 },
  { key: 'done', label: 'Completed', test: (s, total) => total > 0 && s.done >= total },
];
export const filterBy = (key, list, total) => { const f = FILTERS.find((x) => x.key === key) || FILTERS[0]; return list.filter((s) => f.test(s, total)); };

// A student who never opened anything sorts as the oldest "last active".
const lastTime = (s) => (s.last ? new Date(s.last).getTime() : 0);
export const SORTS = {
  roll: (a, b) => String(a.regId).localeCompare(String(b.regId), undefined, { numeric: true }),
  watchedLow: (a, b) => a.watched - b.watched || SORTS.roll(a, b),
  watchedHigh: (a, b) => b.watched - a.watched || SORTS.roll(a, b),
  lastOld: (a, b) => lastTime(a) - lastTime(b) || SORTS.roll(a, b),
  topics: (a, b) => b.done - a.done || b.watched - a.watched || SORTS.roll(a, b),
};
export const SORT_LABELS = [['roll', 'Roll number'], ['watchedLow', 'Watched: lowest first'], ['watchedHigh', 'Watched: highest first'], ['lastOld', 'Last active: longest ago first'], ['topics', 'Topics finished: most first']];
