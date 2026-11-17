import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import Icon from '../components/Icon.jsx';
import { Block } from '../context/UIConfigContext.jsx';

import Avatar from '../components/Avatar.jsx';
import FlameBadge from '../components/FlameBadge.jsx';
import AchBadge, { MiniStack } from '../components/AchBadge.jsx';
import ScrollBox from '../components/ScrollBox.jsx';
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
  const q = new URLSearchParams({ startTask: 'CERTIFICATION_NAME', name: ct.course, organizationName: 'Sri Vasavi Engineering College', issueYear: d.getFullYear(), issueMonth: d.getMonth() + 1, certId: ct.id, certUrl: `${location.origin}/achievements` });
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
  const ach = useApi('/achievements'), act = useApi('/achievements/activity');
  const [anon, setAnon] = useState(!!user.anonymous);
  useEffect(() => { setAnon(!!user.anonymous); }, [user.anonymous]);

  const toggleAnon = async (on) => {
    setAnon(on);
    try { await api.put('/profile/anonymous', { anonymous: on }); patchUser({ anonymous: on ? 1 : 0 }); toast(on ? 'Anonymous mode on — classmates see you as an anonymous scholar' : 'Anonymous mode off'); } catch (e) { setAnon(!on); toast(e.message, 'warn'); }
  };

  const a = ach.data;
  // unlocks the student has not seen yet: the pop plays, then the server is told so it does not play again
  const fresh = (a?.badges || []).filter((b) => b.isNew);
  const freshKey = fresh.map((b) => `${b.key}:${b.level}`).join(',');
  useEffect(() => {
    if (!freshKey) return undefined;
    toast(`New badge: ${fresh.map((b) => (b.tierName ? `${b.name} · ${b.tierName} ${b.stepName}` : b.name)).join(', ')}`, 'success');
    const t = setTimeout(() => { api.post('/achievements/badges/seen', {}).then(() => ach.reload(true)).catch(() => {}); }, 3500);
    return () => clearTimeout(t);
  }, [freshKey]); // eslint-disable-line react-hooks/exhaustive-deps
  // badges: a filter on top of a fixed-height scroll box
  const [filter, setFilter] = useState('all');
  const shownBadges = (a?.badges || []).filter((b) => filter === 'all' || (filter === 'earned' ? b.earned : !b.earned));

  // leaderboard: everyone in the department, a page at a time as the box is scrolled; my own row stays pinned while it is out of view
  const [lb, setLb] = useState({ rows: [], total: 0, me: null, loading: true });
  const [pin, setPin] = useState('');            // '' (my row is on screen), 'top' (scrolled past it) or 'bot' (it is further down)
  const lbRef = useRef(null), lbBusy = useRef(false), jumpNow = useRef(false);
  const loadPage = useCallback(async (offset, limit = 50) => {
    if (lbBusy.current) return null;
    lbBusy.current = true;
    try {
      const d = await api.get(`/achievements/leaderboard?limit=${limit}&offset=${offset}`);
      setLb((s) => ({ rows: [...s.rows.slice(0, offset), ...d.rows], total: d.total, me: d.me, loading: false }));
      return d;
    } catch { setLb((s) => ({ ...s, loading: false })); return null; } finally { lbBusy.current = false; }
  }, []);
  useEffect(() => { loadPage(0); }, [loadPage]);
  const loadMore = () => { if (lb.rows.length < lb.total) loadPage(lb.rows.length); };
  const myRow = () => (lbRef.current ? lbRef.current.querySelector('li.me') : null);
  const calcPin = useCallback(() => {
    const s = lbRef.current;
    if (!s || !lb.me) { setPin(''); return; }
    const el = s.querySelector('li.me');
    if (!el) { setPin('bot'); return; }          // my row is further down than what has been loaded so far
    const top = el.offsetTop, bot = top + el.offsetHeight, v0 = s.scrollTop, v1 = v0 + s.clientHeight;
    setPin(bot <= v0 + 6 ? 'top' : top >= v1 - 6 ? 'bot' : '');
  }, [lb.me]);
  useEffect(() => { calcPin(); }, [lb.rows, calcPin]);
  const jumpToMe = async () => {
    const go = () => { const el = myRow(); if (el) el.scrollIntoView({ block: 'center', behavior: 'smooth' }); return !!el; };
    if (go()) return;
    let n = lb.rows.length;                      // not loaded yet: load down to my rank first
    for (let tries = 0; tries < 30 && n < Math.min(lb.total, lb.me.rank + 5); tries++) {
      const d = await loadPage(n, Math.min(100, lb.me.rank + 5 - n));
      if (!d) { await new Promise((r) => setTimeout(r, 150)); continue; }
      if (!d.rows.length) break;
      n += d.rows.length;
    }
    jumpNow.current = true; setLb((s) => ({ ...s }));
  };
  useEffect(() => { if (jumpNow.current) { jumpNow.current = false; const el = myRow(); if (el) el.scrollIntoView({ block: 'center', behavior: 'smooth' }); } });
  const lbRow = (r, key) => {
    const hidden = r.me ? anon : r.hidden;
    const name = hidden && r.me ? `Anonymous Scholar #${((r.rank * 37 + 11) % 90) + 10}` : r.name;
    return (
      <li key={key} className={`${r.me ? 'me' : ''} ${hidden ? 'anon' : ''}`}>
        <span className={`rank r${r.rank}`}>{r.rank}</span>
        <span className="lb-av">{r.me ? <Avatar kind={user.avatar} /> : hidden ? <Icon name="eyeOff" /> : r.name.split(' ').map((x) => x[0]).join('')}</span>
        <span className="lb-who"><span className="lb-name" title={name}>{name}{r.me && <> <small>(you)</small></>}</span><MiniStack badges={r.badges} /></span>
        <span className="lb-xp mono">{r.xp.toLocaleString()} XP</span>
      </li>
    );
  };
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
          <div className="row" style={{ alignItems: 'center' }}><h3 style={{ margin: 0 }}>Badges</h3><span className="ab-count">{(a?.badges || []).filter((b) => b.earned).length} of {(a?.badges || []).length} earned</span></div>
          <p className="muted small" style={{ margin: '4px 0 0' }}>Each badge climbs from Bronze to Legendary, three levels in every tier. A badge you have not earned yet fills up like a glass as you get closer. Choose up to 5 to show next to your name in Personal information.</p>
          {fresh.length > 0 && <div className="ab-new" role="status"><span>New:</span>{fresh.map((b) => <b key={b.key}>{b.tierName ? `${b.name} · ${b.tierName} ${b.stepName}` : b.name}</b>)}</div>}
          <div className="ab-filter" role="group" aria-label="Show badges">{[['all', 'All'], ['earned', 'Earned'], ['going', 'In progress']].map(([k, l]) => <button key={k} type="button" className={filter === k ? 'on' : ''} aria-pressed={filter === k} onClick={() => setFilter(k)}>{l}</button>)}</div>
          <ScrollBox height={360} label="Badges">
            <div className="ab-grid">{shownBadges.map((b) => (
              <AchBadge key={b.key} b={b} tip={`<b>${esc(b.name)}</b><br>${esc(b.desc)}<br><i>${b.earned ? (b.tierName ? `${esc(b.tierName)} ${b.stepName}` : 'Earned') : 'Not earned yet'}</i>`} />
            ))}</div>
          </ScrollBox>
          {shownBadges.length > 6 && <p className="sbox-note">Scroll for more badges</p>}
        </section></Block>
        <Block id="ach.leaderboard"><section className="clay pad">
          <div className="lb-head"><h3>Department leaderboard <small className="muted">{user.departmentCode}</small></h3>
            <label className="switch"><input type="checkbox" id="anon" checked={anon} onChange={(e) => toggleAnon(e.target.checked)} /><span></span><Icon name="eyeOff" /> Anonymous mode</label></div>
          <p className="muted small" style={{ margin: '4px 0 0' }}>{lb.total ? `Everyone in your department: ${lb.total} student${lb.total === 1 ? '' : 's'}. ` : ''}The badges next to a name are the ones that student chose to show.</p>
          <ScrollBox height={400} scrollerRef={lbRef} onScroll={calcPin} onNearEnd={loadMore} label="Department leaderboard"
            overlay={lb.me && pin ? (
              <div className={`lb-pin ${pin}`}>
                {pin === 'bot' && <button type="button" className="jump" onClick={jumpToMe}>Jump to my row ↓</button>}
                <ol className="leaderboard">{lbRow(lb.me, 'pin')}</ol>
                {pin === 'top' && <button type="button" className="jump" onClick={jumpToMe}>Jump to my row ↑</button>}
              </div>
            ) : null}>
            <ol className="leaderboard" id="lb">{lb.rows.map((r, i) => lbRow(r, `${r.rank}-${i}`))}</ol>
            {lb.loading && <p className="sbox-note">Loading…</p>}
            {!lb.loading && lb.rows.length < lb.total && <p className="sbox-note">Loading more…</p>}
          </ScrollBox>
          {lb.total > 8 && <p className="sbox-note">Scroll to see all {lb.total} students</p>}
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
