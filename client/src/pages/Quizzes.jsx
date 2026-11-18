import { MODES, MODE_ORDER } from '../utils/proctorModes.js';
import Loader from '../components/Loader.jsx';
import { useCallback, useEffect, useRef, useState } from 'react';
import Icon from '../components/Icon.jsx';
import { api } from '../api/client.js';
import { useUI } from '../context/UIContext.jsx';
import { useAuth } from '../context/AuthContext.jsx';
import { fmt } from '../utils/format.js';
import { downloadText } from '../utils/certificate.js';
import ReportDownload from '../components/ReportDownload.jsx';
import SidePanel from '../components/SidePanel.jsx';
import { exportTable } from '../utils/exporter.js';
import { loadXLSX } from '../utils/xlsx.js';
import { StudentPicker, AttemptsPanel } from './QuizStudents.jsx';

const sel = { width: '100%', border: 0, background: 'transparent', font: 'inherit', color: 'inherit' };
const LETTERS = ['A', 'B', 'C', 'D', 'E', 'F'];
// who an "All students" quiz is open to, in words: "CSE · Year 1 students only", "All departments · Year 2 students only", "visible to all students"
const audienceOf = (t, departments) => {
  if (t.visibility === 'selected') return `${t.selectedCount} chosen ${t.selectedCount === 1 ? 'student' : 'students'} only`;
  if (t.visibility !== 'all') return 'enrolled students only';
  const d = t.targetDepartmentId ? (departments.find((x) => x.id === t.targetDepartmentId) || {}).code || 'one department' : null;
  if (!d && !t.targetYear) return 'visible to all students';
  return `${d || 'All departments'}${t.targetYear ? ` · Year ${t.targetYear}` : ''} students only`;
};
// the sentence under the Visibility dropdown
const audienceHint = (f, departments) => {
  if (f.visibility === 'selected') return 'Only the students you choose below see this quiz and can take it, enrolled in the course or not.';
  if (f.visibility !== 'all') return 'Only students enrolled in the course see this quiz.';
  if (!f.targetDepartmentId && !f.targetYear) return 'Every student of the college sees this quiz and can take it, enrolled in the course or not.';
  const d = f.targetDepartmentId ? (departments.find((x) => x.id === Number(f.targetDepartmentId)) || {}).code || 'the chosen department' : 'any department';
  return `Only ${d}${f.targetYear ? `, Year ${f.targetYear}` : ''} students see this quiz and can take it, enrolled in the course or not. Students of other departments and years do not see it.`;
};
// the bulk-upload template: the Explanation column is optional (files without it still upload)
const TEMPLATE_HEAD = ['Question', 'Option A', 'Option B', 'Option C', 'Option D', 'Answer', 'Explanation (optional)'];
const TEMPLATE_ROWS = [['Which structure is LIFO?', 'Stack', 'Queue', 'Heap', 'Graph', 'A', 'A stack removes the item added last, so it is Last In First Out.'], ['What does range(3) produce?', '1, 2, 3', '0, 1, 2', '0, 1, 2, 3', '1, 2', 'B', 'range starts at 0 and stops before 3.'], ['Which symbol starts a comment in Python?', '//', '#', '/*', '--', 'B', '']];
const csvTemplate = () => `${TEMPLATE_HEAD.join(',')}\n${TEMPLATE_ROWS.map((r) => r.map((c) => `"${c.replace(/"/g, '""')}"`).join(',')).join('\n')}\n`;

