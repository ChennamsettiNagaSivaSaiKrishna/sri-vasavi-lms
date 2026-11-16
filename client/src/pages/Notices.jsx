import Loader from '../components/Loader.jsx';
import { useCallback, useEffect, useState } from 'react';
import Icon from '../components/Icon.jsx';
import { api } from '../api/client.js';
import { useUI } from '../context/UIContext.jsx';
import { useAuth } from '../context/AuthContext.jsx';

const CATS = [['', 'All'], ['event', 'College events'], ['extracurricular', 'Extracurricular'], ['academic', 'Academic'], ['circular', 'Circulars']];
const blank = { category: 'event', title: '', body: '', pinned: false, departmentIds: [] };

export default function Notices() {
  const { toast, modal } = useUI();
  const { user } = useAuth();
  const hod = user.activeRole === 'hod';
  const [depts, setDepts] = useState([]);
  const [cat, setCat] = useState('');
  const [data, setData] = useState(null);
  const [form, setForm] = useState(null);
  const load = useCallback(() => api.get(`/notices${cat ? `?category=${cat}` : ''}`).then(setData).catch((e) => toast(e.message, 'warn')), [cat]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { load(); }, [load]);
  useEffect(() => { api.post('/notices/seen', {}).then(() => window.dispatchEvent(new Event('sv:notices-seen'))).catch(() => {}); }, []);
  // who a notice can be aimed at: an HOD only their own departments, everyone else any department
  useEffect(() => { api.get('/meta/departments').then((d) => setDepts(hod ? d.departments.filter((x) => user.departments.some((u) => u.id === x.id)) : d.departments)).catch(() => {}); }, [hod]); // eslint-disable-line react-hooks/exhaustive-deps

  const save = async (e) => {
    e.preventDefault();
    if (hod && !form.departmentIds.length) { toast('Choose at least one department for this announcement', 'warn'); return; }
    try { form.id ? await api.put(`/notices/${form.id}`, form) : await api.post('/notices', form); toast('Notice published', 'success'); setForm(null); load(); } catch (err) { toast(err.message, 'warn'); }
  };
  const del = (n) => modal({ title: 'Delete notice?', body: <p>{n.title}</p>, actions: [{ label: 'Cancel', onClick: (c) => c() }, { label: 'Delete', cls: 'btn-primary', onClick: async (c) => { c(); await api.del(`/notices/${n.id}`).catch((x) => toast(x.message, 'warn')); load(); } }] });

  return (
    <div className="page">
      <header className="page-head"><div><span className="eyebrow">Sri Vasavi Engineering College</span><h1 className="display">Notice Board</h1><p className="muted">College events, extracurricular activities, academic circulars and announcements.</p></div>
        {data?.canPost && <button className="btn btn-primary" onClick={() => setForm({ ...blank, departmentIds: hod && user.departments.length === 1 ? [user.departments[0].id] : [] })}><Icon name="megaphone" /> {hod ? 'New announcement' : 'New notice'}</button>}</header>
      {form && (
        <form className="clay pad" onSubmit={save} style={{ display: 'grid', gap: 12 }}>
          <div className="form-grid">
            <label className="field"><span>Category</span><div className="input-wrap"><select style={{ width: '100%', border: 0, background: 'transparent', font: 'inherit', color: 'inherit' }} value={form.category} onChange={(e) => setForm({ ...form, category: e.target.value })}>{CATS.slice(1).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></div></label>
            <label className="field"><span>Title</span><div className="input-wrap"><input value={form.title} onChange={(e) => setForm({ ...form, title: e.target.value })} required /></div></label>
            <label className="field span2"><span>Notice</span><textarea rows={5} value={form.body} onChange={(e) => setForm({ ...form, body: e.target.value })} required /></label>
          </div>
          <div><span className="muted small">{hod ? 'Show this announcement to (choose one or more of your departments)' : 'Show this notice to (leave all unticked for the whole college)'}</span>
            <div className="rolepick">{depts.map((d) => <label key={d.id}><input type="checkbox" checked={form.departmentIds.includes(d.id)} onChange={() => setForm({ ...form, departmentIds: form.departmentIds.includes(d.id) ? form.departmentIds.filter((x) => x !== d.id) : [...form.departmentIds, d.id] })} /><span>{d.code}</span></label>)}</div>
            {hod && depts.length > 1 && <button type="button" className="btn btn-sm" style={{ marginTop: 6 }} onClick={() => setForm({ ...form, departmentIds: form.departmentIds.length === depts.length ? [] : depts.map((d) => d.id) })}>{form.departmentIds.length === depts.length ? 'Clear all' : 'Select all my departments'}</button>}</div>
          <label className="switch"><input type="checkbox" checked={form.pinned} onChange={(e) => setForm({ ...form, pinned: e.target.checked })} /><span></span> Pin to the top</label>
          <div className="row gap end"><button type="button" className="btn btn-sm" onClick={() => setForm(null)}>Cancel</button><button className="btn btn-primary btn-sm">Publish</button></div>
        </form>
      )}
      <div className="seg" role="tablist">{CATS.map(([k, l]) => <button key={k} className={cat === k ? 'on' : ''} onClick={() => setCat(k)}>{l}</button>)}</div>
      {!data ? <Loader inline label="Loading…" /> : (
        <div style={{ display: 'grid', gap: 14 }}>
          {data.notices.map((n) => (
            <article key={n.id} className="clay pad" style={{ display: 'grid', gap: 6 }}>
              <div className="row gap"><span className="chip">{CATS.find((c) => c[0] === n.category)[1]}</span>{n.pinned && <span className="chip chip-amber">Pinned</span>}<span className="grow" /><span className="chip" title="Who can see this notice">{n.departments.length ? `For ${n.departments.map((d) => d.code).join(', ')}` : 'Whole college'}</span><small className="muted">{new Date(n.at).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' })} · {n.author}</small></div>
              <h3>{n.title}</h3><p style={{ margin: 0, whiteSpace: 'pre-wrap' }}>{n.body}</p>
              {n.canEdit && <div className="row gap"><button className="btn btn-sm" onClick={() => { setForm({ ...n, departmentIds: n.departments.map((d) => d.id) }); scrollTo({ top: 0, behavior: 'smooth' }); }}>Edit</button><button className="btn btn-sm" onClick={() => del(n)}>Delete</button></div>}
            </article>
          ))}
          {!data.notices.length && <p className="muted">No notices in this category.</p>}
        </div>
      )}
    </div>
  );
}
