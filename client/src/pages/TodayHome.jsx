import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import Icon from '../components/Icon.jsx';
import Loader from '../components/Loader.jsx';
import { useApi } from '../hooks/useApi.js';
import { useAuth } from '../context/AuthContext.jsx';
import { useUI } from '../context/UIContext.jsx';
import { fetchBlob } from '../api/client.js';
import StaffHome from './StaffHome.jsx';

// The faculty's and the admin's Home ("Today"): what needs them first, then live quizzes and courses (faculty) or the college's numbers and departments (admin).
// Everything comes from one summary request (/home/today), refreshed every minute while the page is open and visible.

const plural = (n, one, many) => `${n} ${n === 1 ? one : many}`;
const left = (ms) => { const m = Math.max(1, Math.round(ms / 60000)); return m >= 1440 ? plural(Math.round(m / 1440), 'day', 'days') : m >= 60 ? `${Math.round(m / 60)} h` : `${m} min`; };
const greeting = () => { const h = new Date().getHours(); return h < 12 ? 'Good morning' : h < 17 ? 'Good afternoon' : 'Good evening'; };
const today = () => new Date().toLocaleDateString('en-IN', { weekday: 'long', day: 'numeric', month: 'long' });

function Needs({ list }) {
  const { toast } = useUI();
  const [gone, setGone] = useState(() => new Set()); // a backup downloaded here disappears at once (the summary itself refreshes within a minute)
  const download = async (n) => {
    try {
      const blob = await fetchBlob(n.download);
      const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = `proctor-photos-${new Date().toISOString().slice(0, 10)}.zip`; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 2000);
      setGone((s) => new Set(s).add(n.key)); toast('Backup downloaded', 'success');
    } catch (e) { toast(e.message, 'warn'); }
  };
  const shown = list.filter((n) => !gone.has(n.key));
  if (!shown.length) return <div className="th-clear clay"><span className="th-tick"><Icon name="check" /></span><b>Nothing needs you right now</b><span className="muted small">New photos, deadlines and messages will show up here.</span></div>;
  return (
    <ul className="th-needs">
      {shown.map((n) => (
        <li key={n.key} className={`th-need clay ${n.tone ? `th-${n.tone}` : ''}`}>
          <span className="th-ni"><Icon name={n.icon} /></span>
          <span className="th-nt"><b>{n.title}</b><small>{n.sub}</small></span>
          {n.download
            ? <button type="button" className="btn btn-sm btn-primary" onClick={() => download(n)}><Icon name="download" /> {n.action}</button>
            : <Link className={`btn btn-sm ${n.tone === 'bad' ? 'btn-primary' : ''}`} to={n.to}>{n.action}</Link>}
        </li>
      ))}
    </ul>
  );
}

function LiveQuizzes({ live }) {
  const now = Date.now();
  if (!live.length) return <p className="muted small" style={{ margin: 0 }}>No quiz is live right now.</p>;
  return live.map((q) => {
    const pct = (n) => `${q.of ? (100 * n) / q.of : 0}%`;
    return (
      <Link key={q.id} className="th-lq" to={`/quizzes?q=${encodeURIComponent(q.title)}`}>
        <span className="th-lqt"><b>{q.title}</b>{q.closesAt ? <span className="th-pill">closes in {left(q.closesAt - now)}</span> : <span className="th-pill calm">no end date</span>}</span>
        <span className="th-track" role="img" aria-label={`${q.submitted} submitted, ${q.taking} taking it now, ${q.notStarted} not started, of ${q.of}`}><i className="done" style={{ width: pct(q.submitted) }} /><i className="now" style={{ width: pct(q.taking) }} /></span>
        <span className="th-legend"><span className="done">{q.submitted} submitted</span><span className="now">{q.taking} taking now</span><span>{q.notStarted} not started</span></span>
      </Link>
    );
  });
}

function Head({ user, needs }) {
  const n = needs.length;
  return (
    <header className="page-head th-head"><div>
      <span className="eyebrow">{today()}</span>
      <h1 className="display">{greeting()}, {user.name.split(' ').slice(-1)[0]}.</h1>
      <span className={`th-sum ${n ? '' : 'ok'}`}><Icon name={n ? 'flag' : 'check'} /> {n ? `${plural(n, 'thing needs', 'things need')} you` : 'All clear today'}</span>
    </div></header>
  );
}

