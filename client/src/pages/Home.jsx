import { Link } from 'react-router-dom';
import Icon from '../components/Icon.jsx';
import { Block } from '../context/UIConfigContext.jsx';

import Ring from '../components/Ring.jsx';
import FlameBadge from '../components/FlameBadge.jsx';
import { useAuth } from '../context/AuthContext.jsx';
import { useApi } from '../hooks/useApi.js';

// Signed-in landing screen: greeting plus the "today at a glance" cards (the 3D showpiece now lives on the public landing page).
export default function Home() {
  const { user } = useAuth();
  const courses = useApi('/courses'), tests = useApi('/tests'), ach = useApi('/achievements');

  const list = courses.data?.courses || [];
  const inProgress = list.map((c) => ({ c, p: c.pct })).filter((x) => x.p > 0 && x.p < 100).sort((a, b) => b.p - a.p)[0];
  const live = tests.data?.tests.find((t) => t.status === 'live');
  const streak = ach.data?.streak, xp = ach.data?.xp;
  const att = user.attendance == null ? null : Number(user.attendance), attTh = user.settings.attendanceThresholdPct; // null: no college day counted yet
  const hour = new Date().getHours();

  return (
    <div className="page home-below">
      <header className="page-head">
        <div>
          <span className="eyebrow">{hour < 12 ? 'Good morning' : hour < 17 ? 'Good afternoon' : 'Good evening'}</span>
          <h1 className="display">Welcome back, {user.name.split(' ')[0]}.</h1>
          <p className="muted">{streak ? `${streak.days}-day streak` : ''}{streak && xp ? ' · ' : ''}{xp ? `Level ${xp.level} ${xp.tier}` : ''} · {att == null ? 'attendance starts with your first college day' : `${att}% attendance`}</p>
        </div>
        <Link className="btn btn-gold" to="/courses">Continue learning <Icon name="chevR" /></Link>
      </header>
      <div className="glance">
        {inProgress && (
          <Block id="home.continue"><Link className="clay glance-card continue" to={`/course/${inProgress.c.id}`}>
            <span className="gc-ico" style={{ '--h1': inProgress.c.hue[0], '--h2': inProgress.c.hue[1] }}>{inProgress.c.glyph}</span>
            <div><small>Continue learning</small><b>{inProgress.c.title}</b><div className="progress"><span style={{ width: `${inProgress.p}%` }} /></div><small>{inProgress.p}% complete</small></div>
          </Link></Block>
        )}
<Block id="home.streak">        <Link className="clay glance-card" to="/achievements"><FlameBadge size={56} /><div><small>Learning streak</small><b>{streak ? streak.days : '–'} days</b><small className="chip chip-amber">{streak ? streak.multiplier : 1.5}x XP multiplier</small></div></Link></Block>
        {live && <Block id="home.live"><Link className="clay glance-card" to="/tests"><span className="gc-ico live"><Icon name="clipboard" /></span><div><small>Live now</small><b>{live.title}</b><small>{live.window}</small></div></Link></Block>}
<Block id="home.attendance">        <Link className="clay glance-card" to="/profile"><span className="gc-ring"><Ring pct={att ?? 0} size={56} stroke={6} /><b>{att == null ? '–' : `${Math.round(att)}%`}</b></span><div><small>Attendance</small>{att == null ? <><b>Not counted yet</b><small>Your first college day starts it</small></> : <><b>{att >= attTh ? 'Safe zone' : 'At risk'}</b><small>{Math.abs(att - attTh).toFixed(1)}% {att >= attTh ? 'above' : 'below'} the {attTh}% line</small></>}</div></Link></Block>
      </div>
    </div>
  );
}
