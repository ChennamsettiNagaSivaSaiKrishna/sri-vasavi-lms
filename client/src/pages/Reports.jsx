import { useEffect, useState } from 'react';
import Icon from '../components/Icon.jsx';
import { api } from '../api/client.js';
import { useUI } from '../context/UIContext.jsx';
import { exportTable } from '../utils/exporter.js';

const sel = { width: '100%', border: 0, background: 'transparent', font: 'inherit', color: 'inherit' };
const day = (n) => new Date(Date.now() - n * 864e5).toISOString().slice(0, 10);
const REPORTS = [
  { id: 'quiz-results', label: 'Quiz results', path: '/reports/quiz-results', ranged: false },
  { id: 'active-hours', label: 'Student active hours', path: '/reports/active-hours', ranged: true },
  { id: 'attendance', label: 'Attendance (login presence)', path: '/reports/attendance', ranged: true },
];

// Faculty reports: preview on screen, download as Excel, CSV or PDF.
export default function Reports() {
  const { toast } = useUI();
  const [kind, setKind] = useState(REPORTS[0]);
  const [from, setFrom] = useState(day(30));
  const [to, setTo] = useState(day(0));
  const [deptId, setDeptId] = useState('');
  const [depts, setDepts] = useState([]);
  const [courseId, setCourseId] = useState('');
  const [testId, setTestId] = useState('');
  const [courses, setCourses] = useState([]);
  const [tests, setTests] = useState([]);
  const [data, setData] = useState(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => { Promise.all([api.get('/author/courses'), api.get('/author/tests'), api.get('/meta/departments')]).then(([c, t, d]) => { setCourses(c.courses); setTests(t.tests); setDepts(d.departments); }).catch(() => {}); }, []);

  const run = async () => {
    setBusy(true);
    const p = new URLSearchParams();
    if (kind.ranged) { p.set('from', from); p.set('to', to); }
    if (deptId) p.set('deptId', deptId);
    if (kind.id === 'quiz-results' && testId) p.set('testId', testId);
    try { setData(await api.get(`${kind.path}?${p}`)); } catch (e) { toast(e.message, 'warn'); } finally { setBusy(false); }
  };
  useEffect(() => { setData(null); }, [kind]);
  const download = async (f) => { try { await exportTable(data, f); } catch { toast('Could not generate the file (is the export library blocked?)', 'warn'); } };

  return (
    <div className="page">
      <header className="page-head"><div><span className="eyebrow">Faculty</span><h1 className="display">Reports</h1><p className="muted">Generate a report, check it on screen, then download it as Excel, CSV or PDF.</p></div></header>
      <section className="clay pad" style={{ display: 'grid', gap: 14 }}>
        <div className="seg" role="tablist">{REPORTS.map((r) => <button key={r.id} role="tab" className={kind.id === r.id ? 'on' : ''} onClick={() => setKind(r)}>{r.label}</button>)}</div>
        <div className="filters-bar">
          {kind.ranged && <><label className="field"><span>From</span><div className="input-wrap"><input type="date" value={from} onChange={(e) => setFrom(e.target.value)} /></div></label>
            <label className="field"><span>To</span><div className="input-wrap"><input type="date" value={to} onChange={(e) => setTo(e.target.value)} /></div></label></>}
          <label className="field"><span>Student's department</span><div className="input-wrap"><select value={deptId} onChange={(e) => setDeptId(e.target.value)}><option value="">All departments</option>{depts.map((d) => <option key={d.id} value={d.id}>{d.code}</option>)}</select></div></label>
          {kind.id === 'quiz-results' && <label className="field"><span>Quiz</span><div className="input-wrap"><select style={sel} value={testId} onChange={(e) => setTestId(e.target.value)}><option value="">All my quizzes</option>{tests.map((t) => <option key={t.id} value={t.id}>{t.title}</option>)}</select></div></label>}
        </div>
        <div className="row gap"><button className="btn btn-primary" onClick={run} disabled={busy}><Icon name="clipboard" /> {busy ? 'Loading…' : 'Generate'}</button>
          {data && <><span className="grow" /><button className="btn btn-sm" onClick={() => download('xlsx')}><Icon name="download" /> Excel</button><button className="btn btn-sm" onClick={() => download('csv')}><Icon name="download" /> CSV</button><button className="btn btn-sm" onClick={() => download('pdf')}><Icon name="download" /> PDF</button></>}</div>
      </section>
      {data && (
        <section className="clay pad"><h3>{data.title} <small className="muted">· {data.rows.length} rows</small></h3>
          <div className="tbl-wrap"><table className="tbl"><thead><tr>{data.columns.map((c) => <th key={c}>{c}</th>)}</tr></thead>
            <tbody>{data.rows.slice(0, 200).map((r, i) => <tr key={i}>{r.map((v, k) => <td key={k}>{v}</td>)}</tr>)}{!data.rows.length && <tr><td colSpan={data.columns.length} className="muted">No data for these filters.</td></tr>}</tbody></table></div>
          {data.rows.length > 200 && <p className="muted small">Showing the first 200 rows; downloads contain all {data.rows.length}.</p>}
        </section>
      )}
    </div>
  );
}
