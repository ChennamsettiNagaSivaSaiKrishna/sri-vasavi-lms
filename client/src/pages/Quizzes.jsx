import Loader from '../components/Loader.jsx';
import { useCallback, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import Icon from '../components/Icon.jsx';
import { api } from '../api/client.js';
import { useUI } from '../context/UIContext.jsx';
import { useAuth } from '../context/AuthContext.jsx';
import { fmt } from '../utils/format.js';
import { downloadText } from '../utils/certificate.js';
import ReportDownload from '../components/ReportDownload.jsx';
import { exportTable } from '../utils/exporter.js';
import { loadXLSX } from '../utils/xlsx.js';

const sel = { width: '100%', border: 0, background: 'transparent', font: 'inherit', color: 'inherit' };
const LETTERS = ['A', 'B', 'C', 'D', 'E', 'F'];
// who an "All students" quiz is open to, in words: "CSE · Year 1 students only", "All departments · Year 2 students only", "visible to all students"
const audienceOf = (t, departments) => {
  if (t.visibility !== 'all') return 'enrolled students only';
  const d = t.targetDepartmentId ? (departments.find((x) => x.id === t.targetDepartmentId) || {}).code || 'one department' : null;
  if (!d && !t.targetYear) return 'visible to all students';
  return `${d || 'All departments'}${t.targetYear ? ` · Year ${t.targetYear}` : ''} students only`;
};
// the sentence under the Visibility dropdown
const audienceHint = (f, departments) => {
  if (f.visibility !== 'all') return 'Only students enrolled in the course see this quiz.';
  if (!f.targetDepartmentId && !f.targetYear) return 'Every student of the college sees this quiz and can take it, enrolled in the course or not.';
  const d = f.targetDepartmentId ? (departments.find((x) => x.id === Number(f.targetDepartmentId)) || {}).code || 'the chosen department' : 'any department';
  return `Only ${d}${f.targetYear ? `, Year ${f.targetYear}` : ''} students see this quiz and can take it, enrolled in the course or not. Students of other departments and years do not see it.`;
};
// the bulk-upload template: the Explanation column is optional (files without it still upload)
const TEMPLATE_HEAD = ['Question', 'Option A', 'Option B', 'Option C', 'Option D', 'Answer', 'Explanation (optional)'];
const TEMPLATE_ROWS = [['Which structure is LIFO?', 'Stack', 'Queue', 'Heap', 'Graph', 'A', 'A stack removes the item added last, so it is Last In First Out.'], ['What does range(3) produce?', '1, 2, 3', '0, 1, 2', '0, 1, 2, 3', '1, 2', 'B', 'range starts at 0 and stops before 3.'], ['Which symbol starts a comment in Python?', '//', '#', '/*', '--', 'B', '']];
const csvTemplate = () => `${TEMPLATE_HEAD.join(',')}\n${TEMPLATE_ROWS.map((r) => r.map((c) => `"${c.replace(/"/g, '""')}"`).join(',')).join('\n')}\n`;

