import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import Icon from '../components/Icon.jsx';
import Pick from '../components/Pick.jsx';
import SidePanel from '../components/SidePanel.jsx';
import { api } from '../api/client.js';
import { useUI } from '../context/UIContext.jsx';
import { downloadText } from '../utils/certificate.js';
import { loadXLSX } from '../utils/xlsx.js';

const PAGE = 20;

// the dark strip at the top of a list of students: how many are selected in all, how many of this page, and Clear selection (stays in view while the list scrolls)
function SelCount({ total, onPage, pageSize, onClear }) {
  if (!total) return null;
  return (
    <div className="sel-count" role="status">
      <span><Icon name="check" /> <b>{total.toLocaleString('en-IN')}</b> selected{pageSize ? ` · ${onPage} of ${pageSize} on this page` : ''}</span>
      <button type="button" onClick={onClear}><Icon name="x" /> Clear selection</button>
    </div>
  );
}
const who = (s) => `${s.regId}${s.year ? ` · Year ${s.year}` : ''}${s.depts && s.depts.length ? ` · ${s.depts.join(', ')}` : ''}`;

// ------------------------------------------------------------------------------------------------------------------------------
// The picker for a quiz made for chosen students: filter by roll number, name, department, year (or the quiz's own course), tick people,
// "select all who match", or upload a sheet of roll numbers. `value` is the list of chosen students ({ id, regId, name, ... }).
export function StudentPicker({ value, onChange, courseId, departments }) {
  const { toast } = useUI();
  const [f, setF] = useState({ q: '', deptId: '', year: '', course: false });
  const [page, setPage] = useState(0);
  const [data, setData] = useState({ rows: [], total: 0 });
  const [loading, setLoading] = useState(true);
  const [skipped, setSkipped] = useState(null);
  const [review, setReview] = useState(false);
  const file = useRef(null);
  const chosen = useMemo(() => new Map(value.map((s) => [s.id, s])), [value]);

  const load = useCallback(async () => {
    setLoading(true);
    const p = new URLSearchParams({ limit: PAGE, offset: page * PAGE });
    if (f.q) p.set('q', f.q); if (f.deptId) p.set('deptId', f.deptId); if (f.year) p.set('year', f.year); if (f.course && courseId) p.set('courseId', courseId);
    try { setData(await api.get(`/author/students?${p}`)); } catch (e) { toast(e.message, 'warn'); } finally { setLoading(false); }
  }, [f, page, courseId]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { const t = setTimeout(load, 250); return () => clearTimeout(t); }, [load]);
  const set = (k, v) => { setPage(0); setF((s) => ({ ...s, [k]: v })); };

  const add = (list) => { const m = new Map(chosen); list.forEach((s) => m.set(s.id, { id: s.id, regId: s.regId, name: s.name, year: s.year, depts: s.depts })); onChange([...m.values()]); };
  const toggle = (s) => { const m = new Map(chosen); if (m.has(s.id)) m.delete(s.id); else m.set(s.id, s); onChange([...m.values()]); };
  const allOnPage = data.rows.length > 0 && data.rows.every((s) => chosen.has(s.id));
  const togglePage = () => { if (allOnPage) { const m = new Map(chosen); data.rows.forEach((s) => m.delete(s.id)); onChange([...m.values()]); } else add(data.rows); };
  const selectAllMatching = async () => {
    const p = new URLSearchParams({ all: 1 });
    if (f.q) p.set('q', f.q); if (f.deptId) p.set('deptId', f.deptId); if (f.year) p.set('year', f.year); if (f.course && courseId) p.set('courseId', courseId);
    try { const r = await api.get(`/author/students?${p}`); add(r.rows); toast(`${r.rows.length} students added${r.capped ? ` (the first ${r.rows.length} of ${r.total}: narrow the filter for the rest)` : ''}`, r.capped ? 'warn' : 'success'); } catch (e) { toast(e.message, 'warn'); }
  };

  // a sheet of roll numbers (CSV or Excel): the column headed Roll / Reg / ID, or the first column
  const upload = async (fl) => {
    try {
      const XLSX = await loadXLSX();
      const wb = XLSX.read(await fl.arrayBuffer());
      const grid = XLSX.utils.sheet_to_json(wb.Sheets[wb.SheetNames[0]], { header: 1, blankrows: false });
      if (!grid.length) { toast('That file is empty', 'warn'); return; }
      const head = (grid[0] || []).map((c) => String(c ?? '').toLowerCase());
      let col = head.findIndex((h) => /roll|reg|\bid\b|number/.test(h));
      const hasHead = col >= 0;
      if (!hasHead) col = 0;
      const rolls = grid.slice(hasHead ? 1 : 0).map((r) => String((r || [])[col] ?? '').trim()).filter(Boolean);
      if (!rolls.length) { toast('No roll numbers found. Put them in one column headed "Roll number".', 'warn'); return; }
      const r = await api.post('/author/students/resolve', { rolls: rolls.slice(0, 2000) });
      add(r.found);
      setSkipped(r.skipped.length ? r.skipped : null);
      toast(`${r.found.length} added${r.skipped.length ? `, ${r.skipped.length} not added` : ''}${rolls.length > 2000 ? ' (only the first 2000 rows were read)' : ''}`, r.skipped.length ? 'warn' : 'success');
    } catch (e) { toast(e.message || 'Could not read that file', 'warn'); }
  };
  const bySkip = useMemo(() => (skipped ? [...skipped.reduce((m, s) => m.set(s.reason, [...(m.get(s.reason) || []), s.roll]), new Map()).entries()] : []), [skipped]);
  const pages = Math.max(1, Math.ceil(data.total / PAGE));

  return (
    <div className="field span2 qs" style={{ gap: 10 }}>
      <span>Students for this quiz</span>
      <div className="row gap" style={{ flexWrap: 'wrap', alignItems: 'center' }}>
        <span className={`chip ${value.length ? 'chip-green' : 'chip-amber'}`}>{value.length} chosen</span>
        {value.length > 0 && <button type="button" className="btn btn-sm" onClick={() => setReview((r) => !r)} aria-expanded={review}>{review ? 'Hide the list' : 'Show chosen'}</button>}
        {value.length > 0 && <button type="button" className="btn btn-sm" onClick={() => { onChange([]); setReview(false); }}><Icon name="x" /> Clear</button>}
        <span className="grow" />
        <button type="button" className="btn btn-sm" onClick={() => file.current && file.current.click()}><Icon name="upload" /> Upload roll numbers</button>
        <button type="button" className="btn btn-sm" onClick={() => downloadText('student_roll_numbers_template.csv', 'Roll number\nVA22CSE1001\nVA22CSE1002\nVA22CSE1003\n', 'text/csv')}><Icon name="download" /> Template</button>
        <input ref={file} type="file" hidden accept=".xlsx,.xls,.csv" onChange={(e) => { const x = e.target.files[0]; e.target.value = ''; if (x) upload(x); }} />
      </div>
      {bySkip.length > 0 && (
        <div className="bk-skip-wrap" style={{ display: 'grid', gap: 6 }}>
          {bySkip.map(([reason, rolls]) => <details key={reason} className="bk-skip"><summary><span className="chip chip-amber">{rolls.length}</span> not added: {reason}</summary><div className="muted small" style={{ padding: '4px 0 0 4px', overflowWrap: 'anywhere' }}>{rolls.slice(0, 40).join(' · ')}{rolls.length > 40 ? ` · and ${rolls.length - 40} more` : ''}</div></details>)}
        </div>
      )}
      {review && (
        <div className="bk-list" style={{ maxHeight: 200 }}>
          {value.map((s) => <div key={s.id} className="bk-row line row gap" style={{ alignItems: 'center' }}><span className="grow"><b>{s.name}</b> <small className="muted">{who(s)}</small></span><button type="button" className="btn btn-sm" onClick={() => toggle(s)} aria-label={`Remove ${s.name}`}><Icon name="x" /></button></div>)}
        </div>
      )}

      <label className="field"><span>Find students</span><div className="input-wrap"><Icon name="search" /><input value={f.q} onChange={(e) => set('q', e.target.value)} placeholder="Name, roll number, department…" /></div></label>
      <div className="form-grid" style={{ gridTemplateColumns: '1fr 1fr' }}>
        <Pick label="Department" value={f.deptId} onChange={(v) => set('deptId', v)}><option value="">All</option>{departments.map((d) => <option key={d.id} value={d.id}>{d.code}</option>)}</Pick>
        <Pick label="Year of study" value={f.year} onChange={(v) => set('year', v)}><option value="">All</option>{[1, 2, 3, 4].map((y) => <option key={y} value={y}>Year {y}</option>)}</Pick>
      </div>
      {courseId && <label className="switch"><input type="checkbox" checked={f.course} onChange={(e) => set('course', e.target.checked)} /><span></span> Only students enrolled in this quiz's course</label>}

      <div className="row gap" style={{ flexWrap: 'wrap', alignItems: 'center' }}>
        <label className="row gap" style={{ alignItems: 'center', fontWeight: 700 }}><input type="checkbox" checked={allOnPage} disabled={!data.rows.length} onChange={togglePage} /> Select this page</label>
        <span className="grow" />
        <button type="button" className="btn btn-sm" disabled={!data.total} onClick={selectAllMatching}>Select all {data.total.toLocaleString('en-IN')} who match</button>
      </div>
      <div className="bk-list" style={{ maxHeight: 320, opacity: loading ? 0.6 : 1 }}>
        <SelCount total={value.length} onPage={data.rows.filter((s) => chosen.has(s.id)).length} pageSize={data.rows.length} onClear={() => { onChange([]); setReview(false); }} />
        {data.rows.map((s) => (
          <label key={s.id} className="bk-row line row gap" style={{ alignItems: 'center', cursor: 'pointer', background: chosen.has(s.id) ? 'var(--accent-soft, rgba(110,90,230,.12))' : undefined }}>
            <input type="checkbox" checked={chosen.has(s.id)} onChange={() => toggle(s)} />
            <span className="grow" style={{ minWidth: 0 }}><b>{s.name}</b><br /><small className="muted">{who(s)}</small></span>
          </label>
        ))}
        {!data.rows.length && !loading && <div className="muted small" style={{ padding: 10 }}>No students match.</div>}
      </div>
      <div className="row gap center">
        <button type="button" className="btn btn-sm" disabled={page === 0} onClick={() => setPage((p) => p - 1)}><Icon name="chevL" /> Prev</button>
        <span className="muted small">Page {page + 1} of {pages}{value.length && data.rows.length ? ` · ${data.rows.filter((s) => chosen.has(s.id)).length} of ${data.rows.length} here selected` : ''}</span>
        <button type="button" className="btn btn-sm" disabled={page + 1 >= pages} onClick={() => setPage((p) => p + 1)}>Next <Icon name="chevR" /></button>
      </div>
    </div>
  );
}

// ------------------------------------------------------------------------------------------------------------------------------
// Attempts of one quiz: who has used how many of the attempts they are allowed, and extra attempts for one student or many (a lost connection,
// a broken device ...). The quiz's own limit is set in Edit settings; extra attempts are added on top for the chosen students only.
const SHOW = [['all', 'Everyone'], ['noneLeft', 'No attempts left'], ['someLeft', 'Some left'], ['notAttempted', 'Not attempted']];
export function AttemptsPanel({ test, onClose }) {
  const { toast } = useUI();
  const [q, setQ] = useState('');
  const [show, setShow] = useState('all');
  const [page, setPage] = useState(0);
  const [data, setData] = useState(null);
  const [picked, setPicked] = useState(() => new Set());
  const [add, setAdd] = useState(1);
  const [mode, setMode] = useState('add'); // 'add' | 'remove'
  const [busy, setBusy] = useState(false);

  const params = (extra = {}) => { const p = new URLSearchParams({ show, ...extra }); if (q) p.set('q', q); return p; };
  const load = useCallback(async () => {
    try { setData(await api.get(`/author/tests/${test.id}/attempts?${params({ limit: PAGE, offset: page * PAGE })}`)); } catch (e) { toast(e.message, 'warn'); }
  }, [test.id, q, show, page]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { const t = setTimeout(load, 250); return () => clearTimeout(t); }, [load]);

  const rows = data ? data.rows : [];
  const allOnPage = rows.length > 0 && rows.every((r) => picked.has(r.id));
  const tog = (id) => setPicked((s) => { const n = new Set(s); if (n.has(id)) n.delete(id); else n.add(id); return n; });
  const togPage = () => setPicked((s) => { const n = new Set(s); if (allOnPage) rows.forEach((r) => n.delete(r.id)); else rows.forEach((r) => n.add(r.id)); return n; });
  const everyone = async () => { try { const r = await api.get(`/author/tests/${test.id}/attempts?${params({ all: 1 })}`); setPicked((s) => new Set([...s, ...r.ids])); } catch (e) { toast(e.message, 'warn'); } };
  // sign: +1 adds `add` attempts, -1 takes `add` away (never below what a student has already used)
  const give = async (ids, sign) => {
    setBusy(true);
    try {
      const r = await api.post(`/author/tests/${test.id}/extra-attempts`, { ids, add: sign * add });
      toast(`${sign > 0 ? 'Added' : 'Removed'} ${add} ${add === 1 ? 'attempt' : 'attempts'} for ${r.changed} ${r.changed === 1 ? 'student' : 'students'}${r.skipped ? `, ${r.skipped} unchanged (${r.results.find((x) => x.status === 'skipped').reason})` : ''}`, r.skipped ? 'warn' : 'success');
      setPicked(new Set()); load();
    } catch (e) { toast(e.message, 'warn'); } finally { setBusy(false); }
  };
  const pages = data ? Math.max(1, Math.ceil(data.total / PAGE)) : 1;
  const closed = data && data.quiz.status !== 'live';

  return (
    <SidePanel title={`Attempts · ${test.title}`} onClose={onClose}
      footer={<div style={{ display: 'grid', gap: 8, width: '100%' }}>
        <div className="row gap" style={{ alignItems: 'center', flexWrap: 'wrap', justifyContent: 'flex-end' }}>
          <div className="seg" role="tablist" aria-label="Add or remove attempts"><button type="button" role="tab" aria-selected={mode === 'add'} className={mode === 'add' ? 'on' : ''} onClick={() => setMode('add')}>Add</button><button type="button" role="tab" aria-selected={mode === 'remove'} className={mode === 'remove' ? 'on' : ''} onClick={() => setMode('remove')}>Remove</button></div>
          <select value={add} onChange={(e) => setAdd(Number(e.target.value))} aria-label="How many attempts" style={{ minHeight: 40, borderRadius: 10 }}>{[1, 2, 3, 4, 5, 10].map((n) => <option key={n} value={n}>{n}</option>)}</select>
          <button type="button" className={`btn ${mode === 'add' ? 'btn-primary' : 'btn-danger'}`} disabled={!picked.size || busy} onClick={() => give([...picked], mode === 'add' ? 1 : -1)}>{busy ? 'Working…' : `${mode === 'add' ? 'Add to' : 'Remove from'} ${picked.size} selected`}</button>
        </div>
      </div>}>
      <div style={{ display: 'grid', gap: 12 }}>
        <p className="muted small" style={{ margin: 0 }}>Each student may take this quiz <b>{test.maxAttempts}</b> {test.maxAttempts === 1 ? 'time' : 'times'}; the best score counts. If something goes wrong for a student (a lost connection, a broken device), give them more attempts here, or take some away. Attempts a student has already used are never taken back. Change the limit for everyone in Edit settings.</p>
        {closed && <p className="hint warn" style={{ margin: 0 }}>This quiz is not live right now, so students cannot use extra attempts until it is live and before its last date.</p>}
        <label className="field"><span>Find a student</span><div className="input-wrap"><Icon name="search" /><input value={q} onChange={(e) => { setPage(0); setQ(e.target.value); }} placeholder="Name, roll number, department…" /></div></label>
        <div className="seg" role="tablist" aria-label="Show" style={{ flexWrap: 'wrap' }}>
          {SHOW.map(([k, label]) => <button key={k} type="button" role="tab" aria-selected={show === k} className={show === k ? 'on' : ''} onClick={() => { setPage(0); setShow(k); }}>{label}</button>)}
        </div>
        <div className="row gap" style={{ flexWrap: 'wrap', alignItems: 'center' }}>
          <label className="row gap" style={{ alignItems: 'center', fontWeight: 700 }}><input type="checkbox" checked={allOnPage} disabled={!rows.length} onChange={togPage} /> Select this page</label>
          <span className="grow" />
          <button type="button" className="btn btn-sm" disabled={!data || !data.total} onClick={everyone}>Select all {data ? data.total.toLocaleString('en-IN') : ''} shown</button>
          {picked.size > 0 && <button type="button" className="btn btn-sm" onClick={() => setPicked(new Set())}><Icon name="x" /> Clear</button>}
        </div>
        <div className="bk-list" style={{ maxHeight: 'none' }}>
          <SelCount total={picked.size} onPage={rows.filter((r) => picked.has(r.id)).length} pageSize={rows.length} onClear={() => setPicked(new Set())} />
          {rows.map((r) => (
            <div key={r.id} className="bk-row row gap" style={{ alignItems: 'center', background: picked.has(r.id) ? 'var(--accent-soft, rgba(110,90,230,.12))' : undefined }}>
              <input type="checkbox" checked={picked.has(r.id)} onChange={() => tog(r.id)} aria-label={`Select ${r.name}`} />
              <span className="grow" style={{ minWidth: 0 }}><b>{r.name}</b><br /><small className="muted">{r.regId}{r.year ? ` · Year ${r.year}` : ''}</small>
                <div className="row gap" style={{ flexWrap: 'wrap', marginTop: 4 }}>
                  <span className={`chip ${r.used >= r.allowed ? 'chip-amber' : ''}`}>{r.used} of {r.allowed} used</span>
                  {r.extra > 0 && <span className="chip chip-green">+{r.extra} extra</span>}
                  {r.extra < 0 && <span className="chip chip-amber">{r.extra} fewer</span>}
                  {r.open && <span className="chip">in progress</span>}
                  {r.best != null && <span className="chip">best {r.best}/{r.outOf}</span>}
                </div></span>
              <span className="row gap" style={{ flex: 'none' }}>
                <button type="button" className="btn btn-sm" disabled={busy || r.allowed <= r.used} onClick={() => give([r.id], -1)} aria-label={`Remove ${add} ${add === 1 ? 'attempt' : 'attempts'} from ${r.name}`} title={r.allowed <= r.used ? 'Down to the attempts already used' : ''}>−{add}</button>
                <button type="button" className="btn btn-sm" disabled={busy} onClick={() => give([r.id], 1)} aria-label={`Add ${add} ${add === 1 ? 'attempt' : 'attempts'} for ${r.name}`}>+{add}</button>
              </span>
            </div>
          ))}
          {data && !rows.length && <div className="muted small" style={{ padding: 10 }}>{show === 'all' && !q ? 'Nobody can take this quiz yet.' : 'Nobody matches.'}</div>}
          {!data && <div className="muted small" style={{ padding: 10 }}>Loading…</div>}
        </div>
        <div className="row gap center">
          <button type="button" className="btn btn-sm" disabled={page === 0} onClick={() => setPage((p) => p - 1)}><Icon name="chevL" /> Prev</button>
          <span className="muted small">Page {page + 1} of {pages}{data ? ` · ${data.total} students` : ''}{picked.size && rows.length ? ` · ${rows.filter((r) => picked.has(r.id)).length} of ${rows.length} here selected` : ''}</span>
          <button type="button" className="btn btn-sm" disabled={page + 1 >= pages} onClick={() => setPage((p) => p + 1)}>Next <Icon name="chevR" /></button>
        </div>
      </div>
    </SidePanel>
  );
}
