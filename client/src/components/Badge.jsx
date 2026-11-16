import { useUIConfig } from '../context/UIConfigContext.jsx';
import { BADGE_ICONS } from './badgeIcons.js';

// Built-in look, used until the college config arrives (and for any value the admin has not set). Kept in step with server/src/services/badgeService.js.
const base = { style: 'clay', showIcon: true, weight: 'bold', holder: 'none', anim: 'none', rotate: 0 };
export const BADGE_DEFAULTS = {
  new:         { ...base, color: '#e0662a', color2: '#ff9a5a', icon: 'sparkle' },
  updated:     { ...base, color: '#c98a06', color2: '#f2bc3b', icon: 'refresh' },
  resume:      { ...base, color: '#5b4bd6', color2: '#8a7cf2', icon: 'play' },
  closes:      { ...base, color: '#d9480f', color2: '#f27a3a', icon: 'alarm' },
  live:        { ...base, color: '#d62828', color2: '#f35b5b', icon: 'live', anim: 'pulse' },
  missed:      { ...base, color: '#8f2a3c', color2: '#c04a5e', icon: 'xCircle' },
  certificate: { ...base, color: '#1f9d55', color2: '#4cc785', icon: 'medal' },
  unread:      { ...base, color: '#e0662a', color2: '#ff9a5a', icon: 'bell', showIcon: false },
};

// One drawn icon; `fillable` paths are filled by the Solid and Duotone weights (in CSS).
export function BadgeIcon({ name, className = '' }) {
  const paths = BADGE_ICONS[name] || BADGE_ICONS.sparkle;
  return (
    <svg className={`bdg-svg ${className}`} viewBox="0 0 24 24" aria-hidden="true" focusable="false">
      {paths.map(([d, f], i) => <path key={i} d={d} className={f ? 'f' : undefined} pathLength={1} />)}
    </svg>
  );
}

// <Badge kind="new">NEW</Badge>, <Badge kind="unread" count={3} />. `look` replaces the saved look (the admin's preview uses it).
export default function Badge({ kind, children, count, title, look, className = '', style }) {
  const { ui } = useUIConfig();
  const b = { ...(BADGE_DEFAULTS[kind] || BADGE_DEFAULTS.new), ...(look || (ui && ui.badges && ui.badges[kind]) || {}) };
  const isCount = count != null;
  const vars = { '--c': b.color, '--c2': b.color2, '--rot': `${b.rotate || 0}deg`, ...style };
  const holder = b.holder && b.holder !== 'none' ? ` bdg-h-${b.holder}` : '';
  return (
    <span className={`bdg bdg-${b.style} bdg-a-${b.anim} bdg-w-${b.weight}${isCount ? ' bdg-n' : ''}${b.showIcon && !isCount && holder ? ' has-holder' : ''} ${className}`} style={vars} title={title}
      aria-label={isCount ? `${count} unread` : undefined}>
      {b.showIcon && !isCount && <i className={`bdg-ic${holder}`} aria-hidden="true"><BadgeIcon name={b.icon} /></i>}
      {isCount ? (count > 99 ? '99+' : count) : <span>{children}</span>}
    </span>
  );
}
