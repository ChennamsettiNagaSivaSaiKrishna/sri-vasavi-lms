import { useEffect, useRef, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { api } from '../api/client.js';
import Icon from './Icon.jsx';
import Badge from './Badge.jsx';
import ThemeSwitcher from './ThemeSwitcher.jsx';
import { useAuth } from '../context/AuthContext.jsx';
import { useUI } from '../context/UIContext.jsx';

import { ROLE_LABEL } from '../utils/roles.js';
import { Block } from '../context/UIConfigContext.jsx';
export { ROLE_LABEL };

// Header strip: instant role switcher (only when the user holds several roles) + theme controls.
export default function TopBar() {
  const { user, switchRole } = useAuth();
  const { toast } = useUI();
  const navigate = useNavigate();
  const [open, setOpen] = useState(false);
  const ref = useRef(null);
  const [unread, setUnread] = useState(0);

  // Unread message badge: refreshed every two minutes while the tab is visible (hidden tabs do not poll; the badge catches up when the
  // student returns) and right after a message is opened. Idle background tabs were the largest source of avoidable API traffic.
  useEffect(() => {
    let alive = true;
    const load = () => api.get('/messages/unread').then((d) => alive && setUnread(d.unread)).catch(() => {});
    const tick = () => { if (!document.hidden) load(); };
    load();
    const t = setInterval(tick, 120_000);
    window.addEventListener('sv:messages-read', load);
    document.addEventListener('visibilitychange', tick);
    return () => { alive = false; clearInterval(t); window.removeEventListener('sv:messages-read', load); document.removeEventListener('visibilitychange', tick); };
  }, [user.activeRole]);

  useEffect(() => {
    const close = (e) => { if (ref.current && !ref.current.contains(e.target)) setOpen(false); };
    const esc = (e) => { if (e.key === 'Escape') setOpen(false); };
    document.addEventListener('pointerdown', close); document.addEventListener('keydown', esc);
    return () => { document.removeEventListener('pointerdown', close); document.removeEventListener('keydown', esc); };
  }, []);

  const pick = async (role) => {
    setOpen(false);
    if (role === user.activeRole) return;
    try { await switchRole(role); navigate('/'); toast(`Switched to ${ROLE_LABEL[role]}`, 'success'); } catch (e) { toast(e.message, 'warn'); }
  };

  const multi = user.roles.length > 1;
  return (
    <div className="topbar">
      <div className="topbar-in">
        <Block id="topbar.roleswitch"><div className="role-switch" ref={ref}>
          {multi ? (
            <>
              <button type="button" className="btn btn-sm role-btn" aria-haspopup="listbox" aria-expanded={open} onClick={() => setOpen((o) => !o)}>
                <Icon name="users" /> <span>{ROLE_LABEL[user.activeRole]}</span> <Icon name="chevD" />
              </button>
              {open && (
                <ul className="role-menu clay" role="listbox" aria-label="Switch role">
                  {user.roles.map((r) => (
                    <li key={r}><button type="button" role="option" aria-selected={r === user.activeRole} className={r === user.activeRole ? 'on' : ''} onClick={() => pick(r)}>
                      {ROLE_LABEL[r]}{r === user.activeRole && <Icon name="check" />}</button></li>
                  ))}
                </ul>
              )}
            </>
          ) : <span className="chip">{ROLE_LABEL[user.activeRole]}</span>}
        </div></Block>
        <Block id="topbar.notices"><Link to="/notices" className="grid h-11 w-11 place-items-center rounded-full bg-surface text-ink shadow-clay-sm" aria-label="Notice board" title="Notice board"><Icon name="megaphone" /></Link></Block>
        <Block id="topbar.messages"><Link to="/messages" className="bell grid h-11 w-11 place-items-center rounded-full bg-surface text-ink shadow-clay-sm" aria-label={`Messages${unread ? `, ${unread} unread` : ''}`} title="Messages"><Icon name="bell" />{unread > 0 && <Badge kind="unread" count={unread} className="bell-count" />}</Link></Block>
        <Block id="topbar.theme"><ThemeSwitcher compact /></Block>
      </div>
    </div>
  );
}
