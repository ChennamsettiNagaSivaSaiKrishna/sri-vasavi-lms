import { useCallback, useEffect, useRef, useState } from 'react';
import Icon from '../components/Icon.jsx';
import Pick from '../components/Pick.jsx';
import ScrollBox from '../components/ScrollBox.jsx';
import { api } from '../api/client.js';
import { useAuth } from '../context/AuthContext.jsx';
import { useUI } from '../context/UIContext.jsx';

// The leaderboard for faculty, HOD, admin, principal and management. Real names (Anonymous mode only hides a student from other students).
// What each role sees is decided by the server: faculty their own subjects' students, an HOD their departments, the others everyone.
const SCOPE_NOTE = {
  faculty: 'You see the students of the subjects you teach, and every figure is about those subjects only.',
  hod: 'You see the students of your own departments, and how those departments compare.',
  admin: 'You see every student and every department.',
  principal: 'You see every student and every department.',
  management: 'You see every student and every department.',
};
const SHOW = [['all', 'Everyone'], ['top', 'Top 10'], ['attention', 'Needs attention (lowest 10)']];
const COMPARE = [
  ['avg', 'Average per student', 'Average XP per student, so a big department does not win just by having more students.'],
  ['part', 'Participation', 'Share of the department\'s students who were active in the last 7 days.'],
  ['score', 'Overall score', 'Overall score: XP 30%, quiz average 25%, attendance 20%, course progress 15%, participation 10%.'],
];
const fmt = (m, v) => (v == null ? '–' : m === 'xp' ? `${Number(v).toLocaleString('en-IN')} XP` : ['quiz', 'attendance', 'progress'].includes(m) ? `${v}%` : m === 'streak' ? `${v} days` : `${v} ${m}`);
const initials = (n) => String(n).split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0]).join('').toUpperCase();
const pc = (v) => (v == null ? '–' : `${v}%`);
const low = (l) => (l === 'XP' ? l : l.toLowerCase());
const MEDAL = ['🥇', '🥈', '🥉'];

