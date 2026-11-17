import { useEffect, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import Icon from '../components/Icon.jsx';
import SidePanel from '../components/SidePanel.jsx';
import { api } from '../api/client.js';
import { useUI } from '../context/UIContext.jsx';
import { ROLE_LABEL } from '../utils/roles.js';

// ---- the floating pill (style S2): the count and the actions, always in reach at the bottom of the screen
export function BulkPill({ count, onUpdate, onDelete, onRestore, onPurge, onClear, noun = 'selected' }) {
  return createPortal(
    <div className="bk-pill" role="toolbar" aria-label="Actions for the selected rows">
      <span className="bk-count">{count} {noun}</span>
      <span className="grow" />
      {onUpdate && <button type="button" className="bk-b" onClick={onUpdate}><Icon name="save" /> Update</button>}
      {onDelete && <button type="button" className="bk-b danger" onClick={onDelete}><Icon name="trash" /> Delete</button>}
      {onRestore && <button type="button" className="bk-b" onClick={onRestore}><Icon name="undo" /> Restore</button>}
      {onPurge && <button type="button" className="bk-b danger" onClick={onPurge}><Icon name="trash" /> Delete for good</button>}
      <button type="button" className="bk-b" onClick={onClear} aria-label="Clear the selection"><Icon name="x" /></button>
    </div>,
    document.body,
  );
}

// the result of a bulk call, shown the same way for a preview and for the real thing: counts, the first changes, and who was skipped and why
export function BulkResult({ res, preview }) {
  const rows = res.results;
  const changed = rows.filter((r) => r.status === 'will_update' || r.status === 'updated');
  const skipped = rows.filter((r) => r.status === 'skipped');
  const byReason = new Map();
  skipped.forEach((r) => byReason.set(r.reason || 'Skipped', [...(byReason.get(r.reason || 'Skipped') || []), r]));
  const name = (r) => r.name || r.title || r.code || r.id;
  return (
    <div style={{ display: 'grid', gap: 12 }}>
      <div className="row gap" style={{ flexWrap: 'wrap' }}>
        <span className="chip chip-green">{res.summary.change} {preview ? 'will change' : 'changed'}</span>
        <span className="chip">{res.summary.unchanged} already as asked</span>
        {res.summary.skipped > 0 && <span className="chip chip-amber">{res.summary.skipped} skipped</span>}
      </div>
      {changed.length > 0 && (
        <div className="bk-list" style={{ maxHeight: 260 }}>
          {changed.slice(0, 40).map((r) => (
            <div key={r.id} className="bk-row"><b>{name(r)}</b>{r.regId ? <small className="muted"> {r.regId}</small> : r.code ? <small className="muted"> {r.code}</small> : null}
              <div className="bk-diff">{r.changes.map((c, i) => <span key={i}><em>{c.field}</em> <s>{c.from}</s> → <b>{c.to}</b></span>)}</div></div>
          ))}
          {changed.length > 40 && <div className="muted small" style={{ padding: 8 }}>… and {changed.length - 40} more with the same kind of change</div>}
        </div>
      )}
      {skipped.length > 0 && (
        <div style={{ display: 'grid', gap: 6 }}>
          <b className="small">Skipped</b>
          {[...byReason.entries()].map(([reason, list]) => (
            <details key={reason} className="bk-skip"><summary><span className="chip chip-amber">{list.length}</span> {reason}</summary>
              <div className="muted small" style={{ padding: '4px 0 0 4px' }}>{list.slice(0, 30).map((r) => name(r)).join(' · ')}{list.length > 30 ? ` · and ${list.length - 30} more` : ''}</div></details>
          ))}
        </div>
      )}
    </div>
  );
}

const TEXT_FIELDS = [['advisor', 'Advisor'], ['batch', 'Batch'], ['programme', 'Programme']];

// ---- update fields of the selected people at once (preview first, then apply)
export function BulkUpdatePanel({ people, deptOptions, roleOptions, isAdmin, onClose, onDone }) {
  const { toast } = useUI();
  const [step, setStep] = useState('form'); // form | preview | done
  const [on, setOn] = useState({});
  const [v, setV] = useState({ year: '', deptMode: 'add', depts: [], rolesAdd: [], rolesRemove: [], active: 'true', advisor: '', batch: '', programme: '', attMode: 'date', attDate: '' });
  const [res, setRes] = useState(null);
  const [busy, setBusy] = useState(false);
  const set = (k, x) => setV((s) => ({ ...s, [k]: x }));
  const flip = (k) => setOn((s) => ({ ...s, [k]: !s[k] }));
  const toggle = (k, x) => setV((s) => ({ ...s, [k]: s[k].includes(x) ? s[k].filter((y) => y !== x) : [...s[k], x] }));

  const changes = useMemo(() => {
    const c = {};
    if (on.year) c.year = v.year === '' ? null : Number(v.year);
    if (on.depts) c.departments = { mode: v.deptMode, ids: v.depts };
    if (on.roles) c.roles = { add: v.rolesAdd, remove: v.rolesRemove };
    if (on.active) c.active = v.active === 'true';
    if (isAdmin && on.att) c.attendanceFrom = v.attMode === 'reset' ? null : v.attDate;
    TEXT_FIELDS.forEach(([k]) => { if (on[k]) c[k] = v[k]; });
    return c;
  }, [on, v]);
  const problem = !Object.keys(changes).length ? 'Switch on at least one field to change.'
    : isAdmin && on.att && v.attMode === 'date' && !v.attDate ? 'Choose the day attendance starts.' : on.depts && !v.depts.length ? 'Choose the departments.' : on.roles && !v.rolesAdd.length && !v.rolesRemove.length ? 'Choose the roles to add or remove.' : '';
  const dirty = Object.keys(on).some((k) => on[k]);

  const run = async (dryRun) => {
    setBusy(true);
    try {
      const r = await api.post('/users/bulk-update', { ids: people.map((p) => p.id), changes, dryRun });
      setRes(r); setStep(dryRun ? 'preview' : 'done');
      if (!dryRun) { toast(`${r.summary.change} ${r.summary.change === 1 ? 'person' : 'people'} updated${r.summary.skipped ? `, ${r.summary.skipped} skipped` : ''}`, r.summary.skipped ? 'warn' : 'success'); onDone(r); }
    } catch (e) { toast(e.message, 'warn'); } finally { setBusy(false); }
  };

  const footer = step === 'form'
    ? <><button type="button" className="btn" onClick={onClose}>Cancel</button><button type="button" className="btn btn-primary" disabled={!!problem || busy} onClick={() => run(true)}>{busy ? 'Checking…' : 'Preview changes'}</button></>
    : step === 'preview'
      ? <><button type="button" className="btn" disabled={busy} onClick={() => setStep('form')}>Back</button><button type="button" className="btn btn-primary" disabled={busy || !res.summary.change} onClick={() => run(false)}>{busy ? 'Applying…' : `Apply to ${res.summary.change} ${res.summary.change === 1 ? 'person' : 'people'}`}</button></>
      : <button type="button" className="btn btn-primary" onClick={onClose}>Done</button>;

  return (
    <SidePanel title={`Update ${people.length} ${people.length === 1 ? 'person' : 'people'}`} dirty={dirty && step !== 'done'} onClose={onClose} footer={footer}>
      {step === 'form' && (
        <div className="bk-form">
          <p className="muted small" style={{ margin: 0 }}>Switch on each field you want to change. Fields left off are not touched. You see exactly what will change before anything is saved.</p>

          <div className={`bk-field ${on.year ? 'on' : ''}`}>
            <label className="switch"><input type="checkbox" role="switch" checked={!!on.year} onChange={() => flip('year')} /><span></span> Year of study</label>
            {on.year && <div className="input-wrap"><select value={v.year} onChange={(e) => set('year', e.target.value)}><option value="">No year</option>{[1, 2, 3, 4].map((y) => <option key={y} value={y}>Year {y}</option>)}</select></div>}
            {on.year && <small className="hint">Applies to students only; staff in the selection are left as they are.</small>}
          </div>

          <div className={`bk-field ${on.depts ? 'on' : ''}`}>
            <label className="switch"><input type="checkbox" role="switch" checked={!!on.depts} onChange={() => flip('depts')} /><span></span> Departments</label>
            {on.depts && <>
              <div className="input-wrap"><select value={v.deptMode} onChange={(e) => set('deptMode', e.target.value)}><option value="add">Add these to their departments</option><option value="replace">Replace their departments with these</option><option value="remove">Remove these from their departments</option></select></div>
              <div className="bk-checks">{deptOptions.map((d) => <label key={d.id}><input type="checkbox" checked={v.depts.includes(d.id)} onChange={() => toggle('depts', d.id)} /> {d.code}</label>)}</div>
            </>}
          </div>

          <div className={`bk-field ${on.roles ? 'on' : ''}`}>
            <label className="switch"><input type="checkbox" role="switch" checked={!!on.roles} onChange={() => flip('roles')} /><span></span> Roles</label>
            {on.roles && <>
              <small className="hint">Add these roles</small>
              <div className="bk-checks">{roleOptions.map((r) => <label key={r}><input type="checkbox" checked={v.rolesAdd.includes(r)} onChange={() => toggle('rolesAdd', r)} /> {ROLE_LABEL[r] || r}</label>)}</div>
              <small className="hint">Remove these roles</small>
              <div className="bk-checks">{roleOptions.map((r) => <label key={r}><input type="checkbox" checked={v.rolesRemove.includes(r)} onChange={() => toggle('rolesRemove', r)} /> {ROLE_LABEL[r] || r}</label>)}</div>
            </>}
          </div>

          <div className={`bk-field ${on.active ? 'on' : ''}`}>
            <label className="switch"><input type="checkbox" role="switch" checked={!!on.active} onChange={() => flip('active')} /><span></span> Status</label>
            {on.active && <div className="input-wrap"><select value={v.active} onChange={(e) => set('active', e.target.value)}><option value="true">Active (can sign in)</option><option value="false">Inactive (signed out, cannot sign in)</option></select></div>}
          </div>

          {isAdmin && (
            <div className={`bk-field ${on.att ? 'on' : ''}`}>
              <label className="switch"><input type="checkbox" role="switch" checked={!!on.att} onChange={() => flip('att')} /><span></span> Attendance start day</label>
              {on.att && <>
                <div className="input-wrap"><select value={v.attMode} onChange={(e) => set('attMode', e.target.value)}><option value="date">Count attendance from this day</option><option value="reset">Count from the day each account was created</option></select></div>
                {v.attMode === 'date' && <div className="input-wrap"><input type="date" value={v.attDate} onChange={(e) => set('attDate', e.target.value)} aria-label="Attendance counted from" /></div>}
                <small className="hint">Applies to students only; staff in the selection are left as they are. Everyone's attendance is recalculated.</small>
              </>}
            </div>
          )}

          {TEXT_FIELDS.map(([k, label]) => (
            <div key={k} className={`bk-field ${on[k] ? 'on' : ''}`}>
              <label className="switch"><input type="checkbox" role="switch" checked={!!on[k]} onChange={() => flip(k)} /><span></span> {label}</label>
              {on[k] && <div className="input-wrap"><input value={v[k]} onChange={(e) => set(k, e.target.value)} placeholder={`New ${label.toLowerCase()} for everyone selected`} maxLength={k === 'batch' ? 40 : k === 'programme' ? 80 : 120} /></div>}
            </div>
          ))}
          {problem && dirty && <small className="err" role="alert">{problem}</small>}
        </div>
      )}
      {step === 'preview' && res && <><h3 style={{ margin: '0 0 8px' }}>Review before applying</h3><BulkResult res={res} preview /></>}
      {step === 'done' && res && <><h3 style={{ margin: '0 0 8px' }}>Done</h3><BulkResult res={res} /></>}
    </SidePanel>
  );
}

// ---- delete the selected people (style D2): the cost, who goes, who is skipped and why, one tick to agree
export function BulkDeleteDialog({ people, onClose, onDone }) {
  const { toast } = useUI();
  const [on, setOn] = useState(false);
  const [imp, setImp] = useState(null);
  const [busy, setBusy] = useState(false);
  const [res, setRes] = useState(null);
  const [err, setErr] = useState('');

  useEffect(() => {
    const t = setTimeout(() => setOn(true), 20);
    api.post('/users/bulk-impact', { ids: people.map((p) => p.id) }).then(setImp).catch((e) => setErr(e.message));
    const key = (e) => { if (e.key === 'Escape') onClose(); };
    document.addEventListener('keydown', key);
    return () => { clearTimeout(t); document.removeEventListener('keydown', key); };
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const go = async () => {
    setBusy(true);
    try { const r = await api.post('/users/bulk-delete', { ids: people.map((p) => p.id) }); setRes(r); toast(`${r.deleted} ${r.deleted === 1 ? 'user' : 'users'} deleted${r.skipped ? `, ${r.skipped} skipped` : ''}`, r.skipped ? 'warn' : 'success'); onDone(r); } catch (e) { toast(e.message, 'warn'); } finally { setBusy(false); }
  };
  const tiles = imp ? [['progress', 'progress records kept'], ['attempts', 'quiz attempts kept'], ['certificates', 'certificates kept'], ['messages', 'messages sent'], ['enrolments', 'enrolments kept'], ['subjects', 'subjects left unassigned']] : [];
  const reasons = imp ? [...imp.skipped.reduce((m, s) => m.set(s.reason, [...(m.get(s.reason) || []), s]), new Map()).entries()] : [];

  return createPortal(
    <div className={`modal-wrap bk-wrap ${on ? 'in' : ''}`} onClick={(e) => { if (e.target === e.currentTarget && !busy) onClose(); }}>
      <div className="modal clay bk-dlg" role="dialog" aria-modal="true" aria-label="Delete users">
        {res ? (
          <>
            <h3>{res.deleted} {res.deleted === 1 ? 'user' : 'users'} moved to Deleted users</h3>
            <BulkResult res={{ summary: { change: res.deleted, unchanged: 0, skipped: res.skipped }, results: res.results.filter((r) => r.status === 'skipped') }} />
            <div className="modal-actions"><button type="button" className="btn btn-primary" onClick={onClose}>Done</button></div>
          </>
        ) : (
          <>
            <h3><Icon name="trash" /> Delete {imp ? imp.deletable : people.length} {(imp ? imp.deletable : people.length) === 1 ? 'user' : 'users'}?</h3>
            {err && <p className="err" role="alert">{err}</p>}
            {!imp && !err && <p className="muted">Working out what this removes…</p>}
            {imp && (
              <>
                <p className="muted small" style={{ margin: 0 }}>{imp.students} {imp.students === 1 ? 'student' : 'students'} and {imp.staff} staff. They are signed out and hidden everywhere straight away. Nothing is erased: you can restore them from the Deleted users tab.</p>
                <div className="bk-tiles">{tiles.map(([k, label]) => <div key={k}><b>{imp.counts[k].toLocaleString('en-IN')}</b>{label}</div>)}</div>
                <div>
                  <b className="small">Who will be deleted ({imp.deletable})</b>
                  <div className="bk-list" style={{ maxHeight: 190, marginTop: 6 }}>
                    {imp.people.map((p) => <div key={p.id} className="bk-row line"><b>{p.name}</b> <small className="muted">{p.regId} · {p.roles.map((r) => ROLE_LABEL[r] || r).join(', ')}</small></div>)}
                    {!imp.people.length && <div className="muted small" style={{ padding: 8 }}>Nobody in this selection can be deleted.</div>}
                  </div>
                </div>
                {reasons.length > 0 && (
                  <div style={{ display: 'grid', gap: 6 }}>
                    <b className="small"><span className="chip chip-amber">{imp.skipped.length}</span> will be skipped</b>
                    {reasons.map(([reason, list]) => <details key={reason} className="bk-skip"><summary><span className="chip chip-amber">{list.length}</span> {reason}</summary><div className="muted small" style={{ padding: '4px 0 0 4px' }}>{list.slice(0, 20).map((s) => s.name || s.id).join(' · ')}{list.length > 20 ? ` · and ${list.length - 20} more` : ''}</div></details>)}
                  </div>
                )}
              </>
            )}
            <div className="bk-foot">
                            <div className="modal-actions">
                <button type="button" className="btn" onClick={onClose} disabled={busy}>Cancel</button>
                <button type="button" className="btn btn-danger" disabled={!imp || !imp.deletable || busy} onClick={go}>{busy ? 'Deleting…' : `Delete ${imp ? imp.deletable : ''} ${imp && imp.deletable === 1 ? 'user' : 'users'}`}</button>
              </div>
            </div>
          </>
        )}
      </div>
    </div>,
    document.body,
  );
}