function QuestionBank({ test, onChanged }) {
  const { toast, modal } = useUI();
  const [qs, setQs] = useState(null);
  const [draft, setDraft] = useState({ q: '', options: ['', '', '', ''], answer: 0, explanation: '' });
  const file = useRef(null);
  const load = useCallback(() => api.get(`/author/tests/${test.id}/bank`).then((d) => setQs(d.questions)).catch((e) => toast(e.message, 'warn')), [test.id]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { load(); }, [load]);

  const done = () => { load(); onChanged(); };
  const add = async (e) => {
    e.preventDefault();
    const filled = draft.options.map((o, i) => ({ o: o.trim(), i })).filter((x) => x.o);
    const answer = filled.findIndex((x) => x.i === draft.answer);
    try { await api.post(`/author/tests/${test.id}/questions`, { q: draft.q, options: filled.map((x) => x.o), answer, explanation: draft.explanation }); setDraft({ q: '', options: ['', '', '', ''], answer: 0, explanation: '' }); toast('Question added', 'success'); done(); } catch (err) { toast(err.message, 'warn'); }
  };
  const del = (q) => modal({ title: 'Delete question?', body: <p>{q.q}</p>, actions: [{ label: 'Cancel', onClick: (c) => c() }, { label: 'Delete', cls: 'btn-primary', onClick: async (c) => { c(); await api.del(`/author/tests/${test.id}/questions/${q.id}`).catch((e) => toast(e.message, 'warn')); done(); } }] });

  const upload = async (f) => {
    try {
      const XLSX = await loadXLSX();
      const wb = XLSX.read(await f.arrayBuffer());
      const rows = XLSX.utils.sheet_to_json(wb.Sheets[wb.SheetNames[0]], { header: 1, blankrows: false }).slice(1)
        .map((r) => r.slice(0, 7).map((x) => String(x ?? '').trim())).filter((r) => r[0] && r[1] && r[2] && /^[A-D]$/i.test(r[5] || '')).map((r) => [...r.slice(0, 6), r[6] || '']);
      if (!rows.length) { toast('No valid rows. Columns: Question, Option A-D, Answer (A-D), Explanation (optional)', 'warn'); return; }
      const r = await api.put(`/tests/${test.id}/bank`, { rows });
      toast(`${r.questions} questions published. Any in-progress attempts were reset.`, 'success'); done();
    } catch (e) { toast(e.message || 'Could not read that file', 'warn'); }
  };

  return (
    <div className="clay pad" style={{ display: 'grid', gap: 14, background: 'var(--surface-2)' }}>
      <div className="row gap">
        <b className="grow">Question bank · {qs ? qs.length : '…'} questions (1 mark each; shuffled per student)</b>
        <button className="btn btn-sm" onClick={() => downloadText('question_bank_template.csv', csvTemplate(), 'text/csv')}><Icon name="download" /> Template (CSV)</button>
        <button className="btn btn-sm" onClick={() => exportTable({ title: 'question bank template', columns: TEMPLATE_HEAD, rows: TEMPLATE_ROWS }, 'xlsx')}><Icon name="download" /> Template (Excel)</button>
        <button className="btn btn-sm" onClick={() => file.current.click()}><Icon name="upload" /> Upload Excel / CSV</button>
        <input ref={file} type="file" hidden accept=".xlsx,.xls,.csv" onChange={(e) => e.target.files[0] && upload(e.target.files[0])} />
      </div>
      <ol style={{ margin: 0, paddingLeft: 20, display: 'grid', gap: 8 }}>
        {(qs || []).map((q) => (
          <li key={q.id}><div className="row gap"><span className="grow">{q.q}<br /><small className="muted">{q.options.map((o, i) => `${LETTERS[i]}) ${o}`).join('   ')} — <b className="ink">answer {LETTERS[q.answer]}</b></small>{q.explanation ? <><br /><small className="muted"><span className="chip chip-green">has explanation</span> {q.explanation}</small></> : null}</span><button className="btn btn-sm" onClick={() => del(q)}>Delete</button></div></li>
        ))}
      </ol>
      <form onSubmit={add} style={{ display: 'grid', gap: 10 }}>
        <label className="field"><span>Add a question</span><textarea rows={2} value={draft.q} onChange={(e) => setDraft({ ...draft, q: e.target.value })} required /></label>
        <div className="form-grid">
          {draft.options.map((o, i) => (
            <label className="field" key={i}><span>Option {LETTERS[i]} <label style={{ marginLeft: 8, fontWeight: 600 }}><input type="radio" name={`ans-${test.id}`} checked={draft.answer === i} onChange={() => setDraft({ ...draft, answer: i })} /> correct</label></span>
              <div className="input-wrap"><input value={o} onChange={(e) => setDraft({ ...draft, options: draft.options.map((x, k) => (k === i ? e.target.value : x)) })} /></div></label>
          ))}
        </div>
        <label className="field"><span>Explanation <small className="muted">(optional: why the answer is right, shown in the student's report)</small></span><textarea rows={2} maxLength={1000} value={draft.explanation} onChange={(e) => setDraft({ ...draft, explanation: e.target.value })} placeholder="e.g. A stack removes the item added last, so it is LIFO." /></label>
        <div className="row gap end"><button className="btn btn-primary btn-sm">Add question</button></div>
      </form>
    </div>
  );
}

// epoch ms <-> the value of a datetime-local input (the browser's own time zone)
const toLocal = (ms) => (ms ? new Date(ms - new Date(ms).getTimezoneOffset() * 60000).toISOString().slice(0, 16) : '');
const when = (ms) => new Date(ms).toLocaleString('en-IN', { day: 'numeric', month: 'short', year: 'numeric', hour: 'numeric', minute: '2-digit' });

// Side panel for the quiz settings: slides in from the right on a computer and fills the screen on a phone. The list behind it never moves, Save and
// Cancel stay in view, Esc / the close button / the phone's back gesture close it, and focus goes back to the button that opened it.
function SidePanel({ title, dirty, onClose, footer, children }) {
  const box = useRef(null);
  const [on, setOn] = useState(false);
  const closeRef = useRef(onClose);
  closeRef.current = onClose;
  useEffect(() => {
    const opener = document.activeElement;
    const prev = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    const raf = setTimeout(() => { setOn(true); const f = box.current && box.current.querySelector('input:not([type=hidden]), select, textarea'); if (f) f.focus({ preventScroll: true }); }, 30);
    // the phone's back gesture closes the panel instead of leaving the page (the entry is added after a tick so a double mount in development adds one only)
    let pushed = false;
    const t = setTimeout(() => { window.history.pushState({ ...(window.history.state || {}), qp: 1 }, ''); pushed = true; }, 0);
    const onPop = () => { pushed = false; closeRef.current(); };
    window.addEventListener('popstate', onPop);
    return () => {
      clearTimeout(raf); clearTimeout(t); window.removeEventListener('popstate', onPop);
      document.body.style.overflow = prev;
      if (pushed && window.history.state && window.history.state.qp) window.history.back();
      if (opener && opener.isConnected && typeof opener.focus === 'function') opener.focus({ preventScroll: true });
    };
  }, []);
  const key = (e) => {
    if (e.key === 'Escape') { e.stopPropagation(); onClose(); return; }
    if (e.key !== 'Tab' || !box.current) return;
    const els = [...box.current.querySelectorAll('a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled])')].filter((x) => x.offsetParent !== null);
    if (!els.length) return;
    const a = els[0], z = els[els.length - 1];
    if (e.shiftKey && document.activeElement === a) { e.preventDefault(); z.focus(); } else if (!e.shiftKey && document.activeElement === z) { e.preventDefault(); a.focus(); }
  };
  return createPortal(
    <>
      <div className={`qp-ov ${on ? 'on' : ''}`} onClick={() => { if (!dirty) onClose(); }} aria-hidden="true" />
      <aside ref={box} className={`qp ${on ? 'on' : ''}`} role="dialog" aria-modal="true" aria-label={title} onKeyDown={key}>
        <header className="qp-head"><h2>{title}</h2><button type="button" className="qp-x" onClick={onClose} aria-label="Close"><Icon name="x" /></button></header>
        <div className="qp-body">{children}</div>
        <footer className="qp-foot">{footer}</footer>
      </aside>
    </>,
    document.body,
  );
}

function QuizForm({ initial, courses, departments, onSave, onDirty }) {
  const [f, setF] = useState({ ...initial, closes: toLocal(initial.closesAt), shuffleQuestions: initial.shuffleQuestions === undefined ? true : !!initial.shuffleQuestions, shuffleOptions: !!initial.shuffleOptions, visibility: initial.visibility || 'enrolled', targetDepartmentId: initial.targetDepartmentId || '', targetYear: initial.targetYear || '', allowReport: !!initial.allowReport });
  const set = (k, v) => setF((s) => ({ ...s, [k]: v }));
  const first = useRef(JSON.stringify(f));
  useEffect(() => { if (onDirty) onDirty(JSON.stringify(f) !== first.current); }, [f]); // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <form id="quiz-form" className="qp-form" onSubmit={(e) => { e.preventDefault(); onSave({ ...f, durationSec: Number(f.minutes) * 60, minSubmitSec: Number(f.lockMinutes) * 60, closesAt: f.closes ? new Date(f.closes).getTime() : null, shuffleQuestions: !!f.shuffleQuestions, shuffleOptions: !!f.shuffleOptions }); }}>
      <div className="form-grid">
        {!initial.id && <label className="field"><span>Course (students enrolled in it can take the quiz)</span><div className="input-wrap"><select style={sel} value={f.courseId} onChange={(e) => set('courseId', e.target.value)} required><option value="">Choose…</option>{courses.map((c) => <option key={c.id} value={c.id}>{c.code} — {c.title}</option>)}</select></div></label>}
        <label className="field"><span>Title</span><div className="input-wrap"><input value={f.title} onChange={(e) => set('title', e.target.value)} required /></div></label>
        <label className="field"><span>Duration (minutes)</span><div className="input-wrap"><Icon name="clock" /><input inputMode="numeric" value={f.minutes} onChange={(e) => set('minutes', e.target.value.replace(/\D/g, ''))} required /></div></label>
        <label className="field"><span>Submit locked for first (minutes)</span><div className="input-wrap"><Icon name="lock" /><input inputMode="numeric" value={f.lockMinutes} onChange={(e) => set('lockMinutes', e.target.value.replace(/\D/g, ''))} /></div></label>
        <label className="field"><span>Status</span><div className="input-wrap"><select style={sel} value={f.status} onChange={(e) => set('status', e.target.value)}><option value="upcoming">Upcoming (hidden from start)</option><option value="live">Live (students can begin)</option><option value="completed">Closed</option></select></div></label>
        <label className="field"><span>Visibility</span><div className="input-wrap"><select style={sel} value={f.visibility} onChange={(e) => set('visibility', e.target.value)}><option value="enrolled">Only enrolled students</option><option value="all">All students</option></select></div><small className="hint">{audienceHint(f, departments)}</small></label>
        {f.visibility === 'all' && (
          <>
            <label className="field"><span>Department</span><div className="input-wrap"><select style={sel} value={f.targetDepartmentId} onChange={(e) => set('targetDepartmentId', e.target.value)}><option value="">All departments</option>{departments.map((d) => <option key={d.id} value={d.id}>{d.code} — {d.name}</option>)}</select></div></label>
            <label className="field"><span>Year of study</span><div className="input-wrap"><select style={sel} value={f.targetYear} onChange={(e) => set('targetYear', e.target.value)}><option value="">All years</option>{[1, 2, 3, 4].map((y) => <option key={y} value={y}>Year {y}</option>)}</select></div></label>
          </>
        )}
        <div className="field span2"><span>Student report</span>
          <label className="switch"><input type="checkbox" role="switch" checked={f.allowReport} onChange={(e) => set('allowReport', e.target.checked)} /><span></span> Students can download their report</label>
          <small className="hint">{f.allowReport ? 'After submitting, each student sees a Download report button (PDF, Excel or Word) with their answers, the correct answers and your explanations.' : 'Off: students see no download button, only their score.'}</small></div>
        <label className="field"><span>Window note shown to students</span><div className="input-wrap"><input value={f.windowLabel} onChange={(e) => set('windowLabel', e.target.value)} placeholder="Closes today, 6:00 PM" /></div></label>
        <div className="field span2"><span>Fairness</span>
          <label className="switch"><input type="checkbox" checked={f.shuffleQuestions} onChange={(e) => set('shuffleQuestions', e.target.checked)} /><span></span> Shuffle the order of the questions for each student</label>
          <label className="switch"><input type="checkbox" checked={f.shuffleOptions} onChange={(e) => set('shuffleOptions', e.target.checked)} /><span></span> Shuffle the answer options for each student</label>
          <small className="hint">{f.shuffleOptions ? 'Options appear in a different order for every student, so the letter a student sees (A, B, C…) is not the letter in your key. Marking is by the option itself, so it stays correct.' : 'Options appear in the order you typed them: the A you marked as correct is the A every student sees.'}</small></div>
        <label className="field span2"><span>Last date and time (optional)</span>
          <div className="input-wrap"><Icon name="clock" /><input type="datetime-local" value={f.closes} onChange={(e) => set('closes', e.target.value)} />{f.closes && <button type="button" className="btn btn-sm" style={{ margin: '4px 0' }} onClick={() => set('closes', '')}>No deadline</button>}</div>
          <small className={`hint ${f.closes && new Date(f.closes).getTime() <= Date.now() ? 'warn' : ''}`}>{f.closes && new Date(f.closes).getTime() <= Date.now() ? 'That moment has already passed, so students would not be able to open the quiz.' : 'After this date and time students can no longer open the quiz, and an attempt that is still running is submitted automatically. Leave empty for no deadline.'}</small></label>
      </div>
    </form>
  );
}

