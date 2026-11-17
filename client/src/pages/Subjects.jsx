import { useCallback, useEffect, useRef, useState } from 'react';
import Icon from '../components/Icon.jsx';
import { api } from '../api/client.js';
import { useAuth } from '../context/AuthContext.jsx';
import { useUI } from '../context/UIContext.jsx';
import Pick from '../components/Pick.jsx';
import { BulkPill } from './UsersBulk.jsx';
import { SubjectEditPanel, SubjectBulkPanel, SubjectDeleteDialog } from './SubjectPanels.jsx';
import DeletedSubjects from './DeletedSubjects.jsx';

// Admin / Principal / HOD: create subjects and assign each to a faculty member of its department.
// Only the assigned faculty can add videos, notes and materials to a subject.
export default function Subjects() {
  const { user } = useAuth();
  const { toast } = useUI();
  const [subjects, setSubjects] = useState(null);
  const [depts, setDepts] = useState([]);
  const [facultyBy, setFacultyBy] = useState({}); // departmentId -> faculty[]
  const [form, setForm] = useState(null);
  const [picked, setPicked] = useState(() => new Set()); // subject ids
  const [editing, setEditing] = useState(null);           // one subject being edited
  const [bulk, setBulk] = useState(null);                  // 'update' | 'delete'
  const [deleting, setDeleting] = useState(null);         // the subjects the delete dialog is about
  const isAdmin = user.activeRole === 'admin';
  const [view, setView] = useState('subjects'); // 'subjects' | 'deleted' (admin)

  const load = useCallback(() => api.get('/subjects').then((d) => setSubjects(d.subjects)).catch((e) => toast(e.message, 'warn')), []); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    load();
    api.get('/meta/departments').then((d) => setDepts(user.activeRole === 'hod' ? d.departments.filter((x) => user.departments.some((u) => u.id === x.id)) : d.departments)).catch(() => {});
  }, [load]); // eslint-disable-line react-hooks/exhaustive-deps

  // One request per department, however many subjects share it (a ref, not state, so the rows that mount together see each other's requests).
  const asked = useRef(new Set());
  const facultyFor = useCallback(async (depId) => {
    if (!depId || asked.current.has(depId)) return;
    asked.current.add(depId);
    try { const d = await api.get(`/subjects/faculty?departmentId=${depId}`); setFacultyBy((m) => ({ ...m, [depId]: d.faculty })); } catch (e) { asked.current.delete(depId); toast(e.message, 'warn'); }
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { (subjects || []).forEach((s) => facultyFor(s.departmentId)); }, [subjects]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { if (form?.departmentId) facultyFor(form.departmentId); }, [form?.departmentId]); // eslint-disable-line react-hooks/exhaustive-deps

  const formFaculty = form?.departmentId ? facultyBy[form.departmentId] : undefined; // undefined until loaded
  const all = subjects || [];
  const chosen = all.filter((s) => picked.has(s.id));
  const allPicked = all.length > 0 && all.every((s) => picked.has(s.id));
  const toggle = (id) => setPicked((p) => { const n = new Set(p); if (n.has(id)) n.delete(id); else n.add(id); return n; });
  const toggleAll = () => setPicked(allPicked ? new Set() : new Set(all.map((s) => s.id)));

  const assign = async (s, facultyId) => {
    try { await api.put(`/subjects/${s.id}/faculty`, { facultyId: facultyId || null }); toast(facultyId ? 'Faculty assigned' : 'Faculty unassigned', 'success'); load(); } catch (e) { toast(e.message, 'warn'); }
  };
  const create = async (e) => {
    e.preventDefault();
    try { await api.post('/subjects', { ...form, departmentId: Number(form.departmentId), facultyId: form.facultyId ? Number(form.facultyId) : null }); toast('Subject created', 'success'); setForm(null); load(); } catch (err) { toast(err.message, 'warn'); }
  };

  return (
    <div className="page">
      <header className="page-head"><div><span className="eyebrow">{user.activeRole === 'hod' ? 'Head of Department' : user.activeRole === 'admin' ? 'Admin' : 'Principal'}</span><h1 className="display">Subjects &amp; Faculty</h1>
        <p className="muted">Assign each subject to a faculty member. Only the assigned faculty can add videos, notes and materials to it.</p></div>
        {view === 'subjects' && <button className="btn btn-primary" onClick={() => setForm({ title: '', code: '', departmentId: depts.length === 1 ? depts[0].id : '', facultyId: '' })}><Icon name="sparkles" /> New subject</button>}</header>

      {isAdmin && (
        <div className="seg" role="tablist" aria-label="Subjects">
          <button role="tab" aria-selected={view === 'subjects'} className={view === 'subjects' ? 'on' : ''} onClick={() => setView('subjects')}>Subjects</button>
          <button role="tab" aria-selected={view === 'deleted'} className={view === 'deleted' ? 'on' : ''} onClick={() => setView('deleted')}>Deleted subjects</button>
        </div>
      )}

      {view === 'deleted' && isAdmin ? <DeletedSubjects key="deleted" onRestored={load} /> : (<>

      {form && (
        <form className="clay pad" onSubmit={create} style={{ display: 'grid', gap: 12 }}>
          <div className="form-grid">
            <label className="field"><span>Subject title</span><div className="input-wrap"><input value={form.title} onChange={(e) => setForm({ ...form, title: e.target.value })} required /></div></label>
            <label className="field"><span>Subject code</span><div className="input-wrap"><input value={form.code} onChange={(e) => setForm({ ...form, code: e.target.value.toUpperCase() })} placeholder="CS2201" required /></div></label>
            <Pick label="Department" value={form.departmentId} onChange={(v) => setForm({ ...form, departmentId: v, facultyId: '' })} required>
              <option value="">Choose a department…</option>{depts.map((d) => <option key={d.id} value={d.id}>{d.code} — {d.name}</option>)}
            </Pick>
            <Pick label="Assign faculty (optional)" value={form.facultyId} onChange={(v) => setForm({ ...form, facultyId: v })} disabled={!form.departmentId || !formFaculty?.length}
              hint={!form.departmentId ? 'Choose the department first — its faculty will appear here.' : formFaculty == null ? 'Loading faculty…' : !formFaculty.length ? 'No active faculty in this department yet. Add one in Users & Roles (role: Faculty) and come back.' : `${formFaculty.length} faculty available in this department`}
              warn={!!form.departmentId && formFaculty?.length === 0}>
              <option value="">{!form.departmentId ? 'Choose a department first' : 'Not assigned yet'}</option>
              {(formFaculty || []).map((f) => <option key={f.id} value={f.id}>{f.name} ({f.regId})</option>)}
            </Pick>
          </div>
          <div className="row gap end"><button type="button" className="btn btn-sm" onClick={() => setForm(null)}>Cancel</button><button className="btn btn-primary btn-sm">Create subject</button></div>
        </form>
      )}

      <section className="clay pad">
        <div className="tbl-wrap">
          <table className="tbl cards">
            <thead><tr><th className="sel-col"><input type="checkbox" checked={allPicked} onChange={toggleAll} disabled={!all.length} aria-label="Select every subject" /></th><th>Code</th><th>Subject</th><th>Dept</th><th>Topics</th><th>Students</th><th>Status</th><th>Assigned faculty</th><th /></tr></thead>
            <tbody>
              {(subjects || []).map((s) => (
                <tr key={s.id} className={picked.has(s.id) ? 'picked' : ''}>
                  <td data-l="Select" className="sel-col"><input type="checkbox" checked={picked.has(s.id)} onChange={() => toggle(s.id)} aria-label={`Select ${s.title}`} /></td>
                  <td data-l="Code" className="mono">{s.code}</td><td data-l="Subject"><b>{s.title}</b></td><td data-l="Dept">{s.departmentCode || '–'}</td><td data-l="Topics">{s.topics}</td><td data-l="Students">{s.students}</td>
                  <td data-l="Status">{s.published ? <span className="chip chip-green">Published</span> : <span className="chip">Hidden</span>}</td>
                  <td data-l="Assigned faculty"><div className="input-wrap" style={{ minWidth: 240 }}><Icon name="user" />
                    <select value={s.facultyId || ''} onChange={(e) => assign(s, e.target.value)} aria-label={`Faculty for ${s.title}`}>
                      <option value="">Not assigned</option>
                      {s.facultyId && !(facultyBy[s.departmentId] || []).some((f) => f.id === s.facultyId) && <option value={s.facultyId}>{s.facultyName} ({s.facultyReg})</option>}
                      {(facultyBy[s.departmentId] || []).map((f) => <option key={f.id} value={f.id}>{f.name} ({f.regId})</option>)}
                    </select></div></td>
                  <td><button type="button" className="btn btn-sm" onClick={() => setEditing(s)}>Edit</button></td>
                </tr>
              ))}
              {subjects && !subjects.length && <tr><td colSpan={9} className="muted">No subjects yet.</td></tr>}
            </tbody>
          </table>
        </div>
      </section>
      </>)}

      {view === 'subjects' && picked.size > 0 && <BulkPill count={picked.size} noun={picked.size === 1 ? 'subject selected' : 'subjects selected'} onUpdate={() => setBulk('update')} onDelete={isAdmin ? () => { setDeleting(chosen); } : null} onClear={() => setPicked(new Set())} />}
      {editing && <SubjectEditPanel key={editing.id} subject={editing} depts={depts} facultyBy={facultyBy} facultyFor={facultyFor} canDelete={isAdmin} onClose={() => setEditing(null)} onSaved={() => { setEditing(null); load(); }} onDelete={() => { setDeleting([editing]); setEditing(null); }} />}
      {bulk === 'update' && <SubjectBulkPanel subjects={chosen} depts={depts} facultyBy={facultyBy} facultyFor={facultyFor} onClose={() => setBulk(null)} onDone={() => { setPicked(new Set()); load(); }} />}
      {deleting && <SubjectDeleteDialog subjects={deleting} onClose={() => setDeleting(null)}
        onDeleted={(r) => { setPicked((p) => { const n = new Set(p); r.results.filter((x) => x.status === 'deleted').forEach((x) => n.delete(x.id)); return n; }); load(); }}
        onHide={async () => { try { const r = await api.post('/subjects/bulk-update', { ids: deleting.map((s) => s.id), changes: { published: false } }); toast(`${r.summary.change} hidden${r.summary.skipped ? `, ${r.summary.skipped} skipped` : ''}`, r.summary.skipped ? 'warn' : 'success'); setDeleting(null); setPicked(new Set()); load(); } catch (e) { toast(e.message, 'warn'); } }} />}
    </div>
  );
}
