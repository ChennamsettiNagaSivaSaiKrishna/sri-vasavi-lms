import Loader from '../components/Loader.jsx';
import { useCallback, useEffect, useRef, useState } from 'react';
import Icon from '../components/Icon.jsx';
import { ROLE_LABEL } from '../components/TopBar.jsx';
import { api, fetchBlob, uploadRaw } from '../api/client.js';
import { useUI } from '../context/UIContext.jsx';

const sel = { width: '100%', border: 0, background: 'transparent', font: 'inherit', color: 'inherit' };
const CAT = { message: 'Message', memo: 'Memo', directive: 'Directive', circular: 'Circular' };
const when = (t) => new Date(t).toLocaleString('en-IN', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });

function Compose({ opts, onSent }) {
  const { toast } = useUI();
  const file = useRef(null);
  const [f, setF] = useState({ category: 'message', subject: '', body: '', regIds: '' });
  const faculty = !!opts.courses; // faculty address their own students; every other role addresses role + department groups
  const [groups, setGroups] = useState([faculty ? { role: 'student', scope: 'all', courseId: '' } : { role: opts.roles[opts.roles.length - 1], deptId: '' }]);
  const [busy, setBusy] = useState(false);
  const setG = (i, k, v) => setGroups((l) => l.map((g, x) => (x === i ? { ...g, [k]: v } : g)));

  const send = async (e) => {
    e.preventDefault(); setBusy(true);
    try {
      const body = { ...f, regIds: f.regIds.split(/[,\s]+/).filter(Boolean), groups: groups.filter((g) => g.role).map((g) => (faculty ? { role: 'student', scope: g.courseId ? undefined : g.scope, courseId: g.courseId || undefined } : { role: g.role, deptId: g.deptId ? Number(g.deptId) : null })) };
      const { id } = await api.post('/messages', body);
      const doc = file.current.files[0];
      if (doc) await uploadRaw('PUT', `/messages/${id}/file`, doc, doc.type || 'application/octet-stream', { 'X-File-Name': encodeURIComponent(doc.name) });
      toast('Sent', 'success'); setF({ category: 'message', subject: '', body: '', regIds: '' }); file.current.value = ''; onSent();
    } catch (err) { toast(err.message, 'warn'); } finally { setBusy(false); }
  };

  return (
    <form className="clay pad" onSubmit={send} style={{ display: 'grid', gap: 12 }}>
      <h3><Icon name="mail" /> New message</h3>
      <div><span className="muted small">Send to (one or more groups)</span>
        {groups.map((g, i) => (
          <div key={i} className="filters-bar" style={{ marginTop: 6 }}>
            {faculty ? <label className="field"><span>Students</span><div className="input-wrap"><select value={g.courseId ? `c:${g.courseId}` : g.scope} onChange={(e) => { const v = e.target.value; setGroups((l) => l.map((x, k) => (k === i ? (v.startsWith('c:') ? { ...x, courseId: v.slice(2), scope: '' } : { ...x, courseId: '', scope: v }) : x))); }}><option value="all">All my students and scholars</option><option value="assigned">Students assigned to me ({opts.assigned})</option>{opts.courses.map((c) => <option key={c.id} value={`c:${c.id}`}>Scholars of {c.code} — {c.title} ({c.students})</option>)}</select></div></label> : <label className="field"><span>Role</span><div className="input-wrap"><select style={sel} value={g.role} onChange={(e) => setG(i, 'role', e.target.value)}>{opts.roles.map((r) => <option key={r} value={r}>{ROLE_LABEL[r]}s</option>)}</select></div></label>}
            {!faculty && opts.departments.length > 0 && <label className="field"><span>Department</span><div className="input-wrap"><select style={sel} value={g.deptId} onChange={(e) => setG(i, 'deptId', e.target.value)}><option value="">{opts.departments.length > 1 ? 'All' : 'Mine'}</option>{opts.departments.map((d) => <option key={d.id} value={d.id}>{d.code}</option>)}</select></div></label>}
            {groups.length > 1 && <button type="button" className="btn btn-sm" style={{ alignSelf: 'end' }} onClick={() => setGroups((l) => l.filter((_, x) => x !== i))}>Remove</button>}
          </div>
        ))}
        <button type="button" className="btn btn-sm" style={{ marginTop: 8 }} onClick={() => setGroups((l) => [...l, faculty ? { role: 'student', scope: 'all', courseId: '' } : { role: opts.roles[0], deptId: '' }])}>+ Add another group</button></div>
      <label className="field"><span>Or individual people (IDs, comma separated)</span><div className="input-wrap"><input value={f.regIds} onChange={(e) => setF({ ...f, regIds: e.target.value })} placeholder="22A81A0501, FAC1001" /></div></label>
      <div className="form-grid">
        <label className="field"><span>Type</span><div className="input-wrap"><select style={sel} value={f.category} onChange={(e) => setF({ ...f, category: e.target.value })}>{opts.categories.map((c) => <option key={c} value={c}>{CAT[c]}</option>)}</select></div></label>
        <label className="field"><span>Subject</span><div className="input-wrap"><input value={f.subject} onChange={(e) => setF({ ...f, subject: e.target.value })} required /></div></label>
        <label className="field span2"><span>Message</span><textarea rows={5} value={f.body} onChange={(e) => setF({ ...f, body: e.target.value })} required /></label>
        <label className="field span2"><span>Attach a document (PDF, Word, Excel, PowerPoint, image — max 10 MB)</span><input ref={file} type="file" accept=".pdf,.doc,.docx,.xls,.xlsx,.ppt,.pptx,.png,.jpg,.jpeg" /></label>
      </div>
      <div className="row gap end"><button className="btn btn-primary" disabled={busy}><Icon name="mail" /> {busy ? 'Sending…' : 'Send'}</button></div>
    </form>
  );
}

