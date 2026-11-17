import { useCallback, useEffect, useState } from 'react';
import Icon from '../components/Icon.jsx';
import Loader from '../components/Loader.jsx';
import { api } from '../api/client.js';
import { matches } from '../utils/search.js';
import { useUI } from '../context/UIContext.jsx';
import { BulkPill } from './UsersBulk.jsx';

const when = (ms) => new Date(ms).toLocaleString('en-IN', { dateStyle: 'medium', timeStyle: 'short' });

// The Deleted subjects tab (admin): every deleted subject, kept safely with its content, quizzes, enrolments and progress until the admin deletes it for good.
// Restore brings a subject back exactly as it was (published or hidden, assigned to the same faculty member).
export default function DeletedSubjects({ onRestored }) {
  const { toast, modal } = useUI();
  const [rows, setRows] = useState(null);
  const [q, setQ] = useState('');
  const [picked, setPicked] = useState(() => new Map());

  const load = useCallback(() => api.get('/subjects/deleted').then((d) => setRows(d.subjects)).catch((e) => toast(e.message, 'warn')), []); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { load(); }, [load]);

  const text = q.trim();
  const shown = (rows || []).filter((s) => matches(text, s.code, s.title, s.departmentCode, s.facultyName, s.deletedBy));
  const allShown = shown.length > 0 && shown.every((s) => picked.has(s.id));
  const one = (s) => ({ id: s.id, code: s.code, title: s.title });
  const toggle = (s) => setPicked((m) => { const n = new Map(m); if (n.has(s.id)) n.delete(s.id); else n.set(s.id, one(s)); return n; });
  const toggleAll = () => setPicked((m) => { const n = new Map(m); if (allShown) shown.forEach((s) => n.delete(s.id)); else shown.forEach((s) => n.set(s.id, one(s))); return n; });

  const finish = (r, verb) => {
    toast(`${r.done} ${r.done === 1 ? 'subject' : 'subjects'} ${verb}${r.skipped ? `, ${r.skipped} skipped (${r.results.find((x) => x.status === 'skipped').reason})` : ''}`, r.skipped ? 'warn' : 'success');
    setPicked(new Map()); load();
    if (verb === 'restored' && onRestored) onRestored();
  };
  const restore = async (list) => { try { finish(await api.post('/subjects/bulk-restore', { ids: list.map((s) => s.id) }), 'restored'); } catch (e) { toast(e.message, 'warn'); } };
  const purge = (list) => modal({
    title: list.length === 1 ? `Delete “${list[0].title}” for good?` : `Delete ${list.length} subjects for good?`, tone: 'warn',
    body: <><p>{list.length === 1 ? 'This subject' : 'These subjects'} will be erased with all their topics, videos and files, their quizzes and attempts, and the students&apos; enrolments, progress and certificates.</p><p className="muted small">This cannot be undone and they can no longer be restored.</p></>,
    actions: [{ label: 'Cancel', onClick: (c) => c() }, { label: 'Delete for good', cls: 'btn-danger', onClick: async (c) => { c(); try { finish(await api.post('/subjects/bulk-purge', { ids: list.map((s) => s.id) }), 'deleted for good'); } catch (e) { toast(e.message, 'warn'); } } }],
  });

  return (
    <div className="pane-in" style={{ '--dx': '22px' }}>
      <section className="clay pad" style={{ display: 'grid', gap: 14 }}>
        <div>
          <b>Deleted subjects</b>
          <p className="muted small" style={{ margin: '2px 0 0' }}>Deleted subjects are hidden from students and staff, but nothing is lost: their content, quizzes, enrolments and progress are kept. Restore brings a subject back exactly as it was; Delete for good erases it.</p>
        </div>
        <label className="field" style={{ maxWidth: 420 }}><span>Search</span><div className="input-wrap"><Icon name="search" /><input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Title, code, department, faculty…" /></div></label>
        {!rows ? <Loader label="Loading…" /> : (
          <div className="tbl-wrap">
            <table className="tbl cards">
              <thead><tr><th className="sel-col"><input type="checkbox" checked={allShown} disabled={!shown.length} onChange={toggleAll} aria-label="Select every deleted subject" /></th><th>Code</th><th>Subject</th><th>Dept</th><th>Kept</th><th>Deleted</th><th /></tr></thead>
              <tbody>
                {shown.map((s) => (
                  <tr key={s.id} className={picked.has(s.id) ? 'picked' : ''}>
                    <td data-l="Select" className="sel-col"><input type="checkbox" checked={picked.has(s.id)} onChange={() => toggle(s)} aria-label={`Select ${s.title}`} /></td>
                    <td data-l="Code" className="mono">{s.code}</td><td data-l="Subject"><b>{s.title}</b>{s.facultyName ? <><br /><small className="muted">{s.facultyName}</small></> : null}</td>
                    <td data-l="Dept">{s.departmentCode || '–'}</td>
                    <td data-l="Kept"><small>{s.enrolled} enrolled · {s.topics} topics · {s.quizzes} {s.quizzes === 1 ? 'quiz' : 'quizzes'}</small></td>
                    <td data-l="Deleted">{when(s.deletedAt)}{s.deletedBy ? <small className="muted"> by {s.deletedBy}</small> : null}</td>
                    <td><div className="row gap" style={{ flexWrap: 'wrap' }}><button type="button" className="btn btn-sm btn-primary" onClick={() => restore([s])}><Icon name="undo" /> Restore</button><button type="button" className="btn btn-sm" onClick={() => purge([s])} aria-label={`Delete ${s.title} for good`}><Icon name="trash" /> Delete for good</button></div></td>
                  </tr>
                ))}
                {!shown.length && <tr><td colSpan={7} className="muted">{text ? 'No deleted subject matches this search.' : 'No subjects have been deleted.'}</td></tr>}
              </tbody>
            </table>
          </div>
        )}
      </section>
      {picked.size > 0 && <BulkPill count={picked.size} noun={picked.size === 1 ? 'subject selected' : 'subjects selected'} onRestore={() => restore([...picked.values()])} onPurge={() => purge([...picked.values()])} onClear={() => setPicked(new Map())} />}
    </div>
  );
}
