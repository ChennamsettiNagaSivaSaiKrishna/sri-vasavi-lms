import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import Icon from './Icon.jsx';

// Side panel (quiz settings, bulk user update, subject editor): slides in from the right on a computer and fills the screen on a phone. The list behind it never moves, Save and
// Cancel stay in view, Esc / the close button / the phone's back gesture close it, and focus goes back to the button that opened it.
export default function SidePanel({ title, dirty, onClose, footer, children, wide = false }) {
  const box = useRef(null);
  const [on, setOn] = useState(false);
  const closeRef = useRef(onClose);
  closeRef.current = onClose;
  useEffect(() => {
    const opener = document.activeElement;
    const prev = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    const raf = setTimeout(() => { setOn(true); const f = box.current && box.current.querySelector('input:not([type=hidden]), select, textarea'); if (f) f.focus({ preventScroll: true }); }, 30);
    // the phone's back gesture closes the panel instead of leaving the page (the entry is added after a tick so a double mount in development adds one only)
    let pushed = false;
    const t = setTimeout(() => { window.history.pushState({ ...(window.history.state || {}), qp: 1 }, ''); pushed = true; }, 0);
    const onPop = () => { pushed = false; closeRef.current(); };
    window.addEventListener('popstate', onPop);
    return () => {
      clearTimeout(raf); clearTimeout(t); window.removeEventListener('popstate', onPop);
      document.body.style.overflow = prev;
      if (pushed && window.history.state && window.history.state.qp) window.history.back();
      if (opener && opener.isConnected && typeof opener.focus === 'function') opener.focus({ preventScroll: true });
    };
  }, []);
  const key = (e) => {
    if (e.key === 'Escape') { e.stopPropagation(); onClose(); return; }
    if (e.key !== 'Tab' || !box.current) return;
    const els = [...box.current.querySelectorAll('a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled])')].filter((x) => x.offsetParent !== null);
    if (!els.length) return;
    const a = els[0], z = els[els.length - 1];
    if (e.shiftKey && document.activeElement === a) { e.preventDefault(); z.focus(); } else if (!e.shiftKey && document.activeElement === z) { e.preventDefault(); a.focus(); }
  };
  return createPortal(
    <>
      <div className={`qp-ov ${on ? 'on' : ''}`} onClick={() => { if (!dirty) onClose(); }} aria-hidden="true" />
      <aside ref={box} className={`qp ${wide ? 'wide' : ''} ${on ? 'on' : ''}`} role="dialog" aria-modal="true" aria-label={title} onKeyDown={key}>
        <header className="qp-head"><h2>{title}</h2><button type="button" className="qp-x" onClick={onClose} aria-label="Close"><Icon name="x" /></button></header>
        <div className="qp-body">{children}</div>
        <footer className="qp-foot">{footer}</footer>
      </aside>
    </>,
    document.body,
  );
}
