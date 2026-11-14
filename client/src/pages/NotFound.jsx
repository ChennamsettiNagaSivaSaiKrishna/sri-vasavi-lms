import { useEffect } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import Icon from '../components/Icon.jsx';
import '../styles/notfound.css';

// 404 "Marked absent": the missing page gets a report card with a red stamp. Used inside the signed-in shell and on its own for visitors.
export default function NotFound({ standalone = false }) {
  const { pathname } = useLocation();
  const navigate = useNavigate();
  const today = new Date().toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' });
  const canGoBack = typeof history !== 'undefined' && history.length > 1;

  useEffect(() => {
    const prev = document.title;
    document.title = 'Page not found · Sri Vasavi LMS';
    return () => { document.title = prev; };
  }, []);

  return (
    <div className={standalone ? 'nf-screen' : 'page'}>
      <section className="nf" aria-labelledby="nf-title">
        <div className="nf-card" aria-hidden="true">
          <h4>Sri Vasavi · Report card</h4>
          <dl>
            <dt>Page</dt><dd className="nf-path">{pathname}</dd>
            <dt>Status</dt><dd>Not found</dd>
            <dt>Attendance</dt><dd>0%</dd>
            <dt>Date</dt><dd>{today}</dd>
            <dt>Remarks</dt><dd>Wandered off</dd>
          </dl>
          <div className="nf-stamp">404</div>
        </div>
        <p className="eyebrow">Error 404</p>
        <h1 id="nf-title" className="display">This page was marked absent</h1>
        <p className="muted">We looked everywhere in the register and couldn’t find <b className="nf-inline">{pathname}</b>. The link may be old, or the page may have moved.</p>
        <div className="nf-acts">
          <Link className="btn btn-primary" to="/"><Icon name="arrowL" /> {standalone ? 'Back to home' : 'Back to class'}</Link>
          {canGoBack && <button type="button" className="btn" onClick={() => navigate(-1)}>Go back</button>}
        </div>
      </section>
    </div>
  );
}
