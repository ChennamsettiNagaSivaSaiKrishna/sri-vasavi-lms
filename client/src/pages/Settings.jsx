import { QTYPES } from '../utils/qtypes.js';
import Loader from '../components/Loader.jsx';
import { useEffect, useRef, useState } from 'react';
import Icon from '../components/Icon.jsx';
import { api, fetchBlob } from '../api/client.js';
import { useAuth } from '../context/AuthContext.jsx';
import { useUI } from '../context/UIContext.jsx';
import { loadXLSX } from '../utils/xlsx.js';
import { downloadText } from '../utils/certificate.js';
import { ProctorModes, FaceChecks } from '../components/ProctorAdmin.jsx';
import { Card, SliderRow, SwitchRow, ChoiceRow } from '../components/SettingRows.jsx';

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
    <div style={{ display: 'grid', gap: 14, borderTop: '1px solid var(--line)', paddingTop: 14 }}>
      <b>Stored photos</b>
      <small className="muted">Photos are kept in a server folder (only the file name is in the database). Back up, then clear to free space. Storage acts at once: it is not part of Save.</small>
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
    </div>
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

// Admin: institution-wide parameters, in four sections. Services read these from the database (cached 60 s), not from code.
// Holidays and photo storage act on their own at once; everything else is saved together with the save bar.
const SECTIONS = [
  ['learning', 'Learning', '📘', ['videoThresholdPct', 'unitUnlockPct']],
  ['attendance', 'Attendance', '🗓', ['attendanceThresholdPct', 'attendanceMinMinutes', 'workingDays']],
  ['accounts', 'Accounts', '🔐', ['forcePasswordChange']],
  ['questions', 'Question types', '📝', ['qtypeMcq', 'qtypeTf', 'qtypeTyped']],
  ['exams', 'Exams & proctoring', '🛡', ['proctorAllowOff', 'proctorAllowWarn', 'proctorAllowFull', 'proctorDefaultMode', 'examAwaySeconds', 'examPingSeconds', 'proctorCameraRequired', 'proctorFullscreen', 'proctorBlockCopy',
    'proctorFaceNone', 'proctorFaceNoneSec', 'proctorFaceNoneTell', 'proctorFaceMulti', 'proctorFaceMultiSec', 'proctorFaceMultiTell', 'proctorFaceAway', 'proctorFaceAwayDeg', 'proctorFaceAwaySec', 'proctorFaceAwayTell',
    'proctorFacePhone', 'proctorFacePhoneConf', 'proctorFacePhoneSec', 'proctorFacePhoneTell', 'proctorCaptures', 'proctorPhotoDays',
    'proctorCustomOn', 'proctorCustomChecks', 'proctorCustomScreen', 'proctorCustomPhotos']],
];
const remembered = () => { try { return localStorage.getItem('gp.sec'); } catch { return null; } };
const go = (id) => document.getElementById(id)?.scrollIntoView({ behavior: 'smooth', block: 'start' });

