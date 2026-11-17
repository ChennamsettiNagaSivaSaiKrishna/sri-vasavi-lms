import { useEffect, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import Icon from '../components/Icon.jsx';
import Pick from '../components/Pick.jsx';
import SidePanel from '../components/SidePanel.jsx';
import { BulkResult } from './UsersBulk.jsx';
import { api } from '../api/client.js';
import { useUI } from '../context/UIContext.jsx';

// ---- edit one subject (style B3: the same slide-in panel as the quiz settings)
export function SubjectEditPanel({ subject: s, depts, facultyBy, facultyFor, canDelete, onClose, onSaved, onDelete }) {
  const { toast } = useUI();
  const [f, setF] = useState({ title: s.title, code: s.code, departmentId: s.departmentId || '', facultyId: s.facultyId || '', published: !!s.published });
  const [busy, setBusy] = useState(false);
  const set = (k, v) => setF((x) => ({ ...x, [k]: v }));
  useEffect(() => { if (f.departmentId) facultyFor(f.departmentId); }, [f.departmentId]); // eslint-disable-line react-hooks/exhaustive-deps
  const list = facultyBy[f.departmentId] || [];
  const moved = Number(f.departmentId) !== s.departmentId;
  const dirty = f.title !== s.title || f.code !== s.code || moved || (f.facultyId || null) !== (s.facultyId || null) || f.published !== !!s.published;

  const changeDept = (v) => setF((x) => ({ ...x, departmentId: v, facultyId: (facultyBy[v] || []).some((p) => p.id === x.facultyId) ? x.facultyId : '' }));
  const save = async (e) => {
    e.preventDefault();
    const patch = {};
    if (f.title !== s.title) patch.title = f.title;
    if (f.code !== s.code) patch.code = f.code;
    if (moved) patch.departmentId = Number(f.departmentId);
    if ((f.facultyId || null) !== (s.facultyId || null) || (moved && s.facultyId)) patch.facultyId = f.facultyId ? Number(f.facultyId) : null;
    if (f.published !== !!s.published) patch.published = f.published;
    if (!Object.keys(patch).length) { onClose(); return; }
    setBusy(true);
    try { await api.put(`/subjects/${s.id}`, patch); toast('Subject saved', 'success'); onSaved(); } catch (err) { toast(err.message, 'warn'); } finally { setBusy(false); }
  };

  return (
    <SidePanel title={`Edit ${s.code}`} dirty={dirty} onClose={onClose}
      footer={<>{canDelete && <button type="button" className="btn" style={{ marginRight: 'auto' }} onClick={onDelete}><Icon name="trash" /> Delete…</button>}<button type="button" className="btn" onClick={onClose}>Cancel</button><button type="submit" form="subject-form" className="btn btn-primary" disabled={busy || !dirty}>{busy ? 'Saving…' : 'Save subject'}</button></>}>
      <form id="subject-form" className="qp-form" onSubmit={save}>
        <label className="field"><span>Subject title</span><div className="input-wrap"><input value={f.title} onChange={(e) => set('title', e.target.value)} required minLength={3} maxLength={160} /></div></label>
        <label className="field"><span>Subject code</span><div className="input-wrap"><input value={f.code} onChange={(e) => set('code', e.target.value.toUpperCase())} required placeholder="CS2201" /></div></label>
        <Pick label="Department" value={f.departmentId} onChange={changeDept} required>
          {depts.map((d) => <option key={d.id} value={d.id}>{d.code} — {d.name}</option>)}
        </Pick>
        {moved && <small className="hint">Moving a subject to another department keeps its faculty member only if they belong to the new department.</small>}
        <Pick label="Assigned faculty" value={f.facultyId} onChange={(v) => set('facultyId', v)} disabled={!f.departmentId}>
          <option value="">Not assigned</option>
          {f.facultyId && !list.some((p) => p.id === Number(f.facultyId)) && <option value={f.facultyId}>{s.facultyName} ({s.facultyReg})</option>}
          {list.map((p) => <option key={p.id} value={p.id}>{p.name} ({p.regId})</option>)}
        </Pick>
        <div className="field"><span>Visibility</span>
          <label className="switch"><input type="checkbox" role="switch" checked={f.published} onChange={(e) => set('published', e.target.checked)} /><span></span> {f.published ? 'Published: students can find and enrol in it' : 'Hidden: not shown to students'}</label>
          <small className="hint">{s.students} {s.students === 1 ? 'student is' : 'students are'} enrolled. Hiding a subject never removes their enrolment or progress; it only stops new students finding it. A subject needs at least one topic before it can be shown.</small></div>
      </form>
    </SidePanel>
  );
}

// ---- change the same thing on many subjects (preview, then apply)
export function SubjectBulkPanel({ subjects, depts, facultyBy, facultyFor, onClose, onDone }) {
  const { toast } = useUI();
  const [step, setStep] = useState('form');
  const [on, setOn] = useState({});
  const [v, setV] = useState({ departmentId: '', facultyId: '', published: 'true' });
  const [res, setRes] = useState(null);
  const [busy, setBusy] = useState(false);
  const flip = (k) => setOn((s) => ({ ...s, [k]: !s[k] }));
  const set = (k, x) => setV((s) => ({ ...s, [k]: x }));
  const sameDept = useMemo(() => (subjects.every((s) => s.departmentId === subjects[0].departmentId) ? subjects[0].departmentId : null), [subjects]);
  const deptForFaculty = on.dept && v.departmentId ? Number(v.departmentId) : sameDept;
  useEffect(() => { if (deptForFaculty) facultyFor(deptForFaculty); }, [deptForFaculty]); // eslint-disable-line react-hooks/exhaustive-deps
  const list = (deptForFaculty && facultyBy[deptForFaculty]) || [];

  const changes = useMemo(() => {
    const c = {};
    if (on.dept) c.departmentId = Number(v.departmentId);
    if (on.faculty) c.facultyId = v.facultyId ? Number(v.facultyId) : null;
    if (on.published) c.published = v.published === 'true';
    return c;
  }, [on, v]);
  const problem = !Object.keys(changes).length ? 'Switch on at least one thing to change.' : on.dept && !v.departmentId ? 'Choose the department.' : '';
  const run = async (dryRun) => {
    setBusy(true);
    try {
      const r = await api.post('/subjects/bulk-update', { ids: subjects.map((s) => s.id), changes, dryRun });
      setRes(r); setStep(dryRun ? 'preview' : 'done');
      if (!dryRun) { toast(`${r.summary.change} ${r.summary.change === 1 ? 'subject' : 'subjects'} updated${r.summary.skipped ? `, ${r.summary.skipped} skipped` : ''}`, r.summary.skipped ? 'warn' : 'success'); onDone(r); }
    } catch (e) { toast(e.message, 'warn'); } finally { setBusy(false); }
  };
  const footer = step === 'form'
    ? <><button type="button" className="btn" onClick={onClose}>Cancel</button><button type="button" className="btn btn-primary" disabled={!!problem || busy} onClick={() => run(true)}>{busy ? 'Checking…' : 'Preview changes'}</button></>
    : step === 'preview'
      ? <><button type="button" className="btn" disabled={busy} onClick={() => setStep('form')}>Back</button><button type="button" className="btn btn-primary" disabled={busy || !res.summary.change} onClick={() => run(false)}>{busy ? 'Applying…' : `Apply to ${res.summary.change}`}</button></>
      : <button type="button" className="btn btn-primary" onClick={onClose}>Done</button>;

  return (
    <SidePanel title={`Edit ${subjects.length} ${subjects.length === 1 ? 'subject' : 'subjects'}`} dirty={Object.keys(changes).length > 0 && step !== 'done'} onClose={onClose} footer={footer}>
      {step === 'form' && (
        <div className="bk-form">
          <p className="muted small" style={{ margin: 0 }}>Switch on what you want to change for every selected subject. Anything left off stays as it is. You see the result before it is saved.</p>
          <div className={`bk-field ${on.dept ? 'on' : ''}`}>
            <label className="switch"><input type="checkbox" role="switch" checked={!!on.dept} onChange={() => flip('dept')} /><span></span> Department</label>
            {on.dept && <><div className="input-wrap"><select value={v.departmentId} onChange={(e) => set('departmentId', e.target.value)}><option value="">Choose a department…</option>{depts.map((d) => <option key={d.id} value={d.id}>{d.code} — {d.name}</option>)}</select></div>
              <small className="hint">A faculty member stays on a subject only if they belong to the new department.</small></>}
          </div>
          <div className={`bk-field ${on.faculty ? 'on' : ''}`}>
            <label className="switch"><input type="checkbox" role="switch" checked={!!on.faculty} onChange={() => flip('faculty')} /><span></span> Assigned faculty</label>
            {on.faculty && <><div className="input-wrap"><select value={v.facultyId} onChange={(e) => set('facultyId', e.target.value)}><option value="">Unassign (no faculty)</option>{list.map((p) => <option key={p.id} value={p.id}>{p.name} ({p.regId})</option>)}</select></div>
              <small className="hint">{deptForFaculty ? 'Faculty of the department are listed.' : 'These subjects are in different departments, so you can only unassign here. To assign someone, select the subjects of one department.'}</small></>}
          </div>
          <div className={`bk-field ${on.published ? 'on' : ''}`}>
            <label className="switch"><input type="checkbox" role="switch" checked={!!on.published} onChange={() => flip('published')} /><span></span> Visibility</label>
            {on.published && <><div className="input-wrap"><select value={v.published} onChange={(e) => set('published', e.target.value)}><option value="true">Published (students can find and enrol)</option><option value="false">Hidden (enrolments and progress are kept)</option></select></div></>}
          </div>
          {problem && Object.keys(on).some((k) => on[k]) && <small className="err" role="alert">{problem}</small>}
        </div>
      )}
      {step === 'preview' && res && <><h3 style={{ margin: '0 0 8px' }}>Review before applying</h3><BulkResult res={res} preview /></>}
      {step === 'done' && res && <><h3 style={{ margin: '0 0 8px' }}>Done</h3><BulkResult res={res} /></>}
    </SidePanel>
  );
}

// ---- delete subjects: what goes with them, "Hide instead" as the safe way out, one tick to agree
export function SubjectDeleteDialog({ subjects, onClose, onDeleted, onHide }) {
  const { toast } = useUI();
  const [on, setOn] = useState(false);
  const [imp, setImp] = useState(null);
  const [busy, setBusy] = useState(false);
  const [res, setRes] = useState(null);
  const [err, setErr] = useState('');
  useEffect(() => {
    const t = setTimeout(() => setOn(true), 20);
    api.post('/subjects/impact', { ids: subjects.map((s) => s.id) }).then(setImp).catch((e) => setErr(e.message));
    const key = (e) => { if (e.key === 'Escape') onClose(); };
    document.addEventListener('keydown', key);
    return () => { clearTimeout(t); document.removeEventListener('keydown', key); };
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const del = async () => {
    setBusy(true);
    try { const r = await api.post('/subjects/bulk-delete', { ids: subjects.map((s) => s.id) }); setRes(r); toast(`${r.deleted} ${r.deleted === 1 ? 'subject' : 'subjects'} moved to Deleted subjects${r.skipped ? `, ${r.skipped} skipped` : ''}`, r.skipped ? 'warn' : 'success'); onDeleted(r); } catch (e) { toast(e.message, 'warn'); } finally { setBusy(false); }
  };
  const hide = async () => { setBusy(true); try { await onHide(); } finally { setBusy(false); } };
  const n = imp ? imp.subjects.length : subjects.length;
  const T = imp ? imp.totals : {};
  const tiles = imp ? [['enrolled', 'enrolled students kept'], ['topics', 'topics kept'], ['items', 'videos, notes and files kept'], ['quizzes', 'quizzes kept'], ['attempts', 'quiz attempts kept'], ['certificates', 'certificates kept']] : [];

  return createPortal(
    <div className={`modal-wrap bk-wrap ${on ? 'in' : ''}`} onClick={(e) => { if (e.target === e.currentTarget && !busy) onClose(); }}>
      <div className="modal clay bk-dlg" role="dialog" aria-modal="true" aria-label="Delete subjects">
        {res ? (
          <>
            <h3>{res.deleted} {res.deleted === 1 ? 'subject' : 'subjects'} moved to Deleted subjects</h3>
            {res.skipped > 0 && <BulkResult res={{ summary: { change: res.deleted, unchanged: 0, skipped: res.skipped }, results: res.results.filter((r) => r.status === 'skipped') }} />}
            <div className="modal-actions"><button type="button" className="btn btn-primary" onClick={onClose}>Done</button></div>
          </>
        ) : (
          <>
            <h3><Icon name="trash" /> {n === 1 && imp ? `Delete “${imp.subjects[0].title}”?` : `Delete ${n} ${n === 1 ? 'subject' : 'subjects'}?`}</h3>
            {err && <p className="err" role="alert">{err}</p>}
            {!imp && !err && <p className="muted">Working out what this removes…</p>}
            {imp && (
              <>
                <div className="bk-tiles">{tiles.map(([k, label]) => <div key={k}><b>{(T[k] || 0).toLocaleString('en-IN')}</b>{label}</div>)}</div>
                <p className="muted small" style={{ margin: 0 }}>{n === 1 ? 'This subject disappears' : 'These subjects disappear'} for students and staff straight away: lists, catalogue, quizzes and reports. Nothing is erased, so you can restore {n === 1 ? 'it' : 'them'} from the Deleted subjects tab with everything as it was.{imp.outsideQuizItems > 0 ? ` ${imp.outsideQuizItems} quiz item${imp.outsideQuizItems === 1 ? '' : 's'} in other subjects that point at these quizzes stop${imp.outsideQuizItems === 1 ? 's' : ''} working until then.` : ''}{T.pathLinks ? ` They also leave ${T.pathLinks} learning path${T.pathLinks === 1 ? '' : 's'} until then.` : ''}</p>
                {n > 1 && (
                  <div className="bk-list" style={{ maxHeight: 150 }}>
                    {imp.subjects.map((s) => <div key={s.id} className="bk-row line"><b>{s.title}</b> <small className="muted">{s.code} · {s.enrolled} enrolled{s.published ? '' : ' · hidden'}</small></div>)}
                  </div>
                )}
                {imp.skipped.length > 0 && <div className="chip chip-amber" style={{ width: 'fit-content' }}>{imp.skipped.length} cannot be deleted: {imp.skipped[0].reason}</div>}
                <div className="bk-field on">
                  <b><Icon name="eyeOff" /> Or just hide {n === 1 ? 'it' : 'them'}</b>
                  <small className="hint">{n === 1 ? 'It stays' : 'They stay'} in your list and the students keep their enrolment and progress; new students simply cannot find {n === 1 ? 'it' : 'them'}. You can show {n === 1 ? 'it' : 'them'} again any time.</small>
                  <div><button type="button" className="btn btn-sm" disabled={busy || !imp.subjects.length} onClick={hide}>Hide {n === 1 ? 'this subject' : `${n} subjects`} instead</button></div>
                </div>
              </>
            )}
            <div className="bk-foot">
              <div className="modal-actions">
                <button type="button" className="btn" onClick={onClose} disabled={busy}>Cancel</button>
                <button type="button" className="btn btn-danger" disabled={!imp || !imp.subjects.length || busy} onClick={del}>{busy ? 'Working…' : `Delete ${n === 1 ? 'subject' : `${n} subjects`}`}</button>
              </div>
            </div>
          </>
        )}
      </div>
    </div>,
    document.body,
  );
}
