import { Fragment, useEffect, useMemo, useRef, useState } from 'react';
import Icon from '../components/Icon.jsx';
import Pick from '../components/Pick.jsx';
import { api } from '../api/client.js';
import useMedia from '../hooks/useMedia.js';
import { matches } from '../utils/search.js';
import { useUI } from '../context/UIContext.jsx';
import { downloadText } from '../utils/certificate.js';
import { ago, clock, hours, tone, unitLabel, FILTERS, filterBy, SORTS, SORT_LABELS } from '../utils/scholarView.js';

const csvCell = (v) => `"${String(v ?? '').replace(/"/g, '""')}"`;
const PAGE = 50;

const Bar = ({ pct, color }) => <div className="progress-row sc-bar"><div className="progress"><span style={{ width: `${Math.min(100, pct)}%`, background: color || tone(pct) }} /></div><b>{pct}%</b></div>;
const Stat = ({ label, value, sub }) => <div className="clay pad sc-stat"><span className="muted small">{label}</span><b>{value}</b>{sub && <span className="muted small">{sub}</span>}</div>;
// a row of coloured parts (finished / part-way / not started); the numbers are also written out next to it, so colour is never the only signal
const Seg = ({ parts }) => (
  <div className="sc-seg" role="img" aria-label={parts.map((p) => `${p.n} ${p.label}`).join(', ')}>
    {parts.filter((p) => p.n > 0).map((p) => <span key={p.label} title={`${p.n} ${p.label}`} style={{ flex: p.n, background: p.color }} />)}
  </div>
);
const FIN = 'var(--green)', WIP = 'var(--amber, #e0a02a)', NONE = 'var(--track, #e3d8cb)';

