import { useEffect, useRef, useState } from 'react';
import Icon from './Icon.jsx';

// The "⋯" menu used on quiz cards and in the course editor.
// items: [label, icon, onClick, danger?, disabled?] (falsy entries are skipped). A danger item gets a line above it.
// text: the button's word ("More"); without it the button is just ⋯ and `label` names it for screen readers.
export default function MoreMenu({ items, text, label = 'More actions' }) {
  const [open, setOpen] = useState(false);
  const [up, setUp] = useState(false); // opens upwards when there is no room below (the phone's bottom bar)
  const box = useRef(null);
  const list = items.filter(Boolean);
  const buttons = () => [...(box.current?.querySelectorAll('[role="menuitem"]:not(:disabled)') || [])];
  const toggle = (focusFirst) => {
    if (!open && box.current) { const r = box.current.getBoundingClientRect(), bar = window.matchMedia('(max-width: 760px)').matches ? 96 : 0; setUp(r.bottom + 60 + list.length * 46 > window.innerHeight - bar); }
    setOpen(!open);
    if (!open && focusFirst) requestAnimationFrame(() => buttons()[0]?.focus());
  };
  useEffect(() => {
    if (!open) return undefined;
    const off = (e) => { if (box.current && !box.current.contains(e.target)) setOpen(false); };
    const esc = (e) => { if (e.key === 'Escape') { setOpen(false); box.current?.querySelector('.mm-btn')?.focus(); } };
    document.addEventListener('pointerdown', off); document.addEventListener('keydown', esc);
    return () => { document.removeEventListener('pointerdown', off); document.removeEventListener('keydown', esc); };
  }, [open]);
  // arrow keys move through the choices, Home/End jump to the ends
  const keys = (e) => {
    const all = buttons(), i = all.indexOf(document.activeElement);
    const to = { ArrowDown: i + 1, ArrowUp: i - 1, Home: 0, End: all.length - 1 }[e.key];
    if (to === undefined || !all.length) return;
    e.preventDefault(); all[(to + all.length) % all.length].focus();
  };
  return (
    <div className="tc-more" ref={box}>
      <button type="button" className={`btn btn-sm mm-btn ${text ? '' : 'mm-dots'}`} aria-haspopup="menu" aria-expanded={open} aria-label={text ? undefined : label}
        onClick={(e) => toggle(e.detail === 0)} onKeyDown={(e) => { if (e.key === 'ArrowDown' && !open) { e.preventDefault(); toggle(true); } }}>
        {text ? <><Icon name="more" /> {text}</> : <Icon name="dotsV" className="mm-h" />}
      </button>
      {open && (
        <div className={`tc-pop ${up ? 'up' : ''}`} role="menu" aria-label={label} onKeyDown={keys}>
          {list.map(([name, icon, fn, danger, disabled]) => [
            danger && <hr key={`${name}-hr`} aria-hidden="true" />,
            <button key={name} type="button" role="menuitem" disabled={disabled} className={danger ? 'tc-danger' : ''} onClick={() => { setOpen(false); fn(); }}><Icon name={icon} /> {name}</button>,
          ])}
        </div>
      )}
    </div>
  );
}