function QuestionBank({ test, onChanged, onPublish }) {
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
      {test.status === 'draft' && <div className="row gap" style={{ alignItems: 'center', flexWrap: 'wrap' }}><span className="hint warn grow" style={{ margin: 0 }}>This quiz is a draft: students cannot see it. When your questions are ready, publish it.</span><button type="button" className="btn btn-sm btn-primary" onClick={onPublish}><Icon name="check" /> Publish quiz</button></div>}
      <div className="row gap">
        <b className="grow">Question bank · {qs ? qs.length : '…'} questions (1 mark each; {test.questionsPerStudent && qs && test.questionsPerStudent < qs.length ? `each student gets ${test.questionsPerStudent} picked at random` : 'shuffled per student'})</b>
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

function QuizForm({ initial, courses, departments, proctor, onSave, onDirty }) {
  const { toast } = useUI();
  const [f, setF] = useState({ ...initial, maxAttempts: String(initial.maxAttempts || 1), pickRandom: !!initial.questionsPerStudent, perStudent: initial.questionsPerStudent ? String(initial.questionsPerStudent) : '', closes: toLocal(initial.closesAt), shuffleQuestions: initial.shuffleQuestions === undefined ? true : !!initial.shuffleQuestions, shuffleOptions: !!initial.shuffleOptions, visibility: initial.visibility || 'enrolled', targetDepartmentId: initial.targetDepartmentId || '', targetYear: initial.targetYear || '', allowReport: !!initial.allowReport, proctorMode: initial.proctorMode || (proctor && proctor.defaultMode) || 'full' });
  const set = (k, v) => setF((s) => ({ ...s, [k]: v }));
  // the students a quiz was made for: empty on a new quiz; loaded when an existing one is opened (null until then, and then nothing is sent for them)
  const [chosen, setChosen] = useState(initial.id ? null : []);
  const firstChosen = useRef(initial.id ? null : '');
  const chosenKey = chosen ? chosen.map((s) => s.id).join(',') : '';
  useEffect(() => {
    if (!initial.id || initial.visibility !== 'selected') { if (initial.id) { setChosen([]); firstChosen.current = ''; } return; }
    api.get(`/author/tests/${initial.id}/audience`).then((d) => { firstChosen.current = d.students.map((s) => s.id).join(','); setChosen(d.students); }).catch(() => {});
  }, [initial.id]); // eslint-disable-line react-hooks/exhaustive-deps
  const first = useRef(JSON.stringify(f));
  useEffect(() => { if (onDirty) onDirty(JSON.stringify(f) !== first.current || (firstChosen.current !== null && chosenKey !== firstChosen.current)); }, [f, chosenKey]); // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <form id="quiz-form" className="qp-form" onSubmit={(e) => { e.preventDefault(); if (f.visibility === 'selected' && chosen && !chosen.length) { toast('Choose at least one student for this quiz.', 'warn'); return; } if (f.pickRandom && !(Number(f.perStudent) >= 1)) { toast('Enter how many questions each student gets.', 'warn'); return; } onSave({ ...f, questionsPerStudent: f.pickRandom ? Number(f.perStudent) : null, maxAttempts: Number(f.maxAttempts) || 1, studentIds: f.visibility === 'selected' && chosen ? chosen.map((s) => s.id) : undefined, durationSec: Number(f.minutes) * 60, minSubmitSec: Number(f.lockMinutes) * 60, closesAt: f.closes ? new Date(f.closes).getTime() : null, shuffleQuestions: !!f.shuffleQuestions, shuffleOptions: !!f.shuffleOptions, proctorMode: f.proctorMode }); }}>
      <div className="form-grid">
        {!initial.id && <label className="field"><span>Course (students enrolled in it can take the quiz)</span><div className="input-wrap"><select style={sel} value={f.courseId} onChange={(e) => set('courseId', e.target.value)} required><option value="">Choose…</option>{courses.map((c) => <option key={c.id} value={c.id}>{c.code} — {c.title}</option>)}</select></div></label>}
        <label className="field"><span>Title</span><div className="input-wrap"><input value={f.title} onChange={(e) => set('title', e.target.value)} required /></div></label>
        <label className="field"><span>Duration (minutes)</span><div className="input-wrap"><Icon name="clock" /><input inputMode="numeric" value={f.minutes} onChange={(e) => set('minutes', e.target.value.replace(/\D/g, ''))} required /></div></label>
        <label className="field"><span>Submit locked for first (minutes)</span><div className="input-wrap"><Icon name="lock" /><input inputMode="numeric" value={f.lockMinutes} onChange={(e) => set('lockMinutes', e.target.value.replace(/\D/g, ''))} /></div></label>
        <label className="field"><span>Status</span><div className="input-wrap"><select style={sel} value={f.status} onChange={(e) => set('status', e.target.value)}><option value="draft">Draft (students cannot see it)</option><option value="upcoming">Upcoming (students see it, cannot start yet)</option><option value="live">Live (students can begin)</option><option value="completed">Closed</option></select></div></label>
        <label className="field"><span>Visibility</span><div className="input-wrap"><select style={sel} value={f.visibility} onChange={(e) => set('visibility', e.target.value)}><option value="enrolled">Only enrolled students</option><option value="all">All students</option><option value="selected">Selected students</option></select></div><small className="hint">{audienceHint(f, departments)}</small></label>
        {f.visibility === 'selected' && (chosen ? <StudentPicker value={chosen} onChange={setChosen} courseId={f.courseId || initial.courseId} departments={departments} /> : <p className="muted span2">Loading the chosen students…</p>)}
        {f.visibility === 'all' && (
          <>
            <label className="field"><span>Department</span><div className="input-wrap"><select style={sel} value={f.targetDepartmentId} onChange={(e) => set('targetDepartmentId', e.target.value)}><option value="">All departments</option>{departments.map((d) => <option key={d.id} value={d.id}>{d.code} — {d.name}</option>)}</select></div></label>
            <label className="field"><span>Year of study</span><div className="input-wrap"><select style={sel} value={f.targetYear} onChange={(e) => set('targetYear', e.target.value)}><option value="">All years</option>{[1, 2, 3, 4].map((y) => <option key={y} value={y}>Year {y}</option>)}</select></div></label>
          </>
        )}
        <label className="field"><span>Attempts allowed for each student</span><div className="input-wrap"><select style={sel} value={f.maxAttempts} onChange={(e) => set('maxAttempts', e.target.value)}>{[1, 2, 3, 4, 5, 6, 7, 8, 9, 10].map((n) => <option key={n} value={n}>{n} {n === 1 ? 'attempt' : 'attempts'}</option>)}</select></div><small className="hint">{Number(f.maxAttempts) === 1 ? 'Each student takes the quiz once.' : `Each student may take the quiz up to ${f.maxAttempts} times; the best score counts.`} You can give one student extra attempts later with the Attempts button.</small></label>
        <div className="field span2"><span>Questions for each student</span>
          <label className="switch"><input type="checkbox" checked={f.pickRandom} onChange={(e) => set('pickRandom', e.target.checked)} /><span></span> Give each student a random set of the questions</label>
          {f.pickRandom && <label className="field"><span>How many questions each student gets</span><div className="input-wrap"><Icon name="target" /><input inputMode="numeric" value={f.perStudent} onChange={(e) => set('perStudent', e.target.value.replace(/\D/g, ''))} placeholder="e.g. 20" /></div></label>}
          <small className={`hint ${f.pickRandom && initial.questionCount && Number(f.perStudent) >= initial.questionCount ? 'warn' : ''}`}>{!f.pickRandom ? 'Every student gets all the questions in the bank.' : initial.questionCount ? (Number(f.perStudent) >= initial.questionCount ? `You have ${initial.questionCount} questions, so ${f.perStudent ? 'that is not fewer: ' : ''}every student gets all of them.` : `You have ${initial.questionCount} questions. Each student gets ${f.perStudent || 'that many'} of them, picked at random: a different set for every student and every attempt, so students cannot share answers question by question. Each question is 1 mark.`) : 'Upload your questions after saving. Each student then gets this many of them, picked at random: a different set for every student and every attempt. Each question is 1 mark.'}</small></div>
        <div className="field span2"><span>Student report</span>
          <label className="switch"><input type="checkbox" role="switch" checked={f.allowReport} onChange={(e) => set('allowReport', e.target.checked)} /><span></span> Students can download their report</label>
          <small className="hint">{f.allowReport ? 'After submitting, each student sees a Download report button (PDF, Excel or Word) with their answers, the correct answers and your explanations.' : 'Off: students see no download button, only their score.'}</small></div>
        <label className="field"><span>Window note shown to students</span><div className="input-wrap"><input value={f.windowLabel} onChange={(e) => set('windowLabel', e.target.value)} placeholder="Closes today, 6:00 PM" /></div></label>
        <div className="field span2"><span>Fairness</span>
          <label className="switch"><input type="checkbox" checked={f.shuffleQuestions} onChange={(e) => set('shuffleQuestions', e.target.checked)} /><span></span> Shuffle the order of the questions for each student</label>
          <label className="switch"><input type="checkbox" checked={f.shuffleOptions} onChange={(e) => set('shuffleOptions', e.target.checked)} /><span></span> Shuffle the answer options for each student</label>
          <small className="hint">{f.shuffleOptions ? 'Options appear in a different order for every student, so the letter a student sees (A, B, C…) is not the letter in your key. Marking is by the option itself, so it stays correct.' : 'Options appear in the order you typed them: the A you marked as correct is the A every student sees.'}</small></div>
        {(() => {
          const offered = (proctor && proctor.modes) || MODE_ORDER, shown = offered.includes(f.proctorMode) ? offered : [...offered, f.proctorMode]; // a quiz keeps a choice the admin has since removed, and says so
          const m = MODES[f.proctorMode] || MODES.full;
          return (
            <div className="field span2"><span>Proctoring</span>
              <div className="input-wrap"><select value={f.proctorMode} disabled={shown.length === 1} onChange={(e) => set('proctorMode', e.target.value)}>{shown.map((k) => <option key={k} value={k}>{MODES[k].label}{!offered.includes(k) ? ' (no longer offered)' : proctor && k === proctor.defaultMode ? ' (default)' : ''}</option>)}</select></div>
              <small className="hint">{m.what} {shown.length === 1 ? 'Your admin allows only this choice.' : ''}</small>
              <ul className="small muted" style={{ margin: '4px 0 0', paddingLeft: 18 }}>{m.bullets.map((x) => <li key={x}>{x}</li>)}</ul>
            </div>
          );
        })()}
        <label className="field span2"><span>Last date and time (optional)</span>
          <div className="input-wrap"><Icon name="clock" /><input type="datetime-local" value={f.closes} onChange={(e) => set('closes', e.target.value)} />{f.closes && <button type="button" className="btn btn-sm" style={{ margin: '4px 0' }} onClick={() => set('closes', '')}>No deadline</button>}</div>
          <small className={`hint ${f.closes && new Date(f.closes).getTime() <= Date.now() ? 'warn' : ''}`}>{f.closes && new Date(f.closes).getTime() <= Date.now() ? 'That moment has already passed, so students would not be able to open the quiz.' : 'After this date and time students can no longer open the quiz, and an attempt that is still running is submitted automatically. Leave empty for no deadline.'}</small></label>
      </div>
    </form>
  );
}

