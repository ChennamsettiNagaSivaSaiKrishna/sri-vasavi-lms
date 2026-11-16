import Loader from '../components/Loader.jsx';
import { useCallback, useEffect, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import Icon from '../components/Icon.jsx';
import { api, uploadRaw } from '../api/client.js';
import { useUI } from '../context/UIContext.jsx';
import { fmt } from '../utils/format.js';
import OutlineImport from './OutlineImport.jsx';
import LengthCheck from './LengthCheck.jsx';
import { probeLength, lengthIssue } from '../utils/mediaLength.js';

// What a topic can hold. Everything added to one topic is shown together under it, so the student has one place to study that topic.
const KIND = {
  video: { label: 'Video', long: 'Video (YouTube / link)', icon: 'video' },
  material: { label: 'Study PDF', long: 'Study material (PDF)', icon: 'file' },
  note: { label: 'Text notes', long: 'Plain-text notes', icon: 'notes' },
  assignment: { label: 'Assignment', long: 'Assignment', icon: 'clipboard' },
  quiz: { label: 'Quiz', long: 'Quiz (one you created)', icon: 'target' },
};
const BLANK = { video: { title: '', src: '', duration: '' }, material: { title: '', pages: '' }, note: { title: '', body: '' }, assignment: { title: '', body: '' }, quiz: { title: '', testId: '' } };

// "12:30" or "750" -> seconds
const parseDur = (v) => { const s = String(v).trim(); if (/^\d+:\d{1,2}$/.test(s)) { const [m, x] = s.split(':').map(Number); return m * 60 + x; } return Number(s); };

// Add or edit one item of a topic.
function ItemForm({ kind, initial, onSave, onCancel, quizzes, courseId }) {
  const [f, setF] = useState(initial);
  const [busy, setBusy] = useState(false);
  const [probe, setProbe] = useState(null); // null | 'busy' | { real }
  const set = (k, v) => setF((s) => ({ ...s, [k]: v }));
  const checkLength = async () => {
    if (!f.src.trim()) return;
    setProbe('busy');
    const real = await probeLength(f.src.trim());
    setProbe({ real });
    if (real && !String(f.duration).trim()) set('duration', fmt(real)); // an empty duration is filled in with the real length
  };
  const submit = async (e) => {
    e.preventDefault(); setBusy(true);
    try { await onSave({ kind, ...f, duration: kind === 'video' ? parseDur(f.duration) : undefined }); } finally { setBusy(false); }
  };
  const mine = (quizzes || []).filter((q) => q.courseId === courseId), others = (quizzes || []).filter((q) => q.courseId !== courseId);
  return (
    <form onSubmit={submit} className="clay pad unfold" style={{ display: 'grid', gap: 12, background: 'var(--surface-2)' }}>
      <b><Icon name={KIND[kind].icon} /> {initial.id ? 'Edit' : 'Add'} {KIND[kind].long.toLowerCase()}</b>
      <div className="form-grid">
        {kind === 'quiz' ? (
          <>
            <label className="field span2"><span>Quiz</span>
              <div className="input-wrap"><select value={f.testId} onChange={(e) => { const q = (quizzes || []).find((x) => x.id === e.target.value); setF((s) => ({ ...s, testId: e.target.value, title: s.title || (q ? q.title : '') })); }} required>
                <option value="">Choose one of your quizzes…</option>
                {mine.length > 0 && <optgroup label="This course">{mine.map((q) => <option key={q.id} value={q.id}>{q.title} · {q.questionCount} questions</option>)}</optgroup>}
                {others.length > 0 && <optgroup label="My other courses">{others.map((q) => <option key={q.id} value={q.id}>{q.title} · {q.course}</option>)}</optgroup>}
              </select></div>
              <small className="hint">{(quizzes || []).length ? 'Students open the quiz from this topic (the normal proctored exam) and come back here afterwards. Submitting it completes this item.' : 'You have no quiz yet. Create one under Quizzes & Exams first.'}</small></label>
            <label className="field span2"><span>Label shown to students (optional)</span><div className="input-wrap"><input value={f.title} onChange={(e) => set('title', e.target.value)} placeholder="Defaults to the quiz name" /></div></label>
          </>
        ) : (
          <label className="field span2"><span>Title</span><div className="input-wrap"><input value={f.title} onChange={(e) => set('title', e.target.value)} required placeholder={kind === 'video' ? 'e.g. How the interpreter runs a script' : ''} /></div></label>
        )}
        {kind === 'video' && <>
          <label className="field"><span>YouTube link (or https video file)</span><div className="input-wrap"><Icon name="video" /><input value={f.src} onChange={(e) => { set('src', e.target.value); setProbe(null); }} onBlur={() => { if (probe === null) checkLength(); }} placeholder="https://www.youtube.com/watch?v=…" required /></div></label>
          <label className="field"><span>Duration (mm:ss or seconds)</span><div className="input-wrap"><Icon name="clock" /><input value={f.duration} onChange={(e) => set('duration', e.target.value)} placeholder="12:30" required /></div>
            <small className="muted">Students must verifiably watch the global threshold (set by the admin) of this length.</small></label>
          <div className="field span2" aria-live="polite">
            <span className="row gap" style={{ alignItems: 'center', flexWrap: 'wrap' }}>
              <button type="button" className="btn btn-sm" disabled={probe === 'busy' || !f.src.trim()} onClick={checkLength}><Icon name="clock" /> Check real length</button>
              {probe === 'busy' && <small className="muted">Reading the video…</small>}
              {probe && probe !== 'busy' && (probe.real
                ? (() => { const issue = lengthIssue(parseDur(f.duration), probe.real); return issue
                  ? <><small className="err">Real length is <b>{fmt(probe.real)}</b>, but the duration is {fmt(parseDur(f.duration) || 0)}. {issue === 'long' ? 'Students can never finish it: they would have to watch more than the video lasts.' : 'Students could stop before the end.'}</small><button type="button" className="btn btn-sm btn-primary" onClick={() => set('duration', fmt(probe.real))}>Use {fmt(probe.real)}</button></>
                  : <small className="muted">Real length <b>{fmt(probe.real)}</b>: matches.</small>; })()
                : <small className="muted">Could not read the length (offline, private or blocked video). Enter it from the video itself.</small>)}
            </span>
          </div>
        </>}
        {kind === 'material' && <label className="field"><span>Pages (optional)</span><div className="input-wrap"><input inputMode="numeric" value={f.pages ?? ''} onChange={(e) => set('pages', e.target.value.replace(/\D/g, ''))} /></div><small className="muted">Upload the PDF after saving.</small></label>}
        {(kind === 'note' || kind === 'assignment') && <label className="field span2"><span>{kind === 'note' ? 'Notes' : 'Assignment brief'}</span><textarea rows={6} value={f.body || ''} onChange={(e) => set('body', e.target.value)} required /></label>}
      </div>
      <div className="row gap end"><button type="button" className="btn btn-sm" onClick={onCancel}>Cancel</button><button className="btn btn-primary btn-sm" disabled={busy || (kind === 'quiz' && !f.testId)}><Icon name="save" /> Save</button></div>
    </form>
  );
}

function CourseEditor({ id }) {
  const { toast, modal } = useUI();
  const [data, setData] = useState(null);
  const [quizzes, setQuizzes] = useState([]);
  const [addingTopic, setAddingTopic] = useState(null); // unit id that is getting a new topic
  const [topicTitle, setTopicTitle] = useState('');
  const [adding, setAdding] = useState(null);           // { topicId, kind }
  const [editing, setEditing] = useState(null);         // item id
  const [unitTitle, setUnitTitle] = useState('');

  const load = useCallback(() => api.get(`/author/courses/${id}`).then(setData).catch((e) => toast(e.message, 'warn')), [id]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { load(); api.get('/author/tests').then((d) => setQuizzes(d.tests)).catch(() => {}); }, [load]);
  if (!data) return <div className="page"><Loader label="Loading…" /></div>;

  const run = async (fn, ok) => { try { await fn(); if (ok) toast(ok, 'success'); await load(); } catch (e) { toast(e.message, 'warn'); } };
  const confirmDel = (what, fn, extra = 'This also removes every student\'s progress on it.') => modal({ title: `Delete ${what}?`, body: <p>{extra} It cannot be undone.</p>, tone: 'danger',
    actions: [{ label: 'Cancel', onClick: (c) => c() }, { label: 'Delete', cls: 'btn-primary', onClick: (c) => { c(); fn(); } }] });
  const setPublished = (on) => run(() => api.put(`/author/courses/${id}/publish`, { published: on }), on ? 'Published — students of every department can now find and enrol in it' : 'Unpublished — hidden from the catalogue (enrolled students keep access)');
  const upload = (item, file) => run(async () => { await uploadRaw('PUT', `/author/items/${item.id}/file`, file, 'application/pdf', { 'X-File-Name': encodeURIComponent(file.name) }); }, 'PDF uploaded');
  const detail = (i) => [i.kind === 'video' ? fmt(i.duration) : null, i.kind === 'material' && i.pages ? `${i.pages} pages` : null, i.fileName, i.kind === 'quiz' ? (i.quizTitle || 'quiz') : null, (i.kind === 'note' || i.kind === 'assignment') && i.body ? `${i.body.slice(0, 60)}${i.body.length > 60 ? '…' : ''}` : null].filter(Boolean).join(' · ');

  return (
    <div className="page">
      <Link className="back" to="/studio"><Icon name="arrowL" /> All my courses</Link>
      <header className="course-hero clay" style={{ '--h1': data.course.hue[0], '--h2': data.course.hue[1] }}>
        <span className="ch-glyph">{data.course.glyph}</span>
        <div className="ch-info"><span className="eyebrow light">{data.course.code} · {data.course.department}</span><h1 className="display">{data.course.title}</h1></div>
      </header>

      <section className="clay pad" style={{ display: 'grid', gap: 10 }}>
        <div className="row gap" style={{ alignItems: 'center' }}>
          <h3 className="grow" style={{ margin: 0 }}>Publish this course {data.course.published ? <span className="chip chip-green">Published</span> : <span className="chip chip-amber">Draft</span>}</h3>
          <button className={data.course.published ? 'btn' : 'btn btn-primary'} onClick={() => setPublished(!data.course.published)}><Icon name={data.course.published ? 'eyeOff' : 'zap'} /> {data.course.published ? 'Unpublish' : 'Publish'}</button>
        </div>
        <p className="muted small">A published course appears in the catalogue of every student, of any department, who can then enrol in it. You see their progress under <b>My Students → Course scholars</b>. Unpublishing hides it from the catalogue but keeps the access of students already enrolled.</p>
      </section>

      <LengthCheck units={data.units} onFixed={load} />

      <OutlineImport courseId={id} courseTitle={data.course.title} units={data.units} onDone={load} />

      {data.units.map((u, ui) => (
        <section key={u.id} className="clay pad" style={{ display: 'grid', gap: 12 }}>
          <div className="row gap">
            <h3 className="grow">Unit {ui + 1}: <input className="mono" style={{ font: 'inherit', fontWeight: 700, border: 0, background: 'transparent', color: 'inherit', width: 'min(100%, 28ch)' }} defaultValue={u.title} onBlur={(e) => e.target.value.trim() && e.target.value !== u.title && run(() => api.put(`/author/units/${u.id}`, { title: e.target.value }))} aria-label="Unit title" /></h3>
            <button className="btn btn-sm" disabled={ui === 0} onClick={() => run(() => api.post(`/author/units/${u.id}/move`, { dir: -1 }))} aria-label="Move unit up"><Icon name="chevU" /></button>
            <button className="btn btn-sm" disabled={ui === data.units.length - 1} onClick={() => run(() => api.post(`/author/units/${u.id}/move`, { dir: 1 }))} aria-label="Move unit down"><Icon name="chevD" /></button>
            <button className="btn btn-sm" onClick={() => confirmDel(`unit “${u.title}”`, () => run(() => api.del(`/author/units/${u.id}`), 'Unit deleted'))}>Delete</button>
          </div>

          {u.topics.map((t, ti) => (
            <div key={t.id} className="topic-edit">
              <div className="row gap" style={{ alignItems: 'center' }}>
                <span className="t-no">{ti + 1}</span>
                <input className="topic-title-input grow" defaultValue={t.title} aria-label="Topic title" onBlur={(e) => e.target.value.trim() && e.target.value !== t.title && run(() => api.put(`/author/topics/${t.id}`, { title: e.target.value }), 'Topic renamed')} />
                <button className="btn btn-sm" disabled={ti === 0} onClick={() => run(() => api.post(`/author/topics/${t.id}/move`, { dir: -1 }))} aria-label="Move topic up"><Icon name="chevU" /></button>
                <button className="btn btn-sm" disabled={ti === u.topics.length - 1} onClick={() => run(() => api.post(`/author/topics/${t.id}/move`, { dir: 1 }))} aria-label="Move topic down"><Icon name="chevD" /></button>
                <button className="btn btn-sm" onClick={() => confirmDel(`topic “${t.title}” and everything in it`, () => run(() => api.del(`/author/topics/${t.id}`), 'Topic deleted'))}>Delete topic</button>
              </div>

              <div className="items-edit">
                {t.items.map((it, ii) => (
                  editing === it.id ? (
                    <ItemForm key={it.id} kind={it.kind} courseId={id} quizzes={quizzes} initial={{ id: it.id, title: it.title, src: it.src || '', duration: it.duration ? fmt(it.duration) : '', pages: it.pages ?? '', body: it.body || '', testId: it.testId || '' }}
                      onCancel={() => setEditing(null)} onSave={(f) => run(() => api.put(`/author/items/${it.id}`, f).then(() => setEditing(null)), 'Saved')} />
                  ) : (
                    <div key={it.id} className="item-row">
                      <span className={`t-ico ${it.kind}`}><Icon name={KIND[it.kind].icon} /></span>
                      <span className="grow" style={{ minWidth: 0 }}><b>{it.title}</b><br /><small className="muted">{KIND[it.kind].label}{detail(it) ? ` · ${detail(it)}` : ''}</small></span>
                      {(it.kind === 'material' || it.kind === 'assignment') && (
                        <label className="btn btn-sm" style={{ cursor: 'pointer' }}><Icon name="upload" /> {it.hasFile ? 'Replace PDF' : 'Upload PDF'}
                          <input type="file" accept="application/pdf" hidden onChange={(e) => e.target.files[0] && upload(it, e.target.files[0])} /></label>)}
                      <button className="btn btn-sm" disabled={ii === 0} onClick={() => run(() => api.post(`/author/items/${it.id}/move`, { dir: -1 }))} aria-label="Move up"><Icon name="chevU" /></button>
                      <button className="btn btn-sm" disabled={ii === t.items.length - 1} onClick={() => run(() => api.post(`/author/items/${it.id}/move`, { dir: 1 }))} aria-label="Move down"><Icon name="chevD" /></button>
                      <button className="btn btn-sm" onClick={() => { setEditing(it.id); setAdding(null); }}>Edit</button>
                      <button className="btn btn-sm" onClick={() => confirmDel(`“${it.title}”`, () => run(() => api.del(`/author/items/${it.id}`), 'Removed'))}><Icon name="trash" /></button>
                    </div>
                  )
                ))}
                {!t.items.length && <p className="muted small" style={{ margin: 0 }}>Nothing in this topic yet — add a video, study material, notes, an assignment or a quiz below.</p>}
              </div>

              {adding?.topicId === t.id
                ? <ItemForm key={adding.kind} kind={adding.kind} courseId={id} quizzes={quizzes} initial={BLANK[adding.kind]} onCancel={() => setAdding(null)} onSave={(f) => run(() => api.post(`/author/topics/${t.id}/items`, f).then(() => setAdding(null)), 'Added to the topic')} />
                : (
                  <div className="add-bar"><span className="muted small">Add to this topic:</span>
                    {Object.entries(KIND).map(([k, v]) => <button key={k} type="button" className="btn btn-sm" onClick={() => { setAdding({ topicId: t.id, kind: k }); setEditing(null); }}><Icon name={v.icon} /> {v.label}</button>)}
                  </div>
                )}
            </div>
          ))}

          {addingTopic === u.id ? (
            <form className="row gap unfold" onSubmit={(e) => { e.preventDefault(); run(() => api.post(`/author/units/${u.id}/topics`, { title: topicTitle }).then(() => { setAddingTopic(null); setTopicTitle(''); }), 'Topic added — now add its videos, notes, PDFs or quiz'); }}>
              <label className="field grow" style={{ minWidth: 220 }}><span>Topic title</span><div className="input-wrap"><input autoFocus value={topicTitle} onChange={(e) => setTopicTitle(e.target.value)} placeholder="e.g. Interpreter working" required /></div></label>
              <button type="button" className="btn btn-sm" style={{ alignSelf: 'end' }} onClick={() => setAddingTopic(null)}>Cancel</button>
              <button className="btn btn-primary btn-sm" style={{ alignSelf: 'end' }}>Add topic</button>
            </form>
          ) : <div><button className="btn btn-sm" onClick={() => { setAddingTopic(u.id); setTopicTitle(''); }}><Icon name="sparkles" /> Add topic</button></div>}
        </section>
      ))}

      <section className="clay pad">
        <form className="row gap" onSubmit={(e) => { e.preventDefault(); run(() => api.post(`/author/courses/${id}/units`, { title: unitTitle }).then(() => setUnitTitle('')), 'Unit added'); }}>
          <label className="field grow" style={{ minWidth: 220 }}><span>New unit title</span><div className="input-wrap"><input value={unitTitle} onChange={(e) => setUnitTitle(e.target.value)} required /></div></label>
          <button className="btn btn-primary" style={{ alignSelf: 'end' }}><Icon name="sparkles" /> Add unit</button>
        </form>
      </section>
    </div>
  );
}

function CourseList() {
  const { toast } = useUI();
  const navigate = useNavigate();
  const [courses, setCourses] = useState(null);
  const load = useCallback(() => api.get('/author/courses').then((d) => setCourses(d.courses)).catch((e) => toast(e.message, 'warn')), []); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { load(); }, [load]);

  return (
    <div className="page">
      <header className="page-head"><div><span className="eyebrow">Faculty</span><h1 className="display">Course Studio</h1><p className="muted">Build each subject as units and topics. Every topic can hold videos, study PDFs, notes, assignments and a quiz together. Publish a subject so students of any department can enrol.</p></div></header>
      {!courses ? <Loader inline label="Loading…" /> : (
        <div className="course-grid">
          {courses.map((c) => (
            <article key={c.id} className="course-card clay" tabIndex={0} role="link" aria-label={c.title} onClick={() => navigate(`/studio/${c.id}`)} onKeyDown={(e) => e.key === 'Enter' && navigate(`/studio/${c.id}`)}>
              <div className="cc-cover" style={{ '--h1': c.hue1, '--h2': c.hue2 }}><span className="cc-glyph">{c.glyph}</span><span className="cc-code">{c.code}</span><span className="cc-dept">{c.department}</span></div>
              <div className="cc-body"><h3>{c.title}</h3>
                <div className="cc-stats"><span><Icon name="layers" /><b>{c.units}</b> units</span><span><Icon name="file" /><b>{c.topics}</b> topics</span><span><Icon name="users" /><b>{c.students}</b> enrolled</span></div>
                <p className="muted small">{c.published ? 'Published — open for enrolment' : 'Draft — not visible to students yet'}</p></div>
            </article>
          ))}
          {!courses.length && <p className="muted">No subjects are assigned to you yet. Your HOD assigns subjects to faculty — contact them to get started.</p>}
        </div>
      )}
    </div>
  );
}

export default function Studio() {
  const { id } = useParams();
  return id ? <CourseEditor key={id} id={id} /> : <CourseList />;
}
