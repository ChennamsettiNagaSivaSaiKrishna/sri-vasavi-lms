import Loader from '../components/Loader.jsx';
import { useEffect, useRef, useState } from 'react';
import Icon from '../components/Icon.jsx';
import { api, fetchBlob } from '../api/client.js';
import { useAuth } from '../context/AuthContext.jsx';
import { useUI } from '../context/UIContext.jsx';
import { loadXLSX } from '../utils/xlsx.js';
import { downloadText } from '../utils/certificate.js';
import { ProctorModes, FaceChecks } from '../components/ProctorAdmin.jsx';

const ROWS = [
  ['videoThresholdPct', 'video_threshold_pct', 'Mandatory video watch', 'Share of each video a student must verifiably watch before it counts as complete. 0 counts a video as soon as it is played; 100 needs all of it.'],
  ['unitUnlockPct', 'unit_unlock_pct', 'Unit unlock threshold', 'Completion of unit N required to open unit N+1. 0 opens every unit from the start; 100 needs the whole unit finished.'],
  ['attendanceThresholdPct', 'attendance_threshold_pct', 'Minimum attendance', 'Below this the student sees the At risk badge and attendance warnings. 0 never warns; 100 warns anyone with a day missed.'],
  ['attendanceMinMinutes', 'attendance_min_minutes', 'Minutes online to count as present', 'A student who stays signed in (app open and visible) this long on a day is marked present automatically.', ' min'],
  ['workingDays', 'working_days', 'Working days per week', 'The college calendar behind attendance: 5 = Monday to Friday, 6 = Monday to Saturday, 7 = every day. A student is counted absent only on these days, and only from the day their account was created.', ' days'],
  ['examAwaySeconds', 'exam_away_seconds', 'Exam: seconds away that count as a violation', 'During a proctored quiz, a student who closes the exam page (or opens another page) and comes back after more than this many seconds gets a violation, like switching tabs. Three violations submit the exam. A quick reload under this limit costs nothing. Raise it where connections are poor.', ' s'],
  ['examPingSeconds', 'exam_ping_seconds', 'Exam: how often the open exam page checks in', 'The exam page tells the server every this many seconds that it is still open. Longer means less load on the server (and on your bill) with thousands of students at once. It is never longer than a third of the "seconds away" limit above.', ' s'],
  ['proctorCaptures', 'proctor_captures_max', 'Proctoring: photos kept per attempt', 'The most photos taken of one student in one attempt, when something looks wrong. 0 takes no photos at all. Photos are the only part of proctoring that uses storage on the server, so fewer photos means a smaller bill.', ' photos'],
  ['proctorPhotoDays', 'proctor_photo_days', 'Proctoring: delete photos after', 'Photos older than this many days are deleted automatically (the file and its record). 0 keeps them until you clear them yourself below.', ' days'],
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
      toast(st.missing ? `Backup downloaded: ${st.found} photos added, ${st.missing} records listed as missing` : `Backup downloaded: ${st.found} photos`, st.missing ? 'warn' : 'success');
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
      {st && st.photos > 0 && st.found === 0 && <div className="note-box bad"><b>None of the {st.photos} photo files are on the server</b><span>The records are still in the database, but the pictures are gone: the server's disk is cleared whenever the app is redeployed. New photos are safe only until the next deploy, so back them up after each exam.</span></div>}
      {st && st.photos > 0 && st.found > 0 && st.missing > 0 && <div className="note-box warn"><b>{st.missing} of the {st.photos} photo files {st.missing === 1 ? 'is' : 'are'} gone</b><span>The server's disk was cleared by a redeploy after they were taken. The other {st.found} can be backed up.</span></div>}
      {st && st.photos > 0 && st.missing === 0 && <div className="note-box ok"><b>All {st.photos} photo files are on the server</b><span>A backup will contain every photo.</span></div>}
      <div className="row gap"><span className="chip">{st ? st.photos : '…'} photo records</span>{st && st.photos > 0 && <span className={`chip ${st.missing === 0 ? 'chip-green' : st.found === 0 ? 'chip-red' : 'chip-amber'}`}>{st.found} files found</span>}{st && st.missing > 0 && <span className="chip chip-red">{st.missing} missing</span>}<span className="chip">{st ? mb(st.foundBytes ?? st.bytes) : '…'}</span>{st && st.oldest && <span className="chip">oldest {String(st.oldest).slice(0, 10)}</span>}</div>
      {st && st.photos > 0 && <div className="pstore-bar" aria-hidden="true"><i style={{ width: `${(100 * st.found) / st.photos}%`, background: 'var(--green)' }} /><i style={{ width: `${(100 * st.missing) / st.photos}%`, background: 'var(--red)' }} /></div>}
      <div className="row gap">
        <button className="btn" onClick={backup} disabled={!st || !st.found}><Icon name="download" /> Download backup (.zip)</button>
        <label className="field" style={{ minWidth: 190 }}><div className="input-wrap"><select value={age} onChange={(e) => setAge(e.target.value)} style={{ width: '100%', border: 0, background: 'transparent', font: 'inherit', color: 'inherit' }}><option value="0">Clear everything</option><option value="30">Older than 30 days</option><option value="90">Older than 90 days</option><option value="180">Older than 180 days</option></select></div></label>
        <button className="btn" onClick={clear} disabled={!st || !st.photos}>Clear…</button>
      </div>
      <small className="muted">{!st ? '' : !st.photos ? 'No photos have been taken yet.' : st.found === 0 ? 'Nothing to put in a zip, so the backup is off. It would hold only a list.' : st.missing ? `The zip has the ${st.found} photos and lists all ${st.photos} records; the ${st.missing} that ${st.missing === 1 ? 'is' : 'are'} gone ${st.missing === 1 ? 'is' : 'are'} marked "missing".` : 'The zip has every photo, organised by quiz and student, with a manifest.csv and a README.txt.'}</small>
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
  // Many at once: a CSV or Excel sheet with Date, To (optional, for a break) and Reason. CSV is read as plain text so 12/11/2026 stays day-first.
  const file = useRef(null);
  const [up, setUp] = useState(null);
  const [upBusy, setUpBusy] = useState(false);
  const upload = async (f) => {
    setUpBusy(true); setUp(null);
    try {
      const XLSX = await loadXLSX();
      const wb = /\.csv$/i.test(f.name) ? XLSX.read(await f.text(), { type: 'string', raw: true }) : XLSX.read(await f.arrayBuffer());
      const sheet = XLSX.utils.sheet_to_json(wb.Sheets[wb.SheetNames[0]], { defval: '', raw: true });
      const pick = (r, ...starts) => { const k = Object.keys(r).find((x) => starts.some((s) => x.trim().toLowerCase().startsWith(s))); return k ? r[k] : ''; };
      const rows = sheet.map((r) => ({ day: pick(r, 'date', 'from', 'day'), to: pick(r, 'to', 'till', 'until', 'end'), label: String(pick(r, 'reason', 'label', 'holiday', 'name', 'desc', 'occasion')).trim() }));
      if (!rows.length) throw new Error('The sheet has no rows');
      const out = await api.post('/admin/holidays/bulk', { rows });
      setUp(out); toast(`${out.added} added, ${out.updated} updated${out.errors.length ? `, ${out.errors.length} rows with problems` : ''}`, out.errors.length ? 'warn' : 'success'); load();
    } catch (err) { toast(err.message || 'Could not read that file', 'warn'); } finally { setUpBusy(false); if (file.current) file.current.value = ''; }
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
      <div className="row gap" style={{ flexWrap: 'wrap', alignItems: 'center' }}>
        <b>Many at once</b>
        <button type="button" className="btn btn-sm" onClick={() => downloadText('holidays_template.csv', 'Date,To (optional),Reason\n2026-11-12,,Diwali\n2026-12-24,2026-12-31,Winter break\n', 'text/csv')}><Icon name="download" /> Template</button>
        <button type="button" className="btn btn-primary btn-sm" disabled={upBusy} onClick={() => file.current.click()}><Icon name="upload" /> {upBusy ? 'Working…' : 'Upload CSV / Excel'}</button>
        <input ref={file} type="file" hidden accept=".csv,.xlsx,.xls" onChange={(e) => e.target.files[0] && upload(e.target.files[0])} />
      </div>
      <small className="muted">Columns: <span className="mono">Date | To (optional) | Reason</span>. Fill <b>To</b> for a break of several days (up to 31). Dates can be 2026-11-12 or 12/11/2026 (day first), or Excel dates. Days already on the list are updated.</small>
      {up && (
        <div className="unfold">
          <p style={{ margin: 0 }}><b>{up.added}</b> added · <b>{up.updated}</b> updated{up.errors.length ? <> · <b>{up.errors.length}</b> rows skipped</> : null}</p>
          {up.errors.length > 0 && <ul className="small" style={{ margin: '8px 0 0', paddingLeft: 18 }}>{up.errors.slice(0, 30).map((e) => <li key={e.row} className="err">Row {e.row}: {e.message}</li>)}</ul>}
        </div>
      )}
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
        <div className="field" style={{ gap: 6 }}>
          <label className="switch"><input type="checkbox" role="switch" checked={!!vals.forcePasswordChange} onChange={(e) => setVals((v) => ({ ...v, forcePasswordChange: e.target.checked }))} /><span></span> Force a new password at first sign-in: <b>{vals.forcePasswordChange ? 'On' : 'Off'}</b></label>
          <small className="muted">When on, every account you create or reset from now on must replace the default password before it can do anything else. Accounts that already exist are not affected, whichever way this is set.</small>
        </div>
        <div className="field" style={{ gap: 10 }}>
          <b>Proctoring</b>
          <ProctorModes vals={vals} setVals={setVals} />
          <label className="switch"><input type="checkbox" role="switch" checked={!!vals.proctorCameraRequired} onChange={(e) => setVals((v) => ({ ...v, proctorCameraRequired: e.target.checked }))} /><span></span> Students must allow the camera to start a quiz that uses it: <b>{vals.proctorCameraRequired ? 'Required' : 'Optional'}</b></label>
          <label className="field"><span>Fullscreen during a proctored quiz</span><div className="input-wrap"><select value={vals.proctorFullscreen} onChange={(e) => setVals((v) => ({ ...v, proctorFullscreen: Number(e.target.value) }))}><option value={0}>Off: not asked for</option><option value={1}>Record only: the exam opens in fullscreen, leaving it is logged</option><option value={2}>Strict: leaving fullscreen counts as a violation</option></select></div><small className="muted">Phones and browsers that cannot go fullscreen are never penalised: it only applies when the exam actually started in fullscreen.</small></label>
          <label className="field"><span>Copy, paste and right-click during a proctored quiz</span><div className="input-wrap"><select value={vals.proctorBlockCopy} onChange={(e) => setVals((v) => ({ ...v, proctorBlockCopy: Number(e.target.value) }))}><option value={0}>Off: allowed</option><option value={1}>Warn only: blocked with a warning, nothing is recorded</option><option value={2}>Warn and record: blocked, and each try shows in the integrity report</option></select></div><small className="muted">Warn only costs the server nothing. Recording keeps at most 40 small events per attempt.</small></label>
          <small className="muted">{vals.proctorCameraRequired ? 'A student whose camera is blocked cannot begin a proctored quiz.' : 'A student can begin without the camera; the missing camera is recorded and shows in the integrity report.'}</small>
        </div>
        <FaceChecks vals={vals} setVals={setVals} />
        <div className="row gap end"><button className="btn btn-primary" disabled={busy}><Icon name="save" /> Save parameters</button></div>
      </form>
      <Holidays />
      <ProctorStorage />
    </div>
  );
}
