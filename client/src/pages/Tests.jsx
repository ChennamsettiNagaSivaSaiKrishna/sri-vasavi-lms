import Loader from '../components/Loader.jsx';
import { useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import Icon from '../components/Icon.jsx';
import Badge from '../components/Badge.jsx';
import { useApi } from '../hooks/useApi.js';
import { useAuth } from '../context/AuthContext.jsx';
import { useUI } from '../context/UIContext.jsx';
import { api } from '../api/client.js';
import ReportDownload from '../components/ReportDownload.jsx';
import { fmt } from '../utils/format.js';
import { downloadText } from '../utils/certificate.js';
import { loadXLSX } from '../utils/xlsx.js';

const BANK_TEST = 't1';
const when = (ms) => new Date(ms).toLocaleString('en-IN', { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' });
// "2 days", "5 hours", "20 min" left
const left = (ms) => { const m = Math.max(1, Math.round(ms / 60000)); return m >= 1440 ? `${Math.round(m / 1440)} day${Math.round(m / 1440) === 1 ? '' : 's'}` : m >= 60 ? `${Math.round(m / 60)} h` : `${m} min`; };
const SOON_MS = 48 * 3600 * 1000;
const STATUS = {
  live: <Badge kind="live">Live now</Badge>,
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
            const closed = t.status === 'completed' && t.score == null && !t.noAttempts && user.activeRole === 'student'; // the faculty's last date passed and the student never took it
            const soon = user.activeRole === 'student' && t.status === 'live' && t.score == null && t.closesAt && t.closesAt - Date.now() < SOON_MS && t.closesAt > Date.now();
            return (
            <article key={t.id} className={`test-card clay ${t.status}`}>
              <div className="tc-top">{closed ? <Badge kind="missed">Missed</Badge> : STATUS[t.status]}{soon && <Badge kind="closes">Closes in {left(t.closesAt - Date.now())}</Badge>}<span className="muted small">{t.closesAt ? `${closed || t.closesAt <= Date.now() ? 'Closed' : 'Closes'} ${when(t.closesAt)}` : t.status === 'completed' && t.window.startsWith('Closes') ? 'Submitted just now' : t.window}</span></div>
              <h3>{t.title}</h3><p className="muted">{t.course}</p>
              <div className="tc-meta"><span><Icon name="clock" /> {fmt(t.durationSec)}</span><span><Icon name="target" /> {t.marks} marks</span>{t.attemptsAllowed > 1 && user.activeRole === 'student' ? <span><Icon name="redo" /> Attempt {Math.min(t.attemptsUsed, t.attemptsAllowed)} of {t.attemptsAllowed}</span> : null}{t.minSubmitSec ? <span><Icon name="lock" /> Submit after {fmt(t.minSubmitSec)}</span> : null}</div>
              <div className="tc-cta">
                {t.status === 'live' && user.activeRole === 'student' && <Link className="btn btn-primary" to={`/exam/${t.id}`}><Icon name="shield" /> {t.attemptStarted ? 'Resume exam' : t.retake ? `Take again · ${t.attemptsAllowed - t.attemptsUsed} left` : 'Begin proctored exam'}</Link>}
                {t.status === 'upcoming' && user.activeRole === 'student' && <button className="btn" disabled><Icon name="clock" /> Not open yet</button>}
                {closed && <span className="muted">The deadline has passed</span>}
                {t.noAttempts && user.activeRole === 'student' && <span className="muted">No attempts left. Ask your faculty if you need another.</span>}
                {!closed && t.score != null && <span className="score">{t.attemptsAllowed > 1 ? 'Best ' : ''}{t.score}/{t.of}</span>}
                {t.allowReport && user.activeRole === 'student' && <ReportDownload kind="report" label="Report" small align="right" getData={() => api.get(`/tests/${t.id}/report`)} />}
              </div>
            </article>
            );
          })}
        </div>
      )}
    </div>
  );
}