// ---- one student in one course: unit by unit, topic by topic, item by item ----------------------------------------------------
export function StudentCourse({ courseId, studentId }) {
  const { toast } = useUI();
  const [d, setD] = useState(null);
  useEffect(() => { setD(null); api.get(`/mentoring/courses/${courseId}/scholars/${studentId}`).then(setD).catch((e) => toast(e.message, 'warn')); }, [courseId, studentId]); // eslint-disable-line react-hooks/exhaustive-deps
  if (!d) return <p className="muted small" style={{ margin: 0 }}>Loading…</p>;
  const s = d.summary;
  const item = (i) => {
    const icon = i.kind === 'video' ? 'video' : i.kind === 'quiz' ? 'clipboard' : i.kind === 'note' ? 'notes' : 'file';
    let state;
    if (i.kind === 'video') {
      state = i.done ? <span className="chip chip-green"><Icon name="check" /> Watched {clock(i.duration)}</span>
        : i.watched > 0 ? <span className="sc-vid"><Bar pct={i.duration ? Math.min(100, Math.round((100 * i.watched) / i.duration)) : 0} color={WIP} /><small className="muted">{clock(i.watched)} of {clock(i.duration)}{i.needSec ? ` · counts at ${clock(i.needSec)}` : ''}</small></span>
          : <span className="muted small">Not opened</span>;
    } else if (i.kind === 'quiz') {
      state = i.mark ? <span className={`chip ${i.mark.score * 2 >= i.mark.total ? 'chip-green' : 'chip-red'}`}>{i.mark.score}/{i.mark.total} · {Math.round((100 * i.mark.score) / i.mark.total)}%</span> : <span className="chip">Not taken</span>;
    } else state = i.done ? <span className="chip chip-green"><Icon name="check" /> Done</span> : <span className="chip">Not done</span>;
    return <div key={i.id} className="sc-item"><span className="sc-ik"><Icon name={icon} /> <span>{i.title}</span></span><span className="sc-is">{state}</span>{i.at && <span className="muted small sc-ia">{ago(new Date(i.at).toISOString())}</span>}</div>;
  };
  return (
    <div className="sc-sd">
      <div className="sc-sd-head"><b>{d.student.name}</b><span className="mono muted small">{d.student.regId}</span><span className="muted small">{d.course.code} · {d.course.title}</span></div>
      <div className="sc-stats">
        <Stat label="Watched" value={`${s.watched}%`} sub={`${clock(s.watchedSec)} of ${hours(s.videoSec)}`} />
        <Stat label="Topics finished" value={`${s.finished}/${s.total}`} sub={s.waiting ? `${s.waiting} begun, not finished` : 'none waiting'} />
        <Stat label="Units open" value={`${s.unitsOpen}/${s.units}`} sub={`next opens at ${d.unlockAt}%`} />
        <Stat label="Quiz average" value={s.quizAvg != null ? `${s.quizAvg}%` : '–'} />
        <Stat label="Last active" value={ago(s.last)} sub={s.now ? `Unit ${s.now.unit} · ${s.now.topic}` : 'has not started'} />
      </div>
      <p className="muted small" style={{ margin: 0 }}>A video counts as watched after {d.mandatoryPct}% of it is played. A topic is finished when every video, note, assignment and quiz in it is done.</p>
      {d.units.map((u) => (
        <details key={u.id} className="sc-unit" open={u.topics.some((t) => t.state === 'progress') || (u.unlocked && u.finished < u.counted && !d.units.some((x) => x.number < u.number && x.unlocked && x.finished < x.counted))}>
          <summary>
            <span className="sc-un"><b>{unitLabel(u.number, u.title)}</b><small className="muted">{u.finished}/{u.counted} topics finished · {u.watched}% of the video watched</small></span>
            <Bar pct={u.pct} />
            {u.unlocked ? <span className={`chip ${u.finished === u.counted ? 'chip-green' : ''}`}>{u.finished === u.counted ? 'Unit finished' : 'Open'}</span> : <span className="chip"><Icon name="lock" /> Locked · opens at {d.unlockAt}% of Unit {u.number - 1}</span>}
          </summary>
          <div className="sc-topics">
            {u.topics.map((t) => (
              <div key={t.id} className="sc-topic" data-state={t.state}>
                <div className="sc-th"><b>{t.n}. {t.title}</b>
                  <span className={`chip ${t.state === 'finished' ? 'chip-green' : t.state === 'progress' ? 'chip-amber' : ''}`}>{t.state === 'finished' ? 'Finished' : t.state === 'progress' ? 'In progress' : 'Not started'}</span>
                  {t.at && <span className="muted small">last opened {ago(new Date(t.at).toISOString())}</span>}</div>
                <div className="sc-items">{t.items.map(item)}</div>
              </div>
            ))}
          </div>
        </details>
      ))}
    </div>
  );
}

