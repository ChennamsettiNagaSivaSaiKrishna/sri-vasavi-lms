import { useState } from 'react';
import { Link } from 'react-router-dom';
import Icon from '../components/Icon.jsx';
import { useTheme } from '../context/ThemeContext.jsx';
import { BRANCHES, FEATURES, PORTALS, STATS } from '../utils/landingContent.js';
import '../styles/mobile-home.css';

// Home page for phones and tablets (laptops keep the parallax Landing page). Built so it cannot flicker while scrolling:
// one still photo, no scroll-driven script, no stacked moving layers and no blur. Only taps animate. Follows the app's light / dark theme.
export default function MobileHome() {
  const { theme, toggleTheme } = useTheme();
  const roles = Object.keys(PORTALS);
  const [role, setRole] = useState(roles[0]);
  const more = () => document.getElementById('mh-more')?.scrollIntoView({ behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth', block: 'start' });

  return (
    <div className="mh">
      <header className="mh-hero">
        <div className="mh-photo">
          <picture>
            <source media="(min-width: 600px)" srcSet="/assets/campus/photo-900.webp 900w, /assets/campus/photo-1600.webp 1600w" sizes="100vw" />
            <img src="/assets/campus/photo-portrait-720.webp" width="720" height="960" alt="The Central Library at Sri Vasavi Engineering College, Tadepalligudem" fetchpriority="high" decoding="async" />
          </picture>
        </div>
        <div className="mh-bar">
          <Link className="mh-brand" to="/" aria-label="Sri Vasavi LMS home">
            <svg viewBox="0 0 40 40" aria-hidden="true"><circle cx="20" cy="20" r="18" fill="#ef9a3c" /><path d="M20 9c3 4 3 9 0 13-3-4-3-9 0-13Zm-9 7c4 1 7 4 8 8-4 0-7-3-8-8Zm18 0c-1 5-4 8-8 8 1-4 4-7 8-8ZM11 27h18" fill="#fff8ec" stroke="#fff8ec" strokeWidth="1.6" strokeLinecap="round" /></svg>
            <span>Sri Vasavi <b>LMS</b></span>
          </Link>
          <span className="mh-grow" />
          <button type="button" className="mh-round" onClick={toggleTheme} aria-label={theme === 'dark' ? 'Switch to light mode' : 'Switch to dark mode'}><Icon name={theme === 'dark' ? 'sun' : 'moon'} /></button>
          <Link className="mh-btn mh-btn-w mh-login" to="/login" aria-label="Login"><Icon name="login" /><span>Login</span></Link>
        </div>
        <div className="mh-intro">
          <span className="mh-eyebrow">Sri Vasavi Engineering College</span>
          <h1>Welcome to your classroom.</h1>
        </div>
      </header>

      <main className="mh-main">
        <p className="mh-lede">Courses, proctored exams, attendance and certificates — on your phone.</p>
        <div className="mh-acts">
          <Link className="mh-btn mh-btn-p" to="/login"><Icon name="login" /> Sign in</Link>
          <button type="button" className="mh-btn mh-btn-g" onClick={more}>Explore <Icon name="chevD" /></button>
        </div>

        <div className="mh-stats" id="mh-more">
          {STATS.map(([b, s]) => <div className="mh-card mh-stat" key={s}><b>{b}</b><span>{s}</span></div>)}
        </div>

        <h2 className="mh-h2">Eight branches, one way of learning</h2>
        <div className="mh-swipe" role="list" aria-label="Branches (swipe sideways)">
          {BRANCHES.map(([code, name, text]) => (
            <article className="mh-card mh-branch" role="listitem" key={code}><code>{code}</code><h3>{name}</h3><p>{text}</p></article>
          ))}
        </div>

        <h2 className="mh-h2">Built for rigour</h2>
        <div className="mh-feats">
          {FEATURES.map(([icon, title, text]) => (
            <article className="mh-card mh-feat" key={title}><span className="mh-ib"><Icon name={icon} /></span><div><h3>{title}</h3><p>{text}</p></div></article>
          ))}
        </div>

        <h2 className="mh-h2">A workspace for every role</h2>
        <div className="mh-tabs" role="tablist" aria-label="Portals">
          {roles.map((r) => (
            <button key={r} type="button" role="tab" id={`mh-tab-${r}`} aria-selected={role === r} aria-controls="mh-portal" className={role === r ? 'on' : ''} onClick={() => setRole(r)}>{r}</button>
          ))}
        </div>
        <div className="mh-card mh-panel" role="tabpanel" id="mh-portal" aria-labelledby={`mh-tab-${role}`}>
          <ul>{PORTALS[role].map((x) => <li key={x}><Icon name="check" />{x}</li>)}</ul>
        </div>

        <section className="mh-cta">
          <h2>Ready to continue learning?</h2>
          <p>Sign in with your registration ID.</p>
          <Link className="mh-btn mh-btn-w" to="/login"><Icon name="login" /> Sign in</Link>
        </section>
      </main>

      <footer className="mh-foot">© Sri Vasavi Engineering College, Tadepalligudem</footer>
      <div className="mh-dock"><Link className="mh-btn mh-btn-p" to="/login"><Icon name="login" /> Sign in to Sri Vasavi LMS</Link></div>
    </div>
  );
}
