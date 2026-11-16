import { useState } from 'react';
import Icon from '../components/Icon.jsx';
import { api } from '../api/client.js';
import { useUI } from '../context/UIContext.jsx';
import { fmt } from '../utils/format.js';
import { probeLength, lengthIssue } from '../utils/mediaLength.js';

const WHAT = {
  long: ['chip-red', 'Too long: students can never finish it'],
  short: ['chip-amber', 'Shorter than the video: students can stop early'],
  ok: ['chip-green', 'Matches'],
  none: ['', 'Could not read the length'],
};

// Reads the real length of every video of the course in this browser and compares it with the duration entered. Students finish a video by watching 90% of the
// ENTERED duration, so a duration longer than the video can never be reached. "Set to real length" fixes it, and students who already watched enough are completed.
export default function LengthCheck({ units, onFixed }) {
  const { toast } = useUI();
  const videos = units.flatMap((u) => u.topics.flatMap((t) => t.items.filter((i) => i.kind === 'video').map((i) => ({ ...i, topic: t.title }))));
  const [rows, setRows] = useState(null);
  const [busy, setBusy] = useState(false);
  const [at, setAt] = useState(0);

  const run = async () => {
    setBusy(true); setRows([]);
    const out = [];
    for (let k = 0; k < videos.length; k++) {
      setAt(k + 1);
      const v = videos[k];
      const real = await probeLength(v.src);
      out.push({ ...v, real, issue: real ? lengthIssue(v.duration, real) : 'none' });
      setRows([...out]);
    }
    setBusy(false);
  };
  const fix = async (r) => {
    try {
      await api.put(`/author/items/${r.id}`, { kind: 'video', title: r.title, src: r.src, duration: r.real });
      setRows((l) => l.map((x) => (x.id === r.id ? { ...x, duration: r.real, issue: null, fixed: true } : x)));
      toast(`“${r.title}” is now ${fmt(r.real)}. Students who had already watched enough are completed.`, 'success'); onFixed();
    } catch (e) { toast(e.message, 'warn'); }
  };
  const bad = (rows || []).filter((r) => r.issue === 'long' || r.issue === 'short');
  const fixAll = async () => { for (const r of bad) await fix(r); };

  return (
    <details className="clay pad">
      <summary><Icon name="video" /> <b>Check video lengths</b> — make sure students can finish every video</summary>
      <div style={{ display: 'grid', gap: 12, marginTop: 12 }}>
        <p className="muted small" style={{ margin: 0 }}>
          A student finishes a video by watching 90% of the <b>duration you entered</b>. If that duration is longer than the real video, the student watches all of it and still cannot finish,
          so the course and the certificate never complete. This reads the real length of each video here in your browser and shows the ones that do not match.
        </p>
        <div className="row gap" style={{ alignItems: 'center', flexWrap: 'wrap' }}>
          <button type="button" className="btn btn-primary btn-sm" disabled={busy || !videos.length} onClick={run}><Icon name="video" /> {busy ? `Checking ${at} of ${videos.length}…` : `Check ${videos.length} video${videos.length === 1 ? '' : 's'}`}</button>
          {bad.length > 1 && !busy && <button type="button" className="btn btn-sm" onClick={fixAll}><Icon name="check" /> Set all {bad.length} to their real length</button>}
          {!videos.length && <span className="muted small">This course has no videos yet.</span>}
        </div>
        {rows && rows.length > 0 && (
          <div className="tbl-wrap"><table className="tbl">
            <thead><tr><th>Video</th><th>Entered</th><th>Real length</th><th>Result</th><th /></tr></thead>
            <tbody>{rows.map((r) => {
              const [cls, text] = r.fixed ? ['chip-green', 'Fixed'] : WHAT[r.issue || 'ok'];
              return (
                <tr key={r.id}><td><b>{r.title}</b><br /><small className="muted">{r.topic}</small></td><td>{fmt(r.duration)}</td><td>{r.real ? fmt(r.real) : '–'}</td><td><span className={`chip ${cls}`}>{text}</span></td>
                  <td>{(r.issue === 'long' || r.issue === 'short') && <button type="button" className="btn btn-sm" onClick={() => fix(r)}>Set to {fmt(r.real)}</button>}</td></tr>
              );
            })}</tbody></table></div>
        )}
        {rows && !busy && rows.length > 0 && !bad.length && !rows.some((r) => r.issue === 'none') && <p className="muted small" style={{ margin: 0 }}>Every video matches its real length.</p>}
        {rows && rows.some((r) => r.issue === 'none') && <p className="muted small" style={{ margin: 0 }}>A video that could not be read may be private, blocked from embedding, or you may be offline. Enter its length from the video itself.</p>}
      </div>
    </details>
  );
}
