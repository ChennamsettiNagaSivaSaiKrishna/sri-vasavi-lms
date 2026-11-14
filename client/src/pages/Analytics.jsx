import Loader from '../components/Loader.jsx';
import { useEffect, useMemo, useState } from 'react';
import Icon from '../components/Icon.jsx';
import Pick from '../components/Pick.jsx';
import { Bars, Donut, group } from '../components/charts.jsx';
import useMedia from '../hooks/useMedia.js';
import { api } from '../api/client.js';
import { useAuth } from '../context/AuthContext.jsx';
import { useUI } from '../context/UIContext.jsx';
import { exportTable } from '../utils/exporter.js';
import { ROLE_LABEL } from '../components/TopBar.jsx';

const REPORTS = [
  ['overview', 'Analytics overview', 'Every headline number and chart band'],
  ['subjects', 'Subjects assigned', 'Each subject, its faculty, topics, enrolment and progress'],
  ['progress', 'Course progress', 'One row per student per subject'],
  ['enrolments', 'Enrolments by subject', 'How many students each subject has, with progress bands'],
  ['faculty', 'Faculty workload', 'Subjects, assigned students and scholars per faculty member'],
  ['attention', 'Students needing attention', 'Low attendance or low progress'],
  ['feedback', 'Topic feedback', 'The lowest-rated topics, from student ratings'],
];
const PROGRESS_COLORS = ['#c9c2da', '#e2a53a', '#2f9e6a'];
const QUIZ_COLORS = ['#d6454d', '#e2a53a', '#3a66c4', '#2f9e6a'];
const ATT_COLORS = ['#d6454d', '#e2a53a', '#2f9e6a'];

const Tile = ({ label, value, sub, accent }) => <div className="an-tile clay"><span className="muted small">{label}</span><b style={accent ? { color: accent } : undefined}>{value}</b>{sub && <small className="muted">{sub}</small>}</div>;
// `fold`: long tables collapse behind their title on phones so the page is a short list of headlines instead of one endless scroll.
const Card = ({ title, note, children, wide, fold }) => {
  const phone = useMedia('(max-width: 760px)');
  const body = <>{note && <p className="muted small" style={{ margin: '0 0 8px' }}>{note}</p>}{children}</>;
  if (fold && phone) return <details className={`clay pad an-card an-fold ${wide ? 'wide' : ''}`}><summary><h3>{title}</h3><Icon name="chevD" /></summary>{body}</details>;
  return <section className={`clay pad an-card ${wide ? 'wide' : ''}`}><h3>{title}</h3>{body}</section>;
};
const Bar = ({ v }) => <div className="progress-row" style={{ minWidth: 110 }}><div className="progress"><span style={{ width: `${v}%` }} /></div><b>{v}%</b></div>;

