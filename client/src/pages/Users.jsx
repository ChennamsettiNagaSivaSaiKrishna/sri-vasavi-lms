import Loader from '../components/Loader.jsx';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import Icon from '../components/Icon.jsx';
import Pick from '../components/Pick.jsx';
import OrgManager from '../components/OrgManager.jsx';
import AssignStudents from '../components/AssignStudents.jsx';
import { Block } from '../context/UIConfigContext.jsx';

import { ROLE_LABEL } from '../components/TopBar.jsx';
import { api } from '../api/client.js';
import { useAuth } from '../context/AuthContext.jsx';
import { useUI } from '../context/UIContext.jsx';
import { downloadText } from '../utils/certificate.js';
import { loadXLSX } from '../utils/xlsx.js';
import MatchChips, { personFields } from '../components/MatchChips.jsx';
import { BulkPill, BulkUpdatePanel, BulkDeleteDialog } from './UsersBulk.jsx';
import DeletedUsers from './DeletedUsers.jsx';

const PAGE = 25;
const blank = { regId: '', name: '', roles: ['student'], email: '', phone: '', year: '', attendanceFrom: '', departmentIds: [] };
const csvCell = (v) => `"${String(v ?? '').replace(/"/g, '""')}"`;

// Which filters make sense for a role: attendance and quiz marks exist only for students, so they appear only for that role.
const filterFlags = (role) => ({ year: role === 'student', perf: role === 'student' });

// ---- the editor ------------------------------------------------------------------------------------------------------------

let rowKey = 0;
const newRow = (deptId = '') => ({ key: ++rowKey, deptId: deptId === '' ? '' : String(deptId) });

