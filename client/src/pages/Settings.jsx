import Loader from '../components/Loader.jsx';
import { useEffect, useState } from 'react';
import Icon from '../components/Icon.jsx';
import { api, fetchBlob } from '../api/client.js';
import { useAuth } from '../context/AuthContext.jsx';
import { useUI } from '../context/UIContext.jsx';

const ROWS = [
  ['videoThresholdPct', 'video_threshold_pct', 'Mandatory video watch', 'Share of each video a student must verifiably watch before it counts as complete.'],
  ['unitUnlockPct', 'unit_unlock_pct', 'Unit unlock threshold', 'Completion of unit N required to open unit N+1.'],
  ['attendanceThresholdPct', 'attendance_threshold_pct', 'Minimum attendance', 'Below this the student sees the At risk badge and attendance warnings.'],
  ['attendanceMinMinutes', 'attendance_min_minutes', 'Minutes online to count as present', 'A student who stays signed in (app open and visible) this long on a day is marked present automatically.', ' min'],
  ['workingDays', 'working_days', 'Working days per week', 'The college calendar behind attendance: 5 = Monday to Friday, 6 = Monday to Saturday, 7 = every day. A student is counted absent only on these days, and only from the day their account was created.', ' days'],
  ['examAwaySeconds', 'exam_away_seconds', 'Exam: seconds away that count as a violation', 'During a proctored quiz, a student who closes the exam page (or opens another page) and comes back after more than this many seconds gets a violation, like switching tabs. Three violations submit the exam. A quick reload under this limit costs nothing. Raise it where connections are poor.', ' s'],
];

const mb = (b) => `${(b / 1048576).toFixed(1)} MB`;

// Proctoring photos live in a folder on the server (STORAGE_DIR/proctor); the admin can download a backup and clear them.
function ProctorStorage() {
  const { toast, modal } = useUI();
  const [st, setSt] = useState(null);
  const [age, setAge] = useState('0');
  const load = () => api.get('/admin/proctor').then(setSt).catch((e) => toast(e.message, 'warn'));
  useEffect(() => { load(); }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const backup = async () => {
    try {
      const blob = await fetchBlob('/admin/proctor/backup');
      const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = `proctor-photos-${new Date().toISOString().slice(0, 10)}.zip`; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 2000);
      toast('Backup downloaded', 'success');
    } catch (e) { toast(e.message, 'warn'); }
  };
  const clear = () => modal({
    title: 'Clear proctoring photos?', tone: 'danger',
    body: <p>{age === '0' ? 'Every stored photo' : `Photos older than ${age} days`} will be permanently deleted from the server. Download a backup first if you may need them.</p>,
    actions: [{ label: 'Cancel', onClick: (c) => c() }, { label: 'Delete photos', cls: 'btn-primary', onClick: async (c) => { c(); try { const r = await api.post('/admin/proctor/clear', { olderThanDays: Number(age) }); toast(`${r.deleted} photos deleted`, 'success'); load(); } catch (e) { toast(e.message, 'warn'); } } }],
  });

  return (
    <section className="clay pad" style={{ display: 'grid', gap: 14 }}>
      <h3><Icon name="camera" /> Proctoring photo storage</h3>
      <p className="muted small">Photos captured during exams are stored in a server folder (only the file name is kept in the database). Back up, then clear to free space.</p>
      <div className="row gap"><span className="chip">{st ? st.photos : '…'} photos</span><span className="chip">{st ? mb(st.bytes) : '…'}</span>{st && st.oldest && <span className="chip">oldest {String(st.oldest).slice(0, 10)}</span>}</div>
      <div className="row gap">
        <button className="btn" onClick={backup} disabled={!st || !st.photos}><Icon name="download" /> Download backup (.zip)</button>
        <label className="field" style={{ minWidth: 190 }}><div className="input-wrap"><select value={age} onChange={(e) => setAge(e.target.value)} style={{ width: '100%', border: 0, background: 'transparent', font: 'inherit', color: 'inherit' }}><option value="0">Clear everything</option><option value="30">Older than 30 days</option><option value="90">Older than 90 days</option><option value="180">Older than 180 days</option></select></div></label>
        <button className="btn" onClick={clear} disabled={!st || !st.photos}>Clear…</button>
      </div>
    </section>
  );
}

