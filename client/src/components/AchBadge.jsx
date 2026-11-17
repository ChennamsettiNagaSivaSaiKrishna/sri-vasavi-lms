import { useEffect, useId, useRef } from 'react';
import Icon from './Icon.jsx';
import { PATHS } from './iconPaths.js';
import { esc } from '../utils/format.js';

// An achievement badge on the Achievements page.
//  - not earned yet: a glass that fills up as the student gets closer to the first level. The real coloured badge is revealed under a flowing
//    liquid surface (a smooth wave that keeps moving); above it the glass is an empty dashed circle
//  - earned: an orb in the material of its tier (Bronze, Silver, Gold, Platinum, Diamond, Legendary) with a rim for level II and III, three dots for the
//    level, a shine sweep now and then, and a pop the first time it is shown (`isNew`) or when a level is reached
//  - a thin bar always shows the way to the next level
const MAT = ['bronze', 'silver', 'gold', 'platinum', 'diamond', 'legend'];
const PIP = ['#d49a0b', '#8590a3', '#d49a0b', '#7fa0c8', '#1f7fe0', '#c84be0'];

export function Orb({ b, size = 64, pop = false }) {
  const m = b.kind === 'once' ? 'm-once' : `m-${MAT[b.tier]} lv${b.step}`;
  return (
    <span className={`ao ${m} ${pop ? 'pop' : ''}`} style={{ '--s': `${size}px`, '--tone': b.tone }}>
      <span className="ring" /><span className="face"><Icon name={b.icon} /></span><span className="sp" />
    </span>
  );
}

/* ---------- the glass ---------- */
// One shared timer moves the surface of every glass on screen (about 30 times a second, only while the page is visible and something is filling).
const subs = new Set();
let raf = 0, last = 0;
function loop(t) {
  raf = 0;
  if (!subs.size) return;
  if (t - last >= 32) { last = t; subs.forEach((fn) => fn(t)); }
  raf = requestAnimationFrame(loop);
}
function subscribe(fn) { subs.add(fn); if (!raf) raf = requestAnimationFrame(loop); return () => { subs.delete(fn); }; }
const reduced = () => typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;

// The badge circle sits at (50, 58) with radius 38. The waterline rises from its bottom (p = 0) to its top (p = 1); a sine wave rides on it.
const CX = 50, CY = 58, R = 38;
function waveD(p, phase) {
  const y = CY + R + 2 - (R * 2 + 4) * p, amp = p <= 0 || p >= 0.999 ? 0 : 2.4;
  let d = `M0 ${y.toFixed(1)}`;
  for (let x = 0; x <= 100; x += 4) d += `L${x} ${(y + amp * Math.sin((x / 100) * 9 + phase)).toFixed(1)}`;
  return `${d}L100 130L0 130Z`;
}