export default function Quizzes() {
  const { toast } = useUI();
  const { user } = useAuth();
  const canCreate = user.activeRole !== 'hod'; // an HOD edits and manages the quizzes of the department; faculty and the admin publish them
  const [tests, setTests] = useState(null);
  const [courses, setCourses] = useState([]);
  const [departments, setDepartments] = useState([]);
  useEffect(() => { api.get('/meta/departments').then((d) => setDepartments(d.departments || [])).catch(() => {}); }, []);
  const [form, setForm] = useState(null);
  const [dirty, setDirty] = useState(false);
  const [saving, setSaving] = useState(false);
  const [open, setOpen] = useState(null);
  const load = useCallback(async () => {
    try { const [t, c] = await Promise.all([api.get('/author/tests'), canCreate ? api.get('/author/courses') : Promise.resolve({ courses: [] })]); setTests(t.tests); setCourses(c.courses); } catch (e) { toast(e.message, 'warn'); }
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { load(); }, [load]);

  const save = async (f) => {
    if (saving) return;
    setSaving(true);
    try { f.id ? await api.put(`/author/tests/${f.id}`, f) : await api.post('/author/tests', f); toast('Quiz saved', 'success'); setForm(null); load(); } catch (e) { toast(e.message, 'warn'); } finally { setSaving(false); }
  };
  const openForm = (f) => { setDirty(false); setForm(f); };
  const blank = { title: '', courseId: '', minutes: '30', lockMinutes: '5', status: 'upcoming', windowLabel: '' };

  return (
    <div className="page">
      <header className="page-head"><div><span className="eyebrow">Faculty</span><h1 className="display">Quizzes &amp; Exams</h1><p className="muted">Create proctored quizzes for the students of your courses. Questions and options are shuffled per student; answers never leave the server.</p></div>
        {canCreate && <button className="btn btn-primary" onClick={() => openForm(blank)}><Icon name="clipboard" /> New quiz</button>}</header>
      {form && (
        <SidePanel key={form.id || 'new'} title={form.id ? `Edit settings · ${form.title}` : 'New quiz'} dirty={dirty} onClose={() => setForm(null)}
          footer={<><button type="button" className="btn" onClick={() => setForm(null)}>Cancel</button><button type="submit" form="quiz-form" className="btn btn-primary" disabled={saving}><Icon name="save" /> {saving ? 'Saving…' : 'Save quiz'}</button></>}>
          <QuizForm initial={form} courses={courses} departments={departments} onSave={save} onDirty={setDirty} />
        </SidePanel>
      )}
      {!tests ? <Loader inline label="Loading…" /> : (
        <div style={{ display: 'grid', gap: 16 }}>
          {tests.map((t) => (
            <article key={t.id} className={`test-card clay ${t.status}`} style={{ display: 'grid', gap: 10 }}>
              <div className="tc-top"><span className={`chip ${t.status === 'live' && !(t.closesAt && t.closesAt <= Date.now()) ? 'chip-red pulse' : t.status === 'completed' || (t.closesAt && t.closesAt <= Date.now()) ? 'chip-green' : ''}`}>{t.closesAt && t.closesAt <= Date.now() ? 'Closed (deadline passed)' : t.status === 'live' ? '● Live' : t.status === 'completed' ? 'Closed' : 'Upcoming'}</span><span className="muted small">{t.closesAt ? `${t.closesAt <= Date.now() ? 'Closed' : 'Closes'} ${when(t.closesAt)}` : t.windowLabel}</span></div>
              <h3>{t.title}</h3><p className="muted">{t.course}</p>
              <div className="tc-meta"><span><Icon name="clock" /> {fmt(t.durationSec)}</span><span><Icon name="target" /> {t.questionCount} questions</span><span><Icon name="lock" /> Submit after {fmt(t.minSubmitSec)}</span><span><Icon name="check" /> {t.submitted} submitted</span><span>{audienceOf(t, departments)}</span><span>{t.allowReport ? 'student report on' : 'student report off'}</span><span><Icon name="sparkles" /> {t.shuffleQuestions ? 'questions shuffled' : 'fixed question order'}{t.shuffleOptions ? ' · options shuffled' : ''}</span></div>
              <div className="row gap">
                <ReportDownload kind="results" label="Results" formats={['xlsx', 'pdf', 'docx']} small getData={() => api.get(`/author/tests/${t.id}/results`)} />
                <button className="btn btn-sm" onClick={() => setOpen(open === t.id ? null : t.id)}>{open === t.id ? 'Hide questions' : 'Manage questions'}</button>
                <button className="btn btn-sm" onClick={() => openForm({ ...t, minutes: String(Math.round(t.durationSec / 60)), lockMinutes: String(Math.round(t.minSubmitSec / 60)) })}>Edit settings</button>
                {t.status !== 'live' && <button className="btn btn-sm btn-primary" disabled={!t.questionCount} onClick={() => save({ ...t, status: 'live', minutes: String(Math.round(t.durationSec / 60)), lockMinutes: String(Math.round(t.minSubmitSec / 60)) })}>Make live</button>}
                {t.status === 'live' && <button className="btn btn-sm" onClick={() => save({ ...t, status: 'completed', minutes: String(Math.round(t.durationSec / 60)), lockMinutes: String(Math.round(t.minSubmitSec / 60)) })}>Close</button>}
              </div>
              {open === t.id && <QuestionBank test={t} onChanged={load} />}
            </article>
          ))}
          {!tests.length && <p className="muted">No quizzes yet.</p>}
        </div>
      )}
    </div>
  );
}
