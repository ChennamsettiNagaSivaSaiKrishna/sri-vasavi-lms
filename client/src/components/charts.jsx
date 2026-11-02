import { useState } from 'react';

// Small dependency-free SVG charts (donut and bars) in the app's palette. Every slice is also listed in a legend with its number and share,
// so nothing relies on colour alone.
export const PALETTE = ['#6a54e0', '#e2703a', '#2a9d8f', '#c2456f', '#3a66c4', '#d9a441', '#8e7cf0', '#5cc6b5'];
const OTHER = '#a39cb5';

// Keeps the biggest slices and folds the rest into "Others", so a pie never turns into confetti.
export function group(rows, max = 6) {
  const s = [...rows].filter((r) => r.value > 0).sort((a, b) => b.value - a.value);
  if (s.length <= max) return s;
  const rest = s.slice(max - 1);
  return [...s.slice(0, max - 1), { label: 'Others', value: rest.reduce((a, r) => a + r.value, 0), others: rest.length, color: OTHER, title: `${rest.length} more: ${rest.map((r) => r.label).join(', ')}` }];
}

export function Donut({ data, onPick, activeId, colors, size = 180, unit = '', empty = 'No data for these filters', pie = false }) {
  const [hover, setHover] = useState(null);
  // colours are fixed per category (by its place in the list), so a band keeps its colour even when a neighbouring band is empty
  const rows = data.map((r, i) => ({ ...r, color: r.color || (colors && colors[i]) || PALETTE[i % PALETTE.length] })).filter((r) => r.value > 0);
  const total = rows.reduce((a, r) => a + r.value, 0);
  const stroke = pie ? size / 2 - 8 : 26, R = pie ? stroke / 2 : size / 2 - 14, C = 2 * Math.PI * R; // a pie is a ring so thick that it fills the disc
  let acc = 0;
  const slices = rows.map((r, i) => {
    const len = (r.value / total) * C, s = { ...r, i, len, off: acc };
    acc += len;
    return s;
  });
  const shown = hover != null ? slices[hover] : null;
  return (
    <div className="donut">
      <div className="donut-svg" style={{ width: size, height: size }}>
        <svg viewBox={`0 0 ${size} ${size}`} role="img" aria-label={total ? `Chart: ${rows.map((r) => `${r.label} ${r.value}`).join(', ')}` : empty}>
          <circle cx={size / 2} cy={size / 2} r={R} fill="none" stroke="var(--bg-2)" strokeWidth={stroke} />
          {slices.map((s) => (
            <circle key={s.i} cx={size / 2} cy={size / 2} r={R} fill="none" stroke={s.color} strokeWidth={hover === s.i || activeId === s.id ? stroke + 6 : stroke}
              strokeDasharray={`${Math.max(0, s.len - (slices.length > 1 ? 2.5 : 0))} ${C}`} strokeDashoffset={-s.off} transform={`rotate(-90 ${size / 2} ${size / 2})`}
              style={{ transition: 'stroke-width .2s', cursor: onPick && s.id ? 'pointer' : 'default' }} onMouseEnter={() => setHover(s.i)} onMouseLeave={() => setHover(null)} onClick={() => onPick && s.id && onPick(s.id)}>
              <title>{`${s.title || s.label}: ${s.value}${unit} (${Math.round((s.value / total) * 100)}%)`}</title>
            </circle>
          ))}
        </svg>
        {!pie && <div className="donut-mid">{total ? <><b>{shown ? shown.value : total}</b><span>{shown ? shown.label : `total${unit ? ` ${unit}` : ''}`}</span></> : <span>{empty}</span>}</div>}
        {pie && !total && <div className="donut-mid"><span>{empty}</span></div>}
      </div>
      <ul className="donut-legend">
        {slices.map((s) => (
          <li key={s.i} className={hover === s.i || activeId === s.id ? 'on' : ''} onMouseEnter={() => setHover(s.i)} onMouseLeave={() => setHover(null)}>
            <button type="button" disabled={!onPick || !s.id} onClick={() => onPick && s.id && onPick(s.id)} title={s.title || s.label}>
              <i style={{ background: s.color }} /><span className="lbl">{s.label}</span><b>{s.value}</b><em>{Math.round((s.value / total) * 100)}%</em>
            </button>
          </li>
        ))}
      </ul>
    </div>
  );
}

// One bar per day. `data` = [{ day: 'YYYY-MM-DD', value }]; days without a row count as zero.
export function Bars({ data, days, color = '#6a54e0', empty = 'No activity in this period' }) {
  const byDay = new Map(data.map((d) => [d.day, d.value]));
  const list = [];
  for (let i = days - 1; i >= 0; i--) { const d = new Date(Date.now() - i * 864e5).toISOString().slice(0, 10); list.push({ day: d, value: byDay.get(d) || 0 }); }
  const max = Math.max(1, ...list.map((d) => d.value));
  const W = 320, H = 110, pad = 24, bw = (W - 2) / list.length;
  if (!data.length) return <p className="muted small" style={{ margin: '28px 0' }}>{empty}</p>;
  return (
    <svg viewBox={`0 0 ${W} ${H + pad}`} className="bars" role="img" aria-label={`Bars: ${list.length} days, highest ${max}`}>
      {[0.5, 1].map((g) => <line key={g} x1="0" x2={W} y1={H - H * g * 0.92} y2={H - H * g * 0.92} stroke="var(--line)" strokeDasharray="3 4" />)}
      {list.map((d, i) => (
        <rect key={d.day} x={i * bw + 1} width={Math.max(1, bw - 1.6)} y={H - (d.value / max) * H * 0.92} height={Math.max(d.value ? 2 : 0, (d.value / max) * H * 0.92)} rx={Math.min(3, bw / 3)} fill={color} opacity={d.value ? 0.9 : 0.15}>
          <title>{`${d.day}: ${d.value}`}</title>
        </rect>
      ))}
      <text x="0" y={H + 16} fontSize="12.5" fill="var(--muted)">{list[0].day.slice(5)}</text>
      <text x={W} y={H + 16} fontSize="12.5" fill="var(--muted)" textAnchor="end">{list[list.length - 1].day.slice(5)}</text>
      <text x={W} y="11" fontSize="12.5" fill="var(--muted)" textAnchor="end">max {max}</text>
    </svg>
  );
}
