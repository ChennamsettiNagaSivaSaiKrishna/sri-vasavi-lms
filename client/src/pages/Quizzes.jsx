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
import QuestionsEditor from '../components/QuestionsEditor.jsx';
import MoreMenu from '../components/MoreMenu.jsx';
import { QuizTiles, QuizPeoplePanel, isOpen } from './QuizPeople.jsx';
import { QTYPES, QTYPE, templateFor, readQuestionRows } from '../utils/qtypes.js';
import { useRemembered, matches, Hl, SearchBox, Chips } from '../components/ListFilters.jsx';

const ST_CHIPS = [['all', 'All'], ['live', 'Live'], ['draft', 'Drafts'], ['upcoming', 'Upcoming'], ['completed', 'Closed']];

const LETTERS = ['A', 'B', 'C', 'D', 'E', 'F'];
// who an "All students" quiz is open to, in words: "CSE · Year 1 students only", "All departments · Year 2 students only", "visible to all students"
const audienceOf = (t, departments) => {
  if (t.visibility === 'selected') return `${t.selectedCount} chosen ${t.selectedCount === 1 ? 'student' : 'students'} only`;
  if (t.visibility !== 'all') return 'enrolled students only';
  const d = t.targetDepartmentId ? (departments.find((x) => x.id === t.targetDepartmentId) || {}).code || 'one department' : null;
  if (!d && !t.targetYear) return 'visible to all students';
  return `${d || 'All departments'}${t.targetYear ? ` · Year ${t.targetYear}` : ''} students only`;
};
// the sentence under the "Who can take it?" cards
const audienceHint = (f, departments) => {
  if (f.visibility === 'selected') return 'Only the students you choose below see this quiz and can take it, enrolled in the course or not.';
  if (f.visibility !== 'all') return 'Only students enrolled in the course see this quiz.';
  if (!f.targetDepartmentId && !f.targetYear) return 'Every student of the college sees this quiz and can take it, enrolled in the course or not.';
  const d = f.targetDepartmentId ? (departments.find((x) => x.id === Number(f.targetDepartmentId)) || {}).code || 'the chosen department' : 'any department';
  return `Only ${d}${f.targetYear ? `, Year ${f.targetYear}` : ''} students see this quiz and can take it, enrolled in the course or not.`;
};
// the same, short, for the form's summary: "students enrolled in the course", "CSE · Year 2 students", "3 chosen students"
const audienceShort = (f, departments, chosen) => {
  if (f.visibility === 'selected') return `${chosen ? chosen.length : '…'} chosen ${chosen && chosen.length === 1 ? 'student' : 'students'}`;
  if (f.visibility !== 'all') return 'students enrolled in the course';
  const d = f.targetDepartmentId ? (departments.find((x) => x.id === Number(f.targetDepartmentId)) || {}).code : null;
  return !d && !f.targetYear ? 'every student of the college' : `${d || 'all departments'}${f.targetYear ? ` · Year ${f.targetYear}` : ''} students`;
};
const sel = { width: '100%', border: 0, background: 'transparent', font: 'inherit', color: 'inherit' };

// ---- questions: one editor, used by step 3 of the quiz form and by "Manage questions" on a quiz card ----------------------------------------------
// an Excel / CSV file -> { questions, skipped: [{ row, reason }] }, read by its header row and the quiz's types (utils/qtypes.js)
async function readQuestionFile(f, types) {
  const XLSX = await loadXLSX();
  // a CSV is read as plain text (otherwise "1, 2, 3" or "3/4" would be turned into dates or numbers); an Excel cell is read as it is shown
  const wb = XLSX.read(await f.arrayBuffer(), { raw: /\.csv$/i.test(f.name) });
  return readQuestionRows(XLSX.utils.sheet_to_json(wb.Sheets[wb.SheetNames[0]], { header: 1, blankrows: false, raw: false }), types);
}
const skippedNote = (sk) => (sk.length ? ` ${sk.length} ${sk.length === 1 ? 'row was' : 'rows were'} skipped: ${sk.slice(0, 3).map((x) => `row ${x.row}, ${x.reason}`).join('; ')}${sk.length > 3 ? '; …' : ''}.` : '');

// the template downloads beside "Upload Excel / CSV": only the columns the quiz's types need
const csvOf = (t) => [t.columns, ...t.rows].map((r) => r.map((c) => `"${String(c).replace(/"/g, '""')}"`).join(',')).join('\n') + '\n';
function Templates({ types }) {
  const t = templateFor(types);
  return (
    <>
      <span className="muted small">Template:</span>
      <button type="button" className="btn btn-sm" onClick={() => exportTable({ title: t.name.replace(/_/g, ' '), columns: t.columns, rows: t.rows }, 'xlsx')}><Icon name="download" /> Excel</button>
      <button type="button" className="btn btn-sm" onClick={() => downloadText(`${t.name}.csv`, csvOf(t), 'text/csv')}><Icon name="download" /> CSV</button>
    </>
  );
}
const NO_ROWS = 'No complete rows found in that file. Download the template to see the columns.';

// ---- the quiz list's sort choices, in three groups. Ties keep a steady order: by title.
const SORTS = [
  ['Date', [['new', 'Recently created'], ['old', 'Oldest first'], ['soon', 'Closing soonest'], ['closed', 'Recently closed']]],
  ['Name', [['az', 'Title A–Z'], ['za', 'Title Z–A']]],
  ['Students', [['sub', 'Most submitted'], ['few', 'Fewest submitted'], ['now', 'Taking now']]],
];
const SORT_KEYS = SORTS.flatMap(([, os]) => os.map(([k]) => k));
function sortBy(key, { now, nextClose, counts }) {
  const title = (a, b) => a.title.localeCompare(b.title);
  const made = (t) => t.createdAt || 0;
  const closedAt = (t) => (t.status !== 'draft' && ((t.closesAt && t.closesAt <= now) || t.status === 'completed') ? t.closesAt || 1 : 0); // 0: not closed
  const taking = (t) => (counts[t.id] ? counts[t.id].now : 0);
  const by = {
    new: (a, b) => made(b) - made(a), old: (a, b) => made(a) - made(b),
    soon: (a, b) => nextClose(a) - nextClose(b),
    closed: (a, b) => closedAt(b) - closedAt(a) || nextClose(a) - nextClose(b), // the most recently closed first, then the open ones by closing time
    az: title, za: (a, b) => title(b, a),
    sub: (a, b) => (b.submitted || 0) - (a.submitted || 0), few: (a, b) => (a.submitted || 0) - (b.submitted || 0),
    now: (a, b) => taking(b) - taking(a) || (b.submitted || 0) - (a.submitted || 0),
  }[key];
  return (a, b) => by(a, b) || title(a, b);
}

// "Question types in this quiz": the admin's types (and any the quiz already has), ticked for this quiz. A type its questions use cannot be taken off.
function TypeChips({ allowed, value, used, onChange, busy }) {
  const shown = QTYPES.filter((t) => allowed.includes(t.key) || value.includes(t.key));
  if (shown.length < 2) return null;
  const toggle = (k) => {
    if (value.includes(k)) { if (value.length > 1 && !used[k]) onChange(value.filter((x) => x !== k)); } else onChange(QTYPES.map((t) => t.key).filter((x) => x === k || value.includes(x)));
  };
  return (
    <div className="qt-types">
      <b className="small">Question types in this quiz</b>
      <div className="qt-chipset" role="group" aria-label="Question types in this quiz">
        {shown.map((t) => {
          const on = value.includes(t.key), n = used[t.key] || 0, off = !allowed.includes(t.key);
          const lockedOn = on && (n > 0 || value.length === 1);
          return (
            <button key={t.key} type="button" aria-pressed={on} className={`qt-type ${on ? 'on' : ''}`} disabled={busy || (!on && off)} onClick={() => toggle(t.key)}
              title={on && n ? `${n} ${n === 1 ? 'question uses' : 'questions use'} it: delete or change ${n === 1 ? 'it' : 'them'} first` : on && value.length === 1 ? 'A quiz needs at least one type' : ''}>
              <span className="qt-box" aria-hidden="true">{on && <Icon name="check" />}</span><Icon name={t.icon} /><span>{t.label}</span>
              {on && n > 0 && <small>{n} {n === 1 ? 'question' : 'questions'}</small>}{off && <small>switched off by the admin</small>}{lockedOn && !n ? null : null}
            </button>
          );
        })}
      </div>
      <small className="muted">Tick one or more. The question form and the template follow this.</small>
    </div>
  );
}
const kindsIn = (list) => (list || []).reduce((m, q) => ({ ...m, [q.kind || 'mcq']: (m[q.kind || 'mcq'] || 0) + 1 }), {});
const moved = (from, to) => `Question ${from + 1} moved to ${to + 1}`;