export function Glass({ b, size = 64 }) {
  const id = useId().replace(/[^a-zA-Z0-9]/g, '');
  const clipPath = useRef(null);
  const target = useRef(0);
  const shown = useRef(b.pct / 100);
  target.current = b.pct / 100;
  // the first level of a ladder is Bronze I; a one-time badge fills in its own colour
  const [c1, c2] = b.kind === 'once' ? [b.tone, `color-mix(in srgb, ${b.tone} 55%, #fff)`] : ['#a8672f', '#e8b07a'];

  useEffect(() => {
    const el = clipPath.current;
    if (!el) return undefined;
    if (reduced()) { el.setAttribute('d', waveD(target.current, 0)); return undefined; }
    return subscribe((t) => {
      shown.current += (target.current - shown.current) * 0.12;       // the water rises smoothly towards the new level
      if (Math.abs(target.current - shown.current) < 0.002) shown.current = target.current;
      el.setAttribute('d', waveD(shown.current, t / 380));
    });
  }, []);

  return (
    <span className="ag" style={{ '--s': `${size}px` }} role="img" aria-label={`${b.pct}% of the way to the first level`}>
      <svg viewBox="8 16 84 84" aria-hidden="true">
        <defs>
          <radialGradient id={`${id}g`} cx="34%" cy="28%" r="78%"><stop offset="0" stopColor={c2} /><stop offset="1" stopColor={c1} /></radialGradient>
          <clipPath id={`${id}c`}><path ref={clipPath} d={waveD(b.pct / 100, 0)} /></clipPath>
        </defs>
        <circle cx={CX} cy={CY} r={R} fill="rgba(120,110,160,.14)" stroke="rgba(120,110,160,.5)" strokeWidth="1.4" strokeDasharray="3 3" />
        <g clipPath={`url(#${id}c)`}>
          <circle cx={CX} cy={CY} r={R} fill={`url(#${id}g)`} />
          <circle cx={CX} cy={CY} r={R - 1} fill="none" stroke="rgba(255,255,255,.4)" strokeWidth="2" />
          <circle cx={CX} cy={CY} r={R - 5} fill="none" stroke="rgba(0,0,0,.12)" strokeWidth="1" />
          <ellipse cx="38" cy="42" rx="16" ry="8" fill="#fff" opacity=".35" transform="rotate(-30 38 42)" />
          <g transform="translate(30 38) scale(1.67)" fill="none" stroke="#fff" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" dangerouslySetInnerHTML={{ __html: PATHS[b.icon] || '' }} />
        </g>
      </svg>
    </span>
  );
}

export default function AchBadge({ b, tip }) {
  const tiered = b.kind === 'tiered';
  const goal = b.maxed ? (tiered ? 'Top level reached!' : 'Completed') : `${b.value} of ${b.next} ${b.unit}${b.nextName ? ` to ${b.nextName}` : ''}`;
  return (
    <div className={`ab ${b.earned ? '' : 'locked'}`} data-tip={tip}>
      <div className="ab-vis">{b.earned ? <Orb key={b.level} b={b} pop={b.isNew} /> : <Glass b={b} />}</div>
      {tiered && b.earned && <div className="ab-pips" style={{ '--pc': PIP[b.tier] }} aria-hidden="true">{[1, 2, 3].map((i) => <i key={i} className={i <= b.step ? 'on' : ''} />)}</div>}
      <b>{b.name}</b>
      <small className="ab-tier">{b.earned ? (tiered ? `${b.tierName} ${b.stepName}` : 'Earned') : 'Not earned yet'}</small>
      <div className="ab-meter" role="progressbar" aria-valuenow={b.pct} aria-valuemin={0} aria-valuemax={100} aria-label={`Progress for ${b.name}`}><i style={{ width: `${b.pct}%` }} /></div>
      <small className="ab-goal">{goal}</small>
    </div>
  );
}

/* ---------- small badges: the ones a student chooses to show next to their name ---------- */
const MINI = ['t-bronze', 't-silver', 't-gold', 't-platinum', 't-diamond', 't-legend'];
const tierLabel = (b) => (b.tierName ? `${b.tierName} ${b.stepName}` : 'Earned');

export function Mini({ b, i = 0 }) {
  return (
    <span className={`mb ${b.kind === 'once' ? 't-once' : MINI[b.tier]}`} style={{ '--i': i, '--tone': b.tone }} data-tip={`<b>${esc(b.name)}</b><br>${esc(tierLabel(b))}`} role="img" aria-label={`${b.name}, ${tierLabel(b)}`}>
      <Icon name={b.icon} />
    </span>
  );
}

// up to five small badges, overlapped; on hover they slide apart (with transform only, so the row around them never changes size)
export function MiniStack({ badges }) {
  if (!badges || !badges.length) return null;
  return <span className="mstack" tabIndex={0} aria-label={`Badges: ${badges.map((b) => b.name).join(', ')}`}>{badges.map((b, i) => <Mini key={b.key} b={b} i={i} />)}</span>;
}
