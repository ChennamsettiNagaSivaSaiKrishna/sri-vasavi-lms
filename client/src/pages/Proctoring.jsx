import Loader from '../components/Loader.jsx';
import { Fragment, useEffect, useState } from 'react';
import Icon from '../components/Icon.jsx';
import Pick from '../components/Pick.jsx';
import { api, fetchBlob } from '../api/client.js';
import { useUI } from '../context/UIContext.jsx';
import { exportTable } from '../utils/exporter.js';
import { MODES } from '../utils/proctorModes.js';

// Photos need the Bearer token, so each <img> is loaded through fetch and shown from a blob URL.
function Photo({ id, alt, onOpen, onMissing }) {
  const [src, setSrc] = useState(null);
  const [gone, setGone] = useState(false);
  useEffect(() => { let url, alive = true; fetchBlob(`/proctor/photos/${id}`).then((b) => { url = URL.createObjectURL(b); if (alive) setSrc(url); }).catch((e) => { if (alive && e.status === 404) { setGone(true); if (onMissing) onMissing(id); } }); return () => { alive = false; if (url) URL.revokeObjectURL(url); }; }, [id]); // eslint-disable-line react-hooks/exhaustive-deps
  return src ? <button type="button" onClick={() => onOpen(src)} style={{ border: 0, padding: 0, background: 'none', cursor: 'zoom-in' }}><img src={src} alt={alt} style={{ width: 160, height: 120, objectFit: 'cover', borderRadius: 12 }} /></button>
    : gone ? <div role="img" aria-label="Photo file is gone" style={{ width: 160, height: 120, borderRadius: 12, border: '1px dashed var(--line)', background: 'repeating-linear-gradient(45deg, var(--bg-2), var(--bg-2) 8px, transparent 8px, transparent 16px)', display: 'grid', placeItems: 'center', textAlign: 'center', padding: 8 }}><span className="small"><b>Photo file is gone</b><br /><span className="muted">The server disk was reset by a redeploy</span></span></div>
      : <div style={{ width: 160, height: 120, borderRadius: 12, background: 'var(--bg-2)' }} />;
}

