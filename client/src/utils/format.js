export const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

export function fmt(sec) {
  sec = Math.max(0, Math.floor(sec || 0));
  const h = Math.floor(sec / 3600), m = Math.floor((sec % 3600) / 60), s = sec % 60;
  return h ? `${h}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}` : `${m}:${String(s).padStart(2, '0')}`;
}

export const cap = (s) => s[0].toUpperCase() + s.slice(1);

// 'YYYY-MM-DD' -> local Date (avoids the UTC-midnight off-by-one of new Date('YYYY-MM-DD')).
export const parseDay = (s) => { const [y, m, d] = s.split('-').map(Number); return new Date(y, m - 1, d); };

// "4:26:52", "12:30" or "750" -> seconds (NaN when it is none of these)
export function parseDuration(v) {
  const s = String(v ?? '').trim();
  if (/^\d+(:\d{1,2}){1,2}$/.test(s)) return s.split(':').map(Number).reduce((a, x) => a * 60 + x, 0);
  return /^\d+(\.\d+)?$/.test(s) ? Number(s) : NaN;
}
