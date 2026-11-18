import Loader from '../components/Loader.jsx';
import { useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import Icon from '../components/Icon.jsx';
import Badge from '../components/Badge.jsx';
import { Block } from '../context/UIConfigContext.jsx';

import { useApi } from '../hooks/useApi.js';
import { useAuth } from '../context/AuthContext.jsx';
import { useUI } from '../context/UIContext.jsx';
import { api } from '../api/client.js';
import { downloadCertificate } from '../utils/certificate.js';

function CourseCard({ c, onOpen, onCert }) {
  const n = c.counts;
  return (
    <article className="course-card clay" tabIndex={0} role="link" aria-label={c.title} onClick={() => onOpen(c.id)} onKeyDown={(e) => { if (e.key === 'Enter' && e.target === e.currentTarget) onOpen(c.id); }}>
      <div className="cc-cover" style={{ '--h1': c.hue[0], '--h2': c.hue[1] }}><span className="cc-glyph">{c.glyph}</span><span className="cc-code">{c.code}</span><span className="cc-dept">{c.department}</span></div>
      <div className="cc-body">
        <h3>{c.title}{c.newItems > 0 && <Badge kind="new" title="Added in the last 7 days and not finished yet">{c.newItems} NEW</Badge>}{c.updatedItems > 0 && <Badge kind="updated" title="Content you finished has changed">UPDATED</Badge>}{c.pct === 100 ? <Badge kind="certificate">Certificate ready</Badge> : c.inProgress && <Badge kind="resume">Continue</Badge>}</h3>
        <p className="cc-inst"><Icon name="user" /> {c.instructor} <span>· Dept. of {c.department}</span></p>
        <div className="cc-stats"><span><Icon name="video" /><b>{n.videos}</b> videos</span><span><Icon name="file" /><b>{n.materials}</b> materials</span><span><Icon name="layers" /><b>{n.units}</b> units</span></div>
        <div className="progress-row"><div className="progress"><span style={{ width: `${c.pct}%` }} /></div><b>{c.pct}%</b></div>
<Block id="courses.certificate">        <button className={`btn btn-cert ${c.pct === 100 ? 'unlocked' : ''}`} disabled={c.pct !== 100} title={c.pct === 100 ? 'Download your certificate' : 'Unlocks at 100% completion'}
          onClick={(e) => { e.stopPropagation(); onCert(c); }}>
          <Icon name={c.pct === 100 ? 'download' : 'lock'} /> Download Certificate</button></Block>
      </div>
    </article>
  );
}

// A published subject of any department, with a one-click enrol.
function CatalogCard({ c, busy, onEnrol, onOpen }) {
  return (
    <article className="course-card clay">
      <div className="cc-cover" style={{ '--h1': c.hue[0], '--h2': c.hue[1] }}><span className="cc-glyph">{c.glyph}</span><span className="cc-code">{c.code}</span><span className="cc-dept">{c.department}</span></div>
      <div className="cc-body">
        <h3>{c.title}</h3>
        <p className="cc-inst"><Icon name="user" /> {c.instructor || '—'} <span>· Dept. of {c.department}</span></p>
        <div className="cc-stats"><span><Icon name="file" /><b>{c.topics}</b> topics</span><span><Icon name="users" /><b>{c.students}</b> enrolled</span></div>
        {c.enrolled
          ? <button className="btn" onClick={() => onOpen(c.id)}><Icon name="check" /> Enrolled — open</button>
          : <button className="btn btn-primary" disabled={busy === c.id} onClick={() => onEnrol(c)}><Icon name="sparkles" /> {busy === c.id ? 'Enrolling…' : 'Enrol in this course'}</button>}
      </div>
    </article>
  );
}

// Learning paths: bundles of courses with one progress figure and one certificate.
function PathsPanel({ user }) {
  const { toast } = useUI();
  const navigate = useNavigate();
  const { data, loading, reload } = useApi('/paths');
  const [busy, setBusy] = useState(null);
  const paths = data?.paths || [];
  const enrol = async (p) => {
    setBusy(p.id);
    try { const r = await api.post(`/paths/${p.id}/enrol`, {}); toast(`Enrolled in ${r.enrolled} course${r.enrolled === 1 ? '' : 's'} of “${p.title}”`, 'success'); await reload(); } catch (e) { toast(e.message, 'warn'); } finally { setBusy(null); }
  };
  const cert = async (p) => {
    try { const { certificate } = await api.get(`/paths/${p.id}/certificate`); await downloadCertificate(user, certificate); toast('Certificate downloaded', 'success'); } catch (e) { toast(e.message, 'warn'); }
  };
  if (loading && !data) return <Loader inline label="Loading learning paths…" />;
  return (
    <div className="pane-in" key="paths">
      <section className="clay pad"><p className="muted small" style={{ margin: 0 }}>A learning path bundles courses (from any department) into one journey. Enrol once, follow one progress bar, and earn a single certificate when every course in it is finished.</p></section>
      <div className="path-grid">
        {paths.map((p) => (
          <article key={p.id} className="clay pad path-card">
            <div className="row gap" style={{ alignItems: 'start' }}><div className="grow"><h3 style={{ margin: 0 }}>{p.title}</h3><small className="muted">by {p.owner} · {p.courses.length} courses</small></div>{p.certificate && <span className="chip chip-green"><Icon name="award" /> Certified</span>}</div>
            {p.description && <p className="muted" style={{ margin: 0 }}>{p.description}</p>}
            <div className="progress-row"><div className="progress"><span style={{ width: `${p.progress}%` }} /></div><b>{p.progress}%</b></div>
            <ol className="path-steps">
              {p.courses.map((c) => (
                <li key={c.id} className={c.enrolled && c.progress === 100 ? 'done' : ''}>
                  <span className="n">{c.enrolled && c.progress === 100 ? <Icon name="check" /> : null}</span>
                  <span className="grow"><b>{c.title}</b><small className="muted"> {c.code} · {c.department}</small></span>
                  {c.enrolled ? <button className="btn btn-sm" onClick={() => navigate(`/course/${c.id}`)}>{c.progress}% · open</button> : <span className="chip">Not enrolled</span>}
                </li>
              ))}
            </ol>
            <div className="row gap">
              {!p.enrolledAll && <button className="btn btn-primary" disabled={busy === p.id} onClick={() => enrol(p)}><Icon name="sparkles" /> {busy === p.id ? 'Enrolling…' : p.courses.some((c) => c.enrolled) ? 'Enrol in the rest' : 'Enrol in this path'}</button>}
              {p.certificate && <button className="btn" onClick={() => cert(p)}><Icon name="download" /> Path certificate</button>}
            </div>
          </article>
        ))}
        {!paths.length && <p className="muted">No learning paths have been published yet.</p>}
      </div>
    </div>
  );
}

export default function Courses() {
  const { user } = useAuth();
  const { toast } = useUI();
  const navigate = useNavigate();
  const { data, error, loading, reload } = useApi('/courses');
  const [view, setView] = useState('mine');
  const [dept, setDept] = useState('');
  const [q, setQ] = useState('');
  // The catalogue is read one page (24 courses) at a time and is searched and filtered by the server, and it is only fetched while its tab is open.
  const [qs, setQs] = useState('');
  const [page, setPage] = useState(1);
  useEffect(() => { const t = setTimeout(() => { setQs(q.trim()); setPage(1); }, 350); return () => clearTimeout(t); }, [q]);
  const cat = useApi(`/courses/catalog?page=${page}&q=${encodeURIComponent(qs)}&dept=${encodeURIComponent(dept)}`, { enabled: view === 'browse' });
  const [busy, setBusy] = useState(null);
  const courses = data?.courses || [];
  const avg = courses.length ? Math.round(courses.reduce((s, c) => s + c.pct, 0) / courses.length) : 0;

  const shown = cat.data?.courses || [];
  // The catalogue says "Enrolled" for a course that My courses does not list: the list was stale, so read it once more, quietly (once per course, never in a loop).
  const retried = useRef(new Set());
  useEffect(() => {
    if (!data || !cat.data) return;
    const have = new Set((data.courses || []).map((c) => c.id));
    const gap = cat.data.courses.find((c) => c.enrolled && !have.has(c.id) && !retried.current.has(c.id));
    if (!gap) return;
    retried.current.add(gap.id);
    setTimeout(() => reload(true), 1200); // a late answer after leaving the page is harmless: the hook ignores it
  }, [data, cat.data, reload]);
  const depts = cat.data?.departments || [];
  const pages = cat.data?.pages || 1;
  const enrol = async (c) => {
    setBusy(c.id);
    try { await api.post(`/courses/${c.id}/enrol`, {}); toast(`Enrolled in ${c.title}`, 'success'); await Promise.all([reload(), cat.reload()]); } catch (e) { toast(e.message, 'warn'); } finally { setBusy(null); }
  };

  const cert = async (c) => {
    try { const { certificate } = await api.get(`/courses/${c.id}/certificate`); await downloadCertificate(user, certificate); toast('Certificate downloaded', 'success'); } catch (e) { toast(e.message, 'warn'); }
  };

  return (
    <div className="page">
      <header className="page-head"><div><span className="eyebrow">Section 1</span><h1 className="display">Courses &amp; Resources</h1>
        <p className="muted">{user.programme} · {courses.length} enrolled courses · {avg}% average completion</p></div></header>
      <div className="seg" role="tablist" aria-label="Courses">
        <button role="tab" aria-selected={view === 'mine'} className={view === 'mine' ? 'on' : ''} onClick={() => setView('mine')}>My courses ({courses.length})</button>
        <button role="tab" aria-selected={view === 'browse'} className={view === 'browse' ? 'on' : ''} onClick={() => setView('browse')}>Browse all courses{cat.data ? ` (${cat.data.total.toLocaleString()})` : ''}</button>
        <button role="tab" aria-selected={view === 'paths'} className={view === 'paths' ? 'on' : ''} onClick={() => setView('paths')}>Learning paths</button>
      </div>
      {error && <p className="err" role="alert">{error.message} <button className="btn btn-sm" onClick={() => reload()}>Retry</button></p>}
      {view === 'paths' ? <PathsPanel user={user} /> : view === 'mine' ? (
        <div className="pane-in" key="mine" style={{ '--dx': '-22px' }}>
          {loading && !data ? <Loader inline label="Loading courses…" /> : (
            <>
              <div className="course-grid">{courses.map((c) => <CourseCard key={c.id} c={c} onOpen={(id) => navigate(`/course/${id}`)} onCert={cert} />)}</div>
              {data && !courses.length && <section className="clay pad"><p style={{ margin: 0 }}>You have not enrolled in any course yet. Open <b>Browse all courses</b> to enrol in subjects from any department.</p></section>}
            </>
          )}
        </div>
      ) : (
        <div className="pane-in" key="browse">
          <section className="clay pad" style={{ display: 'grid', gap: 12 }}>
            <p className="muted small" style={{ margin: 0 }}>Every published course of the college is open to you, whichever department it belongs to. Enrol to add it to My courses.</p>
            <div className="filters-bar">
              <label className="field"><span>Search</span><div className="input-wrap"><Icon name="user" /><input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Title, code, faculty or department" /></div></label>
              <label className="field"><span>Department</span><div className="input-wrap"><select value={dept} onChange={(e) => { setDept(e.target.value); setPage(1); }}><option value="">All departments</option>{depts.map((d) => <option key={d} value={d}>{d}</option>)}</select></div></label>
            </div>
          </section>
          {cat.error && <p className="err" role="alert">{cat.error.message}</p>}
          {cat.loading && !cat.data ? <Loader inline label="Loading the catalogue…" /> : (
            <>
              <div className="course-grid" style={{ opacity: cat.loading ? 0.6 : 1, transition: 'opacity .15s' }} aria-busy={cat.loading}>{shown.map((c) => <CatalogCard key={c.id} c={c} busy={busy} onEnrol={enrol} onOpen={(id) => navigate(`/course/${id}`)} />)}{!shown.length && <p className="muted">No published courses match.</p>}</div>
              {pages > 1 && (
                <nav className="cat-pager" aria-label="Catalogue pages">
                  <button type="button" className="btn" disabled={page <= 1 || cat.loading} onClick={() => setPage((p) => Math.max(1, p - 1))}><Icon name="chevL" /> Previous</button>
                  <span className="muted small">Page {page.toLocaleString()} of {pages.toLocaleString()} · {cat.data.total.toLocaleString()} courses</span>
                  <button type="button" className="btn" disabled={page >= pages || cat.loading} onClick={() => setPage((p) => Math.min(pages, p + 1))}>Next <Icon name="chevR" /></button>
                </nav>
              )}
            </>
          )}
        </div>
      )}
    </div>
  );
}
