import Loader from '../components/Loader.jsx';
import { useCallback, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Link, useNavigate, useParams } from 'react-router-dom';
import Icon from '../components/Icon.jsx';
import MoreMenu from '../components/MoreMenu.jsx';
import { api, uploadRaw } from '../api/client.js';
import { useUI } from '../context/UIContext.jsx';
import { fmt, parseDuration } from '../utils/format.js';
import OutlineImport from './OutlineImport.jsx';
import LengthCheck from './LengthCheck.jsx';
import { probeLength, lengthIssue } from '../utils/mediaLength.js';
import { youtubeId } from '../utils/youtube.js';

// What a topic can hold. Everything added to one topic is shown together under it, so the student has one place to study that topic.
const KIND = {
  video: { label: 'Video', long: 'Video (YouTube / link)', icon: 'video', hint: 'A YouTube link or a video file' },
  material: { label: 'Study PDF', long: 'Study material (PDF)', icon: 'file', hint: 'A PDF students read' },
  note: { label: 'Text notes', long: 'Plain-text notes', icon: 'notes', hint: 'Notes you type here' },
  assignment: { label: 'Assignment', long: 'Assignment', icon: 'clipboard', hint: 'Work students hand in' },
  quiz: { label: 'Quiz', long: 'Quiz (one you created)', icon: 'target', hint: 'One of the quizzes you made' },
};
const hasPdf = (it) => it.kind === 'material' || it.kind === 'assignment';

