import { Link } from 'react-router-dom';
import Icon from '../components/Icon.jsx';
import { ROLE_LABEL } from '../components/TopBar.jsx';
import { buildNav } from '../utils/nav.js';
import { useUIConfig } from '../context/UIConfigContext.jsx';
import { useAuth } from '../context/AuthContext.jsx';

// Landing screen for every non-student role until that role's dashboard ships (analytics, messaging: next milestones).
export default function StaffHome() {
  const { user } = useAuth();
  const { ui } = useUIConfig();
  const links = buildNav(user.activeRole, ui, user.toolsUnlocked).filter((n) => n.route !== 'profile' && n.route !== '');
  return (
    <div className="page">
      <header className="page-head"><div><span className="eyebrow">{ROLE_LABEL[user.activeRole]}</span><h1 className="display">Welcome, {user.name.split(' ').slice(-1)[0]}.</h1>
        <p className="muted">{user.departments.map((d) => d.code).join(' · ')}{user.roles.length > 1 ? ` · You also hold: ${user.roles.filter((r) => r !== user.activeRole).map((r) => ROLE_LABEL[r]).join(', ')} (use the role switcher above)` : ''}</p></div></header>
      <div className="glance">
        {links.map((n) => <Link key={n.to} className="clay glance-card" to={n.to}><span className="gc-ico"><Icon name={n.icon} /></span><div><small>Open</small><b>{n.label}</b></div></Link>)}
      </div>
    </div>
  );
}
