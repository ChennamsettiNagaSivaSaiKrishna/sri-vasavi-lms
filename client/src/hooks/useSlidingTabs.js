import { useEffect } from 'react';

// Segmented tab strips (.seg) get a raised thumb that glides to the active button instead of the highlight jumping.
// One observer serves every strip on every screen: it re-measures a strip when its buttons or their classes change.
function place(seg) {
  const on = seg.querySelector(':scope > button.on');
  if (!on || !on.offsetWidth) { seg.classList.remove('slide', 'ready'); return; }
  seg.classList.add('slide');
  seg.style.setProperty('--ix', `${on.offsetLeft}px`); seg.style.setProperty('--iy', `${on.offsetTop}px`);
  seg.style.setProperty('--iw', `${on.offsetWidth}px`); seg.style.setProperty('--ih', `${on.offsetHeight}px`);
  // the first placement snaps into position; only later moves animate
  if (!seg.classList.contains('ready')) requestAnimationFrame(() => requestAnimationFrame(() => seg.classList.add('ready')));
}

export default function useSlidingTabs() {
  useEffect(() => {
    let raf = 0;
    const dirty = new Set(), watched = new WeakSet();
    const flush = () => { raf = 0; dirty.forEach((s) => { if (s.isConnected) place(s); }); dirty.clear(); };
    const mark = (seg) => { dirty.add(seg); if (!raf) raf = requestAnimationFrame(flush); };
    const ro = new ResizeObserver((es) => es.forEach((e) => mark(e.target)));
    const adopt = (seg) => { if (!watched.has(seg)) { watched.add(seg); ro.observe(seg); } mark(seg); };
    const scan = (root = document) => { if (root.matches?.('.seg')) adopt(root); root.querySelectorAll?.('.seg').forEach(adopt); };
    const mo = new MutationObserver((muts) => {
      for (const m of muts) {
        if (m.type === 'childList') m.addedNodes.forEach((n) => n.nodeType === 1 && scan(n));
        const el = m.target.nodeType === 1 ? m.target : m.target.parentElement;
        const seg = el?.closest?.('.seg');
        if (seg) mark(seg);
      }
    });
    mo.observe(document.body, { subtree: true, childList: true, attributes: true, attributeFilter: ['class'] });
    const refit = () => document.querySelectorAll('.seg').forEach(mark);
    addEventListener('resize', refit);
    document.fonts?.ready.then(refit);
    scan();
    return () => { cancelAnimationFrame(raf); mo.disconnect(); ro.disconnect(); removeEventListener('resize', refit); };
  }, []);
}
