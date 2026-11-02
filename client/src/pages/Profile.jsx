import { useEffect, useState } from 'react';
import Icon from '../components/Icon.jsx';
import { Block } from '../context/UIConfigContext.jsx';

import Avatar, { AVATARS } from '../components/Avatar.jsx';
import AvatarStudio from '../components/AvatarStudio.jsx';
import { is3d } from '../utils/avatar3d.js';
import { useAuth } from '../context/AuthContext.jsx';
import { useUI } from '../context/UIContext.jsx';
import { api } from '../api/client.js';
import { cap } from '../utils/format.js';

const RULES = {
  email: (v) => /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(v) || 'Enter a valid email address',
  phone: (v) => /^[6-9]\d{9}$/.test(v) || 'Enter a 10-digit Indian mobile number',
  emergencyName: (v) => v.trim().length >= 2 || 'Enter a contact name',
  emergencyPhone: (v) => /^[6-9]\d{9}$/.test(v) || 'Enter a 10-digit mobile number',
  guardianPhone: (v) => /^[6-9]\d{9}$/.test(v) || 'Enter a 10-digit mobile number',
};
const FIELDS = [
  ['email', 'Email', 'email', 'mail', { autoComplete: 'email' }],
  ['phone', 'Phone', 'tel', 'phone', { inputMode: 'numeric', maxLength: 10 }],
  ['emergencyName', 'Emergency contact name', 'text', 'user', {}],
  ['emergencyPhone', 'Emergency contact phone', 'tel', 'phone', { inputMode: 'numeric', maxLength: 10 }],
  ['guardianPhone', 'Guardian mobile', 'tel', 'phone', { inputMode: 'numeric', maxLength: 10 }],
];
const pick = (u) => ({ email: u.email, phone: u.phone, emergencyName: u.emergencyName, emergencyPhone: u.emergencyPhone, guardianPhone: u.guardianPhone, bio: u.bio });

// The Admin's hidden tools: an unlabelled, faint field. The right access code opens the UI Builder and the Certificate Template for this sign-in; a wrong one does nothing and says nothing.
function ToolsGate() {
  const { user, unlockTools, lockTools } = useAuth();
  const { toast } = useUI();
  const [code, setCode] = useState('');
  const submit = async (e) => {
    e.preventDefault();
    const v = code.trim(); setCode('');
    if (!v) return;
    try { await unlockTools(v); } catch (err) {
      // a wrong code and the rate limit stay silent; only a server that does not know the feature (not restarted after an update) or cannot be reached says so
      if (err.status === 404) toast('This server is out of date - restart the API, then try again', 'warn'); else if (err.status === 0 || err.status >= 500) toast(err.message, 'warn');
    }
  };
  return (
    <form className="tools-gate" onSubmit={submit} autoComplete="off">
      <input type="password" value={code} onChange={(e) => setCode(e.target.value)} autoComplete="new-password" aria-label="Access code" maxLength={60} spellCheck={false} data-lpignore="true" />
      {user.toolsUnlocked && <button type="button" onClick={() => lockTools().catch(() => {})}>Hide again</button>}
    </form>
  );
}