// Admin: days the college was closed. Nobody is marked absent on them (weekends outside the working week need no entry).
function Holidays() {
  const { toast } = useUI();
  const [list, setList] = useState(null);
  const [day, setDay] = useState('');
  const [label, setLabel] = useState('');
  const load = () => api.get('/admin/holidays').then((d) => setList(d.holidays)).catch((e) => toast(e.message, 'warn'));
  useEffect(() => { load(); }, []); // eslint-disable-line react-hooks/exhaustive-deps
  const add = async (e) => {
    e.preventDefault();
    if (!day) return;
    try { await api.post('/admin/holidays', { day, label }); setDay(''); setLabel(''); toast('Holiday added: nobody is marked absent for that day', 'success'); load(); } catch (err) { toast(err.message, 'warn'); }
  };
  const remove = async (d) => { try { await api.del(`/admin/holidays/${d}`); toast('Holiday removed: it counts as a college day again', 'success'); load(); } catch (err) { toast(err.message, 'warn'); } };
  return (
    <section className="clay pad" style={{ display: 'grid', gap: 14 }}>
      <h3><Icon name="clock" /> College holidays</h3>
      <p className="muted small">Add the days the college is closed (festivals, exam breaks). Attendance is not counted for them, so nobody is marked absent. Changes apply to every student's figure within a minute.</p>
      <form className="row gap" onSubmit={add} style={{ flexWrap: 'wrap', alignItems: 'flex-end' }}>
        <label className="field"><span>Date</span><div className="input-wrap"><input type="date" value={day} onChange={(e) => setDay(e.target.value)} required /></div></label>
        <label className="field grow" style={{ minWidth: 200 }}><span>Reason (optional)</span><div className="input-wrap"><input value={label} maxLength={80} placeholder="e.g. Diwali" onChange={(e) => setLabel(e.target.value)} /></div></label>
        <button className="btn btn-primary" disabled={!day}><Icon name="plus" /> Add holiday</button>
      </form>
      {!list ? <p className="muted small">Loading…</p> : !list.length ? <p className="muted small">No holidays added.</p> : (
        <div className="tbl-wrap"><table className="tbl cards"><thead><tr><th>Date</th><th>Reason</th><th></th></tr></thead><tbody>
          {list.map((h) => <tr key={h.day}><td data-l="Date"><b>{h.day}</b></td><td data-l="Reason">{h.label || '–'}</td><td><button type="button" className="btn btn-sm" onClick={() => remove(h.day)}><Icon name="trash" /> Remove</button></td></tr>)}
        </tbody></table></div>
      )}
    </section>
  );
}

// Admin: institution-wide parameters. Services read these from the database (cached 60 s), not from code.
export default function Settings() {
  const { refresh } = useAuth();
  const { toast } = useUI();
  const [data, setData] = useState(null);
  const [vals, setVals] = useState(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => { api.get('/admin/settings').then((d) => { setData(d); setVals(d.settings); }).catch((e) => toast(e.message, 'warn')); }, []); // eslint-disable-line react-hooks/exhaustive-deps
  if (!vals) return <div className="page"><Loader label="Loading…" /></div>;

  const save = async (e) => {
    e.preventDefault(); setBusy(true);
    try { await api.put('/admin/settings', vals); await refresh(); toast('Parameters saved — applied to every student immediately', 'success'); } catch (err) { toast(err.message, 'warn'); } finally { setBusy(false); }
  };

  return (
    <div className="page">
      <header className="page-head"><div><span className="eyebrow">Admin</span><h1 className="display">Global Parameters</h1><p className="muted">Institution-wide rules enforced by the server for every student.</p></div></header>
      <form className="clay pad" onSubmit={save} style={{ display: 'grid', gap: 22 }}>
        {ROWS.map(([k, lk, label, help, unit = '%']) => {
          const [lo, hi] = data.limits[lk];
          return (
            <label className="field" key={k}>
              <span>{label}: <b>{vals[k]}{unit}</b></span>
              <input type="range" min={lo} max={hi} step="1" value={vals[k]} onChange={(e) => setVals((v) => ({ ...v, [k]: Number(e.target.value) }))} />
              <small className="muted">{help} (allowed {lo}–{hi}{unit})</small>
            </label>
          );
        })}
        <label className="field" style={{ gap: 6 }}>
          <span>Force a new password at first sign-in: <b>{vals.forcePasswordChange ? 'On' : 'Off'}</b></span>
          <span className="row gap" style={{ alignItems: 'center' }}>
            <input type="checkbox" role="switch" checked={!!vals.forcePasswordChange} onChange={(e) => setVals((v) => ({ ...v, forcePasswordChange: e.target.checked }))} />
            <small className="muted">When on, every account you create or reset from now on must replace the default password before it can do anything else. Accounts that already exist are not affected, whichever way this is set.</small>
          </span>
        </label>
        <div className="row gap end"><button className="btn btn-primary" disabled={busy}><Icon name="save" /> Save parameters</button></div>
      </form>
      <Holidays />
      <ProctorStorage />
    </div>
  );
}
