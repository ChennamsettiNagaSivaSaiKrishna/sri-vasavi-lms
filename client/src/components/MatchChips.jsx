import { words } from '../utils/search.js';

// "Why did this person appear?": under a search result, one small chip for every detail the typed words were found in, with the matching part highlighted.
//   fields: [[label, shown text, text to search in (default: the shown text)], ...]
// A typed word that is in none of the details we have (for example a department's full name) gets an "Other" chip, so no result is left unexplained.
const reEsc = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

function Marked({ text, ws }) {
  const re = new RegExp(`(${ws.map(reEsc).join('|')})`, 'ig');
  return String(text).split(re).map((part, i) => (i % 2 ? <mark key={i}>{part}</mark> : part));
}

export default function MatchChips({ q, fields }) {
  const ws = words(q);
  if (!ws.length) return null;
  const has = (hay, w) => String(hay || '').toLowerCase().includes(w);
  const chips = fields.filter(([, shown, hay]) => shown && ws.some((w) => has(hay ?? shown, w)));
  const unexplained = ws.filter((w) => !fields.some(([, shown, hay]) => shown && has(hay ?? shown, w)));
  if (!chips.length && !unexplained.length) return null;
  return (
    <div className="mchips" aria-label="Matched in">
      {chips.map(([label, shown, hay]) => <span key={label} className="mchip"><b>{label}</b><span><Marked text={shown} ws={ws.filter((w) => has(hay ?? shown, w))} /></span></span>)}
      {unexplained.length > 0 && <span className="mchip"><b>Other</b><span><Marked text={unexplained.join(' ')} ws={unexplained} /></span></span>}
    </div>
  );
}

// The details of a person worth showing as a chip. `roleLabel` turns a role key into its name ("hod" -> "Head of Department"). The placeholder phone is hidden.
export const personFields = (u, roleLabel = {}) => {
  const roles = u.roles || [];
  return [
    ['ID', u.regId], ['Name', u.name],
    ['Role', roles.map((r) => roleLabel[r] || r).join(', '), roles.map((r) => `${r} ${roleLabel[r] || ''}`).join(' ')],
    ['Dept', (u.depts || []).join(', ')],
    ['Email', u.email], ['Phone', u.phone && u.phone !== '0000000000' ? u.phone : ''],
    ['Programme', u.programme], ['Batch', u.batch],
  ];
};