export default function Profile() {
  const { user, patchUser, logout, changePassword } = useAuth();
  const { toast } = useUI();
  const [form, setForm] = useState(() => pick(user));
  const [errors, setErrors] = useState({});
  const [dirty, setDirty] = useState(false);
  const [busy, setBusy] = useState(false);
  const [alerts, setAlerts] = useState({ sms: !!user.alertSms, email: !!user.alertEmail, threshold: user.alertThreshold });
  const [pw, setPw] = useState({ current: '', next: '', again: '' });
  const [pwBusy, setPwBusy] = useState(false);
  const [pwError, setPwError] = useState('');
  const savePassword = async (e) => {
    e.preventDefault();
    if (pw.next.length < 8 || !/[A-Za-z]/.test(pw.next) || !/\d/.test(pw.next)) { setPwError('Use at least 8 characters with a letter and a number'); return; }
    if (pw.next !== pw.again) { setPwError('The two new passwords do not match'); return; }
    setPwError(''); setPwBusy(true);
    try { await changePassword(pw.current, pw.next); setPw({ current: '', next: '', again: '' }); toast('Password changed - other devices were signed out', 'success'); }
    catch (err) { setPwError(err.message); } finally { setPwBusy(false); }
  };

  const locked = [['Registration ID', user.regId], ['Department', user.department], ['Faculty Advisor', user.advisor], ['Programme', user.programme], ['Batch', user.batch]];
  const student = user.roles.includes('student'); // attendance and the guardian's number exist for students only
  const att = user.attendance == null ? null : Number(user.attendance), attTh = user.settings.attendanceThresholdPct;
  const fields = FIELDS.filter(([k]) => student || k !== 'guardianPhone');

  const set = (k, v) => { setForm((f) => ({ ...f, [k]: v })); setDirty(true); };
  const validate = () => {
    const next = {};
    for (const [k, fn] of Object.entries(RULES)) { if (k === 'guardianPhone' && !student) continue; const r = fn(form[k]); if (r !== true) next[k] = r; }
    setErrors(next);
    return !Object.keys(next).length;
  };
  const save = async (e) => {
    e.preventDefault();
    if (!validate()) { toast('Please fix the highlighted fields', 'warn'); return; }
    setBusy(true);
    try {
      const { user: u } = await api.put('/profile', Object.fromEntries(Object.entries(form).map(([k, v]) => [k, v.trim()])));
      patchUser(u); setForm(pick(u)); setDirty(false); toast('Personal details saved', 'success');
    } catch (err) { toast(err.message, 'warn'); } finally { setBusy(false); }
  };
  const saveAvatar = async (a) => {
    try { await api.put('/profile/avatar', { avatar: a }); patchUser({ avatar: a }); toast(is3d(a) ? 'Your 3D avatar is saved' : `Avatar set to ${cap(a)}`, 'success'); } catch (err) { toast(err.message, 'warn'); }
  };

  // Alert preferences autosave (debounced) like the original live-updating panel.
  useEffect(() => {
    // Only students have alert preferences (the API refuses everyone else with 403), and nothing is sent until a value differs from what is saved.
    if (!student || (alerts.sms === !!user.alertSms && alerts.email === !!user.alertEmail && alerts.threshold === user.alertThreshold)) return undefined;
    const t = setTimeout(() => { api.put('/profile/alerts', alerts).then(() => patchUser({ alertSms: alerts.sms ? 1 : 0, alertEmail: alerts.email ? 1 : 0, alertThreshold: alerts.threshold })).catch((e) => toast(e.message, 'warn')); }, 400);
    return () => clearTimeout(t);
  }, [alerts]); // eslint-disable-line react-hooks/exhaustive-deps

  const channels = [alerts.sms && 'SMS', alerts.email && 'email'].filter(Boolean);

  return (
    <div className="page">
      <header className="page-head"><div><span className="eyebrow">Section 3</span><h1 className="display">Personal Information</h1></div><button type="button" className="btn btn-sm signout-m" onClick={logout}>Sign out</button></header>
      <Block id="profile.hero"><section className="clay profile-hero">
        <span className="ph-av" id="phAv"><Avatar kind={user.avatar} /></span>
        <div><h2 className="display">{user.name}</h2><p className="muted">{user.regId} · {user.department}</p></div>
        {student && <span className={`badge-safe big ${att != null && att <= attTh ? 'risk' : ''}`}><Icon name={att != null && att <= attTh ? 'alert' : 'shield'} /> {att == null ? 'Attendance starts with your first college day' : `Attendance ${att}% · ${att > attTh ? 'Safe' : 'At risk'}`}</span>}
      </section></Block>

      <div className="profile-grid">
        <Block id="profile.records"><section className="clay pad records">
          <div className="sec-title"><h3><Icon name="lock" /> Institutional university records</h3><span className="chip">Read-only</span></div>
          <p className="muted small">Maintained by the Registrar&apos;s office. Contact the academic section to request corrections.</p>
          <dl className="locked-list">{locked.map(([k, v]) => <div key={k}><dt>{k}</dt><dd>{v}</dd><span className="lk" aria-label="Locked"><Icon name="lock" /></span></div>)}</dl>
        </section></Block>

        <Block id="profile.personal"><form className="clay pad personal" id="personalForm" noValidate onSubmit={save}>
          <div className="sec-title"><h3><Icon name="user" /> Personal details</h3><span className={`chip ${dirty ? 'chip-amber' : 'chip-green'}`} id="dirty">{dirty ? 'Unsaved changes' : 'Saved'}</span></div>
          <div className="form-grid">
            {fields.map(([k, label, type, ic, extra]) => (
              <label className="field" key={k}><span>{label}</span>
                <div className={`input-wrap ${errors[k] ? 'invalid' : ''}`}><Icon name={ic} />
                  <input id={k} name={k} type={type} value={form[k]} required {...extra} onChange={(e) => set(k, type === 'tel' ? e.target.value.replace(/\D/g, '') : e.target.value)} /></div>
                <small className="err">{errors[k]}</small></label>
            ))}
            <label className="field span2"><span>Bio <small className="muted" id="bioCount">{form.bio.length}/240</small></span>
              <textarea id="bio" name="bio" rows={3} maxLength={240} value={form.bio} onChange={(e) => set('bio', e.target.value)} /></label>
          </div>
          <div className="row gap end">
            <button type="button" className="btn" onClick={() => { setForm(pick(user)); setErrors({}); setDirty(false); }}>Discard</button>
            <button className="btn btn-primary" type="submit" disabled={busy}><Icon name="save" /> Save changes</button>
          </div>
        </form></Block>
      </div>

      <Block id="profile.avatars"><section className="clay pad">
        <div className="sec-title"><h3><Icon name="sparkles" /> Choose your clay avatar</h3></div>
        <div className="avatars" role="radiogroup" aria-label="Avatar">
          {AVATARS.map((a) => (
            <label key={a} className={`av-card ${user.avatar === a ? 'on' : ''}`}><input type="radio" name="avatar" value={a} checked={user.avatar === a} onChange={() => saveAvatar(a)} /><Avatar kind={a} /><b>{cap(a)}</b></label>
          ))}
        </div>
        <div className="sec-title" style={{ marginTop: 22 }}><h3><Icon name="user" /> Or build your own 3D avatar</h3>{is3d(user.avatar) && <span className="chip chip-green">In use</span>}</div>
        <p className="muted small" style={{ margin: '4px 0 12px' }}>Pick a look and move your mouse over the preview — the head follows it. Your avatar appears in the sidebar and on your profile.</p>
        <AvatarStudio saved={user.avatar} onSave={saveAvatar} />
      </section></Block>

      <Block id="profile.password"><section className="clay pad">
        <div className="sec-title"><h3><Icon name="lock" /> Change password</h3></div>
        <form className="form-grid" onSubmit={savePassword} noValidate>
          <input type="text" name="username" value={user.regId} autoComplete="username" readOnly hidden />
          {[['current', 'Current password', 'current-password'], ['next', 'New password', 'new-password'], ['again', 'Repeat new password', 'new-password']].map(([k, label, ac]) => (
            <label key={k} className="field"><span>{label}</span>
              <div className="input-wrap"><Icon name="lock" /><input type="password" value={pw[k]} autoComplete={ac} maxLength={72} onChange={(e) => setPw((p) => ({ ...p, [k]: e.target.value }))} required /></div></label>
          ))}
          {pwError && <small className="err field span2" role="alert">{pwError}</small>}
          <div className="field span2"><button className="btn btn-primary" disabled={pwBusy || !pw.current || !pw.next}>{pwBusy ? 'Saving…' : 'Update password'}</button></div>
        </form>
      </section></Block>

      {student && <Block id="profile.alerts"><section className="clay pad alerts">
        <div className="sec-title"><h3><Icon name="bell" /> Attendance alert preferences</h3></div>
        <div className="alert-grid">
          <div className="toggles">
            <label className="switch"><input type="checkbox" id="smsAlert" checked={alerts.sms} onChange={(e) => setAlerts((s) => ({ ...s, sms: e.target.checked }))} /><span></span><Icon name="phone" /> SMS warnings to {user.phone.replace(/^(\d{2})\d{6}/, '$1••••••')}</label>
            <label className="switch"><input type="checkbox" id="emailAlert" checked={alerts.email} onChange={(e) => setAlerts((s) => ({ ...s, email: e.target.checked }))} /><span></span><Icon name="mail" /> Email warnings to {user.email}</label>
            <label className="field"><span>Warn me when attendance falls below <b id="thVal">{alerts.threshold}%</b></span>
              <input type="range" id="threshold" min="76" max="90" step="1" value={alerts.threshold} onChange={(e) => setAlerts((s) => ({ ...s, threshold: Number(e.target.value) }))} /></label>
          </div>
          <div className="att-viz">
            <div className="att-track"><span className="att-fill" style={{ width: `${att ?? 0}%` }} /><i className="att-min" style={{ left: '75%' }}><em>75% minimum</em></i><i className="att-warn" id="attWarn" style={{ left: `${alerts.threshold}%` }}><em>Alert at {alerts.threshold}%</em></i></div>
            <p className="muted small" id="attMsg">{channels.length
              ? (att == null ? `Your attendance starts with your first college day. We'll send ${channels.join(' and ')} warnings if it drops below ${alerts.threshold}%.` : `You're at ${att}%. We'll send ${channels.join(' and ')} warnings if you drop below ${alerts.threshold}% — ${(att - alerts.threshold).toFixed(1)} points of headroom.`)
              : 'All attendance warnings are off. You will still see the badge in the sidebar.'}</p>
          </div>
        </div>
      </section></Block>}

      {user.activeRole === 'admin' && <ToolsGate />}
    </div>
  );
}