export default function Analytics() {
  const { user } = useAuth();
  const { toast } = useUI();
  const [f, setF] = useState({ deptId: '', courseId: '', year: '', days: '30' });
  const [data, setData] = useState(null);
  const [busy, setBusy] = useState(false);
  const [rep, setRep] = useState('overview');
  const [dl, setDl] = useState(false);
  const [fb, setFb] = useState(null);

  const qs = useMemo(() => { const p = new URLSearchParams(); Object.entries(f).forEach(([k, v]) => v && p.set(k, v)); return p.toString(); }, [f]);
  useEffect(() => {
    let live = true;
    setBusy(true);
    api.get(`/insights?${qs}`).then((d) => { if (live) setData(d); }).catch((e) => toast(e.message, 'warn')).finally(() => live && setBusy(false));
    return () => { live = false; };
  }, [qs]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { api.get(`/insights/feedback?${qs}`).then(setFb).catch(() => setFb(null)); }, [qs]);

  const set = (k, v) => setF((s) => ({ ...s, [k]: v, ...(k === 'deptId' ? { courseId: '' } : {}) }));
  const download = async (format) => {
    setDl(true);
    try { await exportTable(await api.get(`/insights/report/${rep}?${qs}`), format); } catch (e) { toast(e.message || 'Could not create the file', 'warn'); } finally { setDl(false); }
  };

  if (!data) return <div className="page"><Loader label="Loading analytics…" /></div>;
  const k = data.kpis, c = data.charts;
  const subjectPie = group(c.enrolBySubject, 6);
  const scope = data.options.departments.find((d) => String(d.id) === f.deptId);

  return (
    <div className="page">
      <header className="page-head"><div><span className="eyebrow">{ROLE_LABEL[user.activeRole]}</span><h1 className="display">Analytics</h1>
        <p className="muted">{scope ? `${scope.code} — ${scope.name}` : user.activeRole === 'hod' ? `Your departments: ${user.departments.map((d) => d.code).join(', ')}` : 'All departments'}{f.courseId ? ' · one subject' : ''}{f.year ? ` · Year ${f.year}` : ''} · {k.students} students</p></div>
        <div className="row gap" style={{ flexWrap: 'wrap', alignItems: 'end' }}>
          <Pick label="Download" value={rep} onChange={setRep}>{REPORTS.map(([id, label]) => <option key={id} value={id}>{label}</option>)}</Pick>
          <button className="btn btn-sm" disabled={dl} onClick={() => download('xlsx')}><Icon name="download" /> Excel</button>
          <button className="btn btn-sm" disabled={dl} onClick={() => download('csv')}><Icon name="download" /> CSV</button>
          <button className="btn btn-sm" disabled={dl} onClick={() => download('pdf')}><Icon name="download" /> PDF</button>
        </div></header>
      <p className="muted small" style={{ margin: '-10px 0 0' }}>{REPORTS.find((r) => r[0] === rep)[2]}. Downloads follow the filters below.</p>

      <section className="clay pad">
        <div className="filters-bar">
          <Pick label="Department" value={f.deptId} onChange={(v) => set('deptId', v)}><option value="">{user.activeRole === 'hod' ? 'All my departments' : 'All departments'}</option>{data.options.departments.map((d) => <option key={d.id} value={d.id}>{d.code}</option>)}</Pick>
          <Pick label="Subject" value={f.courseId} onChange={(v) => set('courseId', v)}><option value="">All subjects</option>{data.options.courses.map((x) => <option key={x.id} value={x.id}>{x.code} — {x.title}</option>)}</Pick>
          <Pick label="Year of study" value={f.year} onChange={(v) => set('year', v)}><option value="">All years</option>{[1, 2, 3, 4].map((y) => <option key={y} value={y}>Year {y}</option>)}</Pick>
          <Pick label="Activity period" value={f.days} onChange={(v) => set('days', v)}><option value="7">Last 7 days</option><option value="30">Last 30 days</option><option value="90">Last 90 days</option></Pick>
          {(f.deptId || f.courseId || f.year) && <button type="button" className="btn btn-sm" style={{ alignSelf: 'end' }} onClick={() => setF({ deptId: '', courseId: '', year: '', days: f.days })}><Icon name="x" /> Clear filters</button>}
        </div>
      </section>

      <div className={`an-tiles ${busy ? 'busy' : ''}`}>
        <Tile label="Students" value={k.students} />
        <Tile label="Faculty" value={k.faculty} />
        <Tile label="Subjects owned" value={k.subjects} />
        <Tile label="Enrolments" value={k.enrolments} />
        <Tile label="Average course progress" value={`${k.avgProgress}%`} />
        <Tile label="Average quiz score" value={k.avgQuiz == null ? '–' : `${k.avgQuiz}%`} />
        <Tile label="Average attendance" value={k.avgAttendance == null ? '–' : `${k.avgAttendance}%`} accent={k.avgAttendance != null && k.avgAttendance < data.filters.attendanceThreshold ? 'var(--red)' : undefined} />
        <Tile label={`Active in last ${f.days} days`} value={k.students ? `${Math.round((k.activeStudents / k.students) * 100)}%` : '–'} sub={`peak ${k.activeStudents} students a day`} />
      </div>

      {k.topSubject && (
        <section className="clay pad an-top">
          <span className="chip chip-green" style={{ justifySelf: 'start' }}>Highest enrolled subject</span>
          <h2 style={{ margin: '6px 0 0' }}>{k.topSubject.title} <small className="muted">{k.topSubject.code}</small></h2>
          <p className="muted" style={{ margin: 0 }}><b>{k.topSubject.enrolled}</b> of the selected students are enrolled in it{c.enrolBySubject.length > 1 ? ` — ${Math.round((k.topSubject.enrolled / Math.max(1, k.enrolments)) * 100)}% of all enrolments` : ''}.</p>
          {f.courseId !== k.topSubject.id && <button className="btn btn-sm" style={{ justifySelf: 'start' }} onClick={() => set('courseId', k.topSubject.id)}>Look at this subject only</button>}
        </section>
      )}

      <div className={`an-grid ${busy ? 'busy' : ''}`}>
        <Card title="Enrolments by subject" note={f.courseId ? 'Showing the chosen subject only.' : 'Click a slice to focus on that subject.'}>
          <Donut data={subjectPie} activeId={f.courseId} onPick={(id) => set('courseId', f.courseId === id ? '' : id)} unit="enrolments" />
        </Card>
        <Card title={c.studentsBy.by === 'year' ? 'Students by year of study' : 'Students by department'} note="Students in the selected group."><Donut data={c.studentsBy.rows} unit="students" /></Card>
        <Card title="Course progress" note="Each student–subject enrolment, by how far the student has got."><Donut data={c.progressBands} colors={PROGRESS_COLORS} unit="enrolments" /></Card>
        <Card title="Quiz performance" note="Students by their average quiz score."><Donut data={c.quizBands} colors={QUIZ_COLORS} unit="students" empty="No quizzes taken yet" /></Card>
        <Card title="Attendance" note="Students by attendance percentage."><Donut data={c.attendanceBands} colors={ATT_COLORS} unit="students" /></Card>
        <Card title={`Students signing in each day (last ${f.days} days)`}><Bars data={c.logins} days={Number(f.days)} /></Card>
        <Card title={`New enrolments each day (last ${f.days} days)`} note="Enrolments made from the Courses catalogue."><Bars data={c.enrolments} days={Number(f.days)} color="#2a9d8f" empty="No new enrolments in this period" /></Card>
      </div>

      <Card title="Subjects assigned and their progress" wide fold note="The subjects the chosen departments own, who teaches them and how the students are doing.">
        <div className="tbl-wrap"><table className="tbl cards">
          <thead><tr><th>Code</th><th>Subject</th><th>Dept</th><th>Faculty</th><th>Status</th><th>Topics</th><th>Enrolled</th><th>Progress</th><th>Completed</th></tr></thead>
          <tbody>
            {data.subjects.map((s) => (
              <tr key={s.id}><td data-l="Code" className="mono">{s.code}</td><td data-l="Subject"><b>{s.title}</b></td><td data-l="Dept">{s.dept || '–'}</td>
                <td data-l="Faculty">{s.faculty ? `${s.faculty}` : <span className="chip chip-amber">Not assigned</span>}</td>
                <td data-l="Status">{s.published ? <span className="chip chip-green">Published</span> : <span className="chip">Draft</span>}</td><td data-l="Topics">{s.topics}</td>
                <td data-l="Enrolled">{s.enrolledAll}{s.enrolled !== s.enrolledAll ? <small className="muted"> ({s.enrolled} selected)</small> : ''}</td><td data-l="Progress"><Bar v={s.progress} /></td><td data-l="Completed">{s.completed}</td></tr>
            ))}
            {!data.subjects.length && <tr><td colSpan={9} className="muted">No subjects match these filters.</td></tr>}
          </tbody></table></div>
      </Card>

      <Card title="Topic feedback — lowest rated first" wide fold note="Students rate every topic from 1 to 5 stars. Low ratings point at videos and notes that need another look.">
        {!fb || !fb.topics.length ? <p className="muted" style={{ margin: 0 }}>No topic has been rated yet for these filters.</p> : (
          <div className="tbl-wrap"><table className="tbl cards"><thead><tr><th>Topic</th><th>Subject</th><th>Faculty</th><th>Rating</th><th>Responses</th><th>Rated 1–2</th></tr></thead>
            <tbody>{fb.topics.map((t) => <tr key={t.id}><td data-l="Topic"><b>{t.title}</b></td><td data-l="Subject">{t.code} <small className="muted">{t.course}</small></td><td data-l="Faculty">{t.faculty || '–'}</td><td data-l="Rating"><span className={`chip ${t.avg < 3 ? 'chip-red' : t.avg < 4 ? 'chip-amber' : 'chip-green'}`}>{t.avg} / 5</span></td><td data-l="Responses">{t.responses}</td><td data-l="Rated 1–2">{t.low}%</td></tr>)}</tbody></table></div>
        )}
      </Card>

      <div className="an-grid two">
        <Card title="Faculty workload" fold note="Subjects owned, students assigned by the HOD, and how far the scholars in their subjects have got.">
          <div className="tbl-wrap"><table className="tbl cards"><thead><tr><th>Faculty</th><th>Subjects</th><th>Assigned</th><th>Scholars</th><th>Progress</th></tr></thead>
            <tbody>{data.faculty.map((w) => <tr key={w.id}><td data-l="Faculty"><b>{w.name}</b> <span className="mono muted small">{w.regId}</span></td><td data-l="Subjects">{w.subjects}</td><td data-l="Assigned">{w.assigned}</td><td data-l="Scholars">{w.scholars}</td><td data-l="Progress"><Bar v={w.scholarProgress} /></td></tr>)}
              {!data.faculty.length && <tr><td colSpan={5} className="muted">No faculty in these departments.</td></tr>}</tbody></table></div>
        </Card>
        <Card title="Students needing attention" fold note={`Attendance below ${data.filters.attendanceThreshold}% or course progress below 35%.`}>
          {data.truncated ? <p className="muted">Too many students to list — pick a department to see this table.</p> : (
            <div className="tbl-wrap"><table className="tbl cards"><thead><tr><th>Roll</th><th>Name</th><th>Dept</th><th>Why</th></tr></thead>
              <tbody>{data.attention.map((a) => <tr key={a.regId}><td data-l="Roll" className="mono">{a.regId}</td><td data-l="Name">{a.name}</td><td data-l="Dept">{a.dept}</td><td data-l="Why"><span className="chip chip-red">{a.why}</span></td></tr>)}
                {!data.attention.length && <tr><td colSpan={4} className="muted">Nobody needs attention for these filters.</td></tr>}</tbody></table></div>
          )}
        </Card>
        <Card title="Top performers" fold note="Highest course progress among students with at least one enrolment.">
          {data.truncated ? <p className="muted">Pick a department to see this table.</p> : (
            <div className="tbl-wrap"><table className="tbl cards"><thead><tr><th>Roll</th><th>Name</th><th>Dept</th><th>Progress</th></tr></thead>
              <tbody>{data.leaders.map((a) => <tr key={a.regId}><td data-l="Roll" className="mono">{a.regId}</td><td data-l="Name">{a.name}</td><td data-l="Dept">{a.dept}</td><td data-l="Progress"><Bar v={a.progress} /></td></tr>)}
                {!data.leaders.length && <tr><td colSpan={4} className="muted">No enrolments yet.</td></tr>}</tbody></table></div>
          )}
        </Card>
      </div>
    </div>
  );
}