export default function Leaderboard() {
  const { user } = useAuth();
  const { toast } = useUI();
  const [f, setF] = useState({ by: 'xp', dept: '', year: '', course: '', show: 'all' });
  const [data, setData] = useState({ rows: [], total: 0, meta: null, loading: true });
  const [mode, setMode] = useState('avg');
  const busy = useRef(false), seq = useRef(0), scroller = useRef(null);

  const qs = (o, offset) => new URLSearchParams({ by: o.by, show: o.show, limit: '50', offset: String(offset), ...(o.dept && { dept: o.dept }), ...(o.year && { year: o.year }), ...(o.course && { course: o.course }) }).toString();
  const load = useCallback(async (o, offset) => {
    if (offset > 0 && busy.current) return;
    busy.current = true;
    const mine = ++seq.current;
    try {
      const d = await api.get(`/achievements/staff-board?${qs(o, offset)}`);
      if (mine !== seq.current) return;   // the filters changed meanwhile
      setData((s) => ({ rows: [...(offset ? s.rows.slice(0, offset) : []), ...d.rows], total: d.total, meta: d, loading: false }));
    } catch (e) { if (mine === seq.current) { setData((s) => ({ ...s, loading: false })); toast(e.message, 'warn'); } } finally { busy.current = false; }
  }, [toast]);
  useEffect(() => { busy.current = false; setData((s) => ({ ...s, loading: true })); if (scroller.current) scroller.current.scrollTop = 0; load(f, 0); }, [f, load]);

  const set = (k, v) => setF((s) => ({ ...s, [k]: v }));
  const loadMore = () => { if (data.rows.length < data.total) load(f, data.rows.length); };
  const m = data.meta, role = user.activeRole;
  const measure = m?.measures?.find((x) => x.key === f.by);
  const deps = m?.departments || [];
  const maxVal = Math.max(1, ...data.rows.map((r) => r.value || 0));
  const dKey = mode === 'avg' ? 'xp' : mode === 'part' ? 'participation' : 'score';
  const sortedDeps = [...deps].sort((a, b) => b[dKey] - a[dKey]);
  const dMax = Math.max(1, ...deps.map((d) => d[dKey]));

  // each combination sets the filters in one tap (a subject or year is chosen from what this viewer has)
  const firstCourse = m?.courses?.[0]?.id || '', yr = (m?.years || []).includes(3) ? '3' : String((m?.years || [])[0] || '');
  const combos = [
    ['Top students of a year', `Rank by XP, Year ${yr || '…'} only`, { by: 'xp', year: yr }],
    ['Who needs attention?', 'Lowest 10 by attendance', { by: 'attendance', show: 'attention' }],
    ['Quiz champions in a subject', 'Quiz average, one subject', { by: 'quiz', course: firstCourse }],
    ['Most consistent', 'Longest streaks', { by: 'streak' }],
    ['Video watchers', 'Most videos watched', { by: 'videos' }],
    ['Progress leaders in a subject', 'Course progress, one subject', { by: 'progress', course: firstCourse }],
    ['Badge collectors', 'Most badges earned', { by: 'badges' }],
    ['Early-warning list for mentors', 'Lowest 10 by course progress', { by: 'progress', show: 'attention' }],
    ['Top 10 overall', 'Best ten by XP', { by: 'xp', show: 'top' }],
    ...(role !== 'faculty' ? [['Department against department', 'Overall score of each department', { by: 'xp', _mode: 'score' }]] : []),
  ];
  const tryCombo = (o) => { const { _mode, ...rest } = o; if (_mode) setMode(_mode); setF({ by: 'xp', dept: '', year: '', course: '', show: 'all', ...rest }); scrollTo({ top: 0, behavior: 'smooth' }); };

  return (
    <div className="page">
      <header className="page-head"><div><span className="eyebrow">Leaderboard</span><h1 className="display">Student leaderboard</h1><p className="muted">{SCOPE_NOTE[role] || SCOPE_NOTE.admin} Names are shown in full: Anonymous mode only hides a student from other students.</p></div></header>

      <section className="clay pad">
        <div className="slb-filters">
          <Pick label="Rank by" value={f.by} onChange={(v) => set('by', v)}>{(m?.measures || [{ key: 'xp', label: 'XP' }]).map((x) => <option key={x.key} value={x.key}>{x.label}</option>)}</Pick>
          {role !== 'faculty' && <Pick label="Department" value={f.dept} onChange={(v) => set('dept', v)}><option value="">{role === 'hod' ? 'All my departments' : 'All departments'}</option>{(m?.deptOptions || []).map((d) => <option key={d.id} value={d.id}>{d.code}</option>)}</Pick>}
          <Pick label="Year" value={f.year} onChange={(v) => set('year', v)}><option value="">All years</option>{[1, 2, 3, 4].map((y) => <option key={y} value={y}>Year {y}</option>)}</Pick>
          <Pick label="Subject" value={f.course} onChange={(v) => set('course', v)}><option value="">{role === 'faculty' ? 'All my subjects' : 'All subjects'}</option>{(m?.courses || []).map((c) => <option key={c.id} value={c.id}>{c.code} · {c.title}</option>)}</Pick>
          <Pick label="Show" value={f.show} onChange={(v) => set('show', v)}>{SHOW.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</Pick>
        </div>
      </section>

      <div className="slb-grid">
        <section className="clay pad">
          <div className="lb-head"><h3 style={{ margin: 0 }}>Students by {measure ? low(measure.label) : 'XP'}</h3><span className="chip">{data.loading && !data.rows.length ? '…' : `${data.total} student${data.total === 1 ? '' : 's'}`}</span></div>
          {f.show === 'attention' && <p className="muted small" style={{ margin: '4px 0 0' }}>The ten with the lowest {measure ? low(measure.label) : 'score'}, lowest first. Students with no figure yet are left out.</p>}
          <ScrollBox height={460} scrollerRef={scroller} onNearEnd={loadMore} label="Student leaderboard">
            <ol className="leaderboard slb-list">
              {data.rows.map((r) => (
                <li key={r.id}>
                  <span className={`rank r${r.rank}`}>{r.rank ?? '–'}</span>
                  <span className="lb-av">{initials(r.name)}</span>
                  <span className="lb-who"><span className="lb-name" title={r.name}>{r.name}</span><small className="muted slb-sub">{r.regId} · {r.dept}{r.year ? ` · Year ${r.year}` : ''}</small></span>
                  <span className="slb-val"><b className="mono">{fmt(f.by, r.value)}</b><span className="slb-bar"><i style={{ width: `${r.value == null ? 0 : measure?.unit === '%' ? Math.min(100, r.value) : Math.min(100, (r.value / maxVal) * 100)}%` }} /></span></span>
                </li>
              ))}
            </ol>
            {data.loading && <p className="sbox-note">Loading…</p>}
            {!data.loading && !data.rows.length && <p className="sbox-note">Nobody matches these filters.</p>}
          </ScrollBox>
          {data.total > 8 && <p className="sbox-note">Scroll to see all {data.total}</p>}
        </section>

        {role !== 'faculty' && (
          <section className="clay pad">
            <h3 style={{ margin: 0 }}>Departments compared</h3>
            <div className="seg slb-seg" role="group" aria-label="Compare departments by">{COMPARE.map(([k, l]) => <button key={k} type="button" className={mode === k ? 'on' : ''} aria-pressed={mode === k} onClick={() => setMode(k)}>{l}</button>)}</div>
            <p className="muted small" style={{ margin: '8px 0 0' }}>{COMPARE.find((c) => c[0] === mode)[2]}{f.year ? ` (Year ${f.year} only)` : ''}</p>
            <div className="slb-deps">
              {sortedDeps.map((d, i) => (
                <div key={d.id} className="slb-dep">
                  <span className="medal">{MEDAL[i] || i + 1}</span>
                  <span><b>{d.code}</b> <small className="muted">{d.students} student{d.students === 1 ? '' : 's'}</small></span>
                  <b className="mono">{mode === 'avg' ? `${d.xp.toLocaleString('en-IN')} XP` : mode === 'part' ? `${d.participation}%` : `${d.score} pts`}</b>
                  <span className="slb-bar"><i style={{ width: `${(d[dKey] / dMax) * 100}%` }} /></span>
                  <small className="muted slb-dsub">Quiz {pc(d.quiz)} · Attendance {pc(d.attendance)} · Progress {pc(d.progress)}</small>
                </div>
              ))}
              {!sortedDeps.length && !data.loading && <p className="muted small">No departments to compare yet.</p>}
            </div>
          </section>
        )}
      </div>

      <section className="clay pad">
        <h3 style={{ margin: 0 }}><Icon name="sparkles" /> Quick combinations</h3>
        <p className="muted small" style={{ margin: '4px 0 10px' }}>Tap one to set the filters above in one go.</p>
        <div className="slb-combos">{combos.map(([t, d, o]) => <button type="button" key={t} className="slb-combo" onClick={() => tryCombo(o)}><b>{t}</b><span>{d}</span></button>)}</div>
      </section>
    </div>
  );
}
