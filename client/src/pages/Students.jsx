import { Fragment, useEffect, useMemo, useState } from 'react';
import Icon from '../components/Icon.jsx';
import Pick from '../components/Pick.jsx';
import { api } from '../api/client.js';
import { matches } from '../utils/search.js';
import { useAuth } from '../context/AuthContext.jsx';
import { useUI } from '../context/UIContext.jsx';
import { downloadText } from '../utils/certificate.js';

const csvCell = (v) => `"${String(v ?? '').replace(/"/g, '""')}"`;
const ago = (iso) => { if (!iso) return 'never'; const d = Math.floor((Date.now() - new Date(iso).getTime()) / 864e5); return d <= 0 ? 'today' : d === 1 ? 'yesterday' : `${d} days ago`; };
const tone = (p) => (p >= 70 ? 'var(--green)' : p >= 35 ? 'var(--amber, #e0a02a)' : 'var(--red)');

function Bar({ pct }) {
  return <div className="progress-row" style={{ minWidth: 120 }}><div className="progress"><span style={{ width: `${pct}%`, background: tone(pct) }} /></div><b>{pct}%</b></div>;
}
const Stat = ({ label, value }) => <div className="clay pad" style={{ padding: '12px 16px' }}><span className="muted small">{label}</span><div style={{ fontSize: '1.5rem', fontWeight: 800 }}>{value}</div></div>;

