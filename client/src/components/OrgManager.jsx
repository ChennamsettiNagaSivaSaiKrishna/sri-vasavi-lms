import { useEffect, useState } from 'react';
import Icon from './Icon.jsx';
import { api } from '../api/client.js';
import { useUI } from '../context/UIContext.jsx';

// Departments (Admin / Principal / Management change them; everyone else who can open Users & Roles can read them).
export default function OrgManager({ meta, reload }) {
  const { toast, modal } = useUI();
  const [depts, setDepts] = useState(null);
  const [dform, setDform] = useState(null); // { id?, code, name }
  const canDept = meta.canManageDepartments;
  const [opened, setOpened] = useState(() => new Set()); // phone view: whose card is open
  const toggleOpen = (id) => setOpened((s) => (s.has(id) ? new Set() : new Set([id]))); // one card open at a time: opening another closes the first

  const loadDepts = () => api.get('/departments').then((d) => setDepts(d.departments)).catch((e) => toast(e.message, 'warn'));
  useEffect(() => { loadDepts(); }, []); // eslint-disable-line react-hooks/exhaustive-deps
  const refresh = async () => { await Promise.all([loadDepts(), reload()]); };

  const saveDept = async (e) => {
    e.preventDefault();
    try {
      if (dform.id) await api.put(`/departments/${dform.id}`, dform); else await api.post('/departments', dform);
      toast(dform.id ? 'Department updated' : 'Department added', 'success'); setDform(null); await refresh();
    } catch (err) { toast(err.message, 'warn'); }
  };
  const askDelete = (d) => modal({
    title: `Delete ${d.code}?`, body: <p><b>{d.name}</b> will be removed. This only works while it has no people and no subjects.</p>,
    actions: [{ label: 'Cancel', onClick: (c) => c() }, { label: 'Delete', cls: 'btn-primary', onClick: async (c) => { c(); try { await api.del(`/departments/${d.id}`); toast('Department deleted', 'success'); await refresh(); } catch (err) { toast(err.message, 'warn'); } } }],
  });

  return (
    <div className="pane-in">
      <section className="clay pad" style={{ display: 'grid', gap: 14 }}>
        <div className="sec-title"><h3><Icon name="layers" /> Departments</h3>{canDept && <button className="btn btn-primary btn-sm" onClick={() => setDform({ code: '', name: '' })}><Icon name="sparkles" /> Add department</button>}</div>
        {!canDept && <p className="muted small">Departments are kept by the Admin, Principal and Management. You can see them here and use them everywhere else.</p>}
        {dform && (
          <form className="form-grid unfold" onSubmit={saveDept}>
            <label className="field"><span>Code</span><div className="input-wrap"><input value={dform.code} onChange={(e) => setDform({ ...dform, code: e.target.value.toUpperCase() })} placeholder="CSE" maxLength={12} required /></div></label>
            <label className="field"><span>Name</span><div className="input-wrap"><input value={dform.name} onChange={(e) => setDform({ ...dform, name: e.target.value })} placeholder="Computer Science & Engineering" maxLength={120} required /></div></label>
            <div className="row gap end" style={{ gridColumn: '1 / -1' }}><button type="button" className="btn btn-sm" onClick={() => setDform(null)}>Cancel</button><button className="btn btn-primary btn-sm">{dform.id ? 'Save department' : 'Add department'}</button></div>
          </form>
        )}
        <div className="tbl-wrap">
          <table className="tbl cards acc">
            <thead><tr><th>Code</th><th>Name</th><th>People</th><th>Subjects</th>{canDept && <th />}</tr></thead>
            <tbody>
              {(depts || []).map((d) => (
                <tr key={d.id} className={opened.has(d.id) ? 'open' : ''}>
                  {/* phones: the department as one line that opens to show the rest (wider screens show the normal columns) */}
                  <td className="acc-head">
                    <button type="button" className="acc-btn" aria-expanded={opened.has(d.id)} onClick={() => toggleOpen(d.id)}>
                      <span className="acc-who"><b>{d.name}</b><span className="small muted"><span className="mono">{d.code}</span> · {d.people} {d.people === 1 ? 'person' : 'people'} · {d.subjects} {d.subjects === 1 ? 'subject' : 'subjects'}</span></span>
                      <Icon name="chevD" />
                    </button>
                  </td>
                  <td data-l="Code" className="mono acc-dup"><b>{d.code}</b></td><td data-l="Name" className="acc-dup">{d.name}</td><td data-l="People" className="acc-more">{d.people}</td><td data-l="Subjects" className="acc-more">{d.subjects}</td>
                  {canDept && <td className="acc-more acc-wide"><div className="row gap" style={{ flexWrap: 'nowrap' }}><button className="btn btn-sm" onClick={() => setDform({ id: d.id, code: d.code, name: d.name })}>Edit</button><button className="btn btn-sm" onClick={() => askDelete(d)}>Delete</button></div></td>}
                </tr>
              ))}
              {depts && !depts.length && <tr><td colSpan={5} className="muted acc-wide">No departments yet.</td></tr>}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}
