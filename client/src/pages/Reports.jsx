import { useEffect, useState } from 'react';
import Icon from '../components/Icon.jsx';
import { api } from '../api/client.js';
import { useUI } from '../context/UIContext.jsx';
import { exportTable } from '../utils/exporter.js';
import ReportDownload from '../components/ReportDownload.jsx';
import { resultsModel } from '../utils/quizFiles.js';

const sel = { width: '100%', border: 0, background: 'transparent', font: 'inherit', color: 'inherit' };
const day = (n) => new Date(Date.now() - n * 864e5).toISOString().slice(0, 10);
const REPORTS = [
  { id: 'quiz-results', label: 'Quiz results', path: '/reports/quiz-results', ranged: false },
  { id: 'active-hours', label: 'Student active hours', path: '/reports/active-hours', ranged: true },
  { id: 'attendance', label: 'Attendance (login presence)', path: '/reports/attendance', ranged: true },
];

// The per-question results of one quiz, as it is downloaded: a letter per question (green right, red wrong, grey skipped), the key row pinned under the
// headings, time, warnings, how it ended, and a row for every student who did not attempt it.
function ResultsGrid({ data }) {
  const m = resultsModel(data);
  const td = (c, i) => <td key={i} className={c.k === 'fixed' ? `f${i === 0 ? 1 : 2}` : c.k} >{c.pct ? `${c.t}%` : c.t}</td>;
  const s = data.summary;
  return (
    <>
      <div className="row gap" style={{ flexWrap: 'wrap' }}>
        <span className="chip">{s.enrolled} in the audience</span><span className="chip chip-green">{s.submitted} submitted</span>
        {s.inProgress > 0 && <span className="chip chip-amber">{s.inProgress} not submitted</span>}<span className="chip">{s.notAttempted} not attempted</span>
        {s.average != null && <span className="chip">average {s.average}/{data.quiz.questionCount}</span>}
      </div>
      <div className="rg" tabIndex={0} aria-label="Results by question">
        <table>
          <thead><tr>{m.head.map((h, i) => <th key={i} className={i === 0 ? 'f1' : i === 1 ? 'f2' : ''}>{h}</th>)}</tr></thead>
          <tbody>
            <tr className="key">{m.keyRow.map((c, i) => <td key={i} className={i === 0 ? 'f1' : i === 1 ? 'f2' : ''}>{c.pct ? `${c.t}%` : c.t}</td>)}</tr>
            {m.rows.map((r, k) => <tr key={k}>{r.map(td)}</tr>)}
          </tbody>
        </table>
      </div>
    </>
  );
}

