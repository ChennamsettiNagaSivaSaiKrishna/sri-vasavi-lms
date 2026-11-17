import { useEffect, useRef } from 'react';

// A box with a fixed height and its own vertical scroll bar (so a long list does not make the page long).
//  - the bar shows only while the pointer is over the box or the box is being scrolled; wheel and touch work always
//  - a soft fade at the top and bottom shows that there is more in that direction
//  - `onScroll(el)` runs (once per frame) while scrolling; `onNearEnd()` runs when the bottom is close, so a list can load more
//  - `overlay` is drawn on top of the box and does NOT scroll with it (for example a pinned row)
export default function ScrollBox({ height = 340, scrollerRef, onScroll, onNearEnd, overlay, children, label }) {
  const own = useRef(null);
  const ref = scrollerRef || own;
  const timer = useRef(0), raf = useRef(0);

  const fade = () => {
    const s = ref.current; if (!s) return;
    s.style.setProperty('--f1', s.scrollTop > 4 ? 1 : 0);
    s.style.setProperty('--f2', s.scrollTop + s.clientHeight < s.scrollHeight - 4 ? 1 : 0);
  };
  useEffect(() => {
    fade();
    const s = ref.current;
    if (!s || typeof ResizeObserver === 'undefined') return undefined;
    const ro = new ResizeObserver(fade);
    ro.observe(s); if (s.firstElementChild) ro.observe(s.firstElementChild);
    return () => { ro.disconnect(); clearTimeout(timer.current); cancelAnimationFrame(raf.current); };
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const scrolled = () => {
    const s = ref.current;
    s.classList.add('moving'); clearTimeout(timer.current); timer.current = setTimeout(() => s.classList.remove('moving'), 700);
    cancelAnimationFrame(raf.current);
    raf.current = requestAnimationFrame(() => {
      fade();
      if (onScroll) onScroll(s);
      if (onNearEnd && s.scrollTop + s.clientHeight >= s.scrollHeight - 160) onNearEnd();
    });
  };

  return (
    <div className="sbox">
      <div ref={ref} className="sscroll fade" style={{ '--h': `${height}px` }} onScroll={scrolled} tabIndex={0} role="region" aria-label={label}>{children}</div>
      {overlay}
    </div>
  );
}