// "Manage questions" on a quiz card, and step 3 when an existing quiz is edited: every change is saved straight away
function QuestionBank({ test, onChanged, onPublish, onCount, plain = false, allowed = ['mcq'] }) {
  const { toast, modal } = useUI();
  const [qs, setQs] = useState(null);
  const [submitted, setSubmitted] = useState(0); // attempts already submitted: the order, the answers and Delete are then locked
  const [busy, setBusy] = useState(false);
  const [types, setTypes] = useState(test.questionTypes && test.questionTypes.length ? test.questionTypes : ['mcq']);
  const saveTypes = async (list) => {
    setBusy(true);
    try { const r = await api.put(`/author/tests/${test.id}/types`, { types: list }); setTypes(r.questionTypes); if (onChanged) onChanged(); } catch (e) { toast(e.message, 'warn'); } finally { setBusy(false); }
  };
  const load = useCallback(() => api.get(`/author/tests/${test.id}/bank`).then((d) => { setQs(d.questions); setSubmitted(Number(d.submitted) || 0); if (onCount) onCount(d.questions.length); }).catch((e) => toast(e.message, 'warn')), [test.id]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { load(); }, [load]);
  const done = () => { load(); if (onChanged) onChanged(); };

  const onAdd = async (r) => {
    setBusy(true);
    try { await api.post(`/author/tests/${test.id}/questions`, r); toast('Question added', 'success'); done(); return true; } catch (e) { toast(e.message, 'warn'); return false; } finally { setBusy(false); }
  };
  const onEdit = async (i, r) => {
    setBusy(true);
    try { await api.put(`/author/tests/${test.id}/questions/${qs[i].id}`, r); toast(`Question ${i + 1} saved`, 'success'); done(); return true; } catch (e) { toast(e.message, 'warn'); if (e.status === 409) load(); return false; } finally { setBusy(false); }
  };
  // the new order shows at once and is saved; if saving fails, the saved order comes back
  const onMove = async (from, to) => {
    const next = [...qs]; const [x] = next.splice(from, 1); next.splice(to, 0, x);
    setQs(next);
    try { await api.put(`/author/tests/${test.id}/questions/order`, { ids: next.map((q) => q.id) }); toast(moved(from, to), 'success'); if (onChanged) onChanged(); return true; } catch (e) { toast(e.message, 'warn'); load(); return false; }
  };
  const onDelete = (i) => {
    const q = qs[i];
    modal({ title: `Delete question ${i + 1}?`, body: <p>{q.q}</p>, actions: [{ label: 'Cancel', onClick: (c) => c() }, { label: 'Delete', cls: 'btn-primary', onClick: async (c) => { c(); await api.del(`/author/tests/${test.id}/questions/${q.id}`).catch((e) => toast(e.message, 'warn')); done(); } }] });
  };
  const onFile = async (f) => {
    let rows, skipped;
    try { ({ questions: rows, skipped } = await readQuestionFile(f, types)); } catch (e) { toast(e.message || 'Could not read that file', 'warn'); return; }
    if (!rows.length) { toast(NO_ROWS + skippedNote(skipped), 'warn'); return; }
    const go = async () => {
      setBusy(true);
      try { const r = await api.put(`/tests/${test.id}/bank`, { rows }); toast(`${r.questions} questions saved from your file.${skippedNote(skipped)}`, skipped.length ? 'warn' : 'success'); done(); } catch (e) { toast(e.message, 'warn'); } finally { setBusy(false); }
    };
    if (!qs || !qs.length) { go(); return; }
    modal({
      title: `Replace the ${qs.length} ${qs.length === 1 ? 'question' : 'questions'}?`, tone: submitted ? 'warn' : undefined,
      body: <><p>Your file has <b>{rows.length}</b> {rows.length === 1 ? 'question' : 'questions'}. They take the place of the questions here.</p>
        {submitted > 0 && <p><b>{submitted} {submitted === 1 ? 'student has' : 'students have'} already submitted.</b> Their reports and your Results file would show their answers against the new questions.</p>}
        <p className="muted small">A student who is in the middle of this quiz starts it again.</p></>,
      actions: [{ label: 'Cancel', onClick: (c) => c() }, { label: 'Replace', cls: 'btn-primary', onClick: (c) => { c(); go(); } }],
    });
  };
  const per = test.questionsPerStudent && qs && test.questionsPerStudent < qs.length ? test.questionsPerStudent : null;

  return (
    <div className={`qb ${plain ? 'plain' : 'clay'}`}>
      {onPublish && test.status === 'draft' && (
        <div className="qb-draft"><span><b>Draft:</b> students cannot see this quiz yet. When your questions are ready, publish it.</span><button type="button" className="btn btn-sm btn-primary" onClick={onPublish}><Icon name="check" /> Publish quiz</button></div>
      )}
      {per && <p className="muted small" style={{ margin: 0 }}>Each student gets {per} of these, picked at random.</p>}
      <TypeChips allowed={allowed} value={types} used={kindsIn(qs)} onChange={saveTypes} busy={busy || !qs} />
      <QuestionsEditor questions={qs} onAdd={onAdd} onEdit={onEdit} onMove={onMove} onDelete={onDelete} onFile={onFile} busy={busy} locked={submitted} tools={<Templates types={types} />} types={types} />
    </div>
  );
}

// the questions of a quiz that is being created: kept in the form and saved together with it (nothing is locked yet)
let localKey = 0;
const withKey = (r) => ({ ...r, key: `n${++localKey}` });
function LocalQuestions({ questions, setQuestions, types, setTypes, allowed }) {
  const { toast, modal } = useUI();
  const onFile = async (f) => {
    try {
      const { questions: rows, skipped } = await readQuestionFile(f, types);
      if (!rows.length) { toast(NO_ROWS + skippedNote(skipped), 'warn'); return; }
      setQuestions((l) => [...l, ...rows.map(withKey)]);
      toast(`${rows.length} ${rows.length === 1 ? 'question' : 'questions'} added from your file.${skippedNote(skipped)}`, skipped.length ? 'warn' : 'success');
    } catch (e) { toast(e.message || 'Could not read that file', 'warn'); }
  };
  const onMove = async (from, to) => { setQuestions((l) => { const n = [...l]; const [x] = n.splice(from, 1); n.splice(to, 0, x); return n; }); toast(moved(from, to), 'success'); return true; };
  const onEdit = async (i, r) => { setQuestions((l) => l.map((x, k) => (k === i ? { ...r, key: x.key } : x))); return true; };
  const onDelete = (i) => modal({ title: `Delete question ${i + 1}?`, body: <p>{questions[i].q}</p>, actions: [{ label: 'Cancel', onClick: (c) => c() }, { label: 'Delete', cls: 'btn-primary', onClick: (c) => { c(); setQuestions((l) => l.filter((_, k) => k !== i)); } }] });
  return (
    <>
      <TypeChips allowed={allowed} value={types} used={kindsIn(questions)} onChange={setTypes} />
      <QuestionsEditor questions={questions} onAdd={async (r) => { setQuestions((l) => [...l, withKey(r)]); return true; }} onEdit={onEdit} onMove={onMove} onDelete={onDelete} onFile={onFile} locked={0} tools={<Templates types={types} />} types={types} />
    </>
  );
}