function Editor({ meta, deptOptions, initial, isAdmin, onClose, onSaved }) {
  const { toast, modal } = useUI();
  const [f, setF] = useState(initial);
  const [busy, setBusy] = useState(false);
  const editing = !!initial.id;
  const set = (k, v) => setF((s) => ({ ...s, [k]: v }));
  const toggleRole = (r) => setF((s) => ({ ...s, roles: s.roles.includes(r) ? s.roles.filter((x) => x !== r) : [...s.roles, r] }));

  const roleChoices = meta.roles.filter((r) => meta.manageable.includes(r) || f.roles.includes(r)); // an HOD is only offered student and faculty
  const isStudent = f.roles.includes('student');
  const staff = f.roles.some((r) => r !== 'student');
  const only = deptOptions.length === 1 ? String(deptOptions[0].id) : '';

  // A student has one department; staff may belong to several (one dropdown per department).
  const [sDept, setSDept] = useState(() => (initial.roles.includes('student') && initial.departmentIds[0] ? String(initial.departmentIds[0]) : only));
  const [rows, setRows] = useState(() => {
    const ids = initial.roles.some((r) => r !== 'student') ? initial.departmentIds : [];
    return ids.length ? ids.map((d) => newRow(d)) : [newRow(only)];
  });
  const setRow = (key, deptId) => setRows((rs) => rs.map((r) => (r.key === key ? { ...r, deptId } : r)));

  const departmentIds = [...new Set([...(isStudent && sDept ? [Number(sDept)] : []), ...(staff ? rows.map((r) => Number(r.deptId)).filter(Boolean) : [])])];
  const canSave = f.roles.length > 0 && departmentIds.length > 0 && (!isStudent || !!sDept);

  const save = async (e) => {
    e.preventDefault(); setBusy(true);
    try {
      const body = { regId: f.regId, name: f.name, roles: f.roles, email: f.email, phone: f.phone, year: isStudent && f.year !== '' ? Number(f.year) : null, departmentIds, ...(isAdmin && isStudent ? { attendanceFrom: f.attendanceFrom || '' } : {}) };
      const r = editing ? await api.put(`/users/${initial.id}`, body) : await api.post('/users', body);
      if (r.temporaryPassword) {
        modal({ title: 'Account created', body: <><p><b>{r.user.name}</b> ({r.user.regId}) can sign in now.</p><p>Their password is the default one until they change it:</p><p className="mono" style={{ fontSize: '1.2rem' }}>{r.temporaryPassword}</p></>, actions: [{ label: 'Done', cls: 'btn-primary', onClick: (c) => c() }] });
      } else toast('User updated', 'success');
      onSaved();
    } catch (err) { toast(err.message, 'warn'); } finally { setBusy(false); }
  };

  return (
    <form className="clay pad unfold" onSubmit={save} style={{ display: 'grid', gap: 14 }}>
      <div className="sec-title"><h3><Icon name="user" /> {editing ? `Edit ${initial.regId}` : 'Add a user'}</h3><button type="button" className="btn btn-sm" onClick={onClose}>Close</button></div>
      <div className="form-grid">
        <label className="field"><span>ID / Roll number</span><div className="input-wrap"><Icon name="user" /><input value={f.regId} disabled={editing} onChange={(e) => set('regId', e.target.value.toUpperCase())} required /></div></label>
        <label className="field"><span>Full name</span><div className="input-wrap"><Icon name="user" /><input value={f.name} onChange={(e) => set('name', e.target.value)} required /></div></label>
        <label className="field"><span>Email</span><div className="input-wrap"><Icon name="mail" /><input type="email" value={f.email} onChange={(e) => set('email', e.target.value)} /></div></label>
        <label className="field"><span>Phone</span><div className="input-wrap"><Icon name="phone" /><input inputMode="numeric" maxLength={10} value={f.phone} onChange={(e) => set('phone', e.target.value.replace(/\D/g, ''))} /></div></label>
      </div>

      <div><span className="muted small">Roles (a person can hold several)</span>
        <div className="rolepick">{roleChoices.map((r) => (
          <label key={r}><input type="checkbox" checked={f.roles.includes(r)} disabled={!meta.manageable.includes(r)} onChange={() => toggleRole(r)} /><span>{ROLE_LABEL[r]}</span></label>
        ))}</div></div>

      {isStudent && (
        <div className="assign unfold">
          <span className="muted small">Where the student studies</span>
          <div className="form-grid" style={{ margin: '6px 0 0' }}>
            <Pick label="Department" value={sDept} onChange={setSDept} required><option value="">Choose a department…</option>{deptOptions.map((d) => <option key={d.id} value={d.id}>{d.code} — {d.name}</option>)}</Pick>
            <Pick label="Year of study" value={f.year ?? ''} onChange={(v) => set('year', v)}><option value="">–</option>{[1, 2, 3, 4].map((y) => <option key={y} value={y}>Year {y}</option>)}</Pick>
            {isAdmin && <label className="field"><span>Attendance counted from</span><div className="input-wrap"><input type="date" value={f.attendanceFrom || ''} onChange={(e) => set('attendanceFrom', e.target.value)} /></div></label>}
          </div>
          {isAdmin && <small className="hint">Attendance counted from: leave empty to count from the day the account was created{f.joined ? ` (${f.joined})` : ''}. An earlier day also counts the days before the account existed; a later day starts attendance later.</small>}
          <small className="hint">Students can enrol in the published courses of any department from their Courses screen.</small>
        </div>
      )}

      {staff && (
        <div className="assign unfold">
          <span className="muted small">Departments</span>
          {rows.map((r) => (
            <div className="assign-row unfold" key={r.key}>
              <div className="row gap" style={{ alignItems: 'end' }}>
                <div className="grow"><Pick label="Department" value={r.deptId} onChange={(v) => setRow(r.key, v)} required><option value="">Choose a department…</option>{deptOptions.map((d) => <option key={d.id} value={d.id}>{d.code} — {d.name}</option>)}</Pick></div>
                {rows.length > 1 && <button type="button" className="btn btn-sm" onClick={() => setRows((rs) => rs.filter((x) => x.key !== r.key))}><Icon name="trash" /> Remove</button>}
              </div>
            </div>
          ))}
          <div><button type="button" className="btn btn-sm" onClick={() => setRows((rs) => [...rs, newRow('')])}><Icon name="sparkles" /> Add another department</button></div>
        </div>
      )}

      <div className="row gap end"><button className="btn btn-primary" disabled={busy || !canSave}><Icon name="save" /> {editing ? 'Save changes' : 'Create user'}</button></div>
    </form>
  );
}

