import Loader from '../components/Loader.jsx';
import { Link } from 'react-router-dom';
import Home from './Home.jsx';
import StaffHome from './StaffHome.jsx';
import TodayHome from './TodayHome.jsx';
import Icon from '../components/Icon.jsx';
import { Block } from '../context/UIConfigContext.jsx';

import { WidgetGrid, FormHost } from '../components/widgets.jsx';
import { ROLE_LABEL } from '../components/TopBar.jsx';
import { useAuth } from '../context/AuthContext.jsx';
import { useApi } from '../hooks/useApi.js';

const ANALYTICS_ROLES = ['management', 'principal', 'hod', 'admin'];
const m = (id, label, source) => ({ id, type: 'metric', width: 'third', props: { label, source } });
export const DEFAULT_DASHBOARD = [
  m('m1', 'Students', 'students'), m('m2', 'Faculty', 'faculty'), m('m3', 'Logged in today', 'loggedToday'),
  m('m4', 'Average attendance', 'avgAttendance'), m('m5', 'Average quiz marks', 'avgMarks'), m('m6', 'Course progress', 'progress'),
  { id: 'c1', type: 'chart', width: 'half', props: { title: 'Daily logins (last 14 days)', source: 'loginTrend' } },
  { id: 'c2', type: 'chart', width: 'half', props: { title: 'Attendance % by department', source: 'deptAttendance' } },
  { id: 't1', type: 'table', width: 'full', props: { title: 'Department-wise summary', source: 'departments' } },
];

function LatestNotices() {
  const { data } = useApi('/notices?limit=4');
  const list = data?.notices || [];
  return (
    <section className="clay pad">
      <div className="row gap"><h3 className="grow"><Icon name="megaphone" /> Notice board</h3><Link className="btn btn-sm" to="/notices">All notices</Link></div>
      {!list.length ? <p className="muted">Nothing posted yet.</p> : <ul style={{ margin: '10px 0 0', paddingLeft: 18, display: 'grid', gap: 6 }}>{list.map((n) => <li key={n.id}>{n.pinned ? '📌 ' : ''}<b>{n.title}</b> <span className="chip">{n.category}</span></li>)}</ul>}
    </section>
  );
}

// "/" for every role: the admin-built layout when one exists, otherwise that role's default screen.
export default function RoleHome() {
  const { user } = useAuth();
  const layout = useApi('/layout/mine');
  const hasLayout = !!(layout.data?.widgets && layout.data.widgets.length);
  // the admin's own Home (TodayHome) has its numbers; the analytics are only needed for a layout built in the UI Builder
  const canSee = ANALYTICS_ROLES.includes(user.activeRole) && (user.activeRole !== 'admin' || hasLayout);
  const analytics = useApi('/analytics/overview', { enabled: canSee });
  const stats = useApi('/analytics/stats', { enabled: canSee });
  if (layout.loading || (canSee && analytics.loading && !analytics.data && !analytics.error)) return <div className="page"><Loader label="Loading…" /></div>;

  const custom = layout.data?.widgets;
  const ctx = { user, analytics: analytics.data, stats: stats.data };
  if (custom && custom.length) {
    return <div className="page"><header className="page-head"><div><span className="eyebrow">{ROLE_LABEL[user.activeRole]}</span><h1 className="display">Dashboard</h1></div></header><FormHost target={`home:${user.activeRole}`}><WidgetGrid widgets={custom} ctx={ctx} /></FormHost></div>;
  }
  if (user.activeRole === 'student') return <Home />;
  if (['management', 'principal', 'hod'].includes(user.activeRole)) {
    const scope = user.activeRole === 'hod' ? `Your departments: ${user.departments.map((d) => d.code).join(', ')}` : 'All departments';
    return (
      <div className="page">
        <header className="page-head"><div><span className="eyebrow">{ROLE_LABEL[user.activeRole]}</span><h1 className="display">{user.activeRole === 'hod' ? 'Department overview' : 'College overview'}</h1><p className="muted">{scope} · live numbers refresh every minute</p></div></header>
        {analytics.error ? <p className="err" role="alert">{analytics.error.message}</p> : <WidgetGrid widgets={DEFAULT_DASHBOARD} ctx={ctx} />}
        <Block id="dash.notices"><LatestNotices /></Block>
      </div>
    );
  }
  if (user.activeRole === 'faculty' || user.activeRole === 'admin') return <TodayHome />; // what needs them today
  return <StaffHome />;
}