// epoch ms <-> the value of a datetime-local input (the browser's own time zone)
const toLocal = (ms) => (ms ? new Date(ms - new Date(ms).getTimezoneOffset() * 60000).toISOString().slice(0, 16) : '');
const when = (ms) => new Date(ms).toLocaleString('en-IN', { day: 'numeric', month: 'short', year: 'numeric', hour: 'numeric', minute: '2-digit' });

// ---- the quiz form: five short steps ------------------------------------------------------------------------------------------------------------
const STEPS = [
  { key: 'basics', label: 'Basics', title: 'The basics', sub: 'Which course it is for, what it is called and how long students get.' },
  { key: 'who', label: 'Who & when', title: 'Who can take it, and until when', sub: 'Choose the students, how many attempts each one gets and the last date.' },
  { key: 'questions', label: 'Questions', title: 'Questions', sub: 'Type them here or upload your Excel / CSV file. You can also skip this and add them later with Manage questions.' },
  { key: 'fair', label: 'Fairness', title: 'Fairness and the student report', sub: 'Make it harder to share answers, and decide what students get after submitting.' },
  { key: 'proctor', label: 'Proctoring', title: 'Proctoring', sub: 'How the camera is used during the quiz.' },
];
const VIS = [
  ['enrolled', 'Enrolled students', 'Only students enrolled in the course.', 'book'],
  ['all', 'A whole group', 'A department and / or a year. They need not be enrolled.', 'users'],
  ['selected', 'Chosen students', 'Search and pick the students yourself.', 'user'],
];
const DURATIONS = [15, 30, 45, 60, 90];

function Choice({ on, onClick, icon, title, text, children, disabled }) {
  return (
    <button type="button" role="radio" aria-checked={on} disabled={disabled} className={`qw-choice ${on ? 'on' : ''}`} onClick={onClick}>
      {icon && <span className="qw-choice-ic"><Icon name={icon} /></span>}
      <span className="qw-choice-tx"><b>{title}</b><small>{text}</small>{children}</span>
      <span className="qw-radio" aria-hidden="true" />
    </button>
  );
}
function Toggle({ checked, onChange, title, children }) {
  return (
    <label className="qw-toggle">
      <span className="qw-toggle-tx"><b>{title}</b><small>{children}</small></span>
      <span className="switch"><input type="checkbox" role="switch" checked={checked} onChange={(e) => onChange(e.target.checked)} /><span /></span>
    </label>
  );
}