// Faculty reports: preview on screen, download as Excel, CSV or PDF (quiz results of one quiz: Excel, PDF or Word, per question).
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
  const [detail, setDetail] = useState(null); // the per-question sheet of the chosen quiz
  const [busy, setBusy] = useState(false);

  useEffect(() => { Promise.all([api.get('/author/courses'), api.get('/author/tests'), api.get('/meta/departments')]).then(([c, t, d]) => { setCourses(c.courses); setTests(t.tests); setDepts(d.departments); setTestId((cur) => cur || (t.tests[0] ? t.tests[0].id : '')); }).catch(() => {}); }, []);

  const perQuiz = kind.id === 'quiz-results' && !!testId;
  const run = async () => {
    setBusy(true);
    if (perQuiz) { try { setDetail(await api.get(`/author/tests/${testId}/results`)); setData(null); } catch (e) { toast(e.message, 'warn'); } finally { setBusy(false); } return; }
    setDetail(null);
    const p = new URLSearchParams();
    if (kind.ranged) { p.set('from', from); p.set('to', to); }
    if (deptId) p.set('deptId', deptId);
    if (kind.id === 'quiz-results' && testId) p.set('testId', testId);
    try { setData(await api.get(`${kind.path}?${p}`)); } catch (e) { toast(e.message, 'warn'); } finally { setBusy(false); }
  };
  useEffect(() => { setData(null); setDetail(null); }, [kind, testId]);
  const download = async (f) => { try { await exportTable(data, f); } catch { toast('Could not generate the file', 'warn'); } };

  return (
    <div className="page">
      <header className="page-head"><div><span className="eyebrow">Faculty</span><h1 className="display">Reports</h1><p className="muted">Generate a report, check it on screen, then download it as Excel, CSV or PDF.</p></div></header>
      <section className="clay pad" style={{ display: 'grid', gap: 14 }}>
        <div className="seg" role="tablist">{REPORTS.map((r) => <button key={r.id} role="tab" className={kind.id === r.id ? 'on' : ''} onClick={() => setKind(r)}>{r.label}</button>)}</div>
        <div className="filters-bar">
          {kind.ranged && <><label className="field"><span>From</span><div className="input-wrap"><input type="date" value={from} onChange={(e) => setFrom(e.target.value)} /></div></label>
            <label className="field"><span>To</span><div className="input-wrap"><input type="date" value={to} onChange={(e) => setTo(e.target.value)} /></div></label></>}
          {!perQuiz && <label className="field"><span>Student's department</span><div className="input-wrap"><select value={deptId} onChange={(e) => setDeptId(e.target.value)}><option value="">All departments</option>{depts.map((d) => <option key={d.id} value={d.id}>{d.code}</option>)}</select></div></label>}
          {kind.id === 'quiz-results' && <label className="field"><span>Quiz</span><div className="input-wrap"><select style={sel} value={testId} onChange={(e) => setTestId(e.target.value)}><option value="">All my quizzes (summary only)</option>{tests.map((t) => <option key={t.id} value={t.id}>{t.title}</option>)}</select></div></label>}
        </div>
        <div className="row gap"><button className="btn btn-primary" onClick={run} disabled={busy}><Icon name="clipboard" /> {busy ? 'Loading…' : 'Generate'}</button>
          {detail && <><span className="grow" /><ReportDownload kind="results" label="Download" formats={['xlsx', 'pdf', 'docx']} getData={async () => detail} align="right" /></>}
          {data && <><span className="grow" /><button className="btn btn-sm" onClick={() => download('xlsx')}><Icon name="download" /> Excel</button><button className="btn btn-sm" onClick={() => download('csv')}><Icon name="download" /> CSV</button><button className="btn btn-sm" onClick={() => download('pdf')}><Icon name="download" /> PDF</button></>}</div>
      </section>
      {detail && (
        <section className="clay pad" style={{ display: 'grid', gap: 10 }}><h3>{detail.quiz.title} <small className="muted">· results by question</small></h3>
          <ResultsGrid data={detail} />
          <p className="muted small">Green: right · Red: wrong · Grey: skipped or not attempted · Amber: warnings, time up or not submitted. The yellow key row and the name columns stay in place while you scroll. The download has the same sheet, plus a Summary and a Questions sheet.</p>
        </section>
      )}
      {data && (
        <section className="clay pad"><h3>{data.title} <small className="muted">· {data.rows.length} rows</small></h3>
          <div className="tbl-wrap"><table className="tbl"><thead><tr>{data.columns.map((c) => <th key={c}>{c}</th>)}</tr></thead>
            <tbody>{data.rows.slice(0, 200).map((r, i) => <tr key={i}>{r.map((v, k) => <td key={k}>{v}</td>)}</tr>)}{!data.rows.length && <tr><td colSpan={data.columns.length} className="muted">No data for these filters.</td></tr>}</tbody></table></div>
          {data.rows.length > 200 && <p className="muted small">Showing the first 200 rows; downloads contain all {data.rows.length}.</p>}
          {kind.id === 'quiz-results' && <p className="muted small">This is the summary of every quiz. Choose one quiz above to get the sheet with every student's answer to every question.</p>}
        </section>
      )}
    </div>
  );
}