export default function Settings() {
  const { refresh } = useAuth();
  const { toast } = useUI();
  const [data, setData] = useState(null);
  const [vals, setVals] = useState(null);
  const [saved, setSaved] = useState(null);
  const [busy, setBusy] = useState(false);
  const [sec, setSec] = useState(() => (SECTIONS.some((s) => s[0] === remembered()) ? remembered() : 'learning'));

  useEffect(() => { api.get('/admin/settings').then((d) => { setData(d); setVals(d.settings); setSaved(d.settings); }).catch((e) => toast(e.message, 'warn')); }, []); // eslint-disable-line react-hooks/exhaustive-deps
  if (!vals) return <div className="page"><Loader label="Loading…" /></div>;

  const p = { vals, setVals, saved, defs: data.defaults || data.settings, limits: data.limits };
  const dirtyIn = (keys) => keys.filter((k) => vals[k] !== saved[k]).length;
  const total = SECTIONS.reduce((n, s) => n + dirtyIn(s[3]), 0);
  const pick = (k) => { setSec(k); try { localStorage.setItem('gp.sec', k); } catch { /* the choice is just not remembered */ } window.scrollTo({ top: 0, behavior: 'smooth' }); };

  const save = async () => {
    setBusy(true);
    try { await api.put('/admin/settings', vals); setSaved(vals); await refresh(); toast('Parameters saved: applied to every student immediately', 'success'); } catch (err) { toast(err.message, 'warn'); } finally { setBusy(false); }
  };

  const panes = {
    learning: (
      <Card title="Videos and units" sub="How students move through a course.">
        <SliderRow p={p} k="videoThresholdPct" lk="video_threshold_pct" label="Mandatory video watch" help="Share of each video a student must verifiably watch before it counts as complete. 0 counts a video as soon as it is played; 100 needs all of it." />
        <SliderRow p={p} k="unitUnlockPct" lk="unit_unlock_pct" label="Unit unlock threshold" help="Completion of unit N required to open unit N+1. 0 opens every unit from the start; 100 needs the whole unit finished." />
      </Card>
    ),
    attendance: (
      <>
        <Card title="Attendance rules" sub="Attendance is counted automatically from signed-in time.">
          <SliderRow p={p} k="attendanceThresholdPct" lk="attendance_threshold_pct" label="Minimum attendance" help="Below this the student sees the At risk badge and attendance warnings. 0 never warns; 100 warns anyone with a day missed." />
          <SliderRow p={p} k="attendanceMinMinutes" lk="attendance_min_minutes" label="Minutes online to count as present" help="A student who stays signed in (app open and visible) this long on a day is marked present automatically." unit=" min" />
          <SliderRow p={p} k="workingDays" lk="working_days" label="Working days per week" help="The college calendar behind attendance: 5 = Monday to Friday, 6 = Monday to Saturday, 7 = every day. A student is counted absent only on these days, and only from the day their account was created." unit=" days" />
        </Card>
        <Holidays />
      </>
    ),
    accounts: (
      <Card title="Sign-in" sub="">
        <SwitchRow p={p} k="forcePasswordChange" label="Force a new password at first sign-in" help="When on, every account you create or reset from now on must replace the default password before it can do anything else. Accounts that already exist are not affected." />
      </Card>
    ),
    questions: (
      <Card title="Question types" sub="Which kinds of question faculty may use in their quizzes. Faculty then choose, for each quiz, which of these it uses; the question form and the Excel / CSV template follow that choice.">
        {QTYPES.map((t) => {
          const last = vals[t.setting] && QTYPES.filter((x) => vals[x.setting]).length === 1;
          return <SwitchRow key={t.key} p={p} k={t.setting} disabled={last} label={<span className="qt-lab"><span className="qt-ic"><Icon name={t.icon} /></span>{t.label}</span>} help={last ? `${t.help} At least one type stays on.` : t.help} />;
        })}
        <p className="muted small" style={{ margin: '8px 0 0' }}>{QTYPES.filter((x) => vals[x.setting]).length === 1 ? 'Only one type is on, so faculty never see a type choice: every question is this type.' : 'Switching a type off later stops faculty adding it; quizzes that already have such questions keep them, and students can still take them.'}</p>
      </Card>
    ),
    exams: (
      <>
        <p className="muted small gp-jump">Six parts, in the order a quiz meets them. Jump to: <button type="button" className="gp-link" onClick={() => go('ex1')}>Who chooses</button> · <button type="button" className="gp-link" onClick={() => go('exc')}>Customise</button> · <button type="button" className="gp-link" onClick={() => go('ex2')}>Every exam</button> · <button type="button" className="gp-link" onClick={() => go('ex3')}>Camera &amp; screen</button> · <button type="button" className="gp-link" onClick={() => go('ex4')}>Camera checks</button> · <button type="button" className="gp-link" onClick={() => go('ex5')}>Photos</button></p>
        <Card id="ex1" title="1. Proctoring choices for faculty" sub="Which choices faculty see in the Proctoring list of a quiz, and the one a new quiz starts with."><ProctorModes p={p} /></Card>
        <Card id="exc" title="2. What faculty can customise per quiz" sub="Lets faculty adjust the camera and screen rules for one quiz, inside your limits. Parts 4–6 stay the defaults for every quiz.">
          <SwitchRow p={p} k="proctorCustomOn" label="Let faculty customise a quiz" help={vals.proctorCustomOn ? 'Faculty see “Customise for this quiz” in the Proctoring step of quizzes that use Warnings only or Full proctoring.' : 'Off: faculty see only the proctoring choices; every quiz follows these Global Parameters exactly.'} />
          <div className={`gp-sub ${vals.proctorCustomOn ? '' : 'off'}`} aria-disabled={!vals.proctorCustomOn}>
            <SwitchRow p={p} k="proctorCustomChecks" label="Camera checks" help="Switch each check on or off for the quiz, and change how long it must last (the same ranges as part 5)." />
            <SwitchRow p={p} k="proctorCustomScreen" label="Screen rules" help="Fullscreen and copy / paste / right-click for the quiz." />
            <SwitchRow p={p} k="proctorCustomPhotos" label="Photos per attempt" help="Fewer photos for the quiz, never more than your cap in part 6." />
          </div>
          <p className="muted small" style={{ margin: '8px 0 0' }}>{!vals.proctorCustomOn ? 'Faculty will not see Customise.' : !(vals.proctorCustomChecks || vals.proctorCustomScreen || vals.proctorCustomPhotos) ? 'Every part is off, so faculty will not see Customise either.' : 'Quizzes keep their own changes if you switch this off later; they just stop applying until you switch it on again.'}</p>
        </Card>
        <Card id="ex2" title="3. Rules for every exam" sub="These apply to every quiz, whatever its proctoring choice. Three violations submit the exam.">
          <SliderRow p={p} k="examAwaySeconds" lk="exam_away_seconds" label="Seconds away that count as a violation" help="Closing the exam page (or opening another one) and coming back after more than this counts like a tab switch. A quick reload under this limit costs nothing. Raise it where connections are poor." unit=" s" />
          <SliderRow p={p} k="examPingSeconds" lk="exam_ping_seconds" label="How often the open exam page checks in" help="Longer means less work for the server (and a smaller bill) with many students at once. Never longer than a third of the limit above." unit=" s" />
        </Card>
        <Card id="ex3" title="4. Camera and screen" sub="For quizzes that use the camera or the screen rules (Warnings only and Full proctoring).">
          <SwitchRow p={p} k="proctorCameraRequired" label="Students must allow the camera to begin" help={vals.proctorCameraRequired ? 'A student whose camera is blocked cannot begin a proctored quiz.' : 'A student can begin without the camera; the missing camera is recorded and shows in the integrity report.'} onText="Required" offText="Optional" />
          <ChoiceRow p={p} k="proctorFullscreen" label="Fullscreen" help="Phones and browsers that cannot go fullscreen are never penalised: it only applies when the exam actually started in fullscreen." options={[[0, 'Off: not asked for'], [1, 'Record only: opens in fullscreen, leaving it is logged'], [2, 'Strict: leaving fullscreen is a violation']]} />
          <ChoiceRow p={p} k="proctorBlockCopy" label="Copy, paste and right-click" help="Warn only costs the server nothing. Recording keeps at most 40 small events per attempt." options={[[0, 'Off: allowed'], [1, 'Warn only: blocked with a warning, nothing recorded'], [2, 'Warn and record: blocked, each try in the integrity report']]} />
        </Card>
        <Card id="ex4" title="5. Camera checks" sub="They run on the student's own phone or laptop, twice a second (a phone is looked for once a second). No video is sent anywhere: only a flagged moment is kept, and only on quizzes with Full proctoring. Open a check to tune it."><FaceChecks p={p} /></Card>
        <Card id="ex5" title="6. Photos" sub="Taken only on Full proctoring quizzes, when a check counts something.">
          <SliderRow p={p} k="proctorCaptures" lk="proctor_captures_max" label="Photos kept per attempt" help="The most photos taken of one student in one attempt. 0 takes no photos at all. Photos are the only part of proctoring that uses server storage, so fewer photos means a smaller bill." unit="" />
          <SliderRow p={p} k="proctorPhotoDays" lk="proctor_photo_days" label="Delete photos after" help="Photos older than this many days are deleted automatically. 0 keeps them until you clear them below." unit=" days" />
          <div style={{ marginTop: 10 }}><ProctorStorage /></div>
        </Card>
      </>
    ),
  };

  return (
    <div className="page">
      <header className="page-head"><div><span className="eyebrow">Admin</span><h1 className="display">Global Parameters</h1><p className="muted">Institution-wide rules enforced by the server for every student.</p></div></header>
      <div className="gp-tabs" role="tablist">{SECTIONS.map(([k, l, , keys]) => <button key={k} type="button" role="tab" aria-selected={sec === k} className={sec === k ? 'on' : ''} onClick={() => pick(k)}>{l}{dirtyIn(keys) ? ' •' : ''}</button>)}</div>
      <div className="gp-layout">
        <nav className="clay gp-nav" aria-label="Sections">{SECTIONS.map(([k, l, ic, keys]) => <button key={k} type="button" className={sec === k ? 'on' : ''} aria-current={sec === k ? 'page' : undefined} onClick={() => pick(k)}><span><span aria-hidden="true">{ic}</span> {l}</span>{dirtyIn(keys) > 0 && <span className="gp-dot" title="Unsaved changes" />}</button>)}</nav>
        <div className="gp-pane">{panes[sec]}</div>
      </div>
      {total > 0 && <div className="gp-savespace" aria-hidden="true" />}
      {total > 0 && (
        <div className="gp-savebar" role="status">
          <span>{total} unsaved change{total === 1 ? '' : 's'}</span>
          <button type="button" className="btn btn-sm gp-discard" disabled={busy} onClick={() => setVals(saved)}><Icon name="undo" /> Discard</button>
          <button type="button" className="btn btn-primary btn-sm" disabled={busy} onClick={save}><Icon name="save" /> Save changes</button>
        </div>
      )}
    </div>
  );
}