export default function Quizzes() {
  const { toast, modal } = useUI();
  const { user } = useAuth();
  const canCreate = user.activeRole !== 'hod'; // an HOD edits and manages the quizzes of the department; faculty and the admin publish them
  const [tests, setTests] = useState(null);
  const [courses, setCourses] = useState([]);
  const [departments, setDepartments] = useState([]);
  useEffect(() => { api.get('/meta/departments').then((d) => setDepartments(d.departments || [])).catch(() => {}); }, []);
  const [form, setForm] = useState(null);
  const [proctor, setProctor] = useState(null); // what the admin allows (Global Parameters): { perQuiz, default }
  const [dirty, setDirty] = useState(false);
  const [saving, setSaving] = useState(false);
  const [open, setOpen] = useState(null);
  const [attemptsFor, setAttemptsFor] = useState(null);
  const load = useCallback(async () => {
    try { const [t, c] = await Promise.all([api.get('/author/tests'), canCreate ? api.get('/author/courses') : Promise.resolve({ courses: [] })]); setTests(t.tests); setProctor(t.proctor || null); setCourses(c.courses); } catch (e) { toast(e.message, 'warn'); }
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { load(); }, [load]);

  const save = async (f) => {
    if (saving) return;
    setSaving(true);
    try { f.id ? await api.put(`/author/tests/${f.id}`, f) : await api.post('/author/tests', f); toast('Quiz saved', 'success'); setForm(null); load(); } catch (e) { toast(e.message, 'warn'); } finally { setSaving(false); }
  };
  const openForm = (f) => { setDirty(false); setForm(f); };
  // Publish: students see nothing of a draft. The confirmation lists what they will get, and cannot be confirmed while something is missing.
  const publish = (t) => {
    const per = t.questionsPerStudent && t.questionsPerStudent < t.questionCount ? t.questionsPerStudent : null;
    const passed = t.closesAt && t.closesAt <= Date.now();
    const checks = [
      [t.questionCount > 0, t.questionCount > 0 ? `${t.questionCount} ${t.questionCount === 1 ? 'question' : 'questions'} in the bank${per ? `; each student gets ${per} picked at random` : ''}` : 'No questions yet: add some first'],
      [t.visibility !== 'selected' || t.selectedCount > 0, `Open to: ${audienceOf(t, departments)}${t.visibility === 'selected' && !t.selectedCount ? ' (choose students in Edit settings)' : ''}`],
      [true, `${t.maxAttempts} ${t.maxAttempts === 1 ? 'attempt' : 'attempts'} for each student, best score counts`],
      [!passed, t.closesAt ? (passed ? `The last date has passed (${when(t.closesAt)}): change it in Edit settings` : `Closes ${when(t.closesAt)}`) : 'No last date'],
    ];
    const ready = checks.every((c) => c[0]);
    modal({
      title: `Publish “${t.title}”?`, tone: ready ? undefined : 'warn',
      body: <><ul className="pub-list">{checks.map(([ok, text], i) => <li key={i}><span className={ok ? 'ok' : 'no'}>{ok ? '✓' : '✗'}</span><span>{text}</span></li>)}</ul>
        <p className="muted small">{ready ? 'Students will see it straight away and can start it. You can unpublish it at any time.' : 'Fix what is marked ✗, then publish.'}</p></>,
      actions: ready
        ? [{ label: 'Cancel', onClick: (c) => c() }, { label: 'Publish', cls: 'btn-primary', onClick: async (c) => { c(); try { await api.post(`/author/tests/${t.id}/publish`); toast('Published: students can see it now', 'success'); load(); } catch (e) { toast(e.message, 'warn'); } } }]
        : [{ label: 'OK', cls: 'btn-primary', onClick: (c) => c() }],
    });
  };
  const unpublish = (t) => modal({
    title: `Unpublish “${t.title}”?`,
    body: <><p>Students will no longer see this quiz. Attempts already taken are kept, and a student who is in the middle of an attempt can still finish it.</p><p className="muted small">It goes back to a draft; publish it again whenever you like.</p></>,
    actions: [{ label: 'Cancel', onClick: (c) => c() }, { label: 'Unpublish', cls: 'btn-primary', onClick: async (c) => { c(); try { await api.post(`/author/tests/${t.id}/unpublish`); toast('Back to a draft: students cannot see it', 'success'); load(); } catch (e) { toast(e.message, 'warn'); } } }],
  });
  const blank = { title: '', courseId: '', minutes: '30', lockMinutes: '5', status: 'draft', windowLabel: '' };

  return (
    <div className="page">
      <header className="page-head"><div><span className="eyebrow">Faculty</span><h1 className="display">Quizzes &amp; Exams</h1><p className="muted">Create proctored quizzes for the students of your courses. Questions and options are shuffled per student; answers never leave the server.</p></div>
        {canCreate && <button className="btn btn-primary" onClick={() => openForm(blank)}><Icon name="clipboard" /> New quiz</button>}</header>
      {form && (
        <SidePanel key={form.id || 'new'} title={form.id ? `Edit settings · ${form.title}` : 'New quiz'} dirty={dirty} onClose={() => setForm(null)}
          footer={<><button type="button" className="btn" onClick={() => setForm(null)}>Cancel</button><button type="submit" form="quiz-form" className="btn btn-primary" disabled={saving}><Icon name="save" /> {saving ? 'Saving…' : 'Save quiz'}</button></>}>
          <QuizForm initial={form} courses={courses} departments={departments} proctor={proctor} onSave={save} onDirty={setDirty} />
        </SidePanel>
      )}
      {attemptsFor && <AttemptsPanel key={attemptsFor.id} test={attemptsFor} onClose={() => setAttemptsFor(null)} />}
      {!tests ? <Loader inline label="Loading…" /> : (
        <div style={{ display: 'grid', gap: 16 }}>
          {tests.map((t) => (
            <article key={t.id} className={`test-card clay ${t.status}`} style={{ display: 'grid', gap: 10 }}>
              <div className="tc-top"><span className={`chip ${t.status === 'draft' ? 'chip-amber' : t.status === 'live' && !(t.closesAt && t.closesAt <= Date.now()) ? 'chip-red pulse' : t.status === 'completed' || (t.closesAt && t.closesAt <= Date.now()) ? 'chip-green' : ''}`}>{t.status === 'draft' ? 'Draft · students cannot see it' : t.closesAt && t.closesAt <= Date.now() ? 'Closed (deadline passed)' : t.status === 'live' ? '● Live' : t.status === 'completed' ? 'Closed' : 'Upcoming'}</span><span className="muted small">{t.closesAt ? `${t.closesAt <= Date.now() ? 'Closed' : 'Closes'} ${when(t.closesAt)}` : t.windowLabel}</span></div>
              <h3>{t.title}</h3><p className="muted">{t.course}</p>
              <div className="tc-meta"><span><Icon name="clock" /> {fmt(t.durationSec)}</span><span><Icon name="target" /> {t.questionsPerStudent && t.questionsPerStudent < t.questionCount ? `${t.questionsPerStudent} of ${t.questionCount} questions each` : `${t.questionCount} questions`}</span><span><Icon name="lock" /> Submit after {fmt(t.minSubmitSec)}</span><span><Icon name="check" /> {t.submitted} submitted</span><span>{audienceOf(t, departments)}</span><span><Icon name="redo" /> {t.maxAttempts} {t.maxAttempts === 1 ? 'attempt' : 'attempts'} each</span><span>{t.allowReport ? 'student report on' : 'student report off'}</span><span><Icon name="sparkles" /> {t.shuffleQuestions ? 'questions shuffled' : 'fixed question order'}{t.shuffleOptions ? ' · options shuffled' : ''}</span></div>
              <div className="row gap">
                <ReportDownload kind="results" label="Results" formats={['xlsx', 'pdf', 'docx']} small getData={() => api.get(`/author/tests/${t.id}/results`)} />
                <button className="btn btn-sm" onClick={() => setAttemptsFor(t)}><Icon name="redo" /> Attempts</button>
                <button className="btn btn-sm" onClick={() => setOpen(open === t.id ? null : t.id)}>{open === t.id ? 'Hide questions' : 'Manage questions'}</button>
                <button className="btn btn-sm" onClick={() => openForm({ ...t, minutes: String(Math.round(t.durationSec / 60)), lockMinutes: String(Math.round(t.minSubmitSec / 60)) })}>Edit settings</button>
                {t.status === 'draft' && <button className="btn btn-sm btn-primary" onClick={() => publish(t)} title={t.questionCount ? '' : 'Add questions first'}><Icon name="check" /> Publish</button>}
                {t.status !== 'live' && t.status !== 'draft' && <button className="btn btn-sm btn-primary" disabled={!t.questionCount} onClick={() => save({ ...t, status: 'live', minutes: String(Math.round(t.durationSec / 60)), lockMinutes: String(Math.round(t.minSubmitSec / 60)) })}>Make live</button>}
                {t.status === 'live' && <button className="btn btn-sm" onClick={() => save({ ...t, status: 'completed', minutes: String(Math.round(t.durationSec / 60)), lockMinutes: String(Math.round(t.minSubmitSec / 60)) })}>Close</button>}
                {t.status !== 'draft' && <button className="btn btn-sm" onClick={() => unpublish(t)}>Unpublish</button>}
              </div>
              {open === t.id && <QuestionBank test={t} onChanged={load} onPublish={() => publish(t)} />}
            </article>
          ))}
          {!tests.length && <p className="muted">No quizzes yet.</p>}
        </div>
      )}
    </div>
  );
}
