import { useCallback, useEffect, useState } from 'react';
import Icon from '../components/Icon.jsx';
import Pick from '../components/Pick.jsx';
import Loader from '../components/Loader.jsx';
import { ROLE_LABEL } from '../components/TopBar.jsx';
import { api } from '../api/client.js';
import { useUI } from '../context/UIContext.jsx';
import MatchChips, { personFields } from '../components/MatchChips.jsx';
import { BulkPill } from './UsersBulk.jsx';

const PAGE = 25;
const when = (ms) => new Date(ms).toLocaleString('en-IN', { dateStyle: 'medium', timeStyle: 'short' });

// The Deleted users tab: everybody who was deleted, kept safely until an administrator deletes them for good. Restore brings a person back as they were.
export default function DeletedUsers({ roles, isAdmin, onRestored }) {
  const { toast, modal } = useUI();
  const [q, setQ] = useState({ q: '', role: '' });
  const [page, setPage] = useState(0);
  const [data, setData] = useState(null);
  const [picked, setPicked] = useState(() => new Map());
  const [opened, setOpened] = useState(() => new Set()); // phone view: whose card is open
  const toggleOpen = (id) => setOpened((s) => (s.has(id) ? new Set() : new Set([id]))); // one card open at a time: opening another closes the first

  const load = useCallback(async () => {
    const p = new URLSearchParams({ limit: PAGE, offset: page * PAGE });
    Object.entries(q).forEach(([k, v]) => { if (v !== '') p.set(k, v); });
    try { setData(await api.get(`/users/deleted?${p}`)); } catch (e) { toast(e.message, 'warn'); }
  }, [q, page]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { const t = setTimeout(load, 250); return () => clearTimeout(t); }, [load]);

  const rows = data ? data.rows : [];
  const pickable = rows.filter((u) => u.canManage);
  const allOnPage = pickable.length > 0 && pickable.every((u) => picked.has(u.id));
  const one = (u) => ({ id: u.id, regId: u.regId, name: u.name });
  const toggle = (u) => setPicked((m) => { const n = new Map(m); if (n.has(u.id)) n.delete(u.id); else n.set(u.id, one(u)); return n; });
  const togglePage = () => setPicked((m) => { const n = new Map(m); if (allOnPage) pickable.forEach((u) => n.delete(u.id)); else pickable.forEach((u) => n.set(u.id, one(u))); return n; });
  const set = (k, v) => { setPage(0); setQ((s) => ({ ...s, [k]: v })); };
  const pages = data ? Math.max(1, Math.ceil(data.total / PAGE)) : 1;

  const finish = (r, verb) => {
    toast(`${r.done} ${r.done === 1 ? 'person' : 'people'} ${verb}${r.skipped ? `, ${r.skipped} skipped (${[...new Set(r.results.filter((x) => x.status === 'skipped').map((x) => x.reason))].slice(0, 2).join('; ')})` : ''}`, r.skipped ? 'warn' : 'success');
    setPicked(new Map());
    if (rows.length <= r.done && page > 0) setPage((p) => p - 1); else load();
    if (verb === 'restored') onRestored && onRestored();
  };
  const restore = async (list) => {
    try { finish(await api.post('/users/bulk-restore', { ids: list.map((u) => u.id) }), 'restored'); } catch (e) { toast(e.message, 'warn'); }
  };
  const purge = (list) => modal({
    title: list.length === 1 ? `Delete ${list[0].name} for good?` : `Delete ${list.length} people for good?`, tone: 'warn',
    body: <><p>{list.length === 1 ? <><b>{list[0].name}</b> ({list[0].regId}) will be erased</> : <>These {list.length} people will be erased</>}, together with their progress, quiz attempts, certificates and the messages they sent.</p><p className="muted small">This cannot be undone and they can no longer be restored.</p></>,
    actions: [{ label: 'Cancel', onClick: (c) => c() }, { label: 'Delete for good', cls: 'btn-danger', onClick: async (c) => { c(); try { finish(await api.post('/users/bulk-purge', { ids: list.map((u) => u.id) }), 'deleted for good'); } catch (e) { toast(e.message, 'warn'); } } }],
  });

  return (
    <div className="pane-in" style={{ '--dx': '22px' }}>
      <section className="clay pad" style={{ display: 'grid', gap: 14 }}>
        <div>
          <b>Deleted users</b>
          <p className="muted small" style={{ margin: '2px 0 0' }}>Deleted people cannot sign in and are hidden everywhere, but nothing about them is lost. Restore brings a person back exactly as they were{isAdmin ? '; Delete for good erases them' : ''}.</p>
        </div>
        <div className="row gap" style={{ flexWrap: 'wrap', alignItems: 'end' }}>
          <label className="field grow" style={{ minWidth: 200 }}><span>Search</span><div className="input-wrap"><Icon name="search" /><input value={q.q} onChange={(e) => set('q', e.target.value)} placeholder="Name, ID, email, phone, department…" /></div></label>
          <Pick label="Role" value={q.role} onChange={(v) => set('role', v)}><option value="">All roles</option>{roles.map((r) => <option key={r} value={r}>{ROLE_LABEL[r]}</option>)}</Pick>
        </div>
        {!data ? <Loader label="Loading…" /> : (
          <div className="tbl-wrap">
            <table className="tbl cards acc has-sel">
              <thead><tr><th className="sel-col"><input type="checkbox" checked={allOnPage} disabled={!pickable.length} onChange={togglePage} aria-label="Select everyone on this page" /></th><th>ID</th><th>Name</th><th>Roles</th><th>Depts</th><th>Deleted</th><th /></tr></thead>
              <tbody>
                {rows.map((u) => (
                  <tr key={u.id} className={`${picked.has(u.id) ? 'picked' : ''} ${opened.has(u.id) ? 'open' : ''}`}>
                    <td data-l="Select" className="sel-col">{u.canManage ? <input type="checkbox" checked={picked.has(u.id)} onChange={() => toggle(u)} aria-label={`Select ${u.name}`} /> : null}</td>
                    <td className="acc-head">
                      <button type="button" className="acc-btn" aria-expanded={opened.has(u.id)} onClick={() => toggleOpen(u.id)}>
                        <span className="acc-who"><b>{u.name}</b><span className="small muted"><span className="mono">{u.regId}</span>{u.depts.length ? ` · ${u.depts.join(', ')}` : ''}</span><MatchChips q={q.q} fields={personFields(u, ROLE_LABEL)} /></span>
                        <span className="acc-tags">{u.roles.map((r) => <span key={r} className="chip">{ROLE_LABEL[r]}</span>)}</span>
                        <Icon name="chevD" />
                      </button>
                    </td>
                    <td data-l="ID" className="mono acc-dup">{u.regId}</td><td data-l="Name" className="acc-dup acc-name"><b>{u.name}</b><MatchChips q={q.q} fields={personFields(u, ROLE_LABEL)} /></td>
                    <td data-l="Roles" className="acc-dup"><div className="chips">{u.roles.map((r) => <span key={r} className="chip">{ROLE_LABEL[r]}</span>)}</div></td>
                    <td data-l="Depts" className="acc-more">{u.depts.join(', ')}</td>
                    <td data-l="Deleted" className="acc-more">{when(u.deletedAt)}{u.deletedBy ? <small className="muted"> by {u.deletedBy}</small> : null}</td>
                    <td className="acc-more acc-wide">{u.canManage ? <div className="row gap" style={{ flexWrap: 'wrap' }}><button type="button" className="btn btn-sm btn-primary" onClick={() => restore([u])}><Icon name="undo" /> Restore</button>{isAdmin && <button type="button" className="btn btn-sm" onClick={() => purge([u])} aria-label={`Delete ${u.name} for good`}><Icon name="trash" /> Delete for good</button>}</div> : <span className="muted small">View only</span>}</td>
                  </tr>
                ))}
                {!rows.length && <tr><td colSpan={7} className="muted acc-wide">{q.q || q.role ? 'Nobody deleted matches this search.' : 'Nobody has been deleted.'}</td></tr>}
              </tbody>
            </table>
          </div>
        )}
        <div className="row gap center">
          <button className="btn btn-sm" disabled={page === 0} onClick={() => setPage((p) => p - 1)}><Icon name="chevL" /> Prev</button>
          <span className="muted small">Page {page + 1} of {pages}{data ? ` · ${data.total} deleted` : ''}</span>
          <button className="btn btn-sm" disabled={page + 1 >= pages} onClick={() => setPage((p) => p + 1)}>Next <Icon name="chevR" /></button>
        </div>
      </section>
      {picked.size > 0 && <BulkPill count={picked.size} noun={picked.size === 1 ? 'person selected' : 'people selected'} onRestore={() => restore([...picked.values()])} onPurge={isAdmin ? () => purge([...picked.values()]) : null} onClear={() => setPicked(new Map())} />}
    </div>
  );
}
