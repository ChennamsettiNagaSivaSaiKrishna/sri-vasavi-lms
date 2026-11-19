import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Link, NavLink, useLocation } from 'react-router-dom';
import Icon from './Icon.jsx';
import Badge from './Badge.jsx';
import Ring from './Ring.jsx';
import Avatar from './Avatar.jsx';
import { useAuth } from '../context/AuthContext.jsx';
import { esc } from '../utils/format.js';
import { NAV_BY_ROLE, buildNav, phoneNav } from '../utils/nav.js';
import useMedia from '../hooks/useMedia.js';
import ThemeSwitcher from './ThemeSwitcher.jsx';
import { Block, useUIConfig } from '../context/UIConfigContext.jsx';
import { api } from '../api/client.js';

export { NAV_BY_ROLE };

const readCollapsed = () => { try { const v = localStorage.getItem('veda.sbCollapsed'); return v == null ? innerWidth < 900 : JSON.parse(v); } catch { return innerWidth < 900; } };

export default function Sidebar() {
  const { user, logout } = useAuth();
  const { pathname } = useLocation();
  const [collapsed, setCollapsed] = useState(readCollapsed);
  // unread counts on the Messages and Notice Board menu items: refreshed every two minutes while the tab is visible, and right after either is opened
  const [unread, setUnread] = useState({});
  useEffect(() => {
    let alive = true;
    const load = () => Promise.all([api.get('/messages/unread').catch(() => ({})), api.get('/notices/unread').catch(() => ({}))])
      .then(([m, n]) => alive && setUnread({ messages: m.unread || 0, notices: n.unread || 0 }));
    const tick = () => { if (!document.hidden) load(); };
    load();
    const t = setInterval(tick, 120_000);
    window.addEventListener('sv:messages-read', load); window.addEventListener('sv:notices-seen', load); document.addEventListener('visibilitychange', tick);
    return () => { alive = false; clearInterval(t); window.removeEventListener('sv:messages-read', load); window.removeEventListener('sv:notices-seen', load); document.removeEventListener('visibilitychange', tick); };
  }, []);

  useEffect(() => { window.__svUnread = unread; window.dispatchEvent(new CustomEvent('sv:unread', { detail: unread })); }, [unread]);

  useEffect(() => {
    document.body.classList.toggle('sb-collapsed', collapsed);
    try { localStorage.setItem('veda.sbCollapsed', JSON.stringify(collapsed)); } catch { /* storage unavailable */ }
  }, [collapsed]);

  const section = pathname.split('/')[1];
  const active = { course: 'courses', exam: 'tests' }[section] || section;
  const isStudent = user.activeRole === 'student';
  const { ui } = useUIConfig();
  const NAV = buildNav(user.activeRole, ui, user.toolsUnlocked);
  // Phones: at most five buttons, each with a word; the other pages, the name card, Appearance and Sign out are in the More sheet.
  const phone = useMedia('(max-width: 760px)');
  const pn = phone ? phoneNav(user.activeRole, NAV) : null;
  const items = pn ? pn.tabs : NAV;
  const inMore = !!(pn && pn.more.some((n) => n.route === active));
  const [moreOpen, setMoreOpen] = useState(false);
  useEffect(() => { setMoreOpen(false); }, [pathname, phone]);
  useEffect(() => {
    if (!moreOpen) return undefined;
    const esc = (e) => { if (e.key === 'Escape') setMoreOpen(false); };
    document.addEventListener('keydown', esc);
    return () => document.removeEventListener('keydown', esc);
  }, [moreOpen]);
  const a = user.attendance == null ? null : Number(user.attendance), safe = a == null || a > user.settings.attendanceThresholdPct; // null = no college day counted yet

  // The highlight is one gradient "puck" that slides to the active item (it moves in x on the phone dock, in y on the desktop rail).
  const nav = useRef(null), puck = useRef(null);
  const placePuck = useCallback(() => {
    const n = nav.current, p = puck.current, el = n?.querySelector('a.active, .pn-more.active'), box = el?.querySelector('.pn-ico');
    if (!n || !p || !el || !el.offsetWidth) { n?.classList.remove('has-puck', 'ready'); return; }
    // a long list scrolls inside the rail: bring the active tab into view
    if (n.scrollHeight > n.clientHeight) { if (el.offsetTop < n.scrollTop) n.scrollTop = Math.max(0, el.offsetTop - 8); else if (el.offsetTop + el.offsetHeight > n.scrollTop + n.clientHeight) n.scrollTop = el.offsetTop + el.offsetHeight - n.clientHeight + 8; }
    if (box) { // the icon square inside a phone tab: measured against the bar
      const nr = n.getBoundingClientRect(), r = box.getBoundingClientRect();
      p.style.setProperty('--px', `${r.left - nr.left - n.clientLeft + n.scrollLeft}px`); p.style.setProperty('--py', `${r.top - nr.top - n.clientTop + n.scrollTop}px`);
      p.style.setProperty('--pw', `${box.offsetWidth}px`); p.style.setProperty('--ph', `${box.offsetHeight}px`);
    } else {
      p.style.setProperty('--px', `${el.offsetLeft}px`); p.style.setProperty('--py', `${el.offsetTop}px`);
      p.style.setProperty('--pw', `${el.offsetWidth}px`); p.style.setProperty('--ph', `${el.offsetHeight}px`);
    }
    n.classList.add('has-puck');
    if (!n.classList.contains('ready')) requestAnimationFrame(() => requestAnimationFrame(() => n.classList.add('ready')));
  }, []);
  useLayoutEffect(placePuck, [placePuck, active, NAV.length, collapsed, phone, items.length]);
  useEffect(() => {
    const n = nav.current;
    if (!n) return undefined;
    const ro = new ResizeObserver(placePuck);
    ro.observe(n);
    const side = n.closest('.sidebar'); // the rail changes width while it collapses, which moves the items without resizing the nav list
    side?.addEventListener('transitionend', placePuck);
    addEventListener('resize', placePuck);
    return () => { ro.disconnect(); side?.removeEventListener('transitionend', placePuck); removeEventListener('resize', placePuck); };
  }, [placePuck]);

  return (
    <aside className={`sidebar ${collapsed ? 'collapsed' : ''}`} id="sidebar" aria-label="Primary">
      <div className="sb-top">
        <Link className="brand" to="/" data-tip="Home">
          <span className="brand-mark" aria-hidden="true">
            <svg viewBox="0 0 40 40"><defs><radialGradient id="bm" cx="35%" cy="30%"><stop offset="0" stopColor="#ffd58a" /><stop offset="1" stopColor="#e08a2e" /></radialGradient></defs><circle cx="20" cy="20" r="18" fill="url(#bm)" /><path d="M20 9c3 4 3 9 0 13-3-4-3-9 0-13Zm-9 7c4 1 7 4 8 8-4 0-7-3-8-8Zm18 0c-1 5-4 8-8 8 1-4 4-7 8-8ZM11 27h18" fill="#fff8ec" stroke="#fff8ec" strokeWidth="1.6" strokeLinecap="round" /></svg>
          </span>
          <span className="brand-text"><b>Sri Vasavi</b> LMS</span>
        </Link>
        <button className="sb-toggle" id="sbToggle" aria-expanded={!collapsed} aria-label={collapsed ? 'Expand sidebar' : 'Collapse sidebar'} data-tip={collapsed ? 'Expand' : ''} onClick={() => setCollapsed((c) => !c)}>
          <Icon name={collapsed ? 'expand' : 'collapse'} />
        </button>
      </div>

      <nav className="sb-nav" id="sbNav" ref={nav}>
        <span className="sb-puck" ref={puck} aria-hidden="true" />
        {items.map((n) => (
          <NavLink key={n.to} to={n.to} className={n.route === active ? 'active' : ''} aria-current={n.route === active ? 'page' : undefined} data-tip={pn ? undefined : esc(n.label)}>
            {pn ? (
              <><span className="pn-ico">{isStudent && n.route === 'profile' ? <span className="pn-av"><Avatar kind={user.avatar} /></span> : <Icon name={n.icon} />}</span><span className="pn-lbl">{n.tab}</span></>
            ) : (
              <><Icon name={n.icon} /><span className="lbl">{n.label}</span>{n.pill && <span className="nav-pill">{n.pill}</span>}{unread[n.route] > 0 && <Badge kind="unread" count={unread[n.route]} className="nav-pill" />}</>
            )}
          </NavLink>
        ))}
        {pn && pn.hasMore && (
          <button type="button" className={`pn-more ${inMore ? 'active' : ''}`} aria-expanded={moreOpen} aria-haspopup="dialog" onClick={() => setMoreOpen((o) => !o)}>
            <span className="pn-ico"><Icon name="more" /></span><span className="pn-lbl">More</span>
          </button>
        )}
      </nav>

      <div className="sb-bottom">
        {isStudent && (
          <Block id="sidebar.attendance"><Link className="attendance" id="sbAttendance" to="/profile" data-tip={`Attendance <b>${a == null ? 'not counted yet' : `${a}%`}</b> · ${a == null ? 'starts with your first college day' : safe ? `Safe (above ${user.settings.attendanceThresholdPct}%)` : `Below ${user.settings.attendanceThresholdPct}%`}`}>
            <span className="att-ring"><Ring pct={a ?? 0} size={40} stroke={4.5} color={safe ? 'var(--green)' : 'var(--red)'} /><b>{a == null ? '–' : Math.round(a)}</b></span>
            <span className="lbl att-text"><small>Attendance</small><b>{a == null ? '–' : `${a}%`}</b></span>
            <span className={`lbl badge-safe ${safe ? '' : 'risk'}`}><Icon name={safe ? 'shield' : 'alert'} />{a == null ? 'Just started' : safe ? `>${user.settings.attendanceThresholdPct}% Safe` : 'At risk'}</span>
          </Link></Block>
        )}
        <Block id="sidebar.profile"><Link className="mini-profile" id="sbProfile" to="/profile" data-tip={`${esc(user.name)}<br><small>${esc(user.regId)}</small>`}>
          <span className="mini-av"><Avatar kind={user.avatar} /></span>
          <span className="lbl mp-text"><b>{user.name}</b><small>{user.regId}{isStudent && user.departmentCode ? ` · ${user.departmentCode}` : ''}</small></span>
        </Link></Block>
        <Block id="sidebar.signout"><button type="button" className="btn btn-sm sb-signout" onClick={logout}>Sign out</button></Block>
      </div>
      {pn && moreOpen && createPortal(
        <div className="pn-sheet-wrap" onClick={() => setMoreOpen(false)}>
          <div className="pn-sheet clay" role="dialog" aria-label="More" onClick={(e) => e.stopPropagation()}>
            <span className="pn-grab" aria-hidden="true" />
            <Link className="pn-me" to="/profile"><span className="mini-av"><Avatar kind={user.avatar} /></span><span className="mp-text"><b>{user.name}</b><small>{user.regId} · My profile</small></span><Icon name="chevR" /></Link>
            <div className="pn-tiles">
              {pn.more.map((n) => <Link key={n.to} to={n.to} className={`pn-tile ${n.route === active ? 'on' : ''}`} aria-current={n.route === active ? 'page' : undefined}><Icon name={n.icon} /><span>{n.label}</span></Link>)}
            </div>
            <div className="pn-appear"><span>Appearance</span><ThemeSwitcher /></div>
            <button type="button" className="btn pn-signout" onClick={logout}>Sign out</button>
          </div>
        </div>,
        document.body,
      )}
    </aside>
  );
}
