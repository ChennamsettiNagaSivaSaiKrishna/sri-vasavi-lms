import { useCallback, useEffect, useRef, useState } from 'react';
import Icon from '../components/Icon.jsx';
import SidePanel from '../components/SidePanel.jsx';
import { SearchBox } from '../components/ListFilters.jsx';
import { api } from '../api/client.js';
import { useUI } from '../context/UIContext.jsx';

// The clay tiles on a staff quiz card (taking now / submitted / not started) and the side panel they open: one tab per group, a search,
// and on Submitted the first three places as medal rows with a Gold / Silver / Bronze badge. Faculty always see real names here.
const PAGE = 20;
const MEDAL = ['🥇', '🥈', '🥉'];
const BADGE = ['Gold · 1st', 'Silver · 2nd', 'Bronze · 3rd'];
const HOW = { manual: ['Submitted', 'qpp-ok'], time: ['Time ran out', 'qpp-warn'], violations: ['Ended: warnings', 'qpp-bad'] };
const COL = ['#6c5ce7', '#e2703a', '#2a9d8f', '#c2456f', '#3a66c4', '#8a5a0c', '#17794a'];
const initials = (n) => String(n || '?').split(/\s+/).filter(Boolean).slice(0, 2).map((x) => x[0].toUpperCase()).join('');
const Av = ({ r }) => <span className="qpp-av" style={{ background: COL[r.id % COL.length] }} aria-hidden="true">{initials(r.name)}</span>;
const mins = (ms) => { const m = Math.max(0, Math.round(ms / 60000)); return m < 1 ? '< 1 min' : m < 60 ? `${m} min` : `${Math.floor(m / 60)} h ${m % 60} min`; };
const ago = (ms) => { const m = Math.round(ms / 60000); return m < 1 ? 'just now' : m < 60 ? `${m} min ago` : m < 1440 ? `${Math.round(m / 60)} h ago` : `${Math.round(m / 1440)} d ago`; };
const pct = (s, t) => (t ? Math.round((s / t) * 100) : 0);

export const isOpen = (t) => t.status === 'live' && !(t.closesAt && t.closesAt <= Date.now());

// t: the quiz; c: { now, done, not } or undefined while loading
export function QuizTiles({ t, c, onOpen }) {
  const live = isOpen(t);
  const notLabel = live || t.status === 'upcoming' ? 'not started' : 'missed';
  const n = (k) => (c ? c[k] : '–');
  return (
    <div className="qpt-wrap">
      <div className={`qpt ${live ? '' : 'two'}`}>
        {live && <button type="button" className="qpt-tile qpt-now" onClick={() => onOpen('now')} aria-label={`${n('now')} taking now: see who`}><b>{c && c.now > 0 && <span className="qpt-dot" aria-hidden="true" />}{n('now')}</b><span>taking now</span></button>}
        <button type="button" className="qpt-tile qpt-done" onClick={() => onOpen('done')} aria-label={`${n('done')} submitted: see who, with results`}><b>{n('done')}</b><span>submitted</span></button>
        <button type="button" className="qpt-tile qpt-not" onClick={() => onOpen('not')} aria-label={`${n('not')} ${notLabel}: see who`}><b>{n('not')}</b><span>{notLabel}</span></button>
      </div>
      {c && <span className="muted small">of {c.now + c.done + c.not} students{live ? ' · updates every 30 s' : ''}</span>}
    </div>
  );
}

