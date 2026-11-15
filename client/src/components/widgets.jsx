import { createContext, lazy, Suspense, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import Icon from './Icon.jsx';
import { api, uploadRaw } from '../api/client.js';
import { useApi } from '../hooks/useApi.js';
import { useUI } from '../context/UIContext.jsx';
import { youtubeId } from '../utils/youtube.js';
import { Donut, group } from './charts.jsx';
import { EditCtx } from './editContext.js';
import { cellStyle } from '../utils/widgetLayout.js';
import { actionOf, getWidget, setRenderer } from '../pages/builder/model.js';

const Model3D = lazy(() => import('./Model3D.jsx'));

export const METRIC_LABEL = { students: 'Students', faculty: 'Faculty', loggedToday: 'Logged in today', presentToday: 'Present today', avgAttendance: 'Average attendance %', avgMarks: 'Average quiz marks %', progress: 'Course progress %', myAttendance: 'My attendance %', enrolments: 'Course enrolments', certificates: 'Certificates issued (6 months)', quizAttempts: 'Quizzes submitted', passRate: 'Quiz pass rate %', videoHours: 'Hours of video watched', proctorEvents: 'Proctoring flags' };
export const TABLE_LABEL = { departments: 'Department summary', topCourses: 'Most popular courses', quizBandsByDept: 'Quiz scores by department', completionByDept: 'Course completion by department' };
export const CHART_LABEL = { loginTrend: 'Daily logins (14 days)', deptAttendance: 'Attendance % by department', deptProgress: 'Course progress % by department', loginsByWeekday: 'Logins by weekday (4 weeks)', certificatesByMonth: 'Certificates per month', enrolmentsByDept: 'Enrolments by department', studentsByDept: 'Students by department', videoHours: 'Video hours by department', topCourses: 'Most popular courses' };
export const PIE_LABEL = { studentsByDept: 'Students by department', facultyByDept: 'Faculty by department', roleSplit: 'People by role', enrolmentsByDept: 'Enrolments by department', quizBands: 'Quiz score bands', quizOutcome: 'Quiz pass / fail', completion: 'Course completion status', attendanceBands: 'Attendance bands', proctorEvents: 'Proctoring flags by kind', topCourses: 'Most popular courses' };
export const MODEL_LABEL = { gears: 'Gears (MECH)', laptop: 'Laptop (CSE/IT)', chip: 'Microchip (ECE/EEE)', truss: 'Truss bridge (CIVIL)', cap: 'Graduation cap' };
const PCT = new Set(['avgAttendance', 'avgMarks', 'progress', 'myAttendance', 'passRate']);
// Metrics read from the statistics datasets (college statistics endpoint): [dataset, how to combine]
const STAT_METRIC = { enrolments: ['enrolmentsByDept', 'sum'], certificates: ['certificatesByMonth', 'sum'], quizAttempts: ['quizOutcome', 'sum'], passRate: ['quizOutcome', 'pass'], videoHours: ['videoHours', 'sum'], proctorEvents: ['proctorEvents', 'sum'] };
const STAT_UNIT = { videoHours: ' h' };
// Rows of a statistics dataset that pass the page filter on department; then summed by label.
const statRows = (ctx, key, fv) => (ctx.stats?.sets?.[key] || []).filter((r) => rowPasses({ code: r.dept }, fv));
const sumBy = (rows) => { const m = new Map(); rows.forEach((r) => m.set(r.label, (m.get(r.label) || 0) + r.value)); return m; };
export const INPUT_TYPES = ['textbox', 'textarea', 'editor', 'number', 'date', 'select', 'multiselect', 'radio', 'checkbox', 'switch', 'slider', 'rating', 'file'];

const sel = { width: '100%', border: 0, background: 'transparent', font: 'inherit', color: 'inherit' };

export function BarChart({ items, max, suffix = '' }) {
  const top = max || Math.max(1, ...items.map((i) => i.value || 0));
  if (!items.length) return <p className="muted small">No data yet.</p>;
  return (
    <div role="img" aria-label="Bar chart" style={{ display: 'flex', alignItems: 'flex-end', gap: 6, height: 150, paddingTop: 18 }}>
      {items.map((i) => (
        <div key={i.label} style={{ flex: 1, minWidth: 0, display: 'grid', alignContent: 'end', justifyItems: 'center', height: '100%', gap: 4 }} title={`${i.label}: ${i.value ?? '–'}${suffix}`}>
          <small className="mono" style={{ fontSize: '0.66rem' }}>{i.value ?? '–'}</small>
          <div style={{ width: '100%', maxWidth: 38, height: Math.max(3, Math.round(((i.value || 0) / top) * 100)), borderRadius: '8px 8px 3px 3px', background: 'linear-gradient(180deg, var(--accent-from), var(--accent-to))' }} />
          <small className="muted" style={{ fontSize: '0.64rem', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis', maxWidth: '100%' }}>{i.label}</small>
        </div>
      ))}
    </div>
  );
}

// ---------------- forms ----------------
const FormCtx = createContext(null);

// Collects every input of a page/home layout and submits them to the server (which validates against the saved layout).
export function FormHost({ target, children }) {
  const { toast } = useUI();
  const [values, setValues] = useState({});
  const [busy, setBusy] = useState(false);
  const set = useCallback((name, v) => setValues((m) => ({ ...m, [name]: v })), []);

  const submit = useCallback(async (button) => {
    setBusy(true);
    try {
      const data = {};
      for (const [k, v] of Object.entries(values)) {
        if (v instanceof File) { const up = await uploadRaw('POST', '/ui/upload', v, v.type || 'application/octet-stream', { 'X-File-Name': encodeURIComponent(v.name) }); data[k] = up; } else data[k] = v;
      }
      await api.post('/ui/submit', { target, data });
      toast(button?.success || 'Submitted. Thank you.', 'success');
      setValues({});
      window.dispatchEvent(new Event('sv:form-reset'));
    } catch (e) { toast(e.message, 'warn'); } finally { setBusy(false); }
  }, [target, values, toast]);

  const reset = useCallback(() => { setValues({}); window.dispatchEvent(new Event('sv:form-reset')); }, []);
  const ctx = useMemo(() => ({ values, set, submit, reset, busy }), [values, set, submit, reset, busy]);
  return <FormCtx.Provider value={ctx}><FilterProvider>{children}</FilterProvider></FormCtx.Provider>;
}

// ---------------- live filters ----------------
// Filter widgets publish to filters.<stateKey>; data widgets with a matching "Filtered by" key re-render from it.
const FilterCtx = createContext(null);
export function FilterProvider({ children }) {
  const [values, setValues] = useState({});
  const set = useCallback((k, v) => setValues((m) => ({ ...m, [k]: v })), []);
  const ctx = useMemo(() => ({ values, set }), [values, set]);
  return <FilterCtx.Provider value={ctx}>{children}</FilterCtx.Provider>;
}
const useFilterValue = (key) => { const f = useContext(FilterCtx); return key && f ? f.values[key] : undefined; };
const isActive = (v) => (Array.isArray(v) ? v.length > 0 : v && typeof v === 'object' ? !!(v.from || v.to) : !!String(v ?? '').trim());
// Does a row (department) pass the filter value? Text = substring of code/name, list = one of the codes, date ranges do not apply to rows.
const rowPasses = (d, v) => {
  if (!isActive(v)) return true;
  if (Array.isArray(v)) return v.includes(d.code);
  if (typeof v === 'object') return true;
  return `${d.code} ${d.name || ''}`.toLowerCase().includes(String(v).trim().toLowerCase());
};
const textPasses = (s, v) => !isActive(v) || typeof v === 'object' || (Array.isArray(v) ? v.some((x) => String(s).toLowerCase().includes(String(x).toLowerCase())) : String(s).toLowerCase().includes(String(v).trim().toLowerCase()));
const DEPT_FIELD = { students: 'students', faculty: 'faculty', loggedToday: 'loggedToday', presentToday: 'presentToday', avgAttendance: 'avgAttendance', avgMarks: 'avgMarks', progress: 'progress' };

function FilterBox({ p, children, ctx }) {
  return <label className="field wfilter" style={{ minWidth: 0 }}>{p.label && <span>{p.label}</span>}{children}</label>;
}
const optionsOf = (p, ctx) => (p.optionsFrom === 'departments' && ctx.analytics?.departments?.length ? ctx.analytics.departments.map((d) => d.code) : (p.options || []));

setRenderer('search', (p) => { const f = useContext(FilterCtx); return <FilterBox p={p}><div className="input-wrap"><Icon name="search" /><input type="search" value={f?.values[p.stateKey] ?? ''} placeholder={p.placeholder} onChange={(e) => f?.set(p.stateKey, e.target.value)} /></div></FilterBox>; });
setRenderer('filterselect', (p, ctx) => { const f = useContext(FilterCtx); return <FilterBox p={p}><div className="input-wrap"><select style={sel} value={f?.values[p.stateKey] ?? ''} onChange={(e) => f?.set(p.stateKey, e.target.value)}><option value="">{p.allLabel || 'All'}</option>{optionsOf(p, ctx).map((o) => <option key={o} value={o}>{o}</option>)}</select></div></FilterBox>; });
setRenderer('daterange', (p) => { const f = useContext(FilterCtx), v = f?.values[p.stateKey] || {}; const up = (k, x) => f?.set(p.stateKey, { ...v, [k]: x }); return <div className="field wfilter" style={{ minWidth: 0 }}>{p.label && <span>{p.label}</span>}<div className="row gap" style={{ flexWrap: 'nowrap' }}><div className="input-wrap grow"><input type="date" aria-label="From" value={v.from || ''} max={v.to || undefined} onChange={(e) => up('from', e.target.value)} /></div><span className="muted">–</span><div className="input-wrap grow"><input type="date" aria-label="To" value={v.to || ''} min={v.from || undefined} onChange={(e) => up('to', e.target.value)} /></div></div></div>; });
setRenderer('tagfilter', (p, ctx) => { const f = useContext(FilterCtx), v = f?.values[p.stateKey] || []; return <div className="field wfilter" style={{ minWidth: 0 }}>{p.label && <span>{p.label}</span>}<div className="tagbar" role="group" aria-label={p.label}>{optionsOf(p, ctx).map((o) => <button key={o} type="button" className={`tag ${v.includes(o) ? 'on' : ''}`} aria-pressed={v.includes(o)} onClick={() => f?.set(p.stateKey, v.includes(o) ? v.filter((x) => x !== o) : [...v, o])}>{o}</button>)}{v.length > 0 && <button type="button" className="tag clear" onClick={() => f?.set(p.stateKey, [])}>Clear</button>}</div></div>; });

// Layout primitives: children render through ctx.slot(0), which is a drop lane inside the builder.
setRenderer('flex', (p, ctx) => ctx.slot(0, 'flex', p));
setRenderer('grid', (p, ctx) => ctx.slot(0, 'grid', p));

function RichEditor({ value, onChange }) {
  const ref = useRef(null);
  useEffect(() => { if (ref.current && ref.current.innerHTML !== (value || '')) ref.current.innerHTML = value || ''; }, [value]);
  const cmd = (c, arg) => { ref.current.focus(); document.execCommand(c, false, arg); onChange(ref.current.innerHTML); };
  const B = ({ c, arg, icon, label }) => <button type="button" className="btn btn-sm" aria-label={label} title={label} onMouseDown={(e) => e.preventDefault()} onClick={() => cmd(c, arg)} style={{ padding: '4px 9px' }}>{icon}</button>;
  return (
    <div className="rte">
      <div className="row gap" style={{ marginBottom: 6 }}>
        <B c="bold" icon={<b>B</b>} label="Bold" /><B c="italic" icon={<i>I</i>} label="Italic" /><B c="underline" icon={<u>U</u>} label="Underline" />
        <B c="formatBlock" arg="h3" icon="H" label="Heading" /><B c="insertUnorderedList" icon="• List" label="Bulleted list" /><B c="insertOrderedList" icon="1. List" label="Numbered list" />
        <B c="formatBlock" arg="blockquote" icon="“ ”" label="Quote" />
        <button type="button" className="btn btn-sm" onMouseDown={(e) => e.preventDefault()} onClick={() => { const u = prompt('Link address (https://…)'); if (u) cmd('createLink', u); }} style={{ padding: '4px 9px' }}>Link</button>
        <B c="removeFormat" icon="Clear" label="Clear formatting" />
      </div>
      <div ref={ref} className="rte-area" contentEditable suppressContentEditableWarning role="textbox" aria-multiline="true" onInput={() => onChange(ref.current.innerHTML)} />
    </div>
  );
}

function Field({ w, children, ctx }) {
  const p = w.props;
  return (
    <label className="field" style={{ minWidth: 0 }}>
      {p.label && <span>{p.label}{p.required && <b style={{ color: 'var(--red)' }}> *</b>}</span>}
      {children}
      {p.help && <small className="muted">{p.help}</small>}
    </label>
  );
}

function InputWidget({ w, ctx }) {
  const f = useContext(FormCtx);
  const p = w.props, name = p.name || w.id;
  const [local, setLocal] = useState('');
  const v = f ? f.values[name] : local;
  const set = (x) => (f ? f.set(name, x) : setLocal(x));
  useEffect(() => { const reset = () => setLocal(''); window.addEventListener('sv:form-reset', reset); return () => window.removeEventListener('sv:form-reset', reset); }, []);

  switch (w.type) {
    case 'textbox': return <Field w={w}><div className="input-wrap"><input type={p.inputType} value={v ?? ''} maxLength={p.maxLength} placeholder={p.placeholder} onChange={(e) => set(e.target.value)} /></div></Field>;
    case 'textarea': return <Field w={w}><textarea rows={p.rows} value={v ?? ''} maxLength={p.maxLength} placeholder={p.placeholder} onChange={(e) => set(e.target.value)} /></Field>;
    case 'editor': return <div className="field" style={{ minWidth: 0 }}>{p.label && <span>{p.label}{p.required && <b style={{ color: 'var(--red)' }}> *</b>}</span>}<RichEditor value={v} onChange={set} />{p.help && <small className="muted">{p.help}</small>}</div>;
    case 'number': return <Field w={w}><div className="input-wrap"><input type="number" min={p.min} max={p.max} step={p.step} value={v ?? ''} onChange={(e) => set(e.target.value === '' ? '' : Number(e.target.value))} /></div></Field>;
    case 'date': return <Field w={w}><div className="input-wrap"><input type={p.mode} min={p.min || undefined} max={p.max || undefined} value={v ?? ''} onChange={(e) => set(e.target.value)} /></div></Field>;
    case 'select': return <Field w={w}><div className="input-wrap"><select style={sel} value={v ?? ''} onChange={(e) => set(e.target.value)}><option value="">Choose…</option>{p.options.map((o) => <option key={o} value={o}>{o}</option>)}</select></div></Field>;
    case 'multiselect': return <div className="field" style={{ minWidth: 0 }}>{p.label && <span>{p.label}</span>}<div className="rolepick">{p.options.map((o) => <label key={o}><input type="checkbox" checked={(v || []).includes(o)} onChange={(e) => set(e.target.checked ? [...(v || []), o] : (v || []).filter((x) => x !== o))} /><span>{o}</span></label>)}</div></div>;
    case 'radio': return <div className="field" style={{ minWidth: 0 }}>{p.label && <span>{p.label}</span>}<div className="rolepick">{p.options.map((o) => <label key={o}><input type="radio" name={`${w.id}-r`} checked={v === o} onChange={() => set(o)} /><span>{o}</span></label>)}</div></div>;
    case 'checkbox': return <label className="check" style={{ display: 'flex', gap: 8, alignItems: 'center' }}><input type="checkbox" checked={!!v} onChange={(e) => set(e.target.checked)} /> {p.text || p.label}</label>;
    case 'switch': return <label className="switch"><input type="checkbox" checked={!!v} onChange={(e) => set(e.target.checked)} /><span></span>{p.label}</label>;
    case 'slider': return <Field w={w}><span className="mono small">{v ?? p.min}</span><input type="range" min={p.min} max={p.max} step={p.step} value={v ?? p.min} onChange={(e) => set(Number(e.target.value))} /></Field>;
    case 'rating': return <div className="field" style={{ minWidth: 0 }}>{p.label && <span>{p.label}</span>}<div className="row gap" role="radiogroup" aria-label={p.label}>{Array.from({ length: p.max }, (_, i) => <button key={i} type="button" role="radio" aria-checked={v === i + 1} aria-label={`${i + 1} of ${p.max}`} onClick={() => set(i + 1)} className="btn btn-sm" style={{ padding: '4px 8px', color: (v || 0) > i ? 'var(--amber)' : 'var(--muted)' }}><Icon name="star" /></button>)}</div></div>;
    case 'file': return <Field w={w}><input type="file" accept={p.accept === 'pdf' ? '.pdf' : p.accept === 'image' ? 'image/*' : undefined} onChange={(e) => set(e.target.files[0] || '')} />{v && v.name && <small className="muted">{v.name}</small>}</Field>;
    default: return null;
  }
}

// ---------------- steps, tabs and what a button does ----------------
// Steps and Tabs publish where they are; a Next / Previous button inside one moves it.
const NavCtx = createContext(null);
const isEmpty = (v) => v === undefined || v === null || v === '' || (Array.isArray(v) && !v.length);
// Required inputs inside one step (slot) of a container, at any depth. Checkboxes and switches are never "required to fill in".
function requiredIn(children, slot) {
  const out = [];
  const walk = (list) => list.forEach((c) => { if (INPUT_TYPES.includes(c.type) && c.props.required && !['checkbox', 'switch'].includes(c.type)) out.push(c); if (c.children) walk(c.children); });
  walk((children || []).filter((c) => (c.slot || 0) === slot));
  return out;
}

function ActionButton({ p, builder }) {
  const f = useContext(FormCtx), nav = useContext(NavCtx), { toast } = useUI(), navigate = useNavigate();
  const action = actionOf(p), cls = `btn btn-${p.variant === 'default' ? '' : p.variant} btn-lg`;
  if (action === 'link') return /^\/(?!\/)/.test(p.href || '') ? <Link className={cls} to={p.href}>{p.label}</Link> : <a className={cls} href={/^https:\/\//i.test(p.href || '') ? p.href : '#'} target="_blank" rel="noopener noreferrer">{p.label}</a>;
  const step = (d) => {
    if (!nav) return;
    if (d > 0 && !builder && p.validate !== false) {
      const miss = requiredIn(nav.children, nav.index).find((c) => isEmpty(f?.values[c.props.name || c.id]));
      if (miss) { toast(`${miss.props.label || miss.props.name} is required`, 'warn'); return; }
    }
    nav.go(Math.max(0, Math.min(nav.count - 1, nav.index + d)));
  };
  const click = () => {
    if (action === 'next') step(1); else if (action === 'prev') step(-1);
    else if (builder) return;
    else if (action === 'submit') {
      // inside a wizard: go back to the first step that still has an empty required field, instead of sending an incomplete form
      for (let i = 0; nav && i < nav.count; i++) {
        const miss = requiredIn(nav.children, i).find((c) => isEmpty(f?.values[c.props.name || c.id]));
        if (miss) { nav.go(i); toast(`${miss.props.label || miss.props.name} is required`, 'warn'); return; }
      }
      f && f.submit(p);
    }
    else if (action === 'reset') f && f.reset();
    else if (action === 'back') navigate(-1);
  };
  const moving = action === 'next' || action === 'prev';
  const disabled = moving ? !nav || (action === 'next' ? nav.index >= nav.count - 1 : nav.index <= 0) : action === 'submit' ? !f || f.busy || builder : builder || (action === 'reset' && !f);
  const hint = moving && !nav ? 'Place this button inside a Steps or Tabs container' : moving && disabled ? (action === 'next' ? 'This is the last step' : 'This is the first step') : undefined;
  return <button type="button" className={`${cls} wbtn-nav`} disabled={disabled} title={hint} onClick={click}>{p.label}</button>;
}

function StepsHead({ p, index, go, free }) {
  const n = p.titles.length;
  if (p.progress === 'none') return <h3 style={{ margin: '0 0 12px' }}>{p.titles[index]}</h3>;
  if (p.progress === 'bar') return <div style={{ marginBottom: 14 }}><div className="row gap"><b className="grow">{p.titles[index]}</b><small className="muted mono">Step {index + 1} of {n}</small></div><div className="progress" style={{ marginTop: 6 }} role="progressbar" aria-valuemin={1} aria-valuemax={n} aria-valuenow={index + 1}><span style={{ width: `${((index + 1) / n) * 100}%` }} /></div></div>;
  return (
    <ol className="steps-ind" aria-label="Progress">
      {p.titles.map((t, i) => (
        <li key={i} className={i < index ? 'done' : i === index ? 'on' : ''} aria-current={i === index ? 'step' : undefined}>
          <button type="button" tabIndex={free || i < index ? 0 : -1} disabled={!(free || i < index)} onClick={() => go(i)}><span className="n">{i < index ? <Icon name="check" /> : i + 1}</span><span className="t">{t}</span></button>
        </li>
      ))}
    </ol>
  );
}

// ---------------- display widgets ----------------
const Muted = ({ children }) => <p className="muted small">{children}</p>;

function NoticesWidget({ p }) {
  const { data: raw } = useApi(`/notices?limit=${p.limit}`);
  const fv = useFilterValue(p.bind);
  const data = raw && { ...raw, notices: raw.notices.filter((n) => textPasses(`${n.title} ${n.category}`, fv)) };
  return <div><div className="row gap"><h3 className="grow"><Icon name="megaphone" /> {p.title}</h3><Link className="btn btn-sm" to="/notices">All</Link></div>{!data ? <Muted>Loading…</Muted> : !data.notices.length ? <Muted>Nothing posted yet.</Muted> : <ul style={{ margin: '8px 0 0', paddingLeft: 18, display: 'grid', gap: 6 }}>{data.notices.map((n) => <li key={n.id}>{n.pinned ? '📌 ' : ''}<b>{n.title}</b> <span className="chip">{n.category}</span></li>)}</ul>}</div>;
}
function InboxWidget({ p }) {
  const { data: raw } = useApi(`/messages/inbox?limit=${p.limit}`);
  const fv = useFilterValue(p.bind);
  const data = raw && { ...raw, messages: raw.messages.filter((m) => textPasses(`${m.subject} ${m.sender}`, fv)) };
  return <div><div className="row gap"><h3 className="grow"><Icon name="bell" /> {p.title}</h3><Link className="btn btn-sm" to="/messages">Open</Link></div>{!data ? <Muted>Loading…</Muted> : !data.messages.length ? <Muted>Your inbox is empty.</Muted> : <ul style={{ margin: '8px 0 0', paddingLeft: 18, display: 'grid', gap: 6 }}>{data.messages.map((m) => <li key={m.id} style={{ fontWeight: m.isRead ? 500 : 800 }}>{m.subject} <small className="muted">· {m.sender}</small></li>)}</ul>}</div>;
}
function CoursesWidget({ p, user }) {
  const { data: raw, error } = useApi('/courses', { enabled: user.activeRole === 'student' });
  const fv = useFilterValue(p.bind);
  const data = raw && { ...raw, courses: raw.courses.filter((c) => textPasses(c.title, fv)) };
  if (user.activeRole !== 'student') return <Muted>My courses are shown to students.</Muted>;
  return <div><h3>{p.title}</h3>{error ? <Muted>{error.message}</Muted> : !data ? <Muted>Loading…</Muted> : <div style={{ display: 'grid', gap: 8, marginTop: 8 }}>{data.courses.map((c) => <Link key={c.id} to={`/course/${c.id}`} className="row gap" style={{ gap: 10 }}><b className="grow">{c.title}</b><div className="progress" style={{ width: 90 }}><span style={{ width: `${c.pct}%` }} /></div><small className="mono">{c.pct}%</small></Link>)}</div>}</div>;
}
function VideoView({ p }) {
  const id = youtubeId(p.url);
  return <div>{id ? <div style={{ aspectRatio: '16 / 9', borderRadius: 14, overflow: 'hidden' }}><iframe title={p.caption || 'Video'} src={`https://www.youtube-nocookie.com/embed/${id}`} style={{ width: '100%', height: '100%', border: 0 }} allowFullScreen /></div> : p.url ? <video src={p.url} controls style={{ width: '100%', borderRadius: 14 }} /> : <Muted>Add a video link.</Muted>}{p.caption && <p className="muted small" style={{ textAlign: 'center' }}>{p.caption}</p>}</div>;
}

const noAccess = <Muted>This data is not available to your role.</Muted>;

const Rendered = ({ def, p, ctx }) => def.render(p, ctx);

// Metric / chart / table: apply the bound filter (department text, department tags, date range) to the analytics data.
function MetricBody({ p, ctx }) {
  const a = ctx.analytics, fv = useFilterValue(p.bind);
  let v;
  if (STAT_METRIC[p.source]) {
    if (!ctx.stats) return noAccess;
    const [set, how] = STAT_METRIC[p.source], m = sumBy(statRows(ctx, set, fv)), total = [...m.values()].reduce((s, x) => s + x, 0);
    v = how === 'pass' ? (total ? Math.round(((m.get('Passed') || 0) / total) * 1000) / 10 : null) : Math.round(total * 10) / 10;
    return <div><small className="muted">{p.label}</small><div className="display" style={{ fontSize: '2rem', fontWeight: 700 }}>{v == null ? '–' : v}{v != null && PCT.has(p.source) ? '%' : STAT_UNIT[p.source] || ''}</div></div>;
  }
  if (p.source === 'myAttendance') { if (!ctx.user.roles?.includes('student')) return <div><small className="muted">{p.label}</small><p className="muted small">Attendance is tracked for students only.</p></div>; v = ctx.user.attendance; }
  else if (a) {
    const f = DEPT_FIELD[p.source];
    if (f && isActive(fv)) {
      const rows = a.departments.filter((d) => rowPasses(d, fv)), vals = rows.map((d) => d[f]).filter((x) => x != null);
      v = !vals.length ? null : PCT.has(p.source) ? Math.round((vals.reduce((s, x) => s + x, 0) / vals.length) * 10) / 10 : vals.reduce((s, x) => s + x, 0);
    } else v = a.kpis[p.source];
  }
  if (!a && p.source !== 'myAttendance') return noAccess;
  return <div><small className="muted">{p.label}</small><div className="display" style={{ fontSize: '2rem', fontWeight: 700 }}>{v == null ? '–' : v}{v != null && PCT.has(p.source) ? '%' : ''}</div></div>;
}
const STAT_CHART = { loginsByWeekday: 'loginsByWeekday', certificatesByMonth: 'certificatesByMonth', enrolmentsByDept: 'enrolmentsByDept', studentsByDept: 'studentsByDept', videoHours: 'videoHours', topCourses: 'topCourses' };
function ChartBody({ p, ctx }) {
  const a = ctx.analytics, fv = useFilterValue(p.bind);
  if (STAT_CHART[p.source]) {
    if (!ctx.stats) return <div>{p.title && <h3 style={{ marginBottom: 6 }}>{p.title}</h3>}{noAccess}</div>;
    let items = [...sumBy(statRows(ctx, STAT_CHART[p.source], fv))].map(([label, value]) => ({ label, value: Math.round(value * 10) / 10 }));
    if (p.source === 'loginsByWeekday') items.sort((x, y) => ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'].indexOf(x.label) - ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'].indexOf(y.label));
    else if (p.source === 'certificatesByMonth') items.sort((x, y) => x.label.localeCompare(y.label)).forEach((i) => { i.label = i.label.slice(2); });
    else items.sort((x, y) => y.value - x.value);
    if (p.source === 'topCourses') items = items.slice(0, 8);
    return <div>{p.title && <h3 style={{ marginBottom: 6 }}>{p.title}</h3>}<BarChart items={items} /></div>;
  }
  let items = [];
  if (a) {
    if (p.source === 'loginTrend') {
      const m = new Map(); a.trend.forEach((t) => m.set(t.day, (m.get(t.day) || 0) + t.n));
      const range = fv && typeof fv === 'object' && !Array.isArray(fv) ? fv : {};
      items = a.days.filter((d) => (!range.from || d >= range.from) && (!range.to || d <= range.to)).map((d) => ({ label: d.slice(5), value: m.get(d) || 0 }));
    } else {
      const rows = a.departments.filter((d) => rowPasses(d, fv));
      items = rows.map((d) => ({ label: d.code, value: p.source === 'deptAttendance' ? d.avgAttendance : d.progress }));
    }
  }
  return <div>{p.title && <h3 style={{ marginBottom: 6 }}>{p.title}</h3>}{a ? <BarChart items={items} max={p.source === 'loginTrend' ? undefined : 100} suffix={p.source === 'loginTrend' ? '' : '%'} /> : noAccess}</div>;
}
// A table of one statistics dataset: departments down the side and the labels across (or, for the course list, one row per course).
function StatTable({ p, ctx, fv }) {
  if (!ctx.stats) return <div>{p.title && <h3 style={{ marginBottom: 6 }}>{p.title}</h3>}{noAccess}</div>;
  const wrap = (head, body) => <div>{p.title && <h3 style={{ marginBottom: 6 }}>{p.title}</h3>}<div className="tbl-wrap"><table className="tbl"><thead><tr>{head.map((h) => <th key={h}>{h}</th>)}</tr></thead><tbody>{body}</tbody></table></div></div>;
  if (p.source === 'topCourses') {
    const rows = statRows(ctx, 'topCourses', fv).sort((x, y) => y.value - x.value);
    return wrap(['Course', 'Dept', 'Enrolments'], rows.length ? rows.map((r) => <tr key={r.label}><td><b>{r.label}</b></td><td>{r.dept}</td><td>{r.value}</td></tr>) : <tr><td colSpan="3" className="muted">Nothing matches the filter.</td></tr>);
  }
  const set = p.source === 'quizBandsByDept' ? 'quizBands' : 'completion', rows = statRows(ctx, set, fv);
  const cols = set === 'quizBands' ? ['0-39%', '40-59%', '60-79%', '80-100%'] : ['Completed', 'In progress', 'Not started'];
  const depts = [...new Set(rows.map((r) => r.dept))].sort();
  const at = (d, c) => rows.find((r) => r.dept === d && r.label === c)?.value || 0;
  return wrap(['Dept', ...cols, 'Total'], depts.length ? depts.map((d) => <tr key={d}><td><b>{d}</b></td>{cols.map((c) => <td key={c}>{at(d, c)}</td>)}<td>{cols.reduce((s, c) => s + at(d, c), 0)}</td></tr>) : <tr><td colSpan={cols.length + 2} className="muted">Nothing matches the filter.</td></tr>);
}
function PieBody({ p, ctx }) {
  const fv = useFilterValue(p.bind);
  if (!ctx.stats) return <div>{p.title && <h3 style={{ marginBottom: 6 }}>{p.title}</h3>}{noAccess}</div>;
  const rows = [...sumBy(statRows(ctx, p.source, fv))].map(([label, value]) => ({ label, value: Math.round(value * 10) / 10 }));
  const data = group(rows, p.maxSlices || 6);
  return <div>{p.title && <h3 style={{ marginBottom: 8 }}>{p.title}</h3>}<div className={p.legend === false ? 'donut-nolegend' : ''}><Donut data={data} pie={p.variant === 'pie'} size={190} /></div></div>;
}
function TableBody({ p, ctx }) {
  const a = ctx.analytics, fv = useFilterValue(p.bind);
  if (p.source !== 'departments') return <StatTable p={p} ctx={ctx} fv={fv} />;
  const rows = a ? a.departments.filter((d) => rowPasses(d, fv)) : [];
  return <div>{p.title && <h3 style={{ marginBottom: 6 }}>{p.title}</h3>}{a ? (
    <div className="tbl-wrap"><table className="tbl"><thead><tr><th>Dept</th><th>Students</th><th>Faculty</th><th>Logged in today</th><th>Present today</th><th>Attendance %</th><th>Quiz marks %</th><th>Progress %</th></tr></thead>
      <tbody>{rows.map((d) => <tr key={d.id}><td><b>{d.code}</b></td><td>{d.students}</td><td>{d.faculty}</td><td>{d.loggedToday}</td><td>{d.presentToday}</td><td>{d.avgAttendance ?? '–'}</td><td>{d.avgMarks ?? '–'}</td><td>{d.progress}</td></tr>)}{!rows.length && <tr><td colSpan="8" className="muted">Nothing matches the filter.</td></tr>}</tbody></table></div>) : noAccess}</div>;
}

// Renders one component. `ctx` = { user, analytics }. Containers render their children recursively through WidgetGrid, which is
// a drop lane when the builder supplies EditCtx.
export function Widget({ w, ctx, builderPreview, parentKind = 'stack' }) {
  const p = w.props;
  const f = useContext(FormCtx);
  const ed = useContext(EditCtx);
  const [tab, setTab] = useState(0);
  const isNav = w.type === 'tabs' || w.type === 'steps';
  useEffect(() => { if (!isNav) return undefined; const r = () => setTab(0); window.addEventListener('sv:form-reset', r); return () => window.removeEventListener('sv:form-reset', r); }, [isNav]); // a finished or cleared form goes back to the first step
  const def = getWidget(w.type);
  let body = null, bare = false;
  const slot = (i, kind, cfg) => <WidgetGrid widgets={(w.children || []).filter((c) => (c.slot || 0) === i)} ctx={ctx} builderPreview={builderPreview} nested parentId={w.id} slot={i} kind={kind} config={cfg} />;

  if (def?.render) { body = <Rendered def={def} p={p} ctx={{ ...ctx, w, slot }} />; bare = true; }
  else switch (w.type) {
    case 'heading': { const H = `h${p.level || 2}`; body = <H className="display" style={{ margin: 0, textAlign: p.align }}>{p.text}</H>; bare = true; break; }
    case 'text': body = <p style={{ margin: 0, whiteSpace: 'pre-wrap' }}>{p.text}</p>; bare = true; break;
    case 'richtext': body = <div className="rte-view" dangerouslySetInnerHTML={{ __html: p.html }} />; bare = true; break;
    case 'divider': body = <hr style={{ border: 0, borderTop: '1px solid var(--line)', margin: '4px 0' }} />; bare = true; break;
    case 'spacer': body = <div style={{ height: p.height }} aria-hidden="true" />; bare = true; break;
    case 'image': body = p.url ? <img src={p.url} alt={p.alt} style={{ width: '100%', height: p.height, objectFit: 'cover', borderRadius: 16, display: 'block' }} /> : <Muted>Add an image address.</Muted>; bare = true; break;
    case 'button': body = <ActionButton p={p} builder={!!ed || !!builderPreview} />; bare = true; break;
    case 'video': body = <VideoView p={p} />; break;
    case 'model3d': body = <Suspense fallback={<Muted>Loading 3D…</Muted>}><Model3D model={p.model} caption={p.caption} /></Suspense>; break;
    case 'metric': body = <MetricBody p={p} ctx={ctx} />; break;
    case 'chart': body = <ChartBody p={p} ctx={ctx} />; break;
    case 'pie': body = <PieBody p={p} ctx={ctx} />; break;
    case 'table': body = <TableBody p={p} ctx={ctx} />; break;
    case 'notices': body = <NoticesWidget p={p} />; break;
    case 'inbox': body = <InboxWidget p={p} />; break;
    case 'courses': body = <CoursesWidget p={p} user={ctx.user} />; break;
    case 'attendance': body = <div><small className="muted">{p.title}</small>{ctx.user.roles?.includes('student') ? <div className="display" style={{ fontSize: '2rem', fontWeight: 700 }}>{ctx.user.attendance == null ? '–' : `${ctx.user.attendance}%`}</div> : <p className="muted small">Attendance is tracked for students only.</p>}</div>; break;
    case 'card': body = <div><div className="muted small" style={{ fontWeight: 700 }}>{p.title}</div>{slot(0)}</div>; break;
    case 'columns': body = <div style={{ display: 'grid', gridTemplateColumns: `repeat(${p.count}, minmax(0, 1fr))`, gap: 14 }} className="cols">{Array.from({ length: p.count }, (_, i) => <div key={i} style={{ minWidth: 0 }}>{slot(i)}</div>)}</div>; bare = true; break;
    case 'tabs': { const at = Math.min(tab, p.titles.length - 1); body = <NavCtx.Provider value={{ index: at, count: p.titles.length, go: setTab, children: w.children }}><div><div className="seg" role="tablist" style={{ marginBottom: 12 }}>{p.titles.map((t, i) => <button key={i} role="tab" aria-selected={at === i} className={at === i ? 'on' : ''} onClick={() => setTab(i)}>{t}</button>)}</div>{slot(at)}</div></NavCtx.Provider>; break; }
    case 'steps': { const at = Math.min(tab, p.titles.length - 1); body = <NavCtx.Provider value={{ index: at, count: p.titles.length, go: setTab, children: w.children }}><div><StepsHead p={p} index={at} go={setTab} free={!!ed} />{slot(at)}</div></NavCtx.Provider>; break; }
    default:
      if (INPUT_TYPES.includes(w.type)) { body = <InputWidget w={w} ctx={ctx} />; bare = true; } else body = <Muted>Unknown component</Muted>;
  }
  const dstyle = def?.defaultStyles || {};
  const cls = `w ${bare ? '' : 'clay pad'}`;
  if (ed) return <ed.Harness w={w} style={cellStyle(w, parentKind)}><div className={cls} style={{ ...dstyle }}>{body}</div></ed.Harness>;
  return <div className={cls} style={cellStyle(w, parentKind, dstyle)}>{body}</div>;
}

// `kind`: 'stack' = wrapping fluid row list (dashboards), 'flex' / 'grid' = the layout primitives with their own config.
export function WidgetGrid({ widgets, ctx, builderPreview, nested, parentId = null, slot = 0, kind = 'stack', config = {} }) {
  const ed = useContext(EditCtx);
  let className = `widget-grid${nested ? ' nested' : ''}`, style, pk = 'stack';
  if (kind === 'flex') {
    const J = { start: 'flex-start', center: 'center', end: 'flex-end', between: 'space-between', around: 'space-around' }, A = { stretch: 'stretch', start: 'flex-start', center: 'center', end: 'flex-end' };
    className = 'wflex'; pk = config.direction === 'column' ? 'flex-col' : 'flex-row';
    style = { display: 'flex', flexDirection: config.direction === 'column' ? 'column' : 'row', flexWrap: config.wrap ? 'wrap' : 'nowrap', justifyContent: J[config.justify] || 'flex-start', alignItems: A[config.align] || 'stretch', gap: config.gap ?? 14, '--wg': `${config.gap ?? 14}px` };
  } else if (kind === 'grid') {
    className = 'wautogrid'; pk = 'grid';
    style = { display: 'grid', gridTemplateColumns: `repeat(auto-fit, minmax(min(${config.minSize || 220}px, 100%), 1fr))`, gap: config.gap ?? 14 };
  }
  const kids = widgets.map((w) => <Widget key={w.id} w={w} ctx={ctx} builderPreview={builderPreview} parentKind={pk} />);
  if (ed) return <ed.Lane parentId={parentId} slot={slot} className={className} style={style} count={widgets.length}>{kids}</ed.Lane>;
  return <div className={className} style={style}>{kids}</div>;
}