// ---- students assigned to this faculty member ------------------------------------------------------------------------------
function MyStudents() {
  const { user } = useAuth();
  const { toast } = useUI();
  const admin = user.activeRole === 'admin';
  const [faculty, setFaculty] = useState([]);
  const [facultyId, setFacultyId] = useState('');
  const [rows, setRows] = useState(null);
  const [q, setQ] = useState('');
  const [open, setOpen] = useState(null);
  const [detail, setDetail] = useState(null);

  useEffect(() => { if (admin) api.get('/mentoring/faculty').then((d) => setFaculty(d.faculty)).catch(() => {}); }, [admin]);
  useEffect(() => {
    if (admin && !facultyId) { setRows([]); return; }
    setRows(null); setOpen(null);
    api.get(`/mentoring/students${admin ? `?facultyId=${facultyId}` : ''}`).then((d) => setRows(d.students)).catch((e) => { setRows([]); toast(e.message, 'warn'); });
  }, [facultyId]); // eslint-disable-line react-hooks/exhaustive-deps

  const shown = useMemo(() => (rows || []).filter((s) => matches(q, s.regId, s.name, s.depts, s.year ? `year ${s.year}` : '')), [rows, q]);
  const avg = rows?.length ? Math.round(rows.reduce((a, s) => a + s.progress, 0) / rows.length) : 0;
  const behind = (rows || []).filter((s) => s.courses && s.progress < 35).length;

  const toggle = async (s) => {
    if (open === s.id) { setOpen(null); return; }
    setOpen(s.id); setDetail(null);
    try { setDetail(await api.get(`/mentoring/students/${s.id}`)); } catch (e) { toast(e.message, 'warn'); }
  };
  const exportCsv = () => downloadText('my_students.csv', `Roll,Name,Departments,Year,Courses,Progress %,Quiz average %,Attendance %,Last active\n${shown.map((s) => [s.regId, s.name, s.depts.join('|'), s.year ?? '', s.courses, s.progress, s.marks ?? '', s.attendance, s.lastActive ?? ''].map(csvCell).join(',')).join('\n')}\n`, 'text/csv');

  return (
    <div className="pane-in">
      {admin && <section className="clay pad"><Pick label="Faculty member" value={facultyId} onChange={setFacultyId}><option value="">Choose a faculty member…</option>{faculty.map((f) => <option key={f.id} value={f.id}>{f.name} ({f.regId}) — {f.students} students</option>)}</Pick></section>}
      <div className="glance" style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(150px, 1fr))', gap: 12 }}>
        <Stat label="Assigned students" value={rows ? rows.length : '…'} /><Stat label="Average course progress" value={`${avg}%`} /><Stat label="Falling behind (under 35%)" value={behind} />
      </div>
      <section className="clay pad" style={{ display: 'grid', gap: 12 }}>
        <div className="row gap" style={{ flexWrap: 'wrap' }}>
          <label className="field grow" style={{ minWidth: 200 }}><span>Search</span><div className="input-wrap"><Icon name="search" /><input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Name, roll number, department…" /></div></label>
          <button className="btn btn-sm" style={{ alignSelf: 'end' }} onClick={exportCsv} disabled={!shown.length}><Icon name="download" /> CSV</button>
        </div>
        <p className="muted small" style={{ margin: 0 }}>These are the students your HOD assigned to you. Progress counts every course the student is enrolled in. Open a row to see it course by course.</p>
        <div className="tbl-wrap">
          <table className="tbl cards">
            <thead><tr><th>Roll</th><th>Name</th><th>Dept</th><th>Courses</th><th>Progress</th><th>Quiz avg</th><th>Attendance</th><th>Last active</th><th /></tr></thead>
            <tbody>
              {shown.map((s) => (
                <Fragment key={s.id}>
                  <tr>
                    <td data-l="Roll" className="mono">{s.regId}</td><td data-l="Name"><b>{s.name}</b></td><td data-l="Dept">{s.depts.join(', ')}</td><td data-l="Courses">{s.courses}</td>
                    <td data-l="Progress">{s.courses ? <Bar pct={s.progress} /> : <span className="muted">Not enrolled yet</span>}</td>
                    <td data-l="Quiz avg">{s.marks != null ? `${s.marks}%` : '–'}</td><td data-l="Attendance">{s.attendance == null ? '–' : `${s.attendance}%`}</td><td data-l="Last active">{s.lastActive || 'never'}</td>
                    <td><button className="btn btn-sm" onClick={() => toggle(s)} aria-expanded={open === s.id}>{open === s.id ? 'Hide' : 'Courses'}</button></td>
                  </tr>
                  {open === s.id && (
                    <tr key={`${s.id}-d`}><td colSpan={9}>
                      {!detail ? <span className="muted">Loading…</span> : (
                        <div className="unfold" style={{ display: 'grid', gap: 8 }}>
                          {detail.courses.map((c) => (
                            <div key={c.id} className="row gap" style={{ alignItems: 'center', flexWrap: 'wrap' }}>
                              <span style={{ minWidth: 220 }}><b>{c.title}</b> <span className="muted small">{c.code} · {c.department}</span></span>
                              <Bar pct={c.progress} /><span className="muted small">{c.done}/{c.total} topics</span><span className="muted small">quiz {c.quizAvg != null ? `${c.quizAvg}%` : '–'}</span><span className="muted small">active {ago(c.last)}</span>
                            </div>
                          ))}
                          {!detail.courses.length && <span className="muted">This student has not enrolled in any course yet.</span>}
                        </div>
                      )}
                    </td></tr>
                  )}
                </Fragment>
              ))}
              {rows && !shown.length && <tr><td colSpan={9} className="muted">{rows.length ? 'No student matches your search.' : admin && !facultyId ? 'Choose a faculty member.' : 'No students have been assigned to you yet. Your HOD assigns students to faculty.'}</td></tr>}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}

