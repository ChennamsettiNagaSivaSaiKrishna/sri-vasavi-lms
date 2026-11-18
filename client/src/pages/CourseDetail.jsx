import Loader from '../components/Loader.jsx';
import { useEffect, useRef, useState } from 'react';
import { Link, Navigate, useNavigate, useParams } from 'react-router-dom';
import Icon from '../components/Icon.jsx';
import Badge from '../components/Badge.jsx';
import Ring from '../components/Ring.jsx';
import VideoPlayer from '../components/VideoPlayer.jsx';
import { useApi } from '../hooks/useApi.js';
import { useAuth } from '../context/AuthContext.jsx';
import { useUI } from '../context/UIContext.jsx';
import { api, fetchBlob } from '../api/client.js';
import { fmt } from '../utils/format.js';
import { downloadCertificate, downloadText } from '../utils/certificate.js';

const openKey = (id) => `veda.open.${id}`;
const readOpen = (id) => { try { const v = localStorage.getItem(openKey(id)); return v == null ? null : JSON.parse(v); } catch { return null; } };
const writeOpen = (id, v) => { try { localStorage.setItem(openKey(id), JSON.stringify(v)); } catch { /* storage unavailable */ } };

const LABELS = { material: ['Study material', 'Mark as studied', 'Studied'], note: ['Notes', 'Mark as studied', 'Studied'], assignment: ['Assignment', 'Mark as submitted', 'Submitted'] };
const KIND = { video: ['Video', 'video'], material: ['Study PDF', 'file'], note: ['Notes', 'notes'], assignment: ['Assignment', 'clipboard'], quiz: ['Quiz', 'target'] };
const when = (ms) => new Date(ms).toLocaleString('en-IN', { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' });

// Study material (PDF), plain-text notes and assignments: read / download, then confirm to record completion.
function Reading({ course, item, onStudied }) {
  const [busy, setBusy] = useState(false);
  const { toast } = useUI();
  const [kind, cta, doneLabel] = LABELS[item.kind];
  const confirm = async () => {
    setBusy(true);
    try { await api.post(`/items/${item.id}/complete`); toast(`“${item.title}” marked as ${doneLabel.toLowerCase()}`, 'success'); onStudied(); } catch (e) { toast(e.message, 'warn'); } finally { setBusy(false); }
  };
  const download = async () => {
    try {
      const blob = await fetchBlob(`/items/${item.id}/file`);
      const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = item.fileName || `${item.title}.pdf`; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 1500);
    } catch (e) { toast(e.message, 'warn'); }
  };
  const placeholder = () => downloadText(`${item.title.replace(/[^\w]+/g, '_')}.txt`,
    `${course.title}
${item.title}

Prepared by ${course.instructor}, Department of ${course.department}.

(The faculty member has not uploaded a PDF for this item yet.)
`);
  return (
    <div className="material">
      <div className="mat-doc"><Icon name="file" /><div><b>{item.title}</b><small>{kind}{item.pages ? ` · ${item.pages} pages` : ''} · by {course.instructor}</small></div></div>
      {item.body && <p style={{ whiteSpace: 'pre-wrap', margin: '10px 0' }}>{item.body}</p>}
      {!item.body && <p className="muted">Read through the material, then confirm to record it towards completion.</p>}
      <div className="row gap">
        {(item.kind !== 'note') && <button className="btn" onClick={item.hasFile ? download : placeholder}><Icon name="download" /> {item.hasFile ? 'Download PDF' : 'Download'}</button>}
        <button className="btn btn-primary" disabled={item.done || busy} onClick={confirm}><Icon name="check" /> {item.done ? doneLabel : cta}</button>
      </div>
    </div>
  );
}

// A quiz the faculty placed inside the topic. It is taken in the normal proctored exam screen; submitting it completes this item and the
// exam screen offers a way back to this course.
function QuizCard({ item, courseId }) {
  const navigate = useNavigate();
  const q = item.quiz;
  if (!q) return <p className="muted">This quiz is no longer available.</p>;
  const go = () => navigate(`/exam/${item.testId}`, { state: { from: `/course/${courseId}` } });
  return (
    <div className="quiz-card">
      <div className="tc-meta"><span><Icon name="clock" /> {fmt(q.durationSec)}</span><span><Icon name="target" /> {q.marks} marks</span>{q.closesAt ? <span><Icon name="lock" /> {q.closed ? 'Closed' : 'Closes'} {when(q.closesAt)}</span> : null}</div>
      <p className="muted small" style={{ margin: '8px 0' }}>{item.done ? 'You have submitted this quiz.' : q.closed ? 'The deadline for this quiz has passed.' : q.status === 'draft' ? 'This quiz has not been published yet.' : q.status === 'upcoming' ? 'This quiz is not open yet.' : 'You will take it in the proctored exam window (webcam check) and return here afterwards.'}</p>
      {item.done
        ? <button className="btn" onClick={go}><Icon name="check" /> See my result</button>
        : <button className="btn btn-primary" disabled={q.closed || q.status !== 'live'} onClick={go}><Icon name="shield" /> {q.closed ? 'Closed' : q.status === 'draft' ? 'Not published yet' : q.status !== 'live' ? 'Not open yet' : 'Start quiz'}</button>}
    </div>
  );
}

// "How was this topic?": stars and an optional "what confused you". The faculty sees the answers without names.
function TopicFeedback({ topic, saved, onSaved }) {
  const { toast } = useUI();
  const [rating, setRating] = useState(saved?.rating || 0);
  const [text, setText] = useState(saved?.confused || '');
  const [busy, setBusy] = useState(false);
  const changed = rating !== (saved?.rating || 0) || text.trim() !== (saved?.confused || '');
  const send = async () => {
    setBusy(true);
    try { const r = await api.post(`/topics/${topic.id}/feedback`, { rating, confused: text.trim() }); onSaved(r); toast('Thanks — your feedback reaches your faculty without your name', 'success'); } catch (e) { toast(e.message, 'warn'); } finally { setBusy(false); }
  };
  return (
    <div className="fb-box">
      <b>How was this topic?</b>
      <div className="fb-stars" role="radiogroup" aria-label="Rate this topic">
        {[1, 2, 3, 4, 5].map((n) => <button key={n} type="button" role="radio" aria-checked={rating === n} aria-label={`${n} star${n > 1 ? 's' : ''}`} className={n <= rating ? 'on' : ''} onClick={() => setRating(n)}><Icon name="star" /></button>)}
        <span className="muted small">{['Tap a star', 'Hard to follow', 'Needs work', 'Okay', 'Good', 'Excellent'][rating]}</span>
      </div>
      <div className="input-wrap"><input value={text} maxLength={400} onChange={(e) => setText(e.target.value)} placeholder="What confused you? (optional — anonymous)" /></div>
      <div className="row gap"><button className="btn btn-sm btn-primary" disabled={busy || !rating || !changed} onClick={send}>{saved ? 'Update feedback' : 'Send feedback'}</button>{saved && !changed && <span className="muted small"><Icon name="check" /> Sent</span>}</div>
    </div>
  );
}

const summary = (t) => {
  const n = (k) => t.items.filter((i) => i.kind === k).length;
  return [n('video') && `${n('video')} video${n('video') > 1 ? 's' : ''}`, n('material') && `${n('material')} PDF${n('material') > 1 ? 's' : ''}`, n('note') && `${n('note')} note${n('note') > 1 ? 's' : ''}`, n('assignment') && `${n('assignment')} assignment${n('assignment') > 1 ? 's' : ''}`, n('quiz') && `${n('quiz')} quiz${n('quiz') > 1 ? 'zes' : ''}`].filter(Boolean).join(' · ') || 'No content yet';
};

export default function CourseDetail() {
  const { id } = useParams();
  const { user } = useAuth();
  const UNLOCK_AT = user.settings.unitUnlockPct;
  const { toast } = useUI();
  const { data, error, reload } = useApi(`/courses/${id}`);
  const c = data?.course;
  const [openUnit, setOpenUnit] = useState(undefined);
  const [openTopic, setOpenTopic] = useState(null);
  const [openItem, setOpenItem] = useState(null);
  const [fresh, setFresh] = useState(() => new Set());
  // Latest known progress of items opened in this visit. The course data above is only refreshed on completion, so without this a video that is
  // closed and opened again would start from the position it had when the page first loaded.
  const [prog, setProg] = useState({});
  const [fb, setFb] = useState({}); // feedback given in this visit, by topic id
  const prevUnlocked = useRef(null);
  const prevPct = useRef(null);

  // Default open unit: the stored choice, else the first unlocked unit that is not finished.
  useEffect(() => {
    if (!c || openUnit !== undefined) return;
    const stored = readOpen(id);
    setOpenUnit(stored != null ? stored : Math.max(0, c.units.findIndex((u) => u.unlocked && u.pct < 100)));
  }, [c, id, openUnit]);

  // Announce newly unlocked units / course completion after a silent refresh.
  useEffect(() => {
    if (!c) return;
    const unlocked = c.units.map((u) => u.unlocked);
    if (prevUnlocked.current) {
      c.units.forEach((u, i) => {
        if (u.unlocked && !prevUnlocked.current[i]) {
          setFresh((s) => new Set(s).add(i));
          toast(`Unit ${i + 1} unlocked — ${u.title}`, 'success');
        }
      });
    }
    if (prevPct.current !== null && prevPct.current < 100 && c.pct === 100) toast('Course complete! Your certificate is ready.', 'success', 4500);
    prevUnlocked.current = unlocked; prevPct.current = c.pct;
  }, [c]); // eslint-disable-line react-hooks/exhaustive-deps

  if (error?.status === 404) return <Navigate to="/courses" replace />;
  if (!c) return <div className="page"><Link className="back" to="/courses"><Icon name="arrowL" /> All courses</Link>{error ? <p className="err" role="alert">{error.message}</p> : <Loader inline label="Loading course…" />}</div>;

  const refresh = () => reload(true);
  const cert = async () => {
    try { const { certificate } = await api.get(`/courses/${c.id}/certificate`); await downloadCertificate(user, certificate); toast('Certificate downloaded', 'success'); } catch (e) { toast(e.message, 'warn'); }
  };
  // what the student has done in this visit wins over the (older) course data: furthest watched time, and the position where they stopped
  const live = (it) => { const p = prog[it.id]; return p ? { ...it, watched: Math.max(it.watched || 0, p.watched || 0), resume: p.resume ?? it.resume, done: it.done || !!p.done } : it; };
  const remember = (p) => setProg((m) => ({ ...m, [p.id]: { ...m[p.id], ...p } }));
  const closeTopic = () => { setOpenTopic(null); setOpenItem(null); }; // closing a topic stops its video (the player unmounts and saves its position)
  const toggleUnit = (ui) => {
    const u = c.units[ui];
    if (!u.unlocked) { toast(`Unit ${ui + 1} is locked — reach ${UNLOCK_AT}% in Unit ${ui} first`, 'warn'); return; }
    const next = openUnit === ui ? -1 : ui;
    if (openTopic && !openTopic.startsWith(`${next}:`)) closeTopic(); // a collapsed unit must not keep playing
    setOpenUnit(next); writeOpen(id, next);
  };
  const toggleTopic = (key, t, open) => {
    if (open) { closeTopic(); return; }
    setOpenTopic(key);
    const first = t.items.map(live).find((i) => !i.done) || t.items[0];
    setOpenItem(first ? first.id : null);
  };

  return (
    <div className="page">
      <Link className="back" to="/courses"><Icon name="arrowL" /> All courses</Link>
      <header className="course-hero clay" style={{ '--h1': c.hue[0], '--h2': c.hue[1] }}>
        <span className="ch-glyph">{c.glyph}</span>
        <div className="ch-info"><span className="eyebrow light">{c.code} · Dept. of {c.department}</span><h1 className="display">{c.title}</h1><p><Icon name="user" /> {c.instructor}</p></div>
        <div className="ch-prog" id="chProg">
          <span className="big-ring"><Ring pct={c.pct} size={92} stroke={9} color="#fff" /><b>{c.pct}%</b></span>
          <button className={`btn btn-cert light ${c.pct === 100 ? 'unlocked' : ''}`} disabled={c.pct !== 100} onClick={cert}><Icon name={c.pct === 100 ? 'download' : 'lock'} /> Certificate</button>
        </div>
      </header>
      <p className="unlock-note"><Icon name={UNLOCK_AT === 0 ? 'unlock' : 'lock'} /> {UNLOCK_AT === 0 ? <>All units are open: start any unit you like.</> : <>Units unlock in sequence — finish at least <b>{UNLOCK_AT}%</b> of a unit to open the next.</>} A topic is done when everything inside it is done; {user.settings.videoThresholdPct === 0 ? 'a video counts as soon as you play it.' : `videos count only when watched to ${user.settings.videoThresholdPct}% without skipping.`}</p>
      <div className="units" id="units">
        {c.units.map((u, ui) => {
          const isOpen = openUnit === ui && u.unlocked;
          return (
            <section key={u.id} className={`unit clay ${u.unlocked ? '' : 'locked'} ${isOpen ? 'open' : ''} ${fresh.has(ui) ? 'just-unlocked' : ''}`}>
              <button className="unit-head" aria-expanded={isOpen} aria-disabled={u.unlocked ? undefined : 'true'} onClick={() => toggleUnit(ui)}>
                <span className="unit-no">{u.unlocked ? ui + 1 : <Icon name="lock" />}</span>
                <span className="unit-title"><small>Unit {ui + 1}</small><b>{u.title}</b>{!u.unlocked && <em>Complete {UNLOCK_AT}% of Unit {ui} to unlock</em>}</span>
                <span className="unit-meta">{u.topics.length} topics</span>
                <span className="unit-prog"><Ring pct={u.pct} size={40} stroke={4.5} color={u.pct >= UNLOCK_AT ? 'var(--green)' : 'var(--saffron)'} /><b>{u.pct}%</b></span>
                <span className="chev"><Icon name="chevD" /></span>
              </button>
              <div className="unit-body"><div className="unit-inner">
                {u.topics.map((t, ti) => {
                  const key = `${ui}:${ti}`, open = openTopic === key && isOpen;
                  const items = t.items.map(live);
                  const doneCount = items.filter((i) => i.done).length;
                  return (
                    <div key={t.id} className={`topic ${t.done ? 'done' : ''} ${open ? 'open' : ''}`}>
                      <button className="topic-head" aria-expanded={open} disabled={!u.unlocked} onClick={() => toggleTopic(key, t, open)}>
                        <span className="t-ico"><Icon name={items.some((i) => i.kind === 'video') ? 'video' : 'file'} /></span>
                        <span className="t-title">{t.title}{t.isNew && <Badge kind="new">NEW</Badge>}{t.isUpdated && <Badge kind="updated" title="The content changed after you finished it">UPDATED</Badge>}{t.isResume && !t.isNew && <Badge kind="resume">Resume</Badge>}</span>
                        <span className="t-meta">{summary(t)}</span>
                        <span className="t-state">{t.done ? <span className="chip chip-green"><Icon name="check" /> Done</span> : <span className="chip">{items.length ? `${doneCount}/${items.length} done` : 'Pending'}</span>}</span>
                        <span className="chev"><Icon name="chevD" /></span>
                      </button>
                      <div className="topic-body"><div className="topic-inner">
                        {open && (
                          <div className="item-list">
                            {items.map((it) => {
                              const isItemOpen = openItem === it.id;
                              return (
                                <div key={it.id} className={`item ${it.done ? 'done' : ''} ${isItemOpen ? 'open' : ''}`}>
                                  <button className="item-head" aria-expanded={isItemOpen} onClick={() => setOpenItem(isItemOpen ? null : it.id)}>
                                    <span className={`t-ico ${it.kind}`}><Icon name={KIND[it.kind][1]} /></span>
                                    <span className="t-title">{it.title}{it.isNew && <Badge kind="new">NEW</Badge>}{it.isUpdated && <Badge kind="updated" title="The content changed after you finished it">UPDATED</Badge>}{it.isResume && it.kind === 'video' && it.resume > 0 && <Badge kind="resume">Resume at {fmt(it.resume)}</Badge>}</span>
                                    <span className="t-meta">{KIND[it.kind][0]}{it.kind === 'video' ? ` · ${fmt(it.duration)}` : it.kind === 'material' && it.pages ? ` · ${it.pages} pages` : it.kind === 'quiz' && it.quiz ? ` · ${it.quiz.marks} marks` : ''}</span>
                                    <span className="t-state">{it.done ? <span className="chip chip-green"><Icon name="check" /> Done</span> : <span className="chip">Pending</span>}</span>
                                    <span className="chev"><Icon name="chevD" /></span>
                                  </button>
                                  {isItemOpen && (
                                    <div className="item-body">
                                      {it.kind === 'video' ? <VideoPlayer key={it.id} topic={it} onComplete={refresh} onProgress={remember} />
                                        : it.kind === 'quiz' ? <QuizCard item={it} courseId={c.id} />
                                          : <Reading course={c} item={it} onStudied={() => { remember({ id: it.id, done: true }); refresh(); }} />}
                                    </div>
                                  )}
                                </div>
                              );
                            })}
                            {!items.length && <p className="muted">The faculty has not added anything to this topic yet.</p>}
                            {items.length > 0 && <TopicFeedback key={t.id} topic={t} saved={fb[t.id] ?? t.feedback} onSaved={(v) => setFb((m) => ({ ...m, [t.id]: v }))} />}
                          </div>
                        )}
                      </div></div>
                    </div>
                  );
                })}
              </div></div>
            </section>
          );
        })}
      </div>
    </div>
  );
}
