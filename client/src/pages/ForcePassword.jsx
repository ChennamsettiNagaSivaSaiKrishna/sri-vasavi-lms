import { useState } from 'react';
import Icon from '../components/Icon.jsx';
import { useAuth } from '../context/AuthContext.jsx';

// Shown instead of the app while an account still has the default password (new accounts and admin resets).
export default function ForcePassword() {
  const { user, changePassword, logout } = useAuth();
  const [f, setF] = useState({ current: '', next: '', again: '' });
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);

  const submit = async (e) => {
    e.preventDefault();
    if (f.next.length < 8 || !/[A-Za-z]/.test(f.next) || !/\d/.test(f.next)) { setErr('Use at least 8 characters with a letter and a number'); return; }
    if (f.next !== f.again) { setErr('The two new passwords do not match'); return; }
    setErr(''); setBusy(true);
    try { await changePassword(f.current, f.next); } catch (x) { setErr(x.message); } finally { setBusy(false); }
  };

  return (
    <div className="lg-wrap">
      <form className="lg-card clay" style={{ gridTemplateColumns: '1fr', maxWidth: 520 }} onSubmit={submit} noValidate>
        <div className="lg-form">
          <span className="eyebrow">Welcome, {user.name.split(' ')[0]}</span>
          <h1 className="display" style={{ fontSize: '1.9rem', margin: '2px 0' }}>Choose your own password</h1>
          <p className="muted" style={{ margin: 0 }}>Your account was set up with a shared default password. For your safety, set a password only you know before you continue.</p>
          <input type="text" name="username" value={user.regId} autoComplete="username" readOnly hidden />
          {[['current', 'Current (default) password', 'current-password'], ['next', 'New password', 'new-password'], ['again', 'Repeat new password', 'new-password']].map(([k, label, ac]) => (
            <label key={k} className="field"><span>{label}</span>
              <div className="input-wrap"><Icon name="lock" /><input type="password" value={f[k]} autoComplete={ac} maxLength={72} required onChange={(e) => setF((s) => ({ ...s, [k]: e.target.value }))} /></div></label>
          ))}
          <small className="muted">At least 8 characters, with a letter and a number, different from the current one.</small>
          {err && <small className="err" role="alert">{err}</small>}
          <button className="btn btn-primary btn-lg" disabled={busy || !f.current || !f.next}>{busy ? 'Saving…' : 'Save and continue'}</button>
          <button type="button" className="btn btn-sm" onClick={logout}>Sign out</button>
        </div>
      </form>
    </div>
  );
}