// ---- scholars: everyone enrolled in one of my courses ----------------------------------------------------------------------
function Scholars() {
  const { toast } = useUI();
  const [courses, setCourses] = useState(null);
  const [courseId, setCourseId] = useState('');
  const [data, setData] = useState(null);
  const [q, setQ] = useState('');

  useEffect(() => { api.get('/author/courses').then((d) => { setCourses(d.courses); if (d.courses[0]) setCourseId(d.courses[0].id); }).catch((e) => { setCourses([]); toast(e.message, 'warn'); }); }, []); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (!courseId) return;
    setData(null);
    api.get(`/mentoring/courses/${courseId}/scholars`).then(setData).catch((e) => toast(e.message, 'warn'));
  }, [courseId]); // eslint-disable-line react-hooks/exhaustive-deps

  const shown = (data?.scholars || []).filter((s) => matches(q, s.regId, s.name, s.depts, s.year ? `year ${s.year}` : ''));
  const exportCsv = () => downloadText(`scholars_${data.course.code}.csv`, `Roll,Name,Departments,Year,Topics done,Progress %,Quiz average %,Last activity\n${shown.map((s) => [s.regId, s.name, s.depts.join('|'), s.year ?? '', s.done, s.progress, s.quizAvg ?? '', s.last ? s.last.slice(0, 10) : ''].map(csvCell).join(',')).join('\n')}\n`, 'text/csv');

  if (courses && !courses.length) return <section className="clay pad"><p style={{ margin: 0 }}>No subject is assigned to you yet, so there are no scholars to show. Your HOD assigns subjects to faculty.</p></section>;
  return (
    <div className="pane-in">
      <section className="clay pad" style={{ display: 'grid', gap: 10 }}>
        <Pick label="Course" value={courseId} onChange={setCourseId}>{(courses || []).map((c) => <option key={c.id} value={c.id}>{c.code} — {c.title} · {c.published ? 'published' : 'draft'} · {c.students} enrolled</option>)}</Pick>
        {data && !data.course.published && <small className="hint warn">This course is a draft. Publish it in Course Studio so students of any department can find and enrol in it.</small>}
      </section>
      {data && (
        <div className="glance" style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(150px, 1fr))', gap: 12 }}>
          <Stat label="Scholars enrolled" value={data.summary.enrolled} /><Stat label="Average progress" value={`${data.summary.avgProgress}%`} /><Stat label="Completed" value={data.summary.completed} /><Stat label="Not started" value={data.summary.notStarted} />
        </div>
      )}
      <section className="clay pad" style={{ display: 'grid', gap: 12 }}>
        <div className="row gap" style={{ flexWrap: 'wrap' }}>
          <label className="field grow" style={{ minWidth: 200 }}><span>Search</span><div className="input-wrap"><Icon name="search" /><input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Name, roll number, department…" /></div></label>
          <button className="btn btn-sm" style={{ alignSelf: 'end' }} onClick={exportCsv} disabled={!shown.length}><Icon name="download" /> CSV</button>
        </div>
        <div className="tbl-wrap">
          <table className="tbl cards">
            <thead><tr><th>Roll</th><th>Name</th><th>Dept</th><th>Year</th><th>Progress in this course</th><th>Topics done</th><th>Quiz avg</th><th>Last activity</th></tr></thead>
            <tbody>
              {shown.map((s) => (
                <tr key={s.id}>
                  <td data-l="Roll" className="mono">{s.regId}</td><td data-l="Name"><b>{s.name}</b></td><td data-l="Dept">{s.depts.join(', ')}</td><td data-l="Year">{s.year ?? '–'}</td>
                  <td data-l="Progress"><Bar pct={s.progress} /></td><td data-l="Topics done">{s.done}/{data.course.topics}</td><td data-l="Quiz avg">{s.quizAvg != null ? `${s.quizAvg}%` : '–'}</td><td data-l="Last activity">{ago(s.last)}</td>
                </tr>
              ))}
              {data && !shown.length && <tr><td colSpan={8} className="muted">{data.scholars.length ? 'No scholar matches your search.' : 'Nobody has enrolled in this course yet.'}</td></tr>}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}