function BulkUpload({ onDone, canHigher, isAdmin }) {
  const { toast } = useUI();
  const file = useRef(null);
  const [res, setRes] = useState(null);
  const [busy, setBusy] = useState(false);

  const parse = async (f) => {
    setBusy(true); setRes(null);
    try {
      const XLSX = await loadXLSX();
      // a CSV is read as plain text, so a day-first date such as 12/11/2026 is not turned into a month-first one
      const wb = /[.]csv$/i.test(f.name) ? XLSX.read(await f.text(), { type: 'string', raw: true }) : XLSX.read(await f.arrayBuffer());
      const sheet = XLSX.utils.sheet_to_json(wb.Sheets[wb.SheetNames[0]], { defval: '' });
      const pick = (r, ...names) => { const k = Object.keys(r).find((x) => names.includes(x.trim().toLowerCase())); return k ? String(r[k]).trim() : ''; };
      const rows = sheet.map((r) => ({ regId: pick(r, 'id', 'regid', 'roll', 'roll number', 'reg id'), name: pick(r, 'name', 'full name'), roles: pick(r, 'roles', 'role'), departments: pick(r, 'departments', 'department', 'dept', 'branch'),
        year: pick(r, 'year'), email: pick(r, 'email'), phone: pick(r, 'phone', 'mobile'),
        ...(isAdmin ? { attendanceFrom: pick(r, 'attendance from', 'attendance start', 'attendance start date', 'attendance start day', 'attendance counted from', 'start date') } : {}) }));
      if (!rows.length) throw new Error('The sheet has no rows');
      const out = await api.post('/users/bulk', { rows });
      setRes(out); toast(`${out.created.length} created, ${out.errors.length} skipped`, out.errors.length ? 'warn' : 'success'); onDone();
    } catch (e) { toast(e.message || 'Could not read that file', 'warn'); } finally { setBusy(false); }
  };

  return (
    <details className="clay pad">
      <summary><Icon name="upload" /> <b>Bulk provisioning</b> — create many users from CSV / Excel</summary>
      <p className="muted">Columns: <span className="mono">ID | Name | Roles | Departments | Year | Email | Phone{isAdmin ? ' | Attendance from' : ''}</span>. Use commas for several roles and <span className="mono">|</span> between departments (e.g. <span className="mono">hod,faculty</span> and <span className="mono">CSE|IT</span>). Every new user gets a temporary password (replaced at first sign-in when that is switched on in Global Parameters; after the upload you can download the list of passwords){canHigher ? '' : ' (an HOD can create students and faculty only)'}.{isAdmin ? <> <b>Attendance from</b> is optional: the day attendance starts counting for that student (2026-06-15 or 15/06/2026, day first). Leave it empty to count from the day the account is created.</> : null}</p>
      <div className="row gap">
        <button className="btn btn-sm" onClick={() => downloadText('users_template.csv', isAdmin ? 'ID,Name,Roles,Departments,Year,Email,Phone,Attendance from\n22A81A0501,Example Student,student,CSE,3,example@svec.edu.in,9876543210,2026-06-15\n' : 'ID,Name,Roles,Departments,Year,Email,Phone\n22A81A0501,Example Student,student,CSE,3,example@svec.edu.in,9876543210\n', 'text/csv')}><Icon name="download" /> Template</button>
        <button className="btn btn-primary btn-sm" disabled={busy} onClick={() => file.current.click()}><Icon name="upload" /> {busy ? 'Working…' : 'Choose file'}</button>
        <input ref={file} type="file" hidden accept=".csv,.xlsx,.xls" onChange={(e) => e.target.files[0] && parse(e.target.files[0])} />
      </div>
      {res && (
        <div style={{ marginTop: 12 }}>
          <p><b>{res.created.length}</b> created · <b>{res.errors.length}</b> skipped</p>
          {res.created.length > 0 && <button className="btn btn-sm" onClick={() => downloadText('new_user_credentials.csv', `ID,Name,TemporaryPassword\n${res.created.map((c) => [c.regId, c.name, c.temporaryPassword].map(csvCell).join(',')).join('\n')}\n`, 'text/csv')}><Icon name="download" /> Download credentials (CSV)</button>}
          {res.errors.length > 0 && <ul className="small" style={{ margin: '10px 0 0', paddingLeft: 18 }}>{res.errors.slice(0, 50).map((e) => <li key={e.row} className="err">Row {e.row} {e.regId}: {e.message}</li>)}</ul>}
        </div>
      )}
    </details>
  );
}

// ---- the page --------------------------------------------------------------------------------------------------------------