export function QuizPeoplePanel({ test, group: first, onClose, onCounts }) {
  const { toast } = useUI();
  const [group, setGroup] = useState(first);
  const [q, setQ] = useState('');
  const [data, setData] = useState(null);
  const [more, setMore] = useState(false);
  const seq = useRef(0);
  const live = isOpen(test);
  const notLabel = live || test.status === 'upcoming' ? 'Not started' : 'Missed';

  const load = useCallback(async (quiet) => {
    const my = ++seq.current;
    if (!quiet) setData(null);
    const p = new URLSearchParams({ group, limit: PAGE, offset: 0 });
    if (q.trim()) p.set('q', q.trim());
    try {
      const d = await api.get(`/author/tests/${test.id}/people?${p}`);
      if (my !== seq.current) return;
      setData(d);
      if (onCounts) onCounts(test.id, d.counts);
    } catch (e) { if (my === seq.current) toast(e.message, 'warn'); }
  }, [test.id, group, q]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { const h = setTimeout(() => load(false), q ? 300 : 0); return () => clearTimeout(h); }, [load]); // eslint-disable-line react-hooks/exhaustive-deps
  // a live quiz: the open panel refreshes every 30 s while the page is on screen (the first page only, so "Show more" is not undone)
  useEffect(() => {
    if (!live) return undefined;
    const h = setInterval(() => { if (document.visibilityState === 'visible' && data && data.rows.length <= PAGE) load(true); }, 30000);
    return () => clearInterval(h);
  }, [live, load, data]);

  const showMore = async () => {
    setMore(true);
    const p = new URLSearchParams({ group, limit: PAGE, offset: data.rows.length });
    if (q.trim()) p.set('q', q.trim());
    try { const d = await api.get(`/author/tests/${test.id}/people?${p}`); setData((x) => ({ ...x, rows: [...x.rows, ...d.rows] })); } catch (e) { toast(e.message, 'warn'); } finally { setMore(false); }
  };

  const c = data ? data.counts : null;
  const tabs = [live && ['now', 'Taking now'], ['done', 'Submitted'], ['not', notLabel]].filter(Boolean);
  // rows are drawn by the group they were loaded for: right after a tab is tapped the previous group's rows are still here for a moment
  const rows = data && data.group === group ? data.rows : [];
  const ready = !!data && data.group === group;
  const searching = !!q.trim();
  const now = data ? data.now : Date.now();
  const top = group === 'done' && !searching ? rows.filter((r) => r.place <= 3) : [];
  const rest = group === 'done' && !searching ? rows.filter((r) => r.place > 3) : rows;

  const score = (r) => <span className="qpp-sc"><b>{r.score}/{r.total} <span className="muted small">{pct(r.score, r.total)}%</span></b><span className={`qpp-pill ${(HOW[r.reason] || HOW.manual)[1]}`}>{(HOW[r.reason] || HOW.manual)[0]}</span></span>;
  const line = (r) => {
    if (group === 'done') return <div key={r.id} className="qpp-row"><Av r={r} /><span className="qpp-nm"><b>{r.name}</b><small className="muted">{r.regId} · {mins(r.secs * 1000)}{searching && r.place <= 3 ? ` · ${BADGE[r.place - 1]}` : ''}</small></span>{score(r)}</div>;
    if (group === 'now') return <div key={r.id} className="qpp-row"><Av r={r} /><span className="qpp-nm"><b>{r.name}</b><small className="muted">{r.regId} · started {ago(now - r.startedAt)}{r.attemptNo > 1 ? ` · attempt ${r.attemptNo}` : ''}</small></span><span className="qpp-sc"><b>{mins(r.endsAt - now)} left</b>{r.violations > 0 && <span className="qpp-pill qpp-warn">{r.violations} {r.violations === 1 ? 'warning' : 'warnings'}</span>}</span></div>;
    return <div key={r.id} className="qpp-row"><Av r={r} /><span className="qpp-nm"><b>{r.name}</b><small className="muted">{r.regId}{r.depts.length ? ` · ${r.depts.join(', ')}` : ''}{r.year ? ` · Year ${r.year}` : ''}</small></span><span className={`qpp-pill ${r.leftAt ? 'qpp-warn' : 'qpp-mut'}`}>{r.leftAt ? `started, left ${ago(now - r.leftAt)}` : notLabel.toLowerCase()}</span></div>;
  };
  const empty = searching ? 'No one matches.' : group === 'now' ? 'No one is writing this quiz right now.' : group === 'done' ? 'No one has submitted yet.' : live ? 'Everyone has started or submitted.' : 'Everyone took this quiz.';

  return (
    <SidePanel title={test.title} onClose={onClose}>
      <div className="qpp">
        <div className="qpp-tabs" role="tablist" aria-label="Students">
          {tabs.map(([k, l]) => <button key={k} type="button" role="tab" aria-selected={group === k} className={group === k ? 'on' : ''} onClick={() => { setGroup(k); }}>{l}{c ? ` · ${c[k]}` : ''}</button>)}
        </div>
        <SearchBox value={q} onChange={setQ} placeholder="Search name or roll number" label="Search students" />
        {!ready ? <div className="muted small qpp-load">Loading…</div> : (
          <>
            {top.length > 0 && (
              <div className="qpp-top" aria-label="Top 3">
                {top.map((r) => (
                  <div key={r.id} className={`qpp-rk g${r.place}`}>
                    <span className="qpp-m" aria-hidden="true">{MEDAL[r.place - 1]}</span><Av r={r} />
                    <span className="qpp-nm"><b>{r.name}</b><span className={`qpp-bdg b${r.place}`}>{BADGE[r.place - 1]}</span><small className="muted">{r.regId} · {mins(r.secs * 1000)}</small></span>
                    {score(r)}
                  </div>
                ))}
              </div>
            )}
            <div className="qpp-list">{rest.map(line)}</div>
            {!rows.length && <div className="qz-empty"><span>{empty}</span></div>}
            {rows.length < data.total && <button type="button" className="btn btn-sm qpp-more" disabled={more} onClick={showMore}>{more ? 'Loading…' : `Show more (${data.total - rows.length} left)`}</button>}
          </>
        )}
      </div>
    </SidePanel>
  );
}