// ---- topic feedback: what students rated and what confused them (anonymous) ---------------------------------------------------
function Feedback() {
  const { toast } = useUI();
  const [courses, setCourses] = useState(null);
  const [courseId, setCourseId] = useState('');
  const [data, setData] = useState(null);
  useEffect(() => { api.get('/author/courses').then((d) => { setCourses(d.courses); if (d.courses[0]) setCourseId(d.courses[0].id); }).catch((e) => { setCourses([]); toast(e.message, 'warn'); }); }, []); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { if (!courseId) return; setData(null); api.get(`/mentoring/courses/${courseId}/feedback`).then(setData).catch((e) => toast(e.message, 'warn')); }, [courseId]); // eslint-disable-line react-hooks/exhaustive-deps
  if (courses && !courses.length) return <section className="clay pad"><p style={{ margin: 0 }}>No subject is assigned to you yet.</p></section>;
  return (
    <div className="pane-in">
      <section className="clay pad"><Pick label="Course" value={courseId} onChange={setCourseId}>{(courses || []).map((c) => <option key={c.id} value={c.id}>{c.code} — {c.title}</option>)}</Pick></section>
      {data && (
        <div className="glance" style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(150px, 1fr))', gap: 12 }}>
          <Stat label="Responses" value={data.summary.responses} /><Stat label="Average rating" value={data.summary.avg == null ? '–' : `${data.summary.avg} / 5`} /><Stat label="Topics to look at" value={data.summary.needsAttention} />
        </div>
      )}
      {data && (
        <section className="clay pad" style={{ display: 'grid', gap: 12 }}>
          <p className="muted small" style={{ margin: 0 }}>Ratings are anonymous. “To look at” means at least 3 ratings averaging under 3.5.</p>
          {data.topics.map((t) => (
            <div key={t.id} className={`fb-topic ${t.responses >= 3 && t.avg < 3.5 ? 'warn' : ''}`}>
              <div className="row gap" style={{ alignItems: 'center', flexWrap: 'wrap' }}>
                <span className="grow"><small className="muted">Unit {t.unit}</small><br /><b>{t.title}</b></span>
                {t.responses ? <><span className="fb-avg">{t.avg}<small> / 5</small></span><span className="muted small">{t.responses} response{t.responses === 1 ? '' : 's'}</span></> : <span className="muted small">No ratings yet</span>}
              </div>
              {t.responses > 0 && <div className="fb-dist" aria-label="Rating spread">{t.dist.map((n, i) => <span key={i} title={`${i + 1} star: ${n}`}><i style={{ height: `${(n / t.responses) * 100}%` }} /><em>{i + 1}★</em><b>{n}</b></span>)}</div>}
              {t.comments.length > 0 && <ul className="fb-comments">{t.comments.map((c, i) => <li key={i}><span className="chip">{c.rating}★</span> {c.text}</li>)}</ul>}
            </div>
          ))}
        </section>
      )}
    </div>
  );
}

export default function Students() {
  const [tab, setTab] = useState('mine');
  return (
    <div className="page">
      <header className="page-head"><div><span className="eyebrow">Faculty</span><h1 className="display">My Students</h1>
        <p className="muted">Follow the progress of the students your HOD assigned to you, and of every scholar enrolled in your published courses — from any department.</p></div></header>
      <div className="seg" role="tablist" aria-label="Students">
        <button role="tab" aria-selected={tab === 'mine'} className={tab === 'mine' ? 'on' : ''} onClick={() => setTab('mine')}>Assigned students</button>
        <button role="tab" aria-selected={tab === 'scholars'} className={tab === 'scholars' ? 'on' : ''} onClick={() => setTab('scholars')}>Course scholars</button>
        <button role="tab" aria-selected={tab === 'feedback'} className={tab === 'feedback' ? 'on' : ''} onClick={() => setTab('feedback')}>Topic feedback</button>
      </div>
      {tab === 'mine' ? <MyStudents key="mine" /> : tab === 'scholars' ? <Scholars key="scholars" /> : <Feedback key="feedback" />}
    </div>
  );
}