export default function Users() {
  const { user } = useAuth();
  const { toast, modal } = useUI();
  const [meta, setMeta] = useState(null);
  // the Home screen links here with ?tab=departments or ?signin=never (people who have never signed in)
  const [view, setView] = useState(() => (new URLSearchParams(window.location.search).get('tab') === 'departments' ? 'org' : 'people'));
  const [q, setQ] = useState(() => ({ q: '', role: '', deptId: '', year: '', attMin: '', attMax: '', marksMin: '', marksMax: '', signin: new URLSearchParams(window.location.search).get('signin') === 'never' ? 'never' : '' }));
  const [page, setPage] = useState(0);
  const [data, setData] = useState({ rows: [], total: 0 });
  const [loading, setLoading] = useState(true);
  const [editor, setEditor] = useState(null);
  const [showFilters, setShowFilters] = useState(false);
  const [picked, setPicked] = useState(() => new Map()); // id -> person, kept across pages and filters
  const [bulkMode, setBulkMode] = useState(null);         // 'update' | 'delete'
  const [opened, setOpened] = useState(() => new Set());  // phone view: the people whose card is open
  const toggleOpen = (id) => setOpened((s) => (s.has(id) ? new Set() : new Set([id]))); // one card open at a time: opening another closes the first

  const loadMeta = useCallback(() => api.get('/meta/departments').then(setMeta).catch((e) => toast(e.message, 'warn')), []); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { loadMeta(); }, [loadMeta]);

  const load = useCallback(async () => {
    setLoading(true);
    const p = new URLSearchParams({ limit: PAGE, offset: page * PAGE });
    Object.entries(q).forEach(([k, v]) => { if (v !== '') p.set(k, v); });
    try { setData(await api.get(`/users?${p}`)); } catch (e) { toast(e.message, 'warn'); } finally { setLoading(false); }
  }, [q, page]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { const t = setTimeout(load, 250); return () => clearTimeout(t); }, [load]);

  const flags = filterFlags(q.role);
  // HODs pick from their own departments; everyone else from the whole department table
  const deptOptions = useMemo(() => (meta ? (user.activeRole === 'hod' ? meta.departments.filter((d) => user.departments.some((u) => u.id === d.id)) : meta.departments) : []), [meta, user]);

  if (!meta) return <div className="page"><Loader label="Loading…" /></div>;
  const canManage = meta.manageable.length > 0;
  const canAssign = ['admin', 'principal', 'hod'].includes(user.activeRole);
  const setF = (k, v) => { setPage(0); setQ((s) => ({ ...s, [k]: v })); };
  // choosing a role keeps only the filters that role has
  const setRole = (role) => { const fl = filterFlags(role); setPage(0); setQ((s) => ({ ...s, role, year: fl.year ? s.year : '', attMin: fl.perf ? s.attMin : '', attMax: fl.perf ? s.attMax : '', marksMin: fl.perf ? s.marksMin : '', marksMax: fl.perf ? s.marksMax : '' })); };
  const clearFilters = () => { setPage(0); setQ((s) => ({ ...s, role: '', deptId: '', year: '', attMin: '', attMax: '', marksMin: '', marksMax: '', signin: '' })); };
  const active = ['role', 'deptId', 'year', 'attMin', 'attMax', 'marksMin', 'marksMax'].filter((k) => q[k] !== '').length;
  const pages = Math.max(1, Math.ceil(data.total / PAGE));
  const showStudentCols = !q.role || q.role === 'student';
  const showFacultyCol = q.role === 'faculty';

  // ---- selecting many people (the floating pill appears once somebody is ticked)
  const pickable = data.rows.filter((u) => u.canManage);
  const allOnPage = pickable.length > 0 && pickable.every((u) => picked.has(u.id));
  const togglePick = (u) => setPicked((m) => { const n = new Map(m); if (n.has(u.id)) n.delete(u.id); else n.set(u.id, { id: u.id, regId: u.regId, name: u.name, roles: u.roles }); return n; });
  const togglePage = () => setPicked((m) => { const n = new Map(m); if (allOnPage) pickable.forEach((u) => n.delete(u.id)); else pickable.forEach((u) => n.set(u.id, { id: u.id, regId: u.regId, name: u.name, roles: u.roles })); return n; });
  const people = [...picked.values()];

  const edit = (u) => {
    setEditor({
      id: u.id, regId: u.regId, name: u.name, roles: u.roles, email: u.email, phone: u.phone === '0000000000' ? '' : u.phone, year: u.year ?? '', attendanceFrom: u.attendanceFrom || '', joined: u.joined,
      departmentIds: meta.departments.filter((d) => u.depts.includes(d.code)).map((d) => d.id),
    });
    setView('people');
    scrollTo({ top: 0, behavior: 'smooth' });
  };
  const toggleActive = async (u) => { try { await api.patch(`/users/${u.id}/active`, { active: !u.active }); toast(u.active ? 'User deactivated' : 'User activated', 'success'); load(); } catch (e) { toast(e.message, 'warn'); } };
  const reset = (u) => modal({
    title: 'Reset password', body: <p>Reset the password of <b>{u.name}</b> ({u.regId}) to a temporary password? Their current password stops working and they are signed out everywhere.</p>,
    actions: [{ label: 'Cancel', onClick: (c) => c() }, { label: 'Reset', cls: 'btn-primary', onClick: async (c) => { c(); try { const r = await api.post(`/users/${u.id}/reset-password`, {}); modal({ title: 'Password reset', body: <><p>The password is now:</p><p className="mono" style={{ fontSize: '1.2rem' }}>{r.temporaryPassword}</p></>, actions: [{ label: 'Done', cls: 'btn-primary', onClick: (c2) => c2() }] }); } catch (e) { toast(e.message, 'warn'); } } }],
  });
  const remove = (u) => modal({
    title: `Delete ${u.name}?`, tone: 'warn',
    body: <><p><b>{u.name}</b> ({u.regId}) is signed out and hidden everywhere. Subjects they taught become unassigned.</p><p className="muted small">Nothing is erased: you can bring them back from the Deleted users tab.</p></>,
    actions: [{ label: 'Cancel', onClick: (c) => c() }, { label: 'Delete', cls: 'btn-primary', onClick: async (c) => { c(); try { await api.del(`/users/${u.id}`); toast('User moved to Deleted users', 'success'); if (data.rows.length === 1 && page > 0) setPage((p) => p - 1); else load(); } catch (e) { toast(e.message, 'warn'); } } }],
  });

  return (
    <div className="page">
      <header className="page-head"><div><span className="eyebrow">{ROLE_LABEL[user.activeRole]}</span><h1 className="display">Users &amp; Roles</h1>
        <p className="muted">{user.activeRole === 'hod' ? `Your departments: ${user.departments.map((d) => d.code).join(', ')}` : 'All departments'}{view === 'people' ? ` · ${data.total} people` : ''}</p></div>
        {canManage && view === 'people' && <button className="btn btn-primary" onClick={() => setEditor({ ...blank, departmentIds: user.activeRole === 'hod' && user.departments.length === 1 ? [user.departments[0].id] : [] })}><Icon name="user" /> Add user</button>}</header>

      <div className="seg" role="tablist" aria-label="Users and structure">
        <button role="tab" aria-selected={view === 'people'} className={view === 'people' ? 'on' : ''} onClick={() => setView('people')}>People</button>
        <button role="tab" aria-selected={view === 'org'} className={view === 'org' ? 'on' : ''} onClick={() => setView('org')}>Departments</button>
        {canAssign && <button role="tab" aria-selected={view === 'assign'} className={view === 'assign' ? 'on' : ''} onClick={() => setView('assign')}>Assign students to faculty</button>}
        {canManage && <button role="tab" aria-selected={view === 'deleted'} className={view === 'deleted' ? 'on' : ''} onClick={() => setView('deleted')}>Deleted users</button>}
      </div>

      {view === 'org' ? <OrgManager key="org" meta={meta} reload={loadMeta} />
        : view === 'assign' && canAssign ? <AssignStudents key="assign" />
          : view === 'deleted' && canManage ? <DeletedUsers key="deleted" roles={user.activeRole === 'hod' ? meta.manageable : meta.roles} isAdmin={user.activeRole === 'admin'} onRestored={load} />
          : (
            <div className="pane-in" key="people" style={{ '--dx': '-22px' }}>
              {editor && <Editor key={editor.id || 'new'} meta={meta} deptOptions={deptOptions} initial={editor} isAdmin={user.activeRole === 'admin'} onClose={() => setEditor(null)} onSaved={() => { setEditor(null); load(); }} />}
              {canManage && <Block id="users.bulk"><BulkUpload onDone={load} canHigher={user.activeRole !== 'hod'} isAdmin={user.activeRole === 'admin'} /></Block>}
              {q.signin === 'never' && <div className="note-box row gap" style={{ alignItems: 'center' }}><span className="grow"><b>Only people who have never signed in</b> · {data.total} {data.total === 1 ? 'person' : 'people'}. Reset a password to give someone a fresh start.</span><button type="button" className="btn btn-sm" onClick={() => setF('signin', '')}><Icon name="x" /> Show everyone</button></div>}

              <section className="clay pad" style={{ display: 'grid', gap: 14 }}>
                <div className="row gap">
                  <label className="field grow" style={{ minWidth: 200 }}><span>Search</span><div className="input-wrap"><Icon name="search" /><input value={q.q} onChange={(e) => setF('q', e.target.value)} placeholder="Name, ID, email, phone, department…" /></div></label>
                  <button className="btn btn-sm" type="button" onClick={() => setShowFilters((s) => !s)} aria-expanded={showFilters}>Filters{active ? ` (${active})` : ''} <Icon name="chevD" /></button>
                </div>
                {showFilters && (
                  <div className="unfold" style={{ display: 'grid', gap: 10 }}>
                    <div className="filters-bar">
                      <Pick label="Role" value={q.role} onChange={setRole}><option value="">All roles</option>{(user.activeRole === 'hod' ? meta.manageable : meta.roles).map((r) => <option key={r} value={r}>{ROLE_LABEL[r]}</option>)}</Pick>
                      <Pick label="Department" value={q.deptId} onChange={(v) => setF('deptId', v)}><option value="">All departments</option>{deptOptions.map((d) => <option key={d.id} value={d.id}>{d.code}</option>)}</Pick>
                      {flags.year && <Pick label="Year of study" value={q.year} onChange={(v) => setF('year', v)}><option value="">All</option>{[1, 2, 3, 4].map((y) => <option key={y} value={y}>Year {y}</option>)}</Pick>}
                      {flags.perf && <>
                        <label className="field"><span>Attendance ≥ %</span><div className="input-wrap"><input inputMode="numeric" value={q.attMin} onChange={(e) => setF('attMin', e.target.value.replace(/\D/g, ''))} /></div></label>
                        <label className="field"><span>Attendance ≤ %</span><div className="input-wrap"><input inputMode="numeric" value={q.attMax} onChange={(e) => setF('attMax', e.target.value.replace(/\D/g, ''))} /></div></label>
                        <label className="field"><span>Quiz marks ≥ %</span><div className="input-wrap"><input inputMode="numeric" value={q.marksMin} onChange={(e) => setF('marksMin', e.target.value.replace(/\D/g, ''))} /></div></label>
                        <label className="field"><span>Quiz marks ≤ %</span><div className="input-wrap"><input inputMode="numeric" value={q.marksMax} onChange={(e) => setF('marksMax', e.target.value.replace(/\D/g, ''))} /></div></label>
                      </>}
                    </div>
                    {active > 0 && <div><button type="button" className="btn btn-sm" onClick={clearFilters}><Icon name="x" /> Clear filters</button></div>}
                  </div>
                )}
                <div className="tbl-wrap">
                  <table className={`tbl cards acc ${canManage ? 'has-sel' : ''}`}>
                    <thead><tr>{canManage && <th className="sel-col"><input type="checkbox" checked={allOnPage} disabled={!pickable.length} onChange={togglePage} aria-label="Select everyone on this page" /></th>}<th>ID</th><th>Name</th><th>Roles</th><th>Depts</th>{showFacultyCol && <th>Assigned students</th>}{showStudentCols && <><th>Courses</th><th>Year</th><th>Att %</th><th>Marks %</th></>}<th>Status</th>{canManage && <th />}</tr></thead>
                    <tbody>
                      {data.rows.map((u) => {
                        const isStu = u.roles.includes('student');
                        const open = opened.has(u.id);
                        return (
                          <tr key={u.id} className={`${u.active ? '' : 'off'} ${picked.has(u.id) ? 'picked' : ''} ${open ? 'open' : ''}`}>
                            {canManage && <td data-l="Select" className="sel-col">{u.canManage ? <input type="checkbox" checked={picked.has(u.id)} onChange={() => togglePick(u)} aria-label={`Select ${u.name}`} /> : null}</td>}
                            {/* phones: the person as one line that opens to show the rest (on wider screens this cell is hidden and the columns show) */}
                            <td className="acc-head">
                              <button type="button" className="acc-btn" aria-expanded={open} onClick={() => toggleOpen(u.id)}>
                                <span className="acc-who"><b>{u.name}</b><span className="small muted"><span className="mono">{u.regId}</span>{u.depts.length ? ` · ${u.depts.join(', ')}` : ''}{isStu && u.year ? ` · Year ${u.year}` : ''}</span><MatchChips q={q.q} fields={personFields(u, ROLE_LABEL)} /></span>
                                <span className="acc-tags">{u.roles.map((r) => <span key={r} className="chip">{ROLE_LABEL[r]}</span>)}{!u.active && <span className="chip chip-red">Inactive</span>}</span>
                                <Icon name="chevD" />
                              </button>
                            </td>
                            <td data-l="ID" className="mono acc-dup">{u.regId}</td><td data-l="Name" className="acc-dup acc-name"><b>{u.name}</b><MatchChips q={q.q} fields={personFields(u, ROLE_LABEL)} /></td>
                            <td data-l="Roles" className="acc-dup"><div className="chips">{u.roles.map((r) => <span key={r} className="chip">{ROLE_LABEL[r]}</span>)}</div></td>
                            <td data-l="Depts" className="acc-more">{u.depts.join(', ')}</td>
                            {showFacultyCol && <td data-l="Assigned students" className="acc-more">{u.assigned}</td>}
                            {showStudentCols && <>
                              <td data-l="Courses" className={`acc-more ${isStu ? '' : 'acc-na'}`}>{isStu ? u.courses : '–'}</td>
                              <td data-l="Year" className={`acc-more ${isStu ? '' : 'acc-na'}`}>{u.year ?? '–'}</td>
                              <td data-l="Attendance" className={`acc-more ${isStu ? '' : 'acc-na'}`}>{isStu && u.attendance != null ? `${u.attendance}%` : '–'}</td>
                              <td data-l="Marks" className={`acc-more ${isStu ? '' : 'acc-na'}`}>{isStu && u.marks != null ? `${u.marks}%` : '–'}</td>
                            </>}
                            <td data-l="Status" className="acc-more">{u.active ? <span className="chip chip-green">Active</span> : <span className="chip chip-red">Inactive</span>}</td>
                            {canManage && <td className="acc-more acc-wide">{u.canManage ? <div className="row gap" style={{ flexWrap: 'wrap' }}><button className="btn btn-sm" onClick={() => edit(u)}>Edit</button><button className="btn btn-sm" onClick={() => reset(u)}>Reset pw</button><button className="btn btn-sm" onClick={() => toggleActive(u)} disabled={u.id === user.id}>{u.active ? 'Deactivate' : 'Activate'}</button><button className="btn btn-sm" onClick={() => remove(u)} disabled={u.id === user.id} aria-label={`Delete ${u.name}`}><Icon name="trash" /> Delete</button></div> : <span className="muted small">View only</span>}</td>}
                          </tr>
                        );
                      })}
                      {!data.rows.length && !loading && <tr><td colSpan={11} className="muted acc-wide">No users match these filters.</td></tr>}
                    </tbody>
                  </table>
                </div>
                <div className="row gap center">
                  <button className="btn btn-sm" disabled={page === 0} onClick={() => setPage((p) => p - 1)}><Icon name="chevL" /> Prev</button>
                  <span className="muted small">Page {page + 1} of {pages}</span>
                  <button className="btn btn-sm" disabled={page + 1 >= pages} onClick={() => setPage((p) => p + 1)}>Next <Icon name="chevR" /></button>
                </div>
              </section>
            </div>
          )}

      {view === 'people' && picked.size > 0 && <BulkPill count={picked.size} noun={picked.size === 1 ? 'person selected' : 'people selected'} onUpdate={() => setBulkMode('update')} onDelete={() => setBulkMode('delete')} onClear={() => setPicked(new Map())} />}
      {bulkMode === 'update' && <BulkUpdatePanel people={people} deptOptions={deptOptions} roleOptions={meta.manageable} isAdmin={user.activeRole === 'admin'} onClose={() => setBulkMode(null)} onDone={() => { setPicked(new Map()); load(); }} />}
      {bulkMode === 'delete' && <BulkDeleteDialog people={people} onClose={() => setBulkMode(null)} onDone={(r) => { setPicked((m) => { const n = new Map(m); r.results.filter((x) => x.status === 'deleted').forEach((x) => n.delete(x.id)); return n; }); load(); }} />}
    </div>
  );
}
