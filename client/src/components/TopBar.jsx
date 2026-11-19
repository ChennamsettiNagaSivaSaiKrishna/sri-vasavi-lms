import { useEffect, useRef, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import Icon from './Icon.jsx';
import Badge from './Badge.jsx';
import ThemeSwitcher from './ThemeSwitcher.jsx';
import { useAuth } from '../context/AuthContext.jsx';
import { useUI } from '../context/UIContext.jsx';

import { ROLE_LABEL, roleShort } from '../utils/roles.js';
import useMedia from '../hooks/useMedia.js';
import { Block } from '../context/UIConfigContext.jsx';
export { ROLE_LABEL };

// Header strip: instant role switcher (only when the user holds several roles) + theme controls.
export default function TopBar() {
  const { user, switchRole } = useAuth();
  const { toast } = useUI();
  const navigate = useNavigate();
  const [open, setOpen] = useState(false);
  const ref = useRef(null);
  // Unread Messages and Notice Board counts: the side menu already fetches them (every two minutes while the tab is visible, and right after either is
  // opened) and shares them, so the header does not ask the server a second time.
  const [unread, setUnread] = useState(() => window.__svUnread || {});
  useEffect(() => {
    const on = (e) => setUnread(e.detail || {});
    window.addEventListener('sv:unread', on);
    if (window.__svUnread) setUnread(window.__svUnread);
    return () => window.removeEventListener('sv:unread', on);
  }, []);
  const phone = useMedia('(max-width: 760px)');
  const roleName = (r) => (phone ? roleShort(r) : ROLE_LABEL[r]);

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
                <Icon name="users" /> <span>{roleName(user.activeRole)}</span> <Icon name="chevD" />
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
          ) : <span className="chip" title={ROLE_LABEL[user.activeRole]}>{roleName(user.activeRole)}</span>}
        </div></Block>
        <Block id="topbar.notices"><Link to="/notices" className="tb-link bell grid h-11 w-11 place-items-center rounded-full bg-surface text-ink shadow-clay-sm" aria-label={`Notice board${phone && unread.notices ? `, ${unread.notices} new` : ''}`} title="Notice board"><Icon name="megaphone" /><span className="tb-lbl">Notices</span>{phone && unread.notices > 0 && <Badge kind="unread" count={unread.notices} className="bell-count" />}</Link></Block>
        <Block id="topbar.messages"><Link to="/messages" className="tb-link bell grid h-11 w-11 place-items-center rounded-full bg-surface text-ink shadow-clay-sm" aria-label={`Messages${unread.messages ? `, ${unread.messages} unread` : ''}`} title="Messages"><Icon name="bell" /><span className="tb-lbl">Messages</span>{unread.messages > 0 && <Badge kind="unread" count={unread.messages} className="bell-count" />}</Link></Block>
        {!phone && <Block id="topbar.theme"><ThemeSwitcher compact /></Block>}
      </div>
    </div>
  );
}
