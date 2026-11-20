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
import { matches, Hl, SearchBox, Chips } from '../components/ListFilters.jsx';

const BANK_TEST = 't1';
const when = (ms) => new Date(ms).toLocaleString('en-IN', { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' });
// "2 days", "5 hours", "20 min" left
const left = (ms) => { const m = Math.max(1, Math.round(ms / 60000)); return m >= 1440 ? `${Math.round(m / 1440)} day${Math.round(m / 1440) === 1 ? '' : 's'}` : m >= 60 ? `${Math.round(m / 60)} h` : `${m} min`; };
const SOON_MS = 48 * 3600 * 1000;
// the student's chips: something to take now, not open yet, done, missed (the last date passed and it was never taken)
const KINDS = [['todo', 'To do'], ['up', 'Upcoming'], ['done', 'Done'], ['missed', 'Missed'], ['all', 'All']];
const kindOf = (t) => (t.status === 'live' && !t.noAttempts && (t.score == null || t.attemptStarted) ? 'todo' : t.status === 'upcoming' ? 'up' : t.status === 'completed' && t.score == null && !t.noAttempts ? 'missed' : 'done');
const EMPTY = { todo: ['Nothing to do right now', 'New quizzes appear here as soon as your faculty opens them.'], up: ['No upcoming quizzes', ''], done: ['Nothing submitted yet', ''], missed: ['Nothing missed', 'Well done.'], all: ['No quizzes yet', ''] };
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
  // students: chips and (with more than 6 quizzes) a search box; the page opens on To do when there is something to take
  const student = user.activeRole === 'student';
  const [q, setQ] = useState('');
  const [kind, setKind] = useState(null);
  const inScope = tests.filter((t) => matches(q, t.title, t.course));
  const k = kind || (tests.some((t) => kindOf(t) === 'todo') ? 'todo' : 'all');
  const shown = !student ? tests : inScope.filter((t) => k === 'all' || kindOf(t) === k).sort(k === 'todo' ? (a, b) => (a.closesAt || Infinity) - (b.closesAt || Infinity) : () => 0);

  return (
    <div className="page">
      <header className="page-head"><div><span className="eyebrow">Section 4</span><h1 className="display">Tests &amp; Quizzes</h1><p className="muted">Proctored examination suite — webcam presence checks, randomized papers and auto-save.</p></div></header>
      {error && <p className="err" role="alert">{error.message}</p>}
      {loading && !data ? <Loader inline label="Loading tests…" /> : (
        <>
        {student && tests.length > 0 && (
          <div className="lf-bar tf-bar">
            {tests.length > 6 && <SearchBox value={q} onChange={setQ} placeholder="Search quizzes or courses" label="Search quizzes" />}
            <Chips label="Show" value={k} onChange={setKind} items={KINDS.map(([key, l]) => [key, l, inScope.filter((t) => key === 'all' || kindOf(t) === key).length])} />
          </div>
        )}
        {student && tests.length > 0 && !shown.length && <div className="qz-empty"><b>{q ? 'No quiz matches' : EMPTY[k][0]}</b>{q ? <span>Try another word.</span> : EMPTY[k][1] && <span>{EMPTY[k][1]}</span>}</div>}
        <div className="test-grid">
          {shown.map((t) => {
            const closed = t.status === 'completed' && t.score == null && !t.noAttempts && user.activeRole === 'student'; // the faculty's last date passed and the student never took it
            const soon = user.activeRole === 'student' && t.status === 'live' && t.score == null && t.closesAt && t.closesAt - Date.now() < SOON_MS && t.closesAt > Date.now();
            return (
            <article key={t.id} className={`test-card clay ${t.status}`}>
              <div className="tc-top">{closed ? <Badge kind="missed">Missed</Badge> : STATUS[t.status]}{soon && <Badge kind="closes">Closes in {left(t.closesAt - Date.now())}</Badge>}<span className="muted small">{t.closesAt ? `${closed || t.closesAt <= Date.now() ? 'Closed' : 'Closes'} ${when(t.closesAt)}` : t.status === 'completed' && t.window.startsWith('Closes') ? 'Submitted just now' : t.window}</span></div>
              <h3><Hl text={t.title} q={q} /></h3><p className="muted"><Hl text={t.course} q={q} /></p>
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
        </>
      )}
    </div>
  );
}
