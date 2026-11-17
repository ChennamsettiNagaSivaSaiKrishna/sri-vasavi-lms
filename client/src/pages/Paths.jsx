import Loader from '../components/Loader.jsx';
import { useEffect, useMemo, useState } from 'react';
import Icon from '../components/Icon.jsx';
import { api } from '../api/client.js';
import { matches } from '../utils/search.js';
import { useAuth } from '../context/AuthContext.jsx';
import { useUI } from '../context/UIContext.jsx';
import { ROLE_LABEL } from '../components/TopBar.jsx';

const blank = { title: '', description: '', courseIds: [], published: false };

function PathForm({ initial, courses, onSave, onCancel }) {
  const [f, setF] = useState(initial);
  const [q, setQ] = useState('');
  const [busy, setBusy] = useState(false);
  const byId = useMemo(() => new Map(courses.map((c) => [c.id, c])), [courses]);
  const set = (k, v) => setF((s) => ({ ...s, [k]: v }));
  const toggle = (id) => set('courseIds', f.courseIds.includes(id) ? f.courseIds.filter((x) => x !== id) : [...f.courseIds, id]);
  const move = (i, d) => { const l = f.courseIds.slice(); const j = i + d; if (j < 0 || j >= l.length) return; [l[i], l[j]] = [l[j], l[i]]; set('courseIds', l); };
  const shown = courses.filter((c) => matches(q, c.title, c.code, c.department, c.instructor));
  const submit = async (e) => { e.preventDefault(); setBusy(true); try { await onSave(f); } finally { setBusy(false); } };
  return (
    <form className="clay pad unfold" onSubmit={submit} style={{ display: 'grid', gap: 14 }}>
      <div className="form-grid">
        <label className="field"><span>Path title</span><div className="input-wrap"><input value={f.title} onChange={(e) => set('title', e.target.value)} placeholder="e.g. Data Science starter" maxLength={160} required /></div></label>
        <label className="field"><span>Short description (optional)</span><div className="input-wrap"><input value={f.description} onChange={(e) => set('description', e.target.value)} maxLength={400} /></div></label>
      </div>
      <div className="path-picker">
        <div>
          <div className="row gap" style={{ alignItems: 'end' }}><label className="field grow"><span>Courses you can add (published only)</span><div className="input-wrap"><Icon name="user" /><input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search by title, code or department" /></div></label></div>
          <ul className="pick-list">
            {shown.map((c) => (
              <li key={c.id}><label><input type="checkbox" checked={f.courseIds.includes(c.id)} onChange={() => toggle(c.id)} /><span><b>{c.title}</b> <small className="muted">{c.code} · {c.department}</small></span></label></li>
            ))}
            {!shown.length && <li className="muted">No published course matches.</li>}
          </ul>
        </div>
        <div>
          <span className="muted small">The path, in order ({f.courseIds.length}/12)</span>
          <ol className="pick-order">
            {f.courseIds.map((id, i) => (
              <li key={id}><span className="grow"><b>{byId.get(id)?.title || id}</b></span>
                <button type="button" className="btn btn-sm" disabled={i === 0} onClick={() => move(i, -1)} aria-label="Move up"><Icon name="chevU" /></button>
                <button type="button" className="btn btn-sm" disabled={i === f.courseIds.length - 1} onClick={() => move(i, 1)} aria-label="Move down"><Icon name="chevD" /></button>
                <button type="button" className="btn btn-sm" onClick={() => toggle(id)} aria-label="Remove"><Icon name="x" /></button></li>
            ))}
            {!f.courseIds.length && <li className="muted">Tick courses on the left.</li>}
          </ol>
        </div>
      </div>
      <label className="switch"><input type="checkbox" checked={f.published} onChange={(e) => set('published', e.target.checked)} /><span></span> Published — students can see it and enrol</label>
      <div className="row gap end"><button type="button" className="btn btn-sm" onClick={onCancel}>Cancel</button><button className="btn btn-primary btn-sm" disabled={busy || !f.courseIds.length}><Icon name="save" /> Save path</button></div>
    </form>
  );
}

// Faculty, HOD, Principal and Admin: bundle published courses into learning paths.
export default function Paths() {
  const { user } = useAuth();
  const { toast, modal } = useUI();
  const [data, setData] = useState(null);
  const [courses, setCourses] = useState([]);
  const [form, setForm] = useState(null);

  const load = () => api.get('/paths').then(setData).catch((e) => toast(e.message, 'warn'));
  useEffect(() => { load(); api.get('/paths/courses').then((d) => setCourses(d.courses)).catch(() => {}); }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const save = async (f) => {
    try { f.id ? await api.put(`/paths/${f.id}`, f) : await api.post('/paths', f); toast('Learning path saved', 'success'); setForm(null); load(); } catch (e) { toast(e.message, 'warn'); }
  };
  const del = (p) => modal({ title: `Delete “${p.title}”?`, body: <p>The path disappears for students. Courses are not touched, and certificates already issued stay.</p>,
    actions: [{ label: 'Cancel', onClick: (c) => c() }, { label: 'Delete', cls: 'btn-primary', onClick: async (c) => { c(); try { await api.del(`/paths/${p.id}`); toast('Deleted', 'success'); load(); } catch (e) { toast(e.message, 'warn'); } } }] });

  return (
    <div className="page">
      <header className="page-head"><div><span className="eyebrow">{ROLE_LABEL[user.activeRole]}</span><h1 className="display">Learning Paths</h1>
        <p className="muted">Bundle published courses — from any department — into one journey. Students enrol in the whole path in one click, follow one progress bar and earn one certificate.</p></div>
        <button className="btn btn-primary" onClick={() => setForm(blank)}><Icon name="sparkles" /> New path</button></header>
      {form && <PathForm key={form.id || 'new'} initial={form} courses={courses} onSave={save} onCancel={() => setForm(null)} />}
      {!data ? <Loader inline label="Loading…" /> : (
        <div className="path-grid">
          {data.paths.map((p) => (
            <article key={p.id} className="clay pad path-card">
              <div className="row gap" style={{ alignItems: 'start' }}><div className="grow"><h3 style={{ margin: 0 }}>{p.title}</h3><small className="muted">by {p.mine ? 'you' : p.owner}</small></div>{p.published ? <span className="chip chip-green">Published</span> : <span className="chip chip-amber">Draft</span>}</div>
              {p.description && <p className="muted" style={{ margin: 0 }}>{p.description}</p>}
              <ol className="path-steps">{p.courses.map((c) => <li key={c.id}><span className="n" /><span className="grow"><b>{c.title}</b><small className="muted"> {c.code}</small></span>{!c.published && <span className="chip chip-amber">Unpublished</span>}</li>)}</ol>
              <div className="row gap" style={{ alignItems: 'center' }}><span className="muted small grow"><Icon name="users" /> {p.learners} student{p.learners === 1 ? '' : 's'} enrolled in every course of it</span>
                <button className="btn btn-sm" onClick={() => { setForm({ id: p.id, title: p.title, description: p.description, courseIds: p.courses.map((c) => c.id), published: p.published }); scrollTo({ top: 0, behavior: 'smooth' }); }}>Edit</button>
                <button className="btn btn-sm" onClick={() => del(p)}><Icon name="trash" /></button></div>
            </article>
          ))}
          {!data.paths.length && <p className="muted">You have not built a learning path yet.</p>}
        </div>
      )}
    </div>
  );
}