// ---- "Customise for this quiz": the quiz's own camera and screen rules, inside what the admin allows (Global Parameters, part 2) ----
// `value` holds only what differs from Global Parameters: { none|multi|away|phone: { on, sec }, fs, copy, photos }
const FACE_ROWS = [['none', 'No face in view', 'Counts only if it lasts'], ['multi', 'More than one face', 'Counts only if it lasts'], ['away', 'Looking away', 'Counts only if the head stays turned'], ['phone', 'Phone in view', 'Counts only if it stays in view']];
const FS_OPTS = ['Off', 'Record only', 'Strict'], COPY_OPTS = ['Allowed', 'Warn only', 'Warn and record'];
function customRules(proctor, mode, v) {
  const c = (proctor && proctor.custom) || {}, g = proctor && proctor.globals;
  if (!g || !c.on || mode === 'off') return { n: 0, parts: [] };
  const parts = [];
  if (c.checks) for (const [k, label] of FACE_ROWS) {
    const own = (v && v[k]) || {}, on = own.on === undefined ? g.face[k].on : !!own.on, sec = own.sec === undefined ? g.face[k].sec : own.sec;
    if (on !== g.face[k].on) parts.push(`${label} ${on ? 'on' : 'off'}`);
    if (on && sec !== g.face[k].sec) parts.push(`${label} after ${sec} s`);
  }
  if (c.screen && v && v.fs !== undefined && v.fs !== g.fullscreen) parts.push(`fullscreen: ${FS_OPTS[v.fs].toLowerCase()}`);
  if (c.screen && v && v.copy !== undefined && v.copy !== g.blockCopy) parts.push(`copy / paste: ${COPY_OPTS[v.copy].toLowerCase()}`);
  if (c.photos && mode === 'full' && v && v.photos !== undefined && v.photos !== g.maxCaptures) parts.push(`${v.photos} ${v.photos === 1 ? 'photo' : 'photos'} per attempt`);
  return { n: parts.length, parts };
}
function Stepper({ value, min, max, unit = '', def, onChange, label }) {
  return (
    <div className="qc-stp">
      <button type="button" className="btn btn-sm" aria-label={`${label}: less`} disabled={value <= min} onClick={() => onChange(Math.max(min, value - 1))}>−</button>
      <output aria-live="polite">{value}{unit}</output>
      <button type="button" className="btn btn-sm" aria-label={`${label}: more`} disabled={value >= max} onClick={() => onChange(Math.min(max, value + 1))}>+</button>
      <span className="qc-def">default {def}{unit}{value !== def && <> · <button type="button" className="gp-link" onClick={() => onChange(def)}>reset</button></>}</span>
    </div>
  );
}
function CustomiseBox({ proctor, mode, value, onChange }) {
  const [open, setOpen] = useState(false);
  const c = proctor.custom, g = proctor.globals, v = value || {};
  // a change back to the Global Parameters value is not kept, so the quiz keeps following the admin there
  const setFace = (k, field, x) => { const own = { ...(v[k] || {}), [field]: x }; if (own[field] === (field === 'on' ? (g.face[k].on ? 1 : 0) : g.face[k].sec)) delete own[field]; const next = { ...v, [k]: own }; if (!Object.keys(own).length) delete next[k]; onChange(next); };
  const setTop = (k, x, def) => { const next = { ...v, [k]: x }; if (x === def) delete next[k]; onChange(next); };
  const { n } = customRules(proctor, mode, v);
  const reset = () => { const next = { ...v }; if (c.checks) FACE_ROWS.forEach(([k]) => delete next[k]); if (c.screen) { delete next.fs; delete next.copy; } if (c.photos) delete next.photos; onChange(next); };
  return (
    <div className={`qc ${open ? 'open' : ''}`}>
      <button type="button" className="qc-head" aria-expanded={open} onClick={() => setOpen(!open)}>
        <span className="qc-ic"><Icon name="sliders" /></span>
        <span className="qc-tx"><b>Customise for this quiz {n > 0 && <span className="chip chip-amber">{n} changed</span>}</b><small>{open ? 'Every value starts at your admin\'s setting. Change only what this quiz needs.' : n ? 'This quiz uses its own rules where marked.' : 'Optional. Uses Global Parameters unless you change something.'}</small></span>
        <Icon name={open ? 'chevU' : 'chevD'} />
      </button>
      {open && (
        <div className="qc-body">
          {c.checks && (
            <div className="qc-grp"><span className="qc-gt">Camera checks</span>
              {FACE_ROWS.map(([k, label, help]) => {
                const own = v[k] || {}, on = own.on === undefined ? g.face[k].on : !!own.on, sec = own.sec === undefined ? g.face[k].sec : own.sec, [lo, hi] = proctor.secLimits[k];
                return (
                  <div key={k} className={`qc-row ${on !== g.face[k].on || sec !== g.face[k].sec ? 'chg' : ''}`}>
                    <span className="switch"><input type="checkbox" role="switch" aria-label={label} checked={on} onChange={(e) => setFace(k, 'on', e.target.checked ? 1 : 0)} /><span /></span>
                    <div><b>{label}</b>{on ? <><small>{help}</small><Stepper label={label} value={sec} min={lo} max={hi} unit=" s" def={g.face[k].sec} onChange={(x) => setFace(k, 'sec', x)} /></>
                      : <small>Off for this quiz{g.face[k].on ? <> (on in Global Parameters · <button type="button" className="gp-link" onClick={() => setFace(k, 'on', 1)}>reset</button>)</> : ''}.</small>}</div>
                  </div>
                );
              })}
            </div>
          )}
          {c.screen && (
            <div className="qc-grp"><span className="qc-gt">Screen rules</span>
              {[['fs', 'Fullscreen', 'Phones that cannot go fullscreen are never penalised.', FS_OPTS, g.fullscreen], ['copy', 'Copy, paste and right-click', '', COPY_OPTS, g.blockCopy]].map(([k, label, help, opts, def]) => {
                const cur = v[k] === undefined ? def : v[k];
                return (
                  <div key={k} className={`qc-row one ${cur !== def ? 'chg' : ''}`}>
                    <div><b>{label}</b>{help && <small>{help}</small>}
                      <div className="qc-opts" role="radiogroup" aria-label={label}>{opts.map((t, i) => <button key={t} type="button" role="radio" aria-checked={cur === i} className={cur === i ? 'on' : ''} onClick={() => setTop(k, i, def)}>{t}{i === def ? ' · default' : ''}</button>)}</div>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
          {c.photos && (mode === 'full' ? (
            <div className="qc-grp"><span className="qc-gt">Photos</span>
              <div className={`qc-row one ${v.photos !== undefined && v.photos !== g.maxCaptures ? 'chg' : ''}`}>
                <div><b>Photos kept per attempt</b><small>Up to your admin's limit of {g.maxCaptures}. 0 takes no photos for this quiz.</small>
                  <Stepper label="Photos kept per attempt" value={v.photos === undefined ? g.maxCaptures : Math.min(v.photos, g.maxCaptures)} min={0} max={g.maxCaptures} def={g.maxCaptures} onChange={(x) => setTop('photos', x, g.maxCaptures)} /></div>
              </div>
            </div>
          ) : <p className="muted small" style={{ margin: 0 }}>Photos are only taken with Full proctoring.</p>)}
          {n > 0 && <button type="button" className="btn btn-sm qc-reset" onClick={reset}><Icon name="undo" /> Reset all to Global Parameters</button>}
        </div>
      )}
    </div>
  );
}

// what is missing in a step (or null)
function problemIn(step, f, chosen, isNew) {
  if (step === 'basics') {
    if (isNew && !f.courseId) return 'Choose the course.';
    if (f.title.trim().length < 3) return 'Give the quiz a title (at least 3 letters).';
    const m = Number(f.minutes), l = Number(f.lockMinutes || 0);
    if (!(m >= 1 && m <= 240)) return 'Time to finish must be 1 to 240 minutes.';
    if (l > m) return 'The submit lock cannot be longer than the time to finish.';
  }
  if (step === 'who' && f.visibility === 'selected' && chosen && !chosen.length) return 'Choose at least one student.';
  if (step === 'fair' && f.pickRandom && !(Number(f.perStudent) >= 1)) return 'Enter how many questions each student gets.';
  return null;
}

function QuizPanel({ initial, courses, departments, proctor, saving, onSave, onClose, onBankChanged, qtypes = ['mcq'] }) {
  const { toast } = useUI();
  const isNew = !initial.id;
  const [f, setF] = useState({ ...initial, maxAttempts: Number(initial.maxAttempts || 1), pickRandom: !!initial.questionsPerStudent, perStudent: initial.questionsPerStudent ? String(initial.questionsPerStudent) : '', closes: toLocal(initial.closesAt), shuffleQuestions: initial.shuffleQuestions === undefined ? true : !!initial.shuffleQuestions, shuffleOptions: !!initial.shuffleOptions, visibility: initial.visibility || 'enrolled', targetDepartmentId: initial.targetDepartmentId || '', targetYear: initial.targetYear || '', allowReport: !!initial.allowReport, proctorMode: initial.proctorMode || (proctor && proctor.defaultMode) || 'full', proctorCustom: initial.proctorCustom || {} });
  const set = (k, v) => setF((s) => ({ ...s, [k]: v }));
  // the admin lets faculty customise the camera and screen rules of a quiz (Global Parameters, part 2)
  const cc = proctor && proctor.custom, canCustomise = !!(cc && cc.on && (cc.checks || cc.screen || cc.photos) && proctor.globals);
  const [step, setStep] = useState(0);
  const [questions, setQuestions] = useState([]); // a new quiz: its questions, saved with it
  const [types, setTypes] = useState(() => (initial.questionTypes && initial.questionTypes.length ? initial.questionTypes : [qtypes.includes('mcq') ? 'mcq' : qtypes[0] || 'mcq'])); // a new quiz: its question types, saved with it
  const [bankCount, setBankCount] = useState(initial.questionCount || 0); // an existing quiz: how many it has
  const qCount = isNew ? questions.length : bankCount;
  // the students a quiz was made for: empty on a new quiz; loaded when an existing one is opened (null until then, and then nothing is sent for them)
  const [chosen, setChosen] = useState(isNew ? [] : null);
  const firstChosen = useRef(isNew ? '' : null);
  const chosenKey = chosen ? chosen.map((s) => s.id).join(',') : '';
  useEffect(() => {
    if (isNew || initial.visibility !== 'selected') { if (!isNew) { setChosen([]); firstChosen.current = ''; } return; }
    api.get(`/author/tests/${initial.id}/audience`).then((d) => { firstChosen.current = d.students.map((s) => s.id).join(','); setChosen(d.students); }).catch(() => {});
  }, [initial.id]); // eslint-disable-line react-hooks/exhaustive-deps
  const first = useRef(JSON.stringify(f));
  const dirty = JSON.stringify(f) !== first.current || questions.length > 0 || (firstChosen.current !== null && chosenKey !== firstChosen.current);

  // the step list scrolls so the current step is in view (phones), and the body starts at the top of each step
  const body = useRef(null);
  const stepsRef = useRef(null);
  useEffect(() => {
    const b = body.current && body.current.closest('.qp-body'); if (b) b.scrollTop = 0;
    const cur = stepsRef.current && stepsRef.current.querySelector('[aria-current="step"]'); if (cur) cur.scrollIntoView({ block: 'nearest', inline: 'center' });
  }, [step]);

  const go = (to) => {
    if (to > step) { // moving forward: the steps on the way must be complete
      for (let s = step; s < to; s++) { const p = problemIn(STEPS[s].key, f, chosen, isNew); if (p) { setStep(s); toast(p, 'warn'); return; } }
    }
    setStep(to);
  };
  const submit = (publish) => {
    for (let s = 0; s < STEPS.length; s++) { const p = problemIn(STEPS[s].key, f, chosen, isNew); if (p) { setStep(s); toast(p, 'warn'); return; } }
    onSave({ ...f, questionTypes: isNew ? types : undefined, questionsPerStudent: f.pickRandom ? Number(f.perStudent) : null, maxAttempts: Number(f.maxAttempts) || 1, studentIds: f.visibility === 'selected' && chosen ? chosen.map((s) => s.id) : undefined, durationSec: Number(f.minutes) * 60, minSubmitSec: Number(f.lockMinutes || 0) * 60, closesAt: f.closes ? new Date(f.closes).getTime() : null, shuffleQuestions: !!f.shuffleQuestions, shuffleOptions: !!f.shuffleOptions, proctorMode: f.proctorMode, proctorCustom: canCustomise ? f.proctorCustom : undefined }, { publish, questions: isNew ? questions : null });
  };

  const last = step === STEPS.length - 1;
  const footer = isNew ? (
    <>
      {step > 0 ? <button type="button" className="btn" onClick={() => setStep(step - 1)}><Icon name="chevL" /> Back</button> : <button type="button" className="btn" onClick={onClose}>Cancel</button>}
      <span className="grow" />
      {last ? (
        <>
          <button type="button" className="btn" disabled={saving} onClick={() => submit(false)}><Icon name="save" /> Save as draft</button>
          <button type="button" className="btn btn-primary qw-pub" disabled={saving || !qCount} title={qCount ? '' : 'Add at least one question first'} onClick={() => submit(true)}><Icon name="check" /> {saving ? 'Saving…' : 'Save & publish'}</button>
        </>
      ) : (
        <>
          {STEPS[step].key === 'questions' && !qCount && <button type="button" className="btn qw-skip" onClick={() => go(step + 1)}>Skip for now</button>}
          <button type="button" className="btn btn-primary" onClick={() => go(step + 1)}>Next: {STEPS[step + 1].label} <Icon name="chevR" /></button>
        </>
      )}
    </>
  ) : (
    <>
      <button type="button" className="btn" onClick={onClose}>Cancel</button>
      <span className="grow" />
      <button type="button" className="btn btn-primary" disabled={saving} onClick={() => submit(false)}><Icon name="save" /> {saving ? 'Saving…' : 'Save changes'}</button>
    </>
  );

  const S = STEPS[step];
  const offered = (proctor && proctor.modes) || MODE_ORDER, shownModes = offered.includes(f.proctorMode) ? offered : [...offered, f.proctorMode]; // a quiz keeps a choice the admin has since removed, and says so
  const course = courses.find((c) => String(c.id) === String(f.courseId));
  const passed = f.closes && new Date(f.closes).getTime() <= Date.now();
  const per = Number(f.perStudent);
  const own = customRules(proctor, f.proctorMode, f.proctorCustom);

  const summary = (
    <aside className="qw-sum" aria-label="In plain words">
      <h3>In plain words</h3>
      <ul>
        <li><Icon name="book" /><span><b>{f.title.trim() || 'Untitled quiz'}</b><br /><small>{isNew ? (course ? `${course.code} · ${course.title}` : 'No course chosen yet') : initial.course}</small></span></li>
        <li><Icon name="clock" /><span>{f.minutes || '?'} minutes{Number(f.lockMinutes) ? `; Submit unlocks after ${f.lockMinutes}` : ''}</span></li>
        <li><Icon name="users" /><span>For {audienceShort(f, departments, chosen)}; {f.maxAttempts} {Number(f.maxAttempts) === 1 ? 'attempt' : 'attempts'}{Number(f.maxAttempts) > 1 ? ', best counts' : ''}</span></li>
        <li><Icon name="target" /><span><b>{qCount} {qCount === 1 ? 'question' : 'questions'}</b>{f.pickRandom && per ? (!qCount || per < qCount ? `; ${per} each, picked at random` : '; every student gets all of them (you asked for more than you have)') : ''}</span></li>
        <li><Icon name="sparkles" /><span>{f.shuffleQuestions ? 'Question order shuffled' : 'Fixed question order'}{f.shuffleOptions ? ', options shuffled' : ''}</span></li>
        <li><Icon name="flag" /><span>{f.closes ? `${passed ? 'Closed' : 'Closes'} ${when(new Date(f.closes).getTime())}` : 'No last date'}</span></li>
        <li><Icon name="camera" /><span>{(MODES[f.proctorMode] || MODES.full).label}{own.n ? ` · customised (${own.n} ${own.n === 1 ? 'change' : 'changes'})` : ''}{own.n ? <><br /><small>{own.parts.join(' · ')}</small></> : null}</span></li>
        <li><Icon name="file" /><span>Student report {f.allowReport ? 'on' : 'off'}</span></li>
      </ul>
      {isNew && !qCount && <p className="qw-sum-warn"><Icon name="alert" /> Add a question before you can publish. You can save a draft now.</p>}
      {isNew && <p className="muted small" style={{ margin: 0 }}>A new quiz is saved as a draft unless you choose Save &amp; publish.</p>}
    </aside>
  );

  return (
    <SidePanel wide title={isNew ? 'New quiz' : `Edit · ${initial.title}`} dirty={dirty} onClose={onClose} footer={footer}>
      <div className="qw" ref={body}>
        <nav className="qw-steps" ref={stepsRef} aria-label="Steps">
          {STEPS.map((s, i) => {
            const n = s.key === 'questions' ? qCount : null;
            return (
              <button key={s.key} type="button" aria-current={i === step ? 'step' : undefined} className={`qw-step ${i === step ? 'on' : ''} ${isNew && i < step ? 'done' : ''}`} onClick={() => (isNew ? go(i) : setStep(i))}>
                <span className="qw-n">{isNew && i < step ? <Icon name="check" /> : i + 1}</span>{s.label}{n !== null && <span className="qw-badge">{n}</span>}
              </button>
            );
          })}
        </nav>
        <div className="qw-bar" aria-hidden="true"><i style={{ width: `${((step + 1) / STEPS.length) * 100}%` }} /></div>

        <div className="qw-grid">
          <section className="qw-main">
            <header className="qw-h"><span className="eyebrow">Step {step + 1} of {STEPS.length}</span><h3>{S.title}</h3><p className="muted small">{S.sub}</p></header>

            {S.key === 'basics' && (
              <div className="qw-sec">
                {isNew && <label className="field"><span>Course</span><div className="input-wrap"><select style={sel} value={f.courseId} onChange={(e) => set('courseId', e.target.value)}><option value="">Choose a course…</option>{courses.map((c) => <option key={c.id} value={c.id}>{c.code} — {c.title}</option>)}</select></div><small className="hint">Students enrolled in it can take the quiz, unless you choose another group in the next step.</small></label>}
                <label className="field"><span>Title</span><div className="input-wrap"><input value={f.title} maxLength={200} placeholder="e.g. Unit 2 quiz" onChange={(e) => set('title', e.target.value)} /></div></label>
                <div className="field"><span>Time to finish</span>
                  <div className="qw-chips" role="group" aria-label="Quick times">{DURATIONS.map((m) => <button key={m} type="button" className={`qw-chip ${Number(f.minutes) === m ? 'on' : ''}`} onClick={() => set('minutes', String(m))}>{m} min</button>)}</div>
                  <div className="input-wrap qw-unit"><Icon name="clock" /><input inputMode="numeric" aria-label="Minutes" value={f.minutes} onChange={(e) => set('minutes', e.target.value.replace(/\D/g, ''))} /><span className="muted">minutes</span></div>
                </div>
                <label className="field"><span>Submit button locked for the first</span><div className="input-wrap qw-unit"><Icon name="lock" /><input inputMode="numeric" value={f.lockMinutes} onChange={(e) => set('lockMinutes', e.target.value.replace(/\D/g, ''))} /><span className="muted">minutes</span></div><small className="hint">Stops a student from submitting the moment they start. 0 = no lock.</small></label>
              </div>
            )}

            {S.key === 'who' && (
              <div className="qw-sec">
                <div className="field"><span>Who can take it?</span>
                  <div className="qw-choices three" role="radiogroup" aria-label="Who can take it">{VIS.map(([k, t, d, ic]) => <Choice key={k} on={f.visibility === k} icon={ic} title={t} text={d} onClick={() => set('visibility', k)} />)}</div>
                  <small className="hint">{audienceHint(f, departments)}</small>
                </div>
                {f.visibility === 'all' && (
                  <div className="qw-two">
                    <label className="field"><span>Department</span><div className="input-wrap"><select style={sel} value={f.targetDepartmentId} onChange={(e) => set('targetDepartmentId', e.target.value)}><option value="">All departments</option>{departments.map((d) => <option key={d.id} value={d.id}>{d.code} — {d.name}</option>)}</select></div></label>
                    <label className="field"><span>Year of study</span><div className="input-wrap"><select style={sel} value={f.targetYear} onChange={(e) => set('targetYear', e.target.value)}><option value="">All years</option>{[1, 2, 3, 4].map((y) => <option key={y} value={y}>Year {y}</option>)}</select></div></label>
                  </div>
                )}
                {f.visibility === 'selected' && (chosen ? <StudentPicker value={chosen} onChange={setChosen} courseId={f.courseId || initial.courseId} departments={departments} /> : <p className="muted">Loading the chosen students…</p>)}
                <div className="field"><span>Attempts for each student</span>
                  <div className="qw-stepper">
                    <button type="button" aria-label="One attempt fewer" disabled={f.maxAttempts <= 1} onClick={() => set('maxAttempts', Math.max(1, f.maxAttempts - 1))}><Icon name="minus" /></button>
                    <b aria-live="polite">{f.maxAttempts}</b>
                    <button type="button" aria-label="One attempt more" disabled={f.maxAttempts >= 10} onClick={() => set('maxAttempts', Math.min(10, f.maxAttempts + 1))}><Icon name="plus" /></button>
                    <span className="muted small">{f.maxAttempts === 1 ? 'Each student takes it once.' : 'The best score counts.'}</span>
                  </div>
                  <small className="hint">You can give one student extra attempts later with Attempts.</small>
                </div>
                <label className="field"><span>Last date and time <small className="muted">(optional)</small></span>
                  <div className="input-wrap"><Icon name="clock" /><input type="datetime-local" value={f.closes} onChange={(e) => set('closes', e.target.value)} />{f.closes && <button type="button" className="btn btn-sm" style={{ margin: '4px 0' }} onClick={() => set('closes', '')}>No deadline</button>}</div>
                  <small className={`hint ${passed ? 'warn' : ''}`}>{passed ? 'That moment has already passed, so students would not be able to open the quiz.' : 'After this, students cannot open the quiz and a running attempt is submitted. Leave empty for no deadline.'}</small></label>
                <label className="field"><span>Note shown to students <small className="muted">(optional)</small></span><div className="input-wrap"><input value={f.windowLabel} maxLength={80} placeholder="e.g. Closes today, 6:00 PM" onChange={(e) => set('windowLabel', e.target.value)} /></div></label>
              </div>
            )}

            {S.key === 'questions' && (isNew
              ? <LocalQuestions questions={questions} setQuestions={setQuestions} types={types} setTypes={setTypes} allowed={qtypes} />
              : <QuestionBank plain test={initial} onCount={setBankCount} onChanged={onBankChanged} allowed={qtypes} />)}

            {S.key === 'fair' && (
              <div className="qw-sec qw-toggles">
                <Toggle title="A random set for each student" checked={f.pickRandom} onChange={(v) => set('pickRandom', v)}>
                  {f.pickRandom ? 'Each student gets a different set, picked at random, so answers cannot be shared question by question.' : `Off: every student gets all ${qCount} ${qCount === 1 ? 'question' : 'questions'}.`}
                </Toggle>
                {f.pickRandom && (
                  <div className="qw-inset">
                    <label className="field"><span>Questions for each student</span><div className="input-wrap qw-unit"><Icon name="target" /><input inputMode="numeric" value={f.perStudent} placeholder="e.g. 20" onChange={(e) => set('perStudent', e.target.value.replace(/\D/g, ''))} /><span className="muted">of {qCount}</span></div>
                      <small className={`hint ${qCount && per >= qCount ? 'warn' : ''}`}>{!qCount ? 'Add your questions first or later; each student then gets this many of them.' : per >= qCount ? `You have ${qCount}, so that is not fewer: every student gets all of them.` : `Each student gets ${per || 'that many'} of your ${qCount}, a different set every attempt.`}</small></label>
                  </div>
                )}
                <Toggle title="Shuffle the order of the questions" checked={f.shuffleQuestions} onChange={(v) => set('shuffleQuestions', v)}>Every student sees the questions in a different order.</Toggle>
                <Toggle title="Shuffle the answer options" checked={f.shuffleOptions} onChange={(v) => set('shuffleOptions', v)}>{f.shuffleOptions ? 'The letter a student sees (A, B, C…) may differ from your key. Marking is by the option itself, so it stays correct.' : 'Options appear in the order you typed them.'}</Toggle>
                <Toggle title="Students can download their report" checked={f.allowReport} onChange={(v) => set('allowReport', v)}>{f.allowReport ? 'After submitting: their answers, the correct answers and your explanations (PDF, Excel or Word).' : 'Off: students see only their score.'}</Toggle>
              </div>
            )}

            {S.key === 'proctor' && (
              <div className="qw-sec">
                <div className="qw-choices" role="radiogroup" aria-label="Proctoring">
                  {shownModes.map((k) => {
                    const m = MODES[k];
                    return (
                      <Choice key={k} on={f.proctorMode === k} icon={k === 'off' ? 'eyeOff' : k === 'warn' ? 'alert' : 'camera'} title={`${m.label}${!offered.includes(k) ? ' (no longer offered)' : proctor && k === proctor.defaultMode ? ' · default' : ''}`} text={m.what} disabled={shownModes.length === 1} onClick={() => set('proctorMode', k)}>
                        {f.proctorMode === k && <ul className="qw-bullets">{m.bullets.map((x) => <li key={x}>{x}</li>)}</ul>}
                      </Choice>
                    );
                  })}
                </div>
                {shownModes.length === 1 && <small className="hint">Your admin allows only this choice.</small>}
                {f.proctorMode !== 'off' && canCustomise && <CustomiseBox proctor={proctor} mode={f.proctorMode} value={f.proctorCustom} onChange={(v) => set('proctorCustom', v)} />}
                <div className="qw-sum-phone">{summary}</div>
              </div>
            )}
          </section>
          <div className="qw-side">{summary}</div>
        </div>
      </div>
    </SidePanel>
  );
}

// Delete forever: the button only works once the tick box says the person understands everything is erased
function ForeverConfirm({ test: t, onCancel, onConfirm }) {
  const [sure, setSure] = useState(false);
  return (
    <>
      <div className="qz-note bad"><b>This cannot be undone.</b><span>The quiz{t.questionCount ? <>, its {t.questionCount === 1 ? 'question' : `${t.questionCount} questions`}</> : null}{t.attempts ? <>, <b>{t.attempts === 1 ? '1 attempt with its result' : `${t.attempts} attempts with their results`}</b></> : null} and its proctoring photos are erased. Its scores disappear from progress and reports.</span></div>
      <label className="qz-sure"><input type="checkbox" checked={sure} onChange={(e) => setSure(e.target.checked)} /><span>I understand this erases everything for this quiz.</span></label>
      <div className="modal-actions"><button type="button" className="btn" onClick={onCancel}>Cancel</button><button type="button" className="btn btn-danger" disabled={!sure} onClick={onConfirm}>Delete forever</button></div>
    </>
  );
}

export default function Quizzes() {
  const { toast, modal } = useUI();
  const { user } = useAuth();
  const canCreate = user.activeRole !== 'hod'; // an HOD edits and manages the quizzes of the department; faculty and the admin publish them
  const [tests, setTests] = useState(null);
  const [deleted, setDeleted] = useState([]); // the Deleted tab: quizzes students no longer see, until they are restored or deleted forever
  const [tab, setTab] = useState('active');
  const [courses, setCourses] = useState([]);
  const [departments, setDepartments] = useState([]);
  useEffect(() => { api.get('/meta/departments').then((d) => setDepartments(d.departments || [])).catch(() => {}); }, []);
  const [form, setForm] = useState(null);
  const [proctor, setProctor] = useState(null); // what the admin allows (Global Parameters): { perQuiz, default }
  const [qtypes, setQtypes] = useState(['mcq']); // the question types the admin allows
  const [saving, setSaving] = useState(false);
  const [open, setOpen] = useState(null);
  const [attemptsFor, setAttemptsFor] = useState(null);
  const [people, setPeople] = useState(null); // { test, group }: the side panel a clay tile opens
  const [counts, setCounts] = useState({}); // quiz id -> { now, done, not }
  const load = useCallback(async () => {
    try { const [t, c] = await Promise.all([api.get('/author/tests'), canCreate ? api.get('/author/courses') : Promise.resolve({ courses: [] })]); setTests(t.tests); setDeleted(t.deleted || []); setProctor(t.proctor || null); setQtypes(t.questionTypes && t.questionTypes.length ? t.questionTypes : ['mcq']); setCourses(c.courses); } catch (e) { toast(e.message, 'warn'); }
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { load(); }, [load]);
  // the numbers on the clay tiles: once with the list, then every 30 s while a live quiz is listed and the page is on screen
  const loadCounts = useCallback(() => api.get('/author/tests/counts').then((d) => setCounts(d.counts || {})).catch(() => {}), []);
  const anyLive = !!tests && tests.some(isOpen);
  useEffect(() => { if (tests) loadCounts(); }, [tests, loadCounts]);
  useEffect(() => {
    if (!anyLive) return undefined;
    const h = setInterval(() => { if (document.visibilityState === 'visible') loadCounts(); }, 30000);
    return () => clearInterval(h);
  }, [anyLive, loadCounts]);
  const fresh = useCallback((id, c) => setCounts((x) => ({ ...x, [id]: c })), []);

  // Save the form. A new quiz is created first, then its questions are saved with it, then (Save & publish) it is published: if publishing is not
  // possible yet, the quiz stays a draft and the reason is shown.
  const save = async (f, { publish: pub = false, questions = null } = {}) => {
    if (saving) return;
    setSaving(true);
    let id = f.id, step = 'quiz';
    try {
      if (id) await api.put(`/author/tests/${id}`, f);
      else id = (await api.post('/author/tests', f)).id;
      step = 'questions';
      if (!f.id && questions && questions.length) await api.put(`/tests/${id}/bank`, { rows: questions });
      if (pub) {
        try { await api.post(`/author/tests/${id}/publish`); toast('Saved and published: students can see it now', 'success'); } catch (e) { toast(`Saved as a draft, not published: ${e.message}`, 'warn'); }
      } else toast(f.id ? 'Changes saved' : questions && questions.length ? `Saved as a draft with ${questions.length} ${questions.length === 1 ? 'question' : 'questions'}` : 'Saved as a draft. Add questions with Manage questions.', 'success');
      setForm(null); load();
    } catch (e) {
      if (step === 'questions') { toast(`The quiz was saved, but its questions were not: ${e.message} Add them with Manage questions.`, 'warn'); setForm(null); load(); } else toast(e.message, 'warn');
    } finally { setSaving(false); }
  };
  // Make live / Close: the same settings with another status
  const setStatus = async (t, status) => {
    try { await api.put(`/author/tests/${t.id}`, { ...t, status }); toast(status === 'completed' ? 'Closed: students can no longer start it' : 'Live: students can begin', 'success'); load(); } catch (e) { toast(e.message, 'warn'); }
  };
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
  // Delete: to the Deleted tab (students stop seeing it; nothing is erased). Restore: back as a draft. Delete forever: erased, after a tick box.
  const plural = (n, one, many) => `${n} ${n === 1 ? one : many}`;
  const remove = (t) => modal({
    title: `Delete “${t.title}”?`,
    body: <>{t.status === 'live' && <div className="qz-note warn"><b>This quiz is live.</b><span>Students stop seeing it at once. Anyone in the middle of it can still finish.</span></div>}
      <ul className="qz-facts"><li><Icon name="check" /><span>{t.attempts ? <><b>{plural(t.attempts, 'attempt', 'attempts')}</b> and {t.attempts === 1 ? 'its result are' : 'their results are'} kept.</> : 'No one has taken it yet.'} {t.questionCount ? `Its ${plural(t.questionCount, 'question is', 'questions are')} kept.` : 'It has no questions.'}</span></li>
        <li><Icon name="undo" /><span>It moves to <b>Deleted</b>. You can restore it as a draft at any time.</span></li></ul></>,
    actions: [{ label: 'Cancel', onClick: (c) => c() }, { label: 'Delete quiz', cls: 'btn-danger', onClick: async (c) => { c(); try { await api.del(`/author/tests/${t.id}`); toast('Moved to Deleted. Restore it from the Deleted tab.', 'success'); if (open === t.id) setOpen(null); load(); } catch (e) { toast(e.message, 'warn'); } } }],
  });
  const restore = async (t) => {
    try { await api.post(`/author/tests/${t.id}/restore`); toast(`Restored as a draft: “${t.title}”`, 'success'); load(); } catch (e) { toast(e.message, 'warn'); }
  };
  const forever = (t) => {
    const close = modal({
      title: `Delete “${t.title}” forever?`, tone: 'danger',
      body: <ForeverConfirm test={t} onCancel={() => close()} onConfirm={async () => { close(); try { await api.del(`/author/tests/${t.id}/forever`); toast(`Deleted forever: “${t.title}”`, 'success'); load(); } catch (e) { toast(e.message, 'warn'); } }} />,
      actions: [],
    });
  };
  // ---- the filter bar: search, status chips, course and sort (filtered on this device; chip, course and sort are remembered here) ----
  const [fq, setFq] = useState(() => new URLSearchParams(window.location.search).get('q') || ''); // the Home screen links here with ?q=<quiz> or ?new=1
  const [fopen, setFopen] = useState(false);
  const [fv, setFv] = useRemembered('sv.quizFilters', { st: 'all', course: '', sort: 'soon' });
  useEffect(() => {
    const u = new URLSearchParams(window.location.search);
    if (u.get('q')) setFv({ st: 'all', course: '' }); // the quiz asked for is shown whatever chip was remembered
    if (u.get('new') === '1' && canCreate) setForm({ title: '', courseId: '', minutes: '30', lockMinutes: '5', status: 'draft', windowLabel: '' });
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  const now = Date.now();
  const stateOf = (t) => (t.status === 'draft' ? 'draft' : t.status === 'completed' || (t.closesAt && t.closesAt <= now) ? 'completed' : t.status);
  const courseNames = [...new Set((tests || []).map((t) => t.course).filter(Boolean))].sort((a, b) => a.localeCompare(b));
  const course = courseNames.includes(fv.course) ? fv.course : ''; // a remembered course that is no longer in the list is ignored
  const inScope = (tests || []).filter((t) => (!course || t.course === course) && matches(fq, t.title, t.course));
  const nextClose = (t) => (t.closesAt && t.closesAt > now && t.status !== 'draft' ? t.closesAt : Infinity);
  const shown = inScope.filter((t) => fv.st === 'all' || stateOf(t) === fv.st)
    .sort(sortBy(SORT_KEYS.includes(fv.sort) ? fv.sort : 'soon', { now, nextClose, counts }));
  const sortKey = SORT_KEYS.includes(fv.sort) ? fv.sort : 'soon'; // a remembered choice that no longer exists is the default
  const extra = (course ? 1 : 0) + (sortKey !== 'soon' ? 1 : 0);
  const filtering = !!fq || fv.st !== 'all' || !!course || sortKey !== 'soon';
  const clearFilters = () => { setFq(''); setFv({ st: 'all', course: '', sort: 'soon' }); };
  const blank = { title: '', courseId: '', minutes: '30', lockMinutes: '5', status: 'draft', windowLabel: '' };
  const editForm = (t) => ({ ...t, minutes: String(Math.round(t.durationSec / 60)), lockMinutes: String(Math.round(t.minSubmitSec / 60)) });

  return (
    <div className="page">
      <header className="page-head"><div><span className="eyebrow">Faculty</span><h1 className="display">Quizzes &amp; Exams</h1><p className="muted">Create proctored quizzes for the students of your courses. Questions and options are shuffled per student; answers never leave the server.</p></div>
        {canCreate && <button className="btn btn-primary" onClick={() => setForm(blank)}><Icon name="plus" /> New quiz</button>}</header>
      {form && <QuizPanel key={form.id || 'new'} initial={form} courses={courses} departments={departments} proctor={proctor} saving={saving} onSave={save} onClose={() => setForm(null)} onBankChanged={load} qtypes={qtypes} />}
      {attemptsFor && <AttemptsPanel key={attemptsFor.id} test={attemptsFor} onClose={() => setAttemptsFor(null)} />}
      {people && <QuizPeoplePanel key={people.test.id} test={people.test} group={people.group} onCounts={fresh} onClose={() => setPeople(null)} />}
      {tests && (
        <div className="seg qz-tabs" role="tablist" aria-label="Quizzes">
          <button type="button" role="tab" aria-selected={tab === 'active'} className={tab === 'active' ? 'on' : ''} onClick={() => setTab('active')}>Quizzes <span className="qz-n">{tests.length}</span></button>
          <button type="button" role="tab" aria-selected={tab === 'deleted'} className={tab === 'deleted' ? 'on' : ''} onClick={() => setTab('deleted')}>Deleted <span className="qz-n">{deleted.length}</span></button>
        </div>
      )}
      {!tests ? <Loader inline label="Loading…" /> : tab === 'deleted' ? (
        <div style={{ display: 'grid', gap: 16 }}>
          {deleted.length ? <p className="muted small">Students cannot see these. Restore brings a quiz back as a draft with its questions and attempts.</p> : null}
          {deleted.map((t) => (
            <article key={t.id} className="test-card clay qz-gone" style={{ display: 'grid', gap: 10 }}>
              <div className="tc-top"><span className="chip qz-chip-gone">Deleted · students cannot see it</span></div>
              <h3>{t.title}</h3><p className="muted">{t.course}</p>
              <p className="muted small">Deleted {when(t.deletedAt)} by {t.deletedById === user.id ? 'you' : t.deletedBy || 'someone'} · {t.attempts ? `${plural(t.attempts, 'attempt', 'attempts')} kept` : 'no attempts'} · {t.questionCount ? `${plural(t.questionCount, 'question', 'questions')} kept` : 'no questions'}</p>
              <div className="row gap tc-actions">
                <button type="button" className="btn btn-sm btn-primary" onClick={() => restore(t)}><Icon name="undo" /> Restore as draft</button>
                <button type="button" className="btn btn-sm qz-forever" onClick={() => forever(t)}><Icon name="trash" /> Delete forever…</button>
              </div>
            </article>
          ))}
          {!deleted.length && <div className="qz-empty"><b>Nothing deleted</b><span>Quizzes you delete wait here until you restore them or delete them forever.</span></div>}
        </div>
      ) : (
        <div className="qz-wrap">
          {tests.length > 0 && (
            <div className={`lf-bar qz-fbar ${fopen ? 'open' : ''}`}>
              <SearchBox value={fq} onChange={setFq} placeholder="Search quizzes or courses" label="Search quizzes" />
              <button type="button" className="btn btn-sm lf-toggle" aria-expanded={fopen} onClick={() => setFopen(!fopen)}><Icon name="sliders" /> Filters{extra ? ` · ${extra}` : ''} <Icon name={fopen ? 'chevU' : 'chevD'} /></button>
              <label className="lf-sel"><span>Course</span><div className="input-wrap"><select value={course} onChange={(e) => setFv({ course: e.target.value })}><option value="">All courses</option>{courseNames.map((c) => <option key={c} value={c}>{c}</option>)}</select></div></label>
              <label className="lf-sel"><span>Sort</span><div className="input-wrap"><select value={sortKey} onChange={(e) => setFv({ sort: e.target.value })}>{SORTS.map(([g, os]) => <optgroup key={g} label={g}>{os.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</optgroup>)}</select></div></label>
              <Chips label="Status" value={fv.st} onChange={(st) => setFv({ st })} items={ST_CHIPS.map(([k, l]) => [k, l, inScope.filter((t) => k === 'all' || stateOf(t) === k).length])} />
              <div className="lf-count"><span>Showing {shown.length} of {tests.length}</span>{filtering && <button type="button" className="gp-link" onClick={clearFilters}>Clear filters</button>}</div>
            </div>
          )}
          <div className="qz-list">
          {shown.map((t) => {
            const closed = t.closesAt && t.closesAt <= Date.now();
            const mode = (MODES[t.proctorMode] || MODES.full).label;
            return (
              <article key={t.id} className={`test-card clay ${t.status}`} style={{ display: 'grid', gap: 10 }}>
                <div className="tc-top"><span className={`chip ${t.status === 'draft' ? 'chip-amber' : t.status === 'live' && !closed ? 'chip-red pulse' : t.status === 'completed' || closed ? 'chip-green' : ''}`}>{t.status === 'draft' ? 'Draft · students cannot see it' : closed ? 'Closed (deadline passed)' : t.status === 'live' ? '● Live' : t.status === 'completed' ? 'Closed' : 'Upcoming'}</span><span className="muted small">{t.closesAt ? `${closed ? 'Closed' : 'Closes'} ${when(t.closesAt)}` : t.windowLabel}</span></div>
                <h3><Hl text={t.title} q={fq} /></h3><p className="muted"><Hl text={t.course} q={fq} /></p>
                <div className="tc-meta">
                  <span><Icon name="clock" /> {fmt(t.durationSec)}</span>
                  <span><Icon name="target" /> {t.questionsPerStudent && t.questionsPerStudent < t.questionCount ? `${t.questionsPerStudent} of ${t.questionCount} questions each` : `${t.questionCount} ${t.questionCount === 1 ? 'question' : 'questions'}`}</span>
                  <span><Icon name="redo" /> {t.maxAttempts} {t.maxAttempts === 1 ? 'attempt' : 'attempts'} each</span>
                  <span><Icon name="users" /> {audienceOf(t, departments)}</span>
                  <span><Icon name="camera" /> {mode}{t.customised ? ' · customised' : ''}</span>
                </div>
                {t.status !== 'draft' && <QuizTiles t={t} c={counts[t.id]} onOpen={(group) => setPeople({ test: t, group })} />}
                <div className="row gap tc-actions">
                  {t.status === 'draft' && <button className="btn btn-sm btn-primary" onClick={() => publish(t)} title={t.questionCount ? '' : 'Add questions first'}><Icon name="check" /> Publish</button>}
                  {t.status === 'live' && <button className="btn btn-sm" onClick={() => setStatus(t, 'completed')}>Close quiz</button>}
                  {t.status !== 'live' && t.status !== 'draft' && <button className="btn btn-sm btn-primary" disabled={!t.questionCount} onClick={() => setStatus(t, 'live')}>Make live</button>}
                  <button className={`btn btn-sm ${open === t.id ? 'on' : ''}`} aria-expanded={open === t.id} onClick={() => setOpen(open === t.id ? null : t.id)}><Icon name="clipboard" /> {open === t.id ? 'Hide questions' : 'Manage questions'}</button>
                  <ReportDownload kind="results" label="Results" formats={['xlsx', 'pdf', 'docx']} small getData={() => api.get(`/author/tests/${t.id}/results`)} />
                  <MoreMenu text="More" label={`More for ${t.title}`} items={[
                    ['Edit settings', 'sliders', () => setForm(editForm(t))],
                    ['Attempts', 'redo', () => setAttemptsFor(t)],
                    t.status !== 'draft' && ['Unpublish', 'eyeOff', () => unpublish(t)],
                    ['Delete quiz…', 'trash', () => remove(t), true],
                  ]} />
                </div>
                {open === t.id && <QuestionBank key={t.id} test={t} onChanged={load} onPublish={() => publish(t)} allowed={qtypes} />}
              </article>
            );
          })}
          </div>
          {!tests.length && <p className="muted">No quizzes yet.</p>}
          {tests.length > 0 && !shown.length && <div className="qz-empty"><b>No quiz matches</b><span>Try another word, or clear the filters.</span><button type="button" className="btn btn-sm" onClick={clearFilters}>Clear filters</button></div>}
        </div>
      )}
    </div>
  );
}
