import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import Icon from '../components/Icon.jsx';

const UICtx = createContext(null);
export const useUI = () => useContext(UICtx);

let uid = 0;

function ToastItem({ t, onDone }) {
  const [on, setOn] = useState(false);
  useEffect(() => {
    const a = requestAnimationFrame(() => setOn(true));
    const b = setTimeout(() => setOn(false), t.ms);
    const c = setTimeout(onDone, t.ms + 300);
    return () => { cancelAnimationFrame(a); clearTimeout(b); clearTimeout(c); };
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <div className={`toast toast-${t.kind} ${on ? 'in' : ''}`}>
      <Icon name={t.kind === 'success' ? 'check' : t.kind === 'warn' ? 'alert' : 'sparkles'} /><span>{t.msg}</span>
    </div>
  );
}

function ModalItem({ m, close }) {
  const [on, setOn] = useState(false);
  const ref = useRef(null);
  useEffect(() => {
    const prev = document.activeElement;
    const a = requestAnimationFrame(() => { setOn(true); ref.current?.querySelector('.modal-actions .btn:last-child')?.focus(); });
    const onKey = (e) => { if (e.key === 'Escape' && m.dismissable !== false) close(); };
    document.addEventListener('keydown', onKey);
    return () => { cancelAnimationFrame(a); document.removeEventListener('keydown', onKey); prev?.focus?.(); };
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <div className={`modal-wrap ${on ? 'in' : ''}`} onClick={(e) => { if (e.target === e.currentTarget && m.dismissable !== false) close(); }}>
      <div className={`modal clay ${m.tone || ''}`} role="dialog" aria-modal="true" ref={ref}>
        <h3>{m.title}</h3>
        <div className="modal-body">{m.body}</div>
        <div className="modal-actions">
          {(m.actions || []).map((a, i) => <button key={i} className={`btn ${a.cls || ''}`} onClick={() => a.onClick?.(close)}>{a.label}</button>)}
        </div>
      </div>
    </div>
  );
}

export function UIProvider({ children }) {
  const [toasts, setToasts] = useState([]);
  const [modals, setModals] = useState([]);

  const toast = useCallback((msg, kind = 'info', ms = 3200) => setToasts((l) => [...l, { id: ++uid, msg, kind, ms }]), []);
  const modal = useCallback((opts) => {
    const id = ++uid;
    const close = () => setModals((l) => l.filter((x) => x.id !== id));
    setModals((l) => [...l, { id, ...opts, close }]);
    return close;
  }, []);
  const closeAllModals = useCallback(() => setModals([]), []);
  const value = useMemo(() => ({ toast, modal, closeAllModals }), [toast, modal, closeAllModals]);

  const toastRoot = document.getElementById('toast-root'), modalRoot = document.getElementById('modal-root');
  return (
    <UICtx.Provider value={value}>
      {children}
      {toastRoot && createPortal(toasts.map((t) => <ToastItem key={t.id} t={t} onDone={() => setToasts((l) => l.filter((x) => x.id !== t.id))} />), toastRoot)}
      {modalRoot && createPortal(modals.map((m) => <ModalItem key={m.id} m={m} close={m.close} />), modalRoot)}
    </UICtx.Provider>
  );
}