// The up-to-3 photos the proctoring HUD captured when it detected an anomaly during the faculty member's quizzes.
function Photos() {
  const { toast, modal } = useUI();
  const [attempts, setAttempts] = useState(null);
  const [gone, setGone] = useState(() => new Set());   // photos whose file is no longer on the server
  const onMissing = (id) => setGone((s) => (s.has(id) ? s : new Set(s).add(id)));
  useEffect(() => { api.get('/proctor/review').then((d) => setAttempts(d.attempts)).catch((e) => toast(e.message, 'warn')); }, []); // eslint-disable-line react-hooks/exhaustive-deps
  const open = (src) => modal({ title: 'Captured photo', body: <img src={src} alt="Captured" style={{ width: '100%', borderRadius: 12 }} />, actions: [{ label: 'Close', cls: 'btn-primary', onClick: (c) => c() }] });
  if (!attempts) return <Loader inline label="Loading…" />;
  if (!attempts.length) return <section className="clay pad"><p className="muted">No suspicious moments have been captured on your quizzes.</p></section>;
  const total = attempts.reduce((n, a) => n + a.captures.length, 0);
  return (
    <div className="pane-in">
      {gone.size > 0 && <div className={`note-box ${gone.size >= total ? 'bad' : 'warn'}`}><b>{gone.size >= total ? `${total} photos are recorded, but none of the files are on the server` : `${gone.size} of ${total} photos ${gone.size === 1 ? 'is' : 'are'} recorded without a file on the server`}</b><span>Violations and flags are safe in the database; only the pictures were lost, because the server's disk is cleared when the app is redeployed. Ask your admin about permanent storage.</span></div>}
      {attempts.map((a) => (
        <section key={a.attemptId} className="clay pad" style={{ display: 'grid', gap: 10 }}>
          <div className="row gap"><b className="grow">{a.name} <span className="mono muted">{a.roll}</span> · {a.dept}</b><span className="chip">{a.quiz}</span><span className={`chip ${a.violations ? 'chip-red' : 'chip-green'}`}>{a.violations} violation{a.violations === 1 ? '' : 's'}</span></div>
          <div className="row gap" style={{ alignItems: 'flex-start' }}>
            {a.captures.map((c) => <figure key={c.id} style={{ margin: 0 }}><Photo id={c.id} alt={`${a.name} capture ${c.n}`} onOpen={open} onMissing={onMissing} /><figcaption className="small muted">#{c.n} · {c.reason}<br />{c.at}</figcaption></figure>)}
          </div>
        </section>
      ))}
    </div>
  );
}

const RISK = { High: 'chip-red', Medium: 'chip-amber', Low: '', Clear: 'chip-green' };
const mmss = (s) => `${String(Math.floor(s / 60)).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`;
const EVENT = {
  violation: (d) => ['Left the exam page', d, 'chip-red'], face_none: (d) => ['Face out of view', d, 'chip-amber'], face_multi: (d) => ['Another face in view', d, 'chip-red'], face_away: (d) => ['Looked away from the screen', d, 'chip-amber'], face_phone: (d) => ['Phone in view', d, 'chip-red'],
  face_weak: (d) => (d === 'phone' ? ['The phone check could not run on this device', '', ''] : ['The face check could not run on this device', 'only the basic presence check was used', '']), fullscreen_exit: () => ['Left fullscreen', '', 'chip-amber'], copy_attempt: () => ['Tried to copy, paste or open the right-click menu', '', ''],
};

// What the checks recorded for one attempt, in order (time from the start of the attempt), with the photos taken. Loaded when it is opened.
function Timeline({ attemptId, onOpenPhoto }) {
  const { toast } = useUI();
  const [d, setD] = useState(null);
  useEffect(() => { api.get(`/proctor/attempts/${attemptId}`).then(setD).catch((e) => toast(e.message, 'warn')); }, [attemptId]); // eslint-disable-line react-hooks/exhaustive-deps
  if (!d) return <p className="muted small" style={{ margin: 0 }}>Loading…</p>;
  const items = [...d.events.map((e) => ({ sec: e.sec, kind: 'event', e })), ...d.captures.map((c) => ({ sec: c.sec, kind: 'photo', c }))].sort((a, b) => a.sec - b.sec)
    .reduce((out, it) => { const p = out[out.length - 1]; if (p && it.kind === 'event' && p.kind === 'event' && p.e.kind === it.e.kind && (it.e.kind === 'copy_attempt' || it.e.kind === 'fullscreen_exit')) p.n = (p.n || 1) + 1; else out.push(it); return out; }, []); // a burst of the same small event (Ctrl+C ten times) is one line
  return (
    <div className="unfold" style={{ display: 'grid', gap: 8 }}>
      {!items.length && <p className="muted small" style={{ margin: 0 }}>Nothing was recorded for this attempt.</p>}
      {items.map((it, i) => it.kind === 'photo'
        ? <div key={i} className="row gap" style={{ alignItems: 'center' }}><span className="mono muted small" style={{ minWidth: 48 }}>{mmss(it.sec)}</span><Photo id={it.c.id} alt={`Photo ${it.c.n}`} onOpen={onOpenPhoto} /><span className="small">Photo #{it.c.n}: {it.c.reason}</span></div>
        : (() => { const [label, detail, cls] = (EVENT[it.e.kind] || ((x) => [it.e.kind, x, ''])) (it.e.detail); return <div key={i} className="row gap" style={{ alignItems: 'center' }}><span className="mono muted small" style={{ minWidth: 48 }}>{mmss(it.sec)}</span><span className={`chip ${cls}`}>{label}{it.n > 1 ? ` ×${it.n}` : ''}</span>{detail && <span className="small muted">{detail}</span>}</div>; })())}
    </div>
  );
}

// Integrity report for one quiz: violations, camera check, photos, answer speed and copied wrong answers, with the reasons written out.
function Integrity() {
  const { toast } = useUI();
  const [tests, setTests] = useState(null);
  const [testId, setTestId] = useState('');
  const [data, setData] = useState(null);
  const [only, setOnly] = useState(true);
  const [open, setOpen] = useState(null);   // the attempt whose timeline is shown
  const { modal } = useUI();
  const openPhoto = (src) => modal({ title: 'Captured photo', body: <img src={src} alt="Captured" style={{ width: '100%', borderRadius: 12 }} />, actions: [{ label: 'Close', cls: 'btn-primary', onClick: (c) => c() }] });
  useEffect(() => { api.get('/author/tests').then((d) => { setTests(d.tests); if (d.tests[0]) setTestId(d.tests[0].id); }).catch((e) => { setTests([]); toast(e.message, 'warn'); }); }, []); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { if (!testId) return; setData(null); api.get(`/proctor/integrity/${testId}`).then(setData).catch((e) => toast(e.message, 'warn')); }, [testId]); // eslint-disable-line react-hooks/exhaustive-deps

  const shown = (data?.rows || []).filter((r) => !only || r.risk !== 'Clear');
  const download = (format) => exportTable({ title: `Exam integrity - ${data.test.title}`, columns: ['Roll', 'Name', 'Department', 'Score %', 'Minutes', 'Violations', 'Photos', 'Camera confirmed', 'Risk', 'Points', 'Why'],
    rows: data.rows.map((r) => [r.roll, r.name, r.dept, r.percent, r.minutes ?? '', r.violations, r.captures, r.camOk ? 'Yes' : 'No', r.risk, r.points, r.flags.join('; ')]) }, format).catch(() => toast('Could not create the file', 'warn'));

  if (tests && !tests.length) return <section className="clay pad"><p className="muted" style={{ margin: 0 }}>You have no quiz yet.</p></section>;
  return (
    <div className="pane-in">
      <section className="clay pad" style={{ display: 'grid', gap: 10 }}>
        <div className="row gap" style={{ alignItems: 'end', flexWrap: 'wrap' }}>
          <div className="grow" style={{ minWidth: 240 }}><Pick label="Quiz" value={testId} onChange={setTestId}>{(tests || []).map((t) => <option key={t.id} value={t.id}>{t.title} · {t.course} · {t.submitted} submitted</option>)}</Pick></div>
          {data && <><button className="btn btn-sm" onClick={() => download('xlsx')}><Icon name="download" /> Excel</button><button className="btn btn-sm" onClick={() => download('csv')}><Icon name="download" /> CSV</button><button className="btn btn-sm" onClick={() => download('pdf')}><Icon name="download" /> PDF</button></>}
        </div>
        <p className="muted small" style={{ margin: 0 }}>This report points at attempts worth a second look. It does not prove anything on its own — open the photos, talk to the student, then decide.</p>
      </section>
      {data && data.test.proctorMode && data.test.proctorMode !== 'full' && <section className="clay pad"><p style={{ margin: 0 }}><b>{MODES[data.test.proctorMode].label}.</b> <span className="muted">{data.test.proctorMode === 'warn' ? 'Students were warned on screen about their face during this quiz, but no face flags or photos were saved.' : 'The camera was not used for this quiz and no photos were taken.'} Tab-switch violations are still counted and shown below.</span></p></section>}
      {data && (
        <div className="glance" style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(150px, 1fr))', gap: 12 }}>
          {[['Attempts', data.summary.attempts], ['Average score', `${data.summary.avgPercent}%`], ['Need review', data.summary.needsReview], ['With violations', data.summary.withViolations], ['Similar-answer pairs', data.summary.similarPairs]].map(([l, v]) => <div key={l} className="clay pad" style={{ padding: '12px 16px' }}><span className="muted small">{l}</span><div style={{ fontSize: '1.5rem', fontWeight: 800 }}>{v}</div></div>)}
        </div>
      )}
      {data && (
        <section className="clay pad" style={{ display: 'grid', gap: 12 }}>
          <div className="row gap" style={{ alignItems: 'center' }}><h3 className="grow" style={{ margin: 0 }}>Attempts</h3><label className="switch"><input type="checkbox" checked={only} onChange={(e) => setOnly(e.target.checked)} /><span></span> Only those with flags</label></div>
          <div className="tbl-wrap"><table className="tbl cards"><thead><tr><th>Student</th><th>Score</th><th>Time</th><th>Violations</th><th>Photos</th><th>Risk</th><th>Why it was flagged</th><th /></tr></thead>
            <tbody>
              {shown.map((r) => (
                <Fragment key={r.attemptId}>
                <tr><td data-l="Student"><b>{r.name}</b> <span className="mono muted small">{r.roll}</span></td><td data-l="Score">{r.score}/{r.total} ({r.percent}%)</td><td data-l="Time">{r.minutes == null ? '–' : `${r.minutes} min`}</td>
                  <td data-l="Violations">{r.violations}</td><td data-l="Photos">{r.captures}</td><td data-l="Risk"><span className={`chip ${RISK[r.risk]}`}>{r.risk}</span></td>
                  <td data-l="Why">{r.flags.length ? <ul style={{ margin: 0, paddingLeft: 16 }}>{r.flags.map((f, i) => <li key={i}>{f}</li>)}</ul> : <span className="muted">Nothing unusual</span>}</td>
                  <td><button type="button" className="btn btn-sm" aria-expanded={open === r.attemptId} onClick={() => setOpen(open === r.attemptId ? null : r.attemptId)}>{open === r.attemptId ? 'Hide' : 'Timeline'}</button></td></tr>
                {open === r.attemptId && <tr><td colSpan={8}><Timeline attemptId={r.attemptId} onOpenPhoto={openPhoto} /></td></tr>}
                </Fragment>
              ))}
              {!shown.length && <tr><td colSpan={8} className="muted">{data.rows.length ? 'No attempt has a flag. Switch off “Only those with flags” to see everyone.' : 'Nobody has submitted this quiz yet.'}</td></tr>}
            </tbody></table></div>
        </section>
      )}
      {data && data.pairs.length > 0 && (
        <section className="clay pad" style={{ display: 'grid', gap: 8 }}>
          <h3 style={{ margin: 0 }}>Students with the same wrong answers</h3>
          <p className="muted small" style={{ margin: 0 }}>Pairs who picked the same wrong option on at least three questions they both got wrong (out of {data.test.questions}).</p>
          <ul style={{ margin: 0, paddingLeft: 18 }}>{data.pairs.map((p, i) => <li key={i}><b>{p.a.name}</b> <span className="mono muted small">{p.a.roll}</span> &amp; <b>{p.b.name}</b> <span className="mono muted small">{p.b.roll}</span> — {p.sameWrong} identical wrong answers, {p.identical} identical in total</li>)}</ul>
        </section>
      )}
    </div>
  );
}

export default function Proctoring() {
  const [tab, setTab] = useState('photos');
  return (
    <div className="page">
      <header className="page-head"><div><span className="eyebrow">Faculty</span><h1 className="display">Proctoring Review</h1><p className="muted">Photos captured automatically when a student's camera showed no face, and an integrity report that brings violations, timing and answer patterns together.</p></div></header>
      <div className="seg" role="tablist" aria-label="Proctoring">
        <button role="tab" aria-selected={tab === 'photos'} className={tab === 'photos' ? 'on' : ''} onClick={() => setTab('photos')}>Captured photos</button>
        <button role="tab" aria-selected={tab === 'integrity'} className={tab === 'integrity' ? 'on' : ''} onClick={() => setTab('integrity')}>Integrity report</button>
      </div>
      {tab === 'photos' ? <Photos key="photos" /> : <Integrity key="integrity" />}
    </div>
  );
}