function Faculty({ user, d }) {
  return (
    <div className="page th">
      <Head user={user} needs={d.needs} />
      <section className="th-sec" aria-label="Needs you"><h3>Needs you</h3><Needs list={d.needs} /></section>
      <div className="th-two">
        <section className="th-sec"><h3>Live quizzes <small>updates every minute</small></h3><div className="th-box clay"><LiveQuizzes live={d.live} />{d.liveTotal > d.live.length && <Link className="btn btn-sm" style={{ justifySelf: 'start' }} to="/quizzes">{plural(d.liveTotal - d.live.length, 'more live quiz', 'more live quizzes')}</Link>}</div></section>
        <section className="th-sec"><h3>My courses</h3>
          {d.courses.length ? d.courses.map((c) => (
            <Link key={c.id} className="th-course clay" to={`/studio/${encodeURIComponent(c.id)}`}>
              <span className="th-lqt"><b>{c.title}</b><span className="muted small">{plural(c.students, 'student', 'students')}</span></span>
              <span className="th-mini"><i style={{ width: `${c.progress}%` }} /></span>
              <span className="muted small">Average progress {c.progress}%</span>
            </Link>
          )) : <p className="muted small" style={{ margin: 0 }}>No course is assigned to you yet. Your HOD assigns subjects to faculty.</p>}
          {d.coursesTotal > d.courses.length && <Link className="btn btn-sm" style={{ justifySelf: 'start' }} to="/studio">All {d.coursesTotal} courses</Link>}
        </section>
      </div>
      <section className="th-sec"><h3>Quick start</h3><div className="th-quick">
        <Link className="btn btn-sm btn-primary" to="/quizzes?new=1"><Icon name="plus" /> New quiz</Link>
        <Link className="btn btn-sm" to="/studio"><Icon name="layers" /> Add to a course</Link>
        <Link className="btn btn-sm" to="/messages"><Icon name="mail" /> Message students</Link>
      </div></section>
    </div>
  );
}

function Admin({ user, d }) {
  const k = d.kpis;
  const tiles = [
    [k.signedIn, 'Students signed in today', `of ${k.students}`],
    [k.live, 'Quizzes live now', k.closingToday ? `${k.closingToday} close today` : ''],
    [k.attendance == null ? '–' : `${k.attendance}%`, 'Average attendance', 'all departments'],
    [k.unread, 'Unread messages', ''],
  ];
  return (
    <div className="page th">
      <Head user={user} needs={d.needs} />
      <div className="th-kpis">{tiles.map(([v, l, s]) => <div key={l} className="th-kpi clay"><b>{v}</b><span className="small">{l}</span>{s && <small className="muted">{s}</small>}</div>)}</div>
      <div className="th-two">
        <section className="th-sec" aria-label="Needs you"><h3>Needs you</h3><Needs list={d.needs} /></section>
        <section className="th-sec"><h3>Departments <small>attendance and quiz marks</small></h3>
          <div className="th-box clay">
            {d.departments.length ? d.departments.map((x) => (
              <div key={x.id} className="th-dept">
                <b title={x.name}>{x.code}</b>
                <span className="th-dm"><span className="th-mini"><i className={x.attendance != null && x.attendance < d.attendanceLimit ? 'low' : ''} style={{ width: `${x.attendance || 0}%` }} /></span><small className="muted">{plural(x.students, 'student', 'students')} · attendance {x.attendance == null ? '–' : `${x.attendance}%`}</small></span>
                <small>{x.marks == null ? 'no quizzes' : `marks ${x.marks}%`}</small>
              </div>
            )) : <p className="muted small" style={{ margin: 0 }}>No department has people yet.</p>}
            <Link className="btn btn-sm" to="/analytics" style={{ justifySelf: 'start' }}><Icon name="target" /> All analytics</Link>
          </div>
        </section>
      </div>
      <section className="th-sec"><h3>Quick start</h3><div className="th-quick">
        <Link className="btn btn-sm btn-primary" to="/users"><Icon name="user" /> Add user</Link>
        <Link className="btn btn-sm" to="/notices"><Icon name="megaphone" /> Post notice</Link>
        <Link className="btn btn-sm" to="/settings"><Icon name="sliders" /> Global parameters</Link>
      </div></section>
    </div>
  );
}

export default function TodayHome() {
  const { user } = useAuth();
  const { data, error, loading, reload } = useApi('/home/today');
  useEffect(() => {
    const t = setInterval(() => { if (document.visibilityState === 'visible') reload(true); }, 60000);
    return () => clearInterval(t);
  }, [reload]);
  if (loading && !data) return <div className="page"><Loader label="Loading…" /></div>;
  if (error && !data && error.status === 404) return <StaffHome />; // an API from before this Home existed
  if (error && !data) return <div className="page"><p className="err" role="alert">{error.message}</p><button className="btn" onClick={() => reload()}>Try again</button></div>;
  return data.role === 'admin' ? <Admin user={user} d={data} /> : <Faculty user={user} d={data} />;
}