export default function Messages() {
  const { toast, modal } = useUI();
  const [tab, setTab] = useState('inbox');
  const [list, setList] = useState(null);
  const [opts, setOpts] = useState(null);

  const load = useCallback(() => { setList(null); api.get(tab === 'sent' ? '/messages/sent' : '/messages/inbox').then((d) => setList(d.messages)).catch((e) => toast(e.message, 'warn')); }, [tab]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { if (tab !== 'compose') load(); }, [load, tab]);
  useEffect(() => { api.get('/messages/options').then(setOpts).catch(() => {}); }, []);

  const download = async (m) => {
    try { const b = await fetchBlob(`/messages/${m.id}/file`); const a = document.createElement('a'); a.href = URL.createObjectURL(b); a.download = m.fileName; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 1500); } catch (e) { toast(e.message, 'warn'); }
  };
  const open = async (m) => {
    try {
      const { message } = await api.get(`/messages/${m.id}`);
      setList((l) => l && l.map((x) => (x.id === m.id ? { ...x, isRead: true } : x)));
      window.dispatchEvent(new Event('sv:messages-read'));
      modal({ title: message.subject, body: <><p className="muted small">{CAT[message.category]} · from {message.sender} · {when(message.at)}</p><p style={{ whiteSpace: 'pre-wrap' }}>{message.body}</p>{message.fileName && <button className="btn btn-sm" onClick={() => download(message)}><Icon name="download" /> {message.fileName}</button>}</>,
        actions: [{ label: 'Close', cls: 'btn-primary', onClick: (c) => c() }] });
    } catch (e) { toast(e.message, 'warn'); }
  };

  return (
    <div className="page">
      <header className="page-head"><div><span className="eyebrow">Sri Vasavi Engineering College</span><h1 className="display">Messages &amp; Documents</h1></div></header>
      <div className="seg" role="tablist">
        <button className={tab === 'inbox' ? 'on' : ''} onClick={() => setTab('inbox')}>Inbox</button>
        {opts?.canSend && <><button className={tab === 'sent' ? 'on' : ''} onClick={() => setTab('sent')}>Sent</button><button className={tab === 'compose' ? 'on' : ''} onClick={() => setTab('compose')}>Compose</button></>}
      </div>
      {tab === 'compose' && opts?.canSend && <Compose opts={opts} onSent={() => setTab('sent')} />}
      {tab !== 'compose' && (
        <section className="clay pad" style={{ display: 'grid', gap: 8 }}>
          {!list ? <Loader inline label="Loading…" /> : list.map((m) => (
            <button key={m.id} type="button" onClick={() => open(m)} className="btn" style={{ justifyContent: 'flex-start', textAlign: 'left', whiteSpace: 'normal', width: '100%', gap: 12, fontWeight: m.isRead === false ? 800 : 500 }}>
              <span className="chip">{CAT[m.category]}</span>
              <span className="grow" style={{ minWidth: 0 }}><b>{m.subject}</b><br /><small className="muted">{tab === 'sent' ? `${m.readCount} read` : `${m.sender}`} · {m.preview}</small></span>
              {m.fileName && <Icon name="file" />}<small className="muted" style={{ whiteSpace: 'nowrap' }}>{when(m.at)}</small>{tab === 'inbox' && !m.isRead && <span className="chip chip-red">New</span>}
            </button>
          ))}
          {list && !list.length && <p className="muted">{tab === 'sent' ? 'You have not sent anything yet.' : 'Your inbox is empty.'}</p>}
        </section>
      )}
    </div>
  );
}
