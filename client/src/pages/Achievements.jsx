import { useEffect, useMemo, useState } from 'react';
import Icon from '../components/Icon.jsx';
import { Block } from '../context/UIConfigContext.jsx';

import Avatar from '../components/Avatar.jsx';
import FlameBadge from '../components/FlameBadge.jsx';
import { useApi } from '../hooks/useApi.js';
import { useAuth } from '../context/AuthContext.jsx';
import { useUI } from '../context/UIContext.jsx';
import { api } from '../api/client.js';
import { esc, parseDay } from '../utils/format.js';
import { downloadCertificate } from '../utils/certificate.js';

const WEEK = ['S', 'M', 'T', 'W', 'T', 'F', 'S'];
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const METRIC = { all: (d) => d.login + (d.videoMin >= 30) + (d.videoMin >= 60) + d.tests * 1.5, login: (d) => d.login * 2, video: (d) => d.videoMin / 20, tests: (d) => d.tests * 2.5 };
const level = (v) => (v <= 0 ? 0 : v < 1.5 ? 1 : v < 2.5 ? 2 : v < 3.5 ? 3 : 4);
const FILTERS = [['all', 'All activity'], ['login', 'Logins'], ['video', 'Video ≥90%'], ['tests', 'Tests']];

function linkedInUrl(ct) {
  const d = new Date(ct.issued);
  const q = new URLSearchParams({ startTask: 'CERTIFICATION_NAME', name: ct.course, organizationName: 'Sri Vasavi Engineering College', issueYear: d.getFullYear(), issueMonth: d.getMonth() + 1, certId: ct.id, certUrl: `https://verify.veda.edu/${ct.id}` });
  return `https://www.linkedin.com/profile/add?${q}`;
}

function Heatmap({ activity }) {
  const [m, setM] = useState('all');
  const days = useMemo(() => activity.days.map((d) => ({ ...d, date: parseDay(d.date) })), [activity]);
  const cols = Math.ceil(days.length / 7);
  const monthRow = [];
  let lastM = -1;
  for (let w = 0; w < cols; w++) {
    const d = days[w * 7].date, mm = d.getMonth();
    monthRow.push(<span key={w}>{mm !== lastM && d.getDate() <= 7 ? MONTHS[mm] : ''}</span>);
    if (d.getDate() <= 7) lastM = mm;
  }
  const active = days.filter((d) => d.login).length, vid = days.reduce((s, d) => s + d.videoMin, 0), tc = days.reduce((s, d) => s + d.tests, 0);
  return (
    <section className="clay pad heat-card">
      <div className="heat-head"><div><h3>Academic activity</h3><p className="muted" id="heatSummary">{active} active days · {Math.round(vid / 60)} h verified video · {tc} tests submitted in the last 52 weeks</p></div>
        <div className="seg" id="heatMetric">{FILTERS.map(([k, l]) => <button key={k} className={m === k ? 'on' : ''} onClick={() => setM(k)}>{l}</button>)}</div></div>
      <div className="heat-scroll"><div className="heatmap" id="heatmap">
        <div className="hm-months" style={{ '--cols': cols }}>{monthRow}</div>
        <div className="hm-days"><span></span><span>Mon</span><span></span><span>Wed</span><span></span><span>Fri</span><span></span></div>
        <div className="hm-grid" style={{ '--cols': cols }}>
          {days.map((d) => <i key={d.date.getTime()} className={`l${level(METRIC[m](d))}`}
            data-tip={`<b>${d.date.toLocaleDateString('en-IN', { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' })}</b><br>${d.login ? 'Logged in' : 'No login'} · ${d.videoMin} min verified video · ${d.tests} test${d.tests === 1 ? '' : 's'}`} />)}
        </div>
      </div></div>
      <div className="heat-legend"><span>Less</span>{[0, 1, 2, 3, 4].map((l) => <i key={l} className={`l${l}`} />)}<span>More</span></div>
    </section>
  );
}