// ---- the whole class ---------------------------------------------------------------------------------------------------------
export default function Scholars() {
  const { toast } = useUI();
  const phone = useMedia('(max-width: 760px)');
  const [courses, setCourses] = useState(null);
  const [courseId, setCourseId] = useState('');
  const [data, setData] = useState(null);
  const [q, setQ] = useState('');
  const [filter, setFilter] = useState('all');
  const [sort, setSort] = useState('roll');
  const [shown, setShown] = useState(PAGE);
  const [opened, setOpened] = useState(() => new Set());
  const [detail, setDetail] = useState(null);

  // the Home screen links here with ?course=<id>&show=quiet: that course, with that filter chip on
  const fromUrl = useRef((() => { const u = new URLSearchParams(window.location.search); return { course: u.get('course'), show: FILTERS.some((f) => f.key === u.get('show')) ? u.get('show') : null }; })());
  useEffect(() => { api.get('/author/courses').then((d) => { setCourses(d.courses); const want = d.courses.find((c) => c.id === fromUrl.current.course); if (want || d.courses[0]) setCourseId((want || d.courses[0]).id); }).catch((e) => { setCourses([]); toast(e.message, 'warn'); }); }, []); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (!courseId) return;
    setData(null); setDetail(null); setOpened(new Set()); setFilter(fromUrl.current.show || 'all'); fromUrl.current.show = null; setShown(PAGE);
    api.get(`/mentoring/courses/${courseId}/scholars`).then(setData).catch((e) => toast(e.message, 'warn'));
  }, [courseId]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { setShown(PAGE); }, [q, filter, sort]);

  const total = data?.course.topics || 0;
  const rows = useMemo(() => (data ? filterBy(filter, data.scholars, total).filter((s) => matches(q, s.regId, s.name, s.depts, s.year ? `year ${s.year}` : '')).sort(SORTS[sort]) : []), [data, filter, q, sort, total]);
  const toggleOpen = (id) => setOpened((o) => { const n = new Set(o); if (n.has(id)) n.delete(id); else n.add(id); return n; });
  const exportCsv = () => downloadText(`scholars_${data.course.code}.csv`, `Roll,Name,Departments,Year,Watched %,Topics finished,Topics total,Quiz average %,Last active\n${rows.map((s) => [s.regId, s.name, s.depts.join('|'), s.year ?? '', s.watched, s.done, total, s.quizAvg ?? '', s.last ? s.last.slice(0, 16).replace('T', ' ') : 'never'].map(csvCell).join(',')).join('\n')}\n`, 'text/csv');

  if (courses && !courses.length) return <section className="clay pad"><p style={{ margin: 0 }}>No subject is assigned to you yet, so there are no scholars to show. Your HOD assigns subjects to faculty.</p></section>;
  const sm = data?.summary;
  return (
    <div className="pane-in sc">
      <section className="clay pad" style={{ display: 'grid', gap: 10 }}>
        <Pick label="Course" value={courseId} onChange={setCourseId}>{(courses || []).map((c) => <option key={c.id} value={c.id}>{c.code} — {c.title} · {c.published ? 'published' : 'draft'} · {c.students} enrolled</option>)}</Pick>
        {data && !data.course.published && <small className="hint warn">This course is a draft. Publish it in Course Studio so students of any department can find and enrol in it.</small>}
      </section>

      {data && (
        <>
          <div className="sc-stats">
            <Stat label="Scholars enrolled" value={sm.enrolled} sub="in this course" />
            <Stat label="Started" value={sm.started} sub={`${sm.notStarted} have not opened it`} />
            <Stat label="Average watched" value={`${sm.avgWatched}%`} sub={`of ${hours(data.course.videoSec)} of video`} />
            <Stat label="Average topics finished" value={sm.avgTopics} sub={`of ${total} topics`} />
            <Stat label="Completed" value={sm.completed} sub="all topics done" />
            <Stat label="Watch time, whole class" value={hours(sm.watchSec)} sub={`about ${sm.minutesPerActive} min per active student`} />
          </div>

          <div className="sc-two">
            <section className="clay pad" style={{ display: 'grid', gap: 12 }}>
              <div><h3 className="sc-h">How far the class has got</h3><p className="muted small" style={{ margin: 0 }}>Each bar counts the students who reached that point.</p></div>
              <div className="sc-fun">{data.funnel.map((f) => (
                <div key={f.key} className="sc-fr"><span>{f.label}</span><div><div className="sc-fb" title={`${f.n} students`} style={{ width: `${sm.enrolled ? (100 * f.n) / sm.enrolled : 0}%` }} /></div><b>{f.n} <span className="muted small">{sm.enrolled ? Math.round((100 * f.n) / sm.enrolled) : 0}%</span></b></div>
              ))}</div>
            </section>
            <section className="clay pad" style={{ display: 'grid', gap: 12, alignContent: 'start' }}>
              <div><h3 className="sc-h">When they were last active</h3><p className="muted small" style={{ margin: 0 }}>The last time each student watched or finished anything here.</p></div>
              {(() => {
                const a = data.activity, parts = [
                  { n: a.today, label: 'today', color: FIN }, { n: a.week, label: 'in the last 3 days', color: 'color-mix(in srgb, var(--green) 55%, var(--surface))' },
                  { n: a.older, label: '4 or more days ago', color: WIP }, { n: a.never, label: 'never opened', color: NONE }];
                return (<>
                  <Seg parts={parts} />
                  <div className="sc-leg">{parts.map((p) => <span key={p.label}><i style={{ background: p.color }} />{p.label}: <b>{p.n}</b></span>)}</div>
                  <div className="sc-two sc-mini"><div><span className="muted small">Active in the last 3 days</span><b>{a.today + a.week}</b></div><div><span className="muted small">Gone quiet (4+ days)</span><b>{a.older}</b></div></div>
                </>);
              })()}
            </section>
          </div>

          <section className="clay pad" style={{ display: 'grid', gap: 10 }}>
            <div><h3 className="sc-h">Topic by topic, whole class</h3><p className="muted small" style={{ margin: 0 }}>For every topic: how many students finished it, are part-way, or have not started. The red row is where the class thins out most.</p></div>
            <div className="sc-leg"><span><i style={{ background: FIN }} />Finished</span><span><i style={{ background: WIP }} />In progress</span><span><i style={{ background: NONE }} />Not started</span></div>
            {data.units.map((u, ui) => {
              const f = u.topics.reduce((a, t) => a + t.finished, 0), w = u.topics.reduce((a, t) => a + t.inProgress, 0), all = u.topics.length * sm.enrolled;
              return (
                <details key={u.id} className="sc-cu" open={ui === 0}>
                  <summary><b>{unitLabel(u.number, u.title)}</b><Seg parts={[{ n: f, label: 'finished', color: FIN }, { n: w, label: 'in progress', color: WIP }, { n: all - f - w, label: 'not started', color: NONE }]} /><span className="muted small">{all ? Math.round((100 * f) / all) : 0}% done</span></summary>
                  <div className="sc-ctopics">{u.topics.map((t) => (
                    <div key={t.id} className={`sc-ct ${data.drop && data.drop.topicId === t.id ? 'drop' : ''}`}>
                      <span className="muted small sc-n">{t.n}</span>
                      <span className="sc-ctn"><b>{t.title}</b>{data.drop && data.drop.topicId === t.id && <span className="chip chip-red">{data.drop.fewer} fewer students reach this topic</span>}
                        <small className="muted">{t.videoSec ? `${clock(t.videoSec)} video` : 'no video'}{t.note ? ' · note' : ''}{t.quiz ? ' · quiz' : ''}{t.classWatched != null ? ` · class watched ${t.classWatched}% of it` : ''}</small></span>
                      <Seg parts={[{ n: t.finished, label: 'finished', color: FIN }, { n: t.inProgress, label: 'in progress', color: WIP }, { n: t.notStarted, label: 'not started', color: NONE }]} />
                      <span className="small sc-ctc"><b>{t.finished}</b> finished · <b>{t.inProgress}</b> in progress</span>
                    </div>))}</div>
                </details>
              );
            })}
            {!data.units.length && <p className="muted small" style={{ margin: 0 }}>This course has no topics with content yet.</p>}
          </section>

          <section className="clay pad" style={{ display: 'grid', gap: 12 }}>
            <div><h3 className="sc-h">Students</h3><p className="muted small" style={{ margin: 0 }}>Press <b>Details</b> on a student to see every unit and topic: how much of each video they watched, which notes and quizzes are done, and when they last opened it.</p></div>
            <div className="row gap" style={{ flexWrap: 'wrap' }}>
              <label className="field grow" style={{ minWidth: 200 }}><span>Search</span><div className="input-wrap"><Icon name="search" /><input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Name, roll number, department…" /></div></label>
              <Pick label="Sort by" value={sort} onChange={setSort} className="sc-sort">{SORT_LABELS.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</Pick>
              <button className="btn btn-sm" style={{ alignSelf: 'end' }} onClick={exportCsv} disabled={!rows.length}><Icon name="download" /> CSV</button>
            </div>
            <div className="sc-chips" role="group" aria-label="Show">{FILTERS.map((f) => <button type="button" key={f.key} className={`btn btn-sm ${filter === f.key ? 'btn-primary' : ''}`} aria-pressed={filter === f.key} onClick={() => setFilter(f.key)}>{f.label} <small>{filterBy(f.key, data.scholars, total).length}</small></button>)}</div>
            <div className="tbl-wrap">
              <table className="tbl cards acc">
                <thead><tr><th>Roll</th><th>Name</th><th>Watched</th><th>Topics finished</th><th>Now on</th><th>Quiz avg</th><th>Last active</th><th /></tr></thead>
                <tbody>
                  {rows.slice(0, shown).map((s) => {
                    const open = opened.has(s.id), det = detail === s.id;
                    return (
                      <Fragment key={s.id}>
                        <tr className={open ? 'open' : ''}>
                          <td className="acc-head">
                            <button type="button" className="acc-btn" aria-expanded={open} onClick={() => toggleOpen(s.id)}>
                              <span className="acc-who"><b>{s.name}</b><span className="small muted"><span className="mono">{s.regId}</span>{s.depts.length ? ` · ${s.depts.join(', ')}` : ''}{s.year ? ` · Year ${s.year}` : ''}</span></span>
                              <span className="acc-tags"><span className={`chip ${s.last ? '' : 'chip-red'}`}>{s.last ? `${s.watched}% watched` : 'not started'}</span>{s.waiting > 0 && <span className="chip chip-amber">{s.waiting} unfinished</span>}</span>
                              <Icon name="chevD" />
                            </button>
                          </td>
                          <td data-l="Roll" className="mono acc-dup">{s.regId}</td>
                          <td data-l="Name" className="acc-dup acc-name"><b>{s.name}</b><br /><small className="muted">{s.depts.join(', ')}{s.year ? ` · Year ${s.year}` : ''}</small></td>
                          <td data-l="Watched" className="acc-more"><Bar pct={s.watched} /></td>
                          <td data-l="Topics finished" className="acc-more">{s.done}/{total}{s.waiting > 0 && <small className="muted"> · {s.waiting} begun, not finished</small>}</td>
                          <td data-l="Now on" className="acc-more small">{s.now ? `Unit ${s.now.unit} · ${s.now.topic}` : <span className="muted">Not started</span>}</td>
                          <td data-l="Quiz avg" className="acc-more">{s.quizAvg != null ? `${s.quizAvg}%` : '–'}</td>
                          <td data-l="Last active" className="acc-more">{ago(s.last)}</td>
                          <td className="acc-more acc-wide"><button type="button" className={`btn btn-sm ${det ? 'btn-primary' : ''}`} aria-expanded={det} onClick={() => setDetail(det ? null : s.id)}>{det ? 'Hide' : 'Details'}</button></td>
                          {phone && det && <td className="acc-more acc-wide sc-dcell"><StudentCourse key={s.id} courseId={courseId} studentId={s.id} /></td>}
                        </tr>
                        {!phone && det && <tr className="sc-drow"><td colSpan={8}><StudentCourse key={s.id} courseId={courseId} studentId={s.id} /></td></tr>}
                      </Fragment>
                    );
                  })}
                  {!rows.length && <tr><td colSpan={8} className="muted acc-wide">{data.scholars.length ? 'No student matches.' : 'Nobody has enrolled in this course yet.'}</td></tr>}
                </tbody>
              </table>
            </div>
            <div className="row gap center" style={{ flexWrap: 'wrap' }}>
              <span className="muted small">Showing {Math.min(shown, rows.length)} of {rows.length}{rows.length !== data.scholars.length ? ` (${data.scholars.length} enrolled)` : ''}.</span>
              {shown < rows.length && <button type="button" className="btn btn-sm" onClick={() => setShown((n) => n + PAGE)}>Show {Math.min(PAGE, rows.length - shown)} more</button>}
            </div>
          </section>
        </>
      )}
    </div>
  );
}
