// The same rule as the server's searches: every typed word must appear somewhere in the details, in any order and any case.
//   matches('116', 'sai116', 'Ravi')  -> true        matches('sai cse', 'SAI116', 'Ravi', ['CSE', 'IT'])  -> true
// Fields can be strings, numbers, arrays of those, or missing.
const flat = (v) => (Array.isArray(v) ? v.map(flat).join(' ') : v == null ? '' : String(v));
export const words = (text) => String(text == null ? '' : text).toLowerCase().split(/\s+/).filter(Boolean).slice(0, 6);
export function matches(text, ...fields) {
  const ws = words(text);
  if (!ws.length) return true;
  const hay = fields.map(flat).join(' ').toLowerCase();
  return ws.every((w) => hay.includes(w));
}
