import Loader from '../components/Loader.jsx';
import { useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import Icon from '../components/Icon.jsx';
import { useApi } from '../hooks/useApi.js';
import { useAuth } from '../context/AuthContext.jsx';
import { useUI } from '../context/UIContext.jsx';
import { api } from '../api/client.js';
import { fmt } from '../utils/format.js';
import { downloadText } from '../utils/certificate.js';
import { loadXLSX } from '../utils/xlsx.js';

const BANK_TEST = 't1';
const when = (ms) => new Date(ms).toLocaleString('en-IN', { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' });
const STATUS = {
  live: <span className="chip chip-red pulse">● Live now</span>,
  upcoming: <span className="chip">Upcoming</span>,
  completed: <span className="chip chip-green">Completed</span>,
};

export default function Tests() {
  const { user } = useAuth();
  const { data, error, loading, reload } = useApi('/tests');
  const tests = data?.tests || [];
  const bankTest = tests.find((t) => t.id === BANK_TEST);

  return (
    <div className="page">
      <header className="page-head"><div><span className="eyebrow">Section 4</span><h1 className="display">Tests &amp; Quizzes</h1><p className="muted">Proctored examination suite — webcam presence checks, randomized papers and auto-save.</p></div></header>
      {error && <p className="err" role="alert">{error.message}</p>}
      {loading && !data ? <Loader inline label="Loading tests…" /> : (
        <div className="test-grid">
          {tests.map((t) => {
            const closed = t.status === 'completed' && t.score == null && user.activeRole === 'student'; // the faculty's last date passed and the student never took it
            return (
            <article key={t.id} className={`test-card clay ${t.status}`}>
              <div className="tc-top">{closed ? <span className="chip chip-red">Closed</span> : STATUS[t.status]}<span className="muted small">{t.closesAt ? `${closed || t.closesAt <= Date.now() ? 'Closed' : 'Closes'} ${when(t.closesAt)}` : t.status === 'completed' && t.window.startsWith('Closes') ? 'Submitted just now' : t.window}</span></div>
              <h3>{t.title}</h3><p className="muted">{t.course}</p>
              <div className="tc-meta"><span><Icon name="clock" /> {fmt(t.durationSec)}</span><span><Icon name="target" /> {t.marks} marks</span>{t.minSubmitSec ? <span><Icon name="lock" /> Submit after {fmt(t.minSubmitSec)}</span> : null}</div>
              <div className="tc-cta">
                {t.status === 'live' && user.activeRole === 'student' && <Link className="btn btn-primary" to={`/exam/${t.id}`}><Icon name="shield" /> {t.attemptStarted ? 'Resume exam' : 'Begin proctored exam'}</Link>}
                {t.status === 'upcoming' && user.activeRole === 'student' && <button className="btn" disabled><Icon name="clock" /> Not open yet</button>}
                {closed && <span className="muted">The deadline has passed</span>}
                {t.status === 'completed' && !closed && t.score != null && <span className="score">{t.score}/{t.of}</span>}
              </div>
            </article>
            );
          })}
        </div>
      )}
    </div>
  );
}
