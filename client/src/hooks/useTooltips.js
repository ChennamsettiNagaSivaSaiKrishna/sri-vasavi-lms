import { useEffect } from 'react';

// Only these tags survive in a tooltip; everything else is reduced to its text. DOMParser builds an inert document (no script runs, no image loads).
const KEEP = new Set(['B', 'I', 'EM', 'STRONG', 'SMALL', 'BR']);
function fill(el, html) {
  const doc = new DOMParser().parseFromString(String(html), 'text/html');
  const copy = (from, to) => {
    for (const n of from.childNodes) {
      if (n.nodeType === 3) to.append(n.textContent);
      else if (n.nodeType === 1 && KEEP.has(n.tagName)) { const c = document.createElement(n.tagName.toLowerCase()); copy(n, c); to.append(c); }
      else if (n.nodeType === 1) copy(n, to);
    }
  };
  el.textContent = '';
  copy(doc.body, el);
}

// Global tooltip for [data-tip] elements (collapsed sidebar, heatmap cells, badges). Tip strings are markup built by the app; fill() keeps only a few safe tags.
export default function useTooltips() {
  useEffect(() => {
    const tip = document.getElementById('tooltip');
    if (!tip) return undefined;
    let cur = null;
    const show = (el) => {
      const text = el.dataset.tip; if (!text) return;
      if (el.closest('.sidebar') && !document.querySelector('.sidebar.collapsed') && !el.closest('.sb-bottom')) return;
      if (el.closest('.sb-bottom') && !document.querySelector('.sidebar.collapsed')) return;
      fill(tip, text); tip.classList.add('on');
      const r = el.getBoundingClientRect(), t = tip.getBoundingClientRect();
      const side = el.closest('.sidebar');
      let x = side ? r.right + 12 : r.left + r.width / 2 - t.width / 2;
      let y = side ? r.top + r.height / 2 - t.height / 2 : r.top - t.height - 8;
      if (y < 8) y = r.bottom + 8;
      x = Math.max(8, Math.min(innerWidth - t.width - 8, x));
      tip.style.transform = `translate(${x}px, ${y}px)`;
      tip.classList.toggle('side', !!side);
    };
    const over = (e) => { const el = e.target.closest?.('[data-tip]'); if (el && el !== cur) { cur = el; show(el); } else if (!el) { cur = null; tip.classList.remove('on'); } };
    const focus = (e) => { const el = e.target.closest?.('[data-tip]'); if (el) show(el); };
    const blur = () => tip.classList.remove('on');
    const scroll = () => { tip.classList.remove('on'); cur = null; };
    document.addEventListener('pointerover', over); document.addEventListener('focusin', focus); document.addEventListener('focusout', blur);
    addEventListener('scroll', scroll, { passive: true });
    return () => { document.removeEventListener('pointerover', over); document.removeEventListener('focusin', focus); document.removeEventListener('focusout', blur); removeEventListener('scroll', scroll); };
  }, []);
}