export default function Achievements() {
  const { user, patchUser } = useAuth();
  const { toast } = useUI();
  const ach = useApi('/achievements'), act = useApi('/achievements/activity'), board = useApi('/achievements/leaderboard');
  const [anon, setAnon] = useState(!!user.anonymous);
  useEffect(() => { setAnon(!!user.anonymous); }, [user.anonymous]);

  const toggleAnon = async (on) => {
    setAnon(on);
    try { await api.put('/profile/anonymous', { anonymous: on }); patchUser({ anonymous: on ? 1 : 0 }); toast(on ? 'Anonymous mode on — classmates see you as an anonymous scholar' : 'Anonymous mode off'); } catch (e) { setAnon(!on); toast(e.message, 'warn'); }
  };

  const a = ach.data;
  const today = new Date().getDay();
  const xp = a?.xp, streak = a?.streak;
  const pctXP = xp ? Math.min(100, Math.max(0, (xp.current / Math.max(1, xp.next)) * 100)) : 0; // never wider than its track, whatever the stored numbers are
  const BREAK = xp ? [['var(--violet)', 'Videos', xp.breakdown.videos], ['var(--saffron)', 'Tests', xp.breakdown.tests], ['var(--green)', 'Logins', xp.breakdown.logins], ['var(--lotus)', 'Badges', xp.breakdown.badges]] : [];

  return (
    <div className="page">
      <header className="page-head"><div><span className="eyebrow">Section 2</span><h1 className="display">Achievements &amp; Rewards</h1><p className="muted">Every verified watch, login and test you complete is counted here.</p></div></header>
      {ach.error && <p className="err" role="alert">{ach.error.message}</p>}

      {a && (
        <div className="ach-top">
          <Block id="ach.streak"><section className="clay streak-card">
            <div className="flame-wrap"><FlameBadge size={132} /></div>
            <div className="streak-info">
              <span className="eyebrow">Daily learning streak</span>
              <div className="streak-num"><b>{streak.days}</b><span>days</span></div>
              <span className="chip chip-amber big"><Icon name="zap" /> {streak.multiplier}x XP multiplier active</span>
              <div className="week-dots">{WEEK.map((d, i) => <span key={i} className={`${i <= today ? 'lit' : ''} ${i === today ? 'today' : ''}`}>{d}</span>)}</div>
              <small className="muted">Best: {streak.best} days · Keep it alive by watching one video to 90% today.</small>
            </div>
          </section></Block>
          <Block id="ach.xp"><section className="clay xp-card">
            <div className="xp-head"><span className="lvl-orb"><small>LEVEL</small><b>{xp.level}</b></span>
              <div><span className="eyebrow">Academic XP &amp; tier</span><h3 className="display">{xp.tier}</h3><p className="muted"><b className="ink">{xp.current.toLocaleString()}</b> / {xp.next.toLocaleString()} XP · {Math.max(0, xp.next - xp.current).toLocaleString()} XP to Level {xp.level + 1}</p></div></div>
            <div className="xp-bar" role="progressbar" aria-valuenow={xp.current} aria-valuemax={xp.next}><span style={{ width: `${pctXP}%` }} /><i style={{ left: `${pctXP}%` }} /></div>
            <div className="xp-break">{BREAK.map(([c, l, v]) => <span key={l}><i style={{ background: c }} />{l} {v.toLocaleString()}</span>)}</div>
          </section></Block>
        </div>
      )}

      {act.data && <Block id="ach.heatmap"><Heatmap activity={act.data} /></Block>}

      <div className="ach-grid">
        <Block id="ach.badges"><section className="clay pad">
          <h3>Badges</h3>
          <div className="badges">{(a?.badges || []).map((b) => (
            <div key={b.name} className={`badge ${b.earned ? '' : 'locked'}`} data-tip={`<b>${esc(b.name)}</b><br>${esc(b.desc)}${b.earned ? '' : '<br><i>Locked</i>'}`}>
              <span className="badge-orb" style={{ '--t': b.tone }}><Icon name={b.earned ? b.icon : 'lock'} /></span><b>{b.name}</b></div>
          ))}</div>
        </section></Block>
        <Block id="ach.leaderboard"><section className="clay pad">
          <div className="lb-head"><h3>Department leaderboard <small className="muted">{user.departmentCode}</small></h3>
            <label className="switch"><input type="checkbox" id="anon" checked={anon} onChange={(e) => toggleAnon(e.target.checked)} /><span></span><Icon name="eyeOff" /> Anonymous mode</label></div>
          <ol className="leaderboard" id="lb">
            {(board.data?.rows || []).map((r, i) => {
              const hidden = r.me ? anon : r.hidden;
              const name = hidden && r.me ? `Anonymous Scholar #${((i * 37 + 11) % 90) + 10}` : r.name;
              return (
                <li key={r.rank} className={`${r.me ? 'me' : ''} ${hidden ? 'anon' : ''}`}>
                  <span className={`rank r${r.rank}`}>{r.rank}</span>
                  <span className="lb-av">{r.me ? <Avatar kind={user.avatar} /> : hidden ? <Icon name="eyeOff" /> : r.name.split(' ').map((x) => x[0]).join('')}</span>
                  <span className="lb-name">{name}{r.me && <> <small>(you)</small></>}</span><span className="lb-xp mono">{r.xp.toLocaleString()} XP</span>
                </li>
              );
            })}
          </ol>
        </section></Block>
      </div>

      <Block id="ach.certificates"><section className="clay pad">
        <h3>Verified certificates vault</h3>
        <div className="certs">{(a?.certificates || []).map((ct) => (
          <div className="cert" key={ct.id}>
            <div className="cert-seal"><Icon name="award" /></div>
            <div className="cert-info"><b>{ct.course}</b><small>{ct.instructor} · Issued {new Date(ct.issued).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' })}</small><small className="mono">{ct.id} <span className="verified"><Icon name="check" /> Verified</span></small></div>
            <div className="cert-actions"><button className="btn btn-sm" aria-label="Download certificate" onClick={() => downloadCertificate(user, ct).then(() => toast('Certificate downloaded', 'success'))}><Icon name="download" /></button>
              <a className="btn btn-sm btn-linkedin" target="_blank" rel="noopener noreferrer" href={linkedInUrl(ct)}><Icon name="linkedin" /> Share</a></div>
          </div>
        ))}</div>
      </section></Block>
    </div>
  );
}
