import { icon } from './icons.js';

export const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

export function fmt(sec) {
  sec = Math.max(0, Math.floor(sec || 0));
  const h = Math.floor(sec / 3600), m = Math.floor((sec % 3600) / 60), s = sec % 60;
  return h ? `${h}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}` : `${m}:${String(s).padStart(2, '0')}`;
}

export function toast(msg, kind = 'info', ms = 3200) {
  const root = document.getElementById('toast-root');
  const el = document.createElement('div');
  el.className = `toast toast-${kind}`;
  el.innerHTML = `${icon(kind === 'success' ? 'check' : kind === 'warn' ? 'alert' : 'sparkles')}<span>${esc(msg)}</span>`;
  root.appendChild(el);
  requestAnimationFrame(() => el.classList.add('in'));
  setTimeout(() => { el.classList.remove('in'); setTimeout(() => el.remove(), 300); }, ms);
}

// Returns a close() function. `actions` buttons receive close as argument.
export function modal({ title, body, actions = [], tone = '', dismissable = true }) {
  const root = document.getElementById('modal-root');
  const wrap = document.createElement('div');
  wrap.className = 'modal-wrap';
  wrap.innerHTML = `<div class="modal clay ${tone}" role="dialog" aria-modal="true" aria-label="${esc(title)}">
    <h3>${title}</h3><div class="modal-body">${body}</div>
    <div class="modal-actions">${actions.map((a, i) => `<button class="btn ${a.cls || ''}" data-i="${i}">${a.label}</button>`).join('')}</div></div>`;
  const prevFocus = document.activeElement;
  const close = () => { wrap.classList.remove('in'); setTimeout(() => wrap.remove(), 200); document.removeEventListener('keydown', onKey); prevFocus?.focus?.(); };
  const onKey = (e) => { if (e.key === 'Escape' && dismissable) close(); };
  wrap.addEventListener('click', (e) => {
    if (e.target === wrap && dismissable) close();
    const b = e.target.closest('[data-i]');
    if (b) actions[Number(b.dataset.i)].onClick?.(close);
  });
  document.addEventListener('keydown', onKey);
  root.appendChild(wrap);
  requestAnimationFrame(() => { wrap.classList.add('in'); wrap.querySelector('.modal-actions .btn:last-child')?.focus(); });
  return close;
}

// Global tooltip for [data-tip] elements (collapsed sidebar, heatmap cells, etc.).
export function initTooltips() {
  const tip = document.getElementById('tooltip');
  let cur = null;
  const show = (el) => {
    const text = el.dataset.tip; if (!text) return;
    if (el.closest('.sidebar') && !document.querySelector('.sidebar.collapsed') && !el.closest('.sb-bottom')) return;
    if (el.closest('.sb-bottom') && !document.querySelector('.sidebar.collapsed')) return;
    tip.innerHTML = text; tip.classList.add('on');
    const r = el.getBoundingClientRect(), t = tip.getBoundingClientRect();
    const side = el.closest('.sidebar');
    let x = side ? r.right + 12 : r.left + r.width / 2 - t.width / 2;
    let y = side ? r.top + r.height / 2 - t.height / 2 : r.top - t.height - 8;
    if (y < 8) y = r.bottom + 8;
    x = Math.max(8, Math.min(innerWidth - t.width - 8, x));
    tip.style.transform = `translate(${x}px, ${y}px)`;
    tip.classList.toggle('side', !!side);
  };
  document.addEventListener('pointerover', (e) => { const el = e.target.closest('[data-tip]'); if (el && el !== cur) { cur = el; show(el); } else if (!el) { cur = null; tip.classList.remove('on'); } });
  document.addEventListener('focusin', (e) => { const el = e.target.closest('[data-tip]'); if (el) show(el); });
  document.addEventListener('focusout', () => tip.classList.remove('on'));
  addEventListener('scroll', () => { tip.classList.remove('on'); cur = null; }, { passive: true });
}

