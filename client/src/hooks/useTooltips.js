import { useEffect } from 'react';

// Global tooltip for [data-tip] elements (collapsed sidebar, heatmap cells, badges). Tip strings are trusted markup built by the app.
export default function useTooltips() {
  useEffect(() => {
    const tip = document.getElementById('tooltip');
    if (!tip) return undefined;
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
    const over = (e) => { const el = e.target.closest?.('[data-tip]'); if (el && el !== cur) { cur = el; show(el); } else if (!el) { cur = null; tip.classList.remove('on'); } };
    const focus = (e) => { const el = e.target.closest?.('[data-tip]'); if (el) show(el); };
    const blur = () => tip.classList.remove('on');
    const scroll = () => { tip.classList.remove('on'); cur = null; };
    document.addEventListener('pointerover', over); document.addEventListener('focusin', focus); document.addEventListener('focusout', blur);
    addEventListener('scroll', scroll, { passive: true });
    return () => { document.removeEventListener('pointerover', over); document.removeEventListener('focusin', focus); document.removeEventListener('focusout', blur); removeEventListener('scroll', scroll); };
  }, []);
}