// "+ Add item": the five kinds, as a sheet from the bottom on a phone and a small panel on a PC
function AddPicker({ topic, onPick, onClose }) {
  const box = useRef(null);
  const close = useRef(onClose);
  close.current = onClose;
  useEffect(() => {
    const back = document.activeElement; // focus goes back to "+ Add item" when the picker closes
    box.current?.querySelector('.ap-kind')?.focus();
    const esc = (e) => { if (e.key === 'Escape') close.current(); };
    document.addEventListener('keydown', esc);
    return () => { document.removeEventListener('keydown', esc); if (back?.isConnected) back.focus(); };
  }, []);
  const keys = (e) => { // arrow keys move through the five choices
    const all = [...box.current.querySelectorAll('.ap-kind')], i = all.indexOf(document.activeElement);
    const to = { ArrowDown: i + 1, ArrowRight: i + 1, ArrowUp: i - 1, ArrowLeft: i - 1, Home: 0, End: all.length - 1 }[e.key];
    if (to === undefined || i < 0) return;
    e.preventDefault(); all[(to + all.length) % all.length].focus();
  };
  return createPortal(
    <div className="ap-scrim" onPointerDown={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <div className="ap-sheet" role="dialog" aria-modal="true" aria-label={`Add to ${topic.title}`} ref={box} onKeyDown={keys}>
        <span className="ap-grab" aria-hidden="true" />
        <div className="row gap" style={{ alignItems: 'center' }}><b className="grow" style={{ minWidth: 0, overflowWrap: 'anywhere' }}>Add to “{topic.title}”</b><button type="button" className="btn btn-sm mm-dots" aria-label="Close" onClick={onClose}><Icon name="x" /></button></div>
        <div className="ap-kinds">
          {Object.entries(KIND).map(([k, v]) => (
            <button key={k} type="button" className="ap-kind" onClick={() => onPick(k)}><span className={`t-ico ${k}`}><Icon name={v.icon} /></span><span><b>{v.label}</b><small>{v.hint}</small></span></button>
          ))}
        </div>
      </div>
    </div>,
    document.body,
  );
}
const BLANK = { video: { title: '', src: '', duration: '' }, material: { title: '', pages: '' }, note: { title: '', body: '' }, assignment: { title: '', body: '' }, quiz: { title: '', testId: '' } };

const parseDur = parseDuration; // "4:26:52", "12:30" or "750" -> seconds
const isLink = (s) => /^https?:\/\/\S+\.\S+/.test(String(s).trim());

// Add or edit one item of a topic.
function ItemForm({ kind, initial, onSave, onCancel, quizzes, courseId }) {
  const [f, setF] = useState(initial);
  const [busy, setBusy] = useState(false);
  // A video's length is read from the video itself (YouTube player or the file, in this browser) as soon as the link is in; it is typed only when it cannot be read.
  // null = not read (an existing video keeps its saved length) | 'busy' | { real, was } | { fail: true }
  const [probe, setProbe] = useState(null);
  const seq = useRef(0);
  const cur = useRef(f); cur.current = f;
  const set = (k, v) => setF((s) => ({ ...s, [k]: v }));
  const readLength = async (src) => {
    const id = ++seq.current;
    setProbe('busy');
    const real = await probeLength(src.trim());
    if (id !== seq.current) return; // the link changed while this one was being read
    if (!real) { setProbe({ fail: true }); if (src.trim() !== String(initial.src || '').trim()) set('duration', ''); return; } // a new link: the old length does not belong to it
    setProbe({ real, was: parseDur(cur.current.duration) || null });
    set('duration', fmt(real));
  };
  // a new link (pasted or typed) is read after a short pause; the saved link of a video being edited is not read again unless asked
  useEffect(() => {
    if (kind !== 'video') return undefined;
    const src = String(f.src || '').trim();
    if (!isLink(src) || (initial.id && src === String(initial.src || '').trim())) { seq.current++; setProbe(null); return undefined; }
    const t = setTimeout(() => readLength(src), 600);
    return () => clearTimeout(t);
  }, [f.src]); // eslint-disable-line react-hooks/exhaustive-deps
  const lengthOk = kind !== 'video' || (probe !== 'busy' && parseDur(f.duration) > 0);
  const submit = async (e) => {
    e.preventDefault(); setBusy(true);
    try { await onSave({ kind, ...f, duration: kind === 'video' ? parseDur(f.duration) : undefined }); } finally { setBusy(false); }
  };
  const mine = (quizzes || []).filter((q) => q.courseId === courseId), others = (quizzes || []).filter((q) => q.courseId !== courseId);
  return (
    <form onSubmit={submit} className="clay pad unfold" style={{ display: 'grid', gap: 12, background: 'var(--surface-2)' }}>
      <b><Icon name={KIND[kind].icon} /> {initial.id ? 'Edit' : 'Add'} {KIND[kind].long[0].toLowerCase() + KIND[kind].long.slice(1)}</b>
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
          <label className="field span2"><span>YouTube link (or https video file)</span><div className="input-wrap"><Icon name="video" /><input value={f.src} onChange={(e) => set('src', e.target.value)} placeholder="Paste the link here: https://www.youtube.com/watch?v=…" required /></div></label>
          <div className="field span2" aria-live="polite">
            {probe === 'busy' ? <div className="vl-read busy"><span className="vl-spin" aria-hidden="true" />Reading the length from {youtubeId(f.src) ? 'YouTube' : 'the video'}…</div>
              : probe && probe.real ? <div className="vl-read ok"><Icon name="check" /> <span>Length <b>{fmt(probe.real)}</b>, read from {youtubeId(f.src) ? 'YouTube' : 'the video'}{probe.was && lengthIssue(probe.was, probe.real) ? <> (it was {fmt(probe.was)})</> : null}</span></div>
              : probe && probe.fail ? <div className="vl-read no"><Icon name="alert" /> <span>Could not read this video’s length (private, removed, or YouTube is blocked on this network). Type it from the video.</span></div>
              : initial.id && parseDur(f.duration) > 0 ? <div className="vl-read"><Icon name="clock" /> <span>Length <b>{fmt(parseDur(f.duration))}</b></span><button type="button" className="btn btn-sm" onClick={() => readLength(f.src)}>Check again</button></div>
              : <div className="vl-read"><Icon name="clock" /> <span className="muted">Paste the link: the length is read for you.</span></div>}
          </div>
          {probe && probe.fail && (
            <label className="field"><span>Length (mm:ss or h:mm:ss)</span><div className="input-wrap"><Icon name="clock" /><input value={f.duration} onChange={(e) => set('duration', e.target.value)} placeholder="12:30" required autoFocus /></div>
              <small className="muted">Students must watch the admin’s share of this length.</small>
              <button type="button" className="btn btn-sm" style={{ justifySelf: 'start' }} onClick={() => readLength(f.src)}>Try reading again</button></label>
          )}
        </>}
        {kind === 'material' && <label className="field"><span>Pages (optional)</span><div className="input-wrap"><input inputMode="numeric" value={f.pages ?? ''} onChange={(e) => set('pages', e.target.value.replace(/\D/g, ''))} /></div><small className="muted">Upload the PDF after saving.</small></label>}
        {(kind === 'note' || kind === 'assignment') && <label className="field span2"><span>{kind === 'note' ? 'Notes' : 'Assignment brief'}</span><textarea rows={6} value={f.body || ''} onChange={(e) => set('body', e.target.value)} required /></label>}
      </div>
      <div className="row gap end"><button type="button" className="btn btn-sm" onClick={onCancel}>Cancel</button><button className="btn btn-primary btn-sm" disabled={busy || (kind === 'quiz' && !f.testId) || !lengthOk}><Icon name="save" /> Save</button></div>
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
  const [picking, setPicking] = useState(null);         // topic whose "+ Add item" picker is open
  const [unitTitle, setUnitTitle] = useState('');
  const fileIn = useRef(null), fileFor = useRef(null);  // one hidden file box for every "Upload / Replace PDF"

  const load = useCallback(() => api.get(`/author/courses/${id}`).then(setData).catch((e) => toast(e.message, 'warn')), [id]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { load(); api.get('/author/tests').then((d) => setQuizzes(d.tests)).catch(() => {}); }, [load]);
  if (!data) return <div className="page"><Loader label="Loading…" /></div>;

  const run = async (fn, ok) => { try { await fn(); if (ok) toast(ok, 'success'); await load(); } catch (e) { toast(e.message, 'warn'); } };
  const confirmDel = (what, fn, extra = 'This also removes every student\'s progress on it.') => modal({ title: `Delete ${what}?`, body: <p>{extra} It cannot be undone.</p>, tone: 'danger',
    actions: [{ label: 'Cancel', onClick: (c) => c() }, { label: 'Delete', cls: 'btn-primary', onClick: (c) => { c(); fn(); } }] });
  const setPublished = (on) => run(() => api.put(`/author/courses/${id}/publish`, { published: on }), on ? 'Published — students of every department can now find and enrol in it' : 'Unpublished — hidden from the catalogue (enrolled students keep access)');
  const upload = (item, file) => run(async () => { await uploadRaw('PUT', `/author/items/${item.id}/file`, file, 'application/pdf', { 'X-File-Name': encodeURIComponent(file.name) }); }, 'PDF uploaded');
  const pickPdf = (item) => { fileFor.current = item; fileIn.current.value = ''; fileIn.current.click(); };
  const move = (what, x, dir) => run(() => api.post(`/author/${what}/${x.id}/move`, { dir }));
  const edit = (it) => { setEditing(it.id); setAdding(null); };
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
            <MoreMenu label={`Unit ${ui + 1} actions`} items={[
              ['Move up', 'chevU', () => move('units', u, -1), false, ui === 0],
              ['Move down', 'chevD', () => move('units', u, 1), false, ui === data.units.length - 1],
              ['Delete unit…', 'trash', () => confirmDel(`unit “${u.title}”`, () => run(() => api.del(`/author/units/${u.id}`), 'Unit deleted')), true],
            ]} />
          </div>

          {u.topics.map((t, ti) => (
            <div key={t.id} className="topic-edit">
              <div className="row gap" style={{ alignItems: 'center' }}>
                <span className="t-no">{ti + 1}</span>
                <input className="topic-title-input grow" defaultValue={t.title} aria-label="Topic title" onBlur={(e) => e.target.value.trim() && e.target.value !== t.title && run(() => api.put(`/author/topics/${t.id}`, { title: e.target.value }), 'Topic renamed')} />
                <MoreMenu label={`Topic “${t.title}” actions`} items={[
                  ['Move up', 'chevU', () => move('topics', t, -1), false, ti === 0],
                  ['Move down', 'chevD', () => move('topics', t, 1), false, ti === u.topics.length - 1],
                  ['Delete topic…', 'trash', () => confirmDel(`topic “${t.title}” and everything in it`, () => run(() => api.del(`/author/topics/${t.id}`), 'Topic deleted')), true],
                ]} />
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
                      <span className="ir-acts">
                      {hasPdf(it) && !it.hasFile
                        ? <button type="button" className="btn btn-sm btn-primary ir-main" onClick={() => pickPdf(it)}><Icon name="upload" /> Upload PDF</button>
                        : <button type="button" className="btn btn-sm ir-main ir-edit" onClick={() => edit(it)} aria-label={`Edit ${it.title}`}><Icon name="pencil" /><span className="ir-word"> Edit</span></button>}
                      <MoreMenu label={`More for ${it.title}`} items={[
                        hasPdf(it) && !it.hasFile && ['Edit', 'pencil', () => edit(it)],
                        hasPdf(it) && it.hasFile && ['Replace PDF', 'upload', () => pickPdf(it)],
                        ['Move up', 'chevU', () => move('items', it, -1), false, ii === 0],
                        ['Move down', 'chevD', () => move('items', it, 1), false, ii === t.items.length - 1],
                        ['Remove…', 'trash', () => confirmDel(`“${it.title}”`, () => run(() => api.del(`/author/items/${it.id}`), 'Removed')), true],
                      ]} />
                      </span>
                    </div>
                  )
                ))}
                {!t.items.length && <p className="muted small" style={{ margin: 0 }}>Nothing in this topic yet. Press + Add item for a video, study PDF, notes, an assignment or a quiz.</p>}
              </div>

              {adding?.topicId === t.id
                ? <ItemForm key={adding.kind} kind={adding.kind} courseId={id} quizzes={quizzes} initial={BLANK[adding.kind]} onCancel={() => setAdding(null)} onSave={(f) => run(() => api.post(`/author/topics/${t.id}/items`, f).then(() => setAdding(null)), 'Added to the topic')} />
                : <button type="button" className="add-one" aria-haspopup="dialog" onClick={() => setPicking(t)}><Icon name="plus" /> Add item</button>}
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

      <input ref={fileIn} type="file" accept="application/pdf" hidden onChange={(e) => e.target.files[0] && fileFor.current && upload(fileFor.current, e.target.files[0])} />
      {picking && <AddPicker topic={picking} onClose={() => setPicking(null)} onPick={(k) => { setAdding({ topicId: picking.id, kind: k }); setEditing(null); setPicking(null); }} />}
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
