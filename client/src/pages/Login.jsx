import { useRef, useState } from 'react';
import { Link, Navigate, useLocation, useNavigate } from 'react-router-dom';
import Icon from '../components/Icon.jsx';
import Backdrop from '../components/Backdrop.jsx';
import { AlgorithmBack, AlgorithmFront, useSceneParallax } from '../components/AlgorithmScene.jsx';
import ThemeSwitcher from '../components/ThemeSwitcher.jsx';
import { useAuth } from '../context/AuthContext.jsx';
import '../styles/landing.css';

const ROLES = ['Student', 'Faculty', 'HOD', 'Principal', 'Management', 'Admin'];

// Themed sign-in: same backdrop, glass and clay language as the landing page, over a parallax computer-science drawing board.
export default function Login() {
  const { user, login } = useAuth();
  const navigate = useNavigate();
  const from = useLocation().state?.from || '/';
  const [regId, setRegId] = useState('');
  const [password, setPassword] = useState('');
  const [show, setShow] = useState(false);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const wrap = useRef(null);
  useSceneParallax(wrap);

  if (user) return <Navigate to={from} replace />;

  const submit = async (e) => {
    e.preventDefault();
    setBusy(true); setError('');
    try { await login(regId.trim(), password); navigate(from, { replace: true }); } catch (err) { setError(err.message); } finally { setBusy(false); }
  };

  return (
    <div className="lg-wrap" ref={wrap} style={{ '--p': 0.25 }}>
      <Backdrop />
      <AlgorithmBack />
      <div className="absolute left-3 right-3 top-3 z-10 flex items-center justify-between sm:left-6 sm:right-6 sm:top-5">
        <Link to="/" className="btn min-h-[44px]"><Icon name="arrowL" /> Home</Link>
        <ThemeSwitcher />
      </div>

      <div className="lg-card lp-glass mt-14 sm:mt-10">
        <aside className="lg-art">
          <div>
            <span className="eyebrow light">Sri Vasavi Engineering College</span>
            <h1 className="display" style={{ fontSize: 'clamp(1.9rem, 5vw, 2.8rem)', margin: '8px 0 0' }}>Sign in to<br />Sri Vasavi LMS</h1>
          </div>
          <p className="lg-hide-sm m-0 max-w-xs text-sm opacity-90">Courses, verified video progress, proctored exams and certificates — one sign-in for every role on campus.</p>
          <div className="lg-hide-sm flex flex-wrap gap-2">{ROLES.map((r) => <span key={r} className="rounded-full px-3 py-1 text-xs font-bold" style={{ background: 'rgba(255,255,255,0.22)' }}>{r}</span>)}</div>
        </aside>

        <form className="lg-form" onSubmit={submit}>
          <div><span className="eyebrow">Sign in</span><h2 className="display" style={{ fontSize: '1.7rem' }}>Access your portal</h2></div>
          <label className="field"><span>Registration / Roll ID</span>
            <div className="input-wrap"><Icon name="user" /><input value={regId} onChange={(e) => setRegId(e.target.value)} autoComplete="username" autoCapitalize="characters" autoFocus required /></div></label>
          <label className="field"><span>Password</span>
            <div className="input-wrap"><Icon name="lock" /><input type={show ? 'text' : 'password'} value={password} onChange={(e) => setPassword(e.target.value)} autoComplete="current-password" required />
              <button type="button" onClick={() => setShow((s) => !s)} aria-label={show ? 'Hide password' : 'Show password'} className="grid h-8 w-8 place-items-center rounded-full border-0 bg-transparent text-muted"><Icon name="eyeOff" /></button></div></label>
          {error && <small className="err" role="alert">{error}</small>}
          <button className="btn btn-primary btn-lg min-h-[48px]" disabled={busy}>{busy ? 'Signing in…' : <>Sign in <Icon name="chevR" /></>}</button>
      </form>
      </div>
      <AlgorithmFront />
    </div>
  );
}