// Clay-style avatars drawn in SVG (radial gradients + soft highlights).
const AV = {
  scholar: { bg: ['#ffd9a8', '#f29a3a'], shirt: '#5b4bc4', acc: `<path d="M22 30 50 18l28 12-28 12z" fill="#2a2140"/><path d="M34 36v9c0 4 7 7 16 7s16-3 16-7v-9" fill="#3b2f7a"/><path d="M76 31v14" stroke="#f2c14e" stroke-width="2.5"/><circle cx="76" cy="47" r="3" fill="#f2c14e"/>` },
  engineer: { bg: ['#c9f0e4', '#3fae8c'], shirt: '#f08a24', acc: `<path d="M27 40a23 21 0 0 1 46 0z" fill="#f6c343"/><rect x="23" y="38" width="54" height="6" rx="3" fill="#e0a92f"/><rect x="46" y="22" width="8" height="16" rx="3" fill="#f9d977"/>` },
  scientist: { bg: ['#dcd5ff', '#7b68ee'], shirt: '#f5f3ff', acc: `<path d="M30 40c2-14 38-14 40 0" fill="#3a2a2a"/><rect x="33" y="48" width="14" height="9" rx="4" fill="#bfe9ff" stroke="#2a2140" stroke-width="2"/><rect x="53" y="48" width="14" height="9" rx="4" fill="#bfe9ff" stroke="#2a2140" stroke-width="2"/><path d="M47 52h6" stroke="#2a2140" stroke-width="2"/>` },
  coder: { bg: ['#ffd3e2', '#e8638f'], shirt: '#2a2140', acc: `<path d="M30 41c1-15 39-15 40 0" fill="#2d1b14"/><path d="M27 55a23 23 0 0 1 46 0" fill="none" stroke="#2a2140" stroke-width="4"/><rect x="22" y="50" width="9" height="14" rx="4" fill="#5b4bc4"/><rect x="69" y="50" width="9" height="14" rx="4" fill="#5b4bc4"/>` },
};
export const AVATARS = ['scholar', 'engineer', 'scientist', 'coder'];
export function avatarSVG(kind = 'scholar') {
  const a = AV[kind] || AV.scholar;
  const id = `av-${kind}`;
  return `<svg class="avatar-svg" viewBox="0 0 100 100" aria-hidden="true"><defs>
    <radialGradient id="${id}-bg" cx="35%" cy="28%" r="80%"><stop offset="0" stop-color="${a.bg[0]}"/><stop offset="1" stop-color="${a.bg[1]}"/></radialGradient>
    <radialGradient id="${id}-sk" cx="38%" cy="30%" r="75%"><stop offset="0" stop-color="#f6c9a3"/><stop offset="1" stop-color="#c98a5f"/></radialGradient>
    <radialGradient id="av-hl" cx="50%" cy="50%" r="50%"><stop offset="0" stop-color="#fff" stop-opacity=".7"/><stop offset="1" stop-color="#fff" stop-opacity="0"/></radialGradient></defs>
    <circle cx="50" cy="50" r="48" fill="url(#${id}-bg)"/>
    <path d="M20 96c2-18 14-26 30-26s28 8 30 26" fill="${a.shirt}"/>
    <rect x="43" y="62" width="14" height="12" rx="6" fill="url(#${id}-sk)"/>
    <ellipse cx="50" cy="50" rx="20" ry="22" fill="url(#${id}-sk)"/>
    <ellipse cx="42" cy="51" rx="2.2" ry="2.8" fill="#2a2140"/><ellipse cx="58" cy="51" rx="2.2" ry="2.8" fill="#2a2140"/>
    <path d="M44 61q6 4 12 0" stroke="#8a3b2a" stroke-width="2" fill="none" stroke-linecap="round"/>
    <ellipse cx="37" cy="58" rx="3.5" ry="2" fill="#f08a8a" opacity=".45"/><ellipse cx="63" cy="58" rx="3.5" ry="2" fill="#f08a8a" opacity=".45"/>
    ${a.acc}
    <ellipse cx="38" cy="30" rx="16" ry="10" fill="url(#av-hl)"/></svg>`;
}

export function ring(pct, size = 44, stroke = 5, color = 'var(--green)') {
  const r = (size - stroke) / 2, c = 2 * Math.PI * r;
  return `<svg class="ring" width="${size}" height="${size}" viewBox="0 0 ${size} ${size}" aria-hidden="true">
    <circle cx="${size / 2}" cy="${size / 2}" r="${r}" fill="none" stroke="var(--track)" stroke-width="${stroke}"/>
    <circle cx="${size / 2}" cy="${size / 2}" r="${r}" fill="none" stroke="${color}" stroke-width="${stroke}" stroke-linecap="round"
      stroke-dasharray="${c}" stroke-dashoffset="${c * (1 - pct / 100)}" transform="rotate(-90 ${size / 2} ${size / 2})"/></svg>`;
}
