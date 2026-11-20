import { useState } from 'react';
import Icon from './Icon.jsx';

// The pieces of a list's filter bar: a search box, status chips with counts, and the matched words highlighted.
// Filtering happens on the device, on the list the page already has.

// remembered on this device only (a per-viewer convenience); private windows and blocked storage simply start fresh
export function useRemembered(key, initial) {
  const [v, setV] = useState(() => { try { const s = localStorage.getItem(key); return s ? { ...initial, ...JSON.parse(s) } : initial; } catch { return initial; } });
  const set = (patch) => setV((cur) => { const next = { ...cur, ...patch }; try { localStorage.setItem(key, JSON.stringify(next)); } catch { /* not remembered, still works */ } return next; });
  return [v, set];
}

export const matches = (q, ...fields) => { const s = q.trim().toLowerCase(); return !s || fields.some((f) => String(f || '').toLowerCase().includes(s)); };

// the first match of the search words, highlighted
export function Hl({ text, q }) {
  const s = q.trim(), t = String(text || ''), i = s ? t.toLowerCase().indexOf(s.toLowerCase()) : -1;
  if (i < 0) return t;
  return <>{t.slice(0, i)}<mark className="lf-mark">{t.slice(i, i + s.length)}</mark>{t.slice(i + s.length)}</>;
}

export function SearchBox({ value, onChange, placeholder = 'Search', label = 'Search' }) {
  return (
    <div className="lf-search">
      <Icon name="search" />
      <input type="search" value={value} placeholder={placeholder} aria-label={label} onChange={(e) => onChange(e.target.value)} enterKeyHint="search" />
      {value && <button type="button" className="lf-x" aria-label="Clear search" onClick={() => onChange('')}><Icon name="x" /></button>}
    </div>
  );
}

// chips: [[key, label, count]]
export function Chips({ items, value, onChange, label }) {
  return (
    <div className="lf-chips" role="radiogroup" aria-label={label}>
      {items.map(([k, l, n]) => (
        <button key={k} type="button" role="radio" aria-checked={value === k} className={value === k ? 'on' : ''} onClick={() => onChange(k)}>{l} <i>{n}</i></button>
      ))}
    </div>
  );
}
