import { useCallback, useEffect, useRef, useState } from 'react';
import Icon from './Icon.jsx';
import { api } from '../api/client.js';
import { useUI } from '../context/UIContext.jsx';
import { useAuth } from '../context/AuthContext.jsx';
import { fmt } from '../utils/format.js';
import { YouTubeMedia, youtubeId } from '../utils/youtube.js';
import { YT_ERRORS, fileError } from '../utils/videoErrors.js';

const MAX_RATE = 1.5;

const SYNC_EVERY_MS = 12000; // play, pause, end and leaving the page also sync at once; the server clamp allows 1.6x elapsed time + 2 s

// Non-skippable player. Verified watch time is tracked locally for instant feedback and synced to the API, which clamps it
// to real elapsed time and alone decides completion.
// `topic` is one video item. onProgress({ id, watched, resume, done }) reports the latest saved position to the page after every sync and when the
// player closes, so reopening the video (or opening it again after collapsing its unit) continues from where the student really was.
export default function VideoPlayer({ topic, onComplete, onProgress }) {
  const { toast } = useUI();
  const { user } = useAuth();
  const PCT = user.settings.videoThresholdPct, THRESHOLD = PCT / 100;
  const yt = youtubeId(topic.src);
  const videoRef = useRef(null), holderRef = useRef(null), mediaRef = useRef(null), speedRef = useRef(null), scrubRef = useRef(null), verifiedBar = useRef(null), playedBar = useRef(null), threshBar = useRef(null);
  const curEl = useRef(null), durEl = useRef(null), vwEl = useRef(null), thEl = useRef(null), atEl = useRef(null), taRef = useRef(null);
  const live = useRef({ verified: Math.min(topic.watched || 0, topic.duration), dur: topic.duration, threshold: Math.ceil(topic.duration * THRESHOLD), completed: topic.done, syncing: false, flashT: 0, pos: Math.max(0, topic.resume || 0) });
  const onCompleteRef = useRef(onComplete);
  onCompleteRef.current = onComplete;
  const onProgressRef = useRef(onProgress);
  onProgressRef.current = onProgress;

  const [playing, setPlaying] = useState(false);
  const [leftTab, setLeftTab] = useState(false);
  const [drawer, setDrawer] = useState(false);
  const [flashMsg, setFlashMsg] = useState('');
  const [completed, setCompleted] = useState(topic.done);
  const [pct, setPct] = useState(0);
  const [notes, setNotes] = useState([]);
  const [verifiedForNotes, setVerifiedForNotes] = useState(live.current.verified);
  const [failed, setFailed] = useState('');
  const [short, setShort] = useState(null); // { need, real }: the video is shorter than the faculty's duration allows, so it cannot be completed
  const [ready, setReady] = useState(!yt);
  const media = () => (yt ? mediaRef.current : videoRef.current);

  // YouTube: build the iframe player and expose it through the same interface as a <video> element.
  useEffect(() => {
    if (!yt) return undefined;
    let alive = true; const m = new YouTubeMedia();
    // A fresh element per mount: the YouTube API replaces the element it is given, so reusing one (StrictMode remount) breaks the player.
    const el = document.createElement('div'); holderRef.current.appendChild(el);
    m.addEventListener('error', () => { if (alive) setFailed(YT_ERRORS[m.errorCode] || 'This YouTube video could not be loaded.'); });
    m.mount(el, yt).then(() => { if (alive && !m.errorCode) { mediaRef.current = m; setReady(true); } }).catch(() => setFailed('YouTube could not be reached. Check your connection, or that YouTube is not blocked on this network.'));
    return () => { alive = false; mediaRef.current = null; m.destroy(); holderRef.current?.replaceChildren(); };
  }, [yt, topic.id]);

  const flash = useCallback((msg) => {
    setFlashMsg(msg);
    clearTimeout(live.current.flashT);
    live.current.flashT = setTimeout(() => setFlashMsg(''), 2200);
  }, []);

  useEffect(() => { api.get(`/items/${topic.id}/notes`).then((r) => setNotes(r.notes)).catch(() => {}); }, [topic.id]);

  useEffect(() => {
    if (!ready) return undefined;
    const L = live.current, video = media(), scrub = scrubRef.current;
    const paint = () => {
      const d = L.dur || 1;
      verifiedBar.current.style.width = `${(L.verified / d) * 100}%`;
      playedBar.current.style.width = `${(video.currentTime / d) * 100}%`;
      threshBar.current.style.left = `${(L.threshold / d) * 100}%`;
      curEl.current.textContent = fmt(video.currentTime);
      vwEl.current.textContent = fmt(L.verified);
      atEl.current.textContent = fmt(video.currentTime);
      if (document.activeElement !== scrub) scrub.value = video.currentTime;
    };
    const syncNow = async (keepalive = false) => {
      if (L.syncing && !keepalive) return;
      L.syncing = true;
      try {
        const r = await api.post(`/items/${topic.id}/progress`, { watched: L.verified, position: L.pos }, { keepalive });
        setPct(Math.min(100, (Math.min(L.verified, r.watched + 3) / L.threshold) * 100));
        onProgressRef.current?.({ id: topic.id, watched: r.watched, resume: r.resume, done: r.done });
        if (r.done && !L.completed) {
          L.completed = true; setCompleted(true);
          toast(`“${topic.title}” marked complete`, 'success');
          onCompleteRef.current?.(r);
        }
      } catch (e) {
        if (e.status === 403) { video.pause(); flash(e.message); }
      } finally { L.syncing = false; }
    };

    let timer = 0;
    const startTimer = () => { clearInterval(timer); timer = setInterval(() => syncNow(), SYNC_EVERY_MS); };
    const stopTimer = () => clearInterval(timer);

    const onMeta = () => {
      // Faculty-entered duration drives the threshold; clamp to the real media length if it is shorter.
      L.dur = Math.min(topic.duration, video.duration || topic.duration);
      // The server decides completion from the faculty's duration, so the player shows that same figure. (It used to shrink it to the real length, so the bar
      // said 100% while the server still refused to complete a video that is shorter than the duration the faculty entered.)
      L.threshold = Math.ceil(topic.duration * THRESHOLD);
      const real = Number(video.duration) || 0;
      setShort(real > 0 && L.threshold > Math.ceil(real) ? { need: L.threshold, real: Math.round(real) } : null);
      durEl.current.textContent = fmt(L.dur); thEl.current.textContent = fmt(L.threshold);
      scrub.max = L.dur;
      const resumeAt = Math.min(topic.resume || L.verified, L.verified, Math.max(0, L.dur - 0.5));
      if (resumeAt > 0.5) { video.currentTime = resumeAt; flash(`Resumed at ${fmt(resumeAt)}`); }
      setPct(Math.min(100, (L.verified / L.threshold) * 100));
      paint();
    };
    const onTime = () => {
      const t = video.currentTime;
      L.pos = t;
      // Only natural forward playback extends verified time (a small delta means no jump).
      if (!video.seeking && t > L.verified && t - L.verified < 1.6) { L.verified = Math.min(t, L.dur); setVerifiedForNotes(L.verified); }
      if (t > L.dur) { video.pause(); video.currentTime = L.dur; }
      paint();
      if (!L.completed && L.verified >= L.threshold - 0.05) syncNow();
    };
    const onSeeking = () => {
      if (video.currentTime > L.verified + 0.6) { video.currentTime = L.verified; flash('Skipping ahead is disabled — snapped back to your verified time'); }
    };
    const onRate = () => {
      if (video.playbackRate > MAX_RATE) { video.playbackRate = MAX_RATE; flash('Playback speed is capped at 1.5x'); }
      if (speedRef.current) speedRef.current.value = String(video.playbackRate);
    };
    const onPlay = () => { setPlaying(true); setLeftTab(false); syncNow(); startTimer(); };
    const onPause = () => { L.pos = video.currentTime; setPlaying(false); stopTimer(); syncNow(true); };
    const onEnded = () => { L.verified = Math.max(L.verified, L.dur); setVerifiedForNotes(L.verified); stopTimer(); syncNow(true); };
    const onError = () => setFailed(yt ? (YT_ERRORS[video.errorCode] || 'This YouTube video could not be played.') : fileError(video, topic.src));
    const noCtx = (e) => e.preventDefault();
    const onAway = () => { if (!video.paused) { video.pause(); setLeftTab(true); } };
    const onVis = () => { if (document.hidden) onAway(); };

    video.addEventListener('loadedmetadata', onMeta); video.addEventListener('timeupdate', onTime); video.addEventListener('seeking', onSeeking);
    video.addEventListener('ratechange', onRate); video.addEventListener('play', onPlay); video.addEventListener('pause', onPause);
    video.addEventListener('ended', onEnded); video.addEventListener('error', onError); video.addEventListener('contextmenu', noCtx);
    window.addEventListener('blur', onAway); document.addEventListener('visibilitychange', onVis);
    if (video.readyState >= 1) onMeta();
    paint();

    return () => {
      stopTimer();
      // hand the page the real position before the player goes away (the saved copy on the server is updated by the sync below)
      onProgressRef.current?.({ id: topic.id, watched: L.verified, resume: L.pos });
      if (!video.paused || L.verified > (topic.watched || 0)) syncNow(true);
      video.pause();
      video.removeEventListener('loadedmetadata', onMeta); video.removeEventListener('timeupdate', onTime); video.removeEventListener('seeking', onSeeking);
      video.removeEventListener('ratechange', onRate); video.removeEventListener('play', onPlay); video.removeEventListener('pause', onPause);
      video.removeEventListener('ended', onEnded); video.removeEventListener('error', onError); video.removeEventListener('contextmenu', noCtx);
      window.removeEventListener('blur', onAway); document.removeEventListener('visibilitychange', onVis);
    };
  }, [topic.id, ready]); // eslint-disable-line react-hooks/exhaustive-deps

  const toggle = () => {
    const v = media();
    if (!v) return;
    setLeftTab(false);
    if (v.paused) v.play().catch(() => flash('Press play again to start')); else v.pause();
  };
  const onScrub = (e) => {
    const L = live.current, v = media(), want = Number(e.target.value);
    if (want > L.verified + 0.3) { e.target.value = L.verified; v.currentTime = L.verified; flash('You can only seek within verified watch time'); } else v.currentTime = want;
  };
  const addNote = async () => {
    const ta = taRef.current, text = ta.value.trim();
    if (!text) { ta.focus(); return; }
    const t = Math.round(media().currentTime * 10) / 10;
    try {
      const { note } = await api.post(`/items/${topic.id}/notes`, { t, text });
      setNotes((l) => [...l, note].sort((a, b) => a.t - b.t)); ta.value = '';
    } catch (e) { toast(e.message, 'warn'); }
  };
  const delNote = async (id) => { setNotes((l) => l.filter((n) => n.id !== id)); api.del(`/notes/${id}`).catch(() => {}); };

  const L = live.current;
  return (
    <div className={`vp ${drawer ? 'drawer-open' : ''}`}>
      <div className="vp-main">
        <div className={`vp-stage ${playing ? 'playing' : ''} ${leftTab ? 'left-tab' : ''}`}>
          {yt
            ? <div className="vp-yt" style={{ position: 'absolute', inset: 0, pointerEvents: 'none' }}><div ref={holderRef} /></div>
            : <video ref={videoRef} playsInline preload="metadata" src={topic.src} disablePictureInPicture controlsList="nodownload noplaybackrate noremoteplayback" onClick={toggle} />}
          {yt && <div style={{ position: 'absolute', inset: 0 }} onClick={toggle} />}
          <button className="vp-big" aria-label="Play" onClick={toggle}><Icon name="play" /></button>
          <div className={`vp-flash ${flashMsg ? 'on' : ''}`} role="status">{flashMsg}</div>
          <div className="vp-paused-blur" onClick={toggle}><div><Icon name="eyeOff" /><b>Paused — you left this tab</b><span>Playback auto-pauses when the window loses focus.</span></div></div>
        </div>
        <div className="vp-bar">
          <div className="vp-track" title="You can only seek within your verified watch time">
            <div className="vp-verified" ref={verifiedBar} /><div className="vp-played" ref={playedBar} />
            <div className="vp-thresh" ref={threshBar} title={`Mandatory ${PCT}% mark`} />
            <input ref={scrubRef} className="vp-scrub" type="range" min="0" max={topic.duration} step="0.1" defaultValue="0" aria-label="Seek (limited to verified time)" onChange={onScrub} />
          </div>
          <div className="vp-controls">
            <button className="vp-btn vp-toggle" aria-label="Play" onClick={toggle}><Icon name={playing ? 'pause' : 'play'} /></button>
            <span className="vp-time mono"><span className="cur" ref={curEl}>0:00</span> / <span className="dur" ref={durEl}>{fmt(topic.duration)}</span></span>
            <span className="vp-verif"><i />Verified <b className="mono vw" ref={vwEl}>0:00</b> · need <b className="mono th" ref={thEl}>{fmt(L.threshold)}</b></span>
            <span className="grow" />
            <label className="vp-speed">Speed
              <select ref={speedRef} aria-label="Playback speed (max 1.5x)" defaultValue="1" onChange={(e) => { media().playbackRate = Math.min(MAX_RATE, Number(e.target.value)); }}>
                {[0.5, 0.75, 1, 1.25, 1.5].map((r) => <option key={r} value={r}>{r}x</option>)}
              </select>
            </label>
            <button className="vp-btn vp-notes-btn" aria-label="Notes" data-tip="Timestamped notes" onClick={() => setDrawer((d) => !d)}><Icon name="notes" /><span className="nbadge">{notes.length || ''}</span></button>
            <button className="vp-btn vp-fs" aria-label="Fullscreen" onClick={() => (document.fullscreenElement ? document.exitFullscreen() : scrubRef.current.closest('.vp-main').querySelector('.vp-stage').requestFullscreen?.())}><Icon name="maximize" /></button>
          </div>
        </div>
        {short && !completed && <div className="vp-short" role="alert"><Icon name="alert" /><span>This video is only <b>{fmt(short.real)}</b> long, but your faculty set its duration to <b>{fmt(topic.duration)}</b>, so <b>{fmt(short.need)}</b> would have to be watched. It cannot be marked complete until the faculty corrects the duration, so please tell them. Your watch time is saved and counts as soon as it is fixed.</span></div>}
        <div className="vp-meta">
          <span><Icon name="clock" /> Faculty duration <b>{fmt(topic.duration)}</b></span>
          <span><Icon name="target" /> Mandatory watch ({PCT}%) <b>{fmt(L.threshold)}</b></span>
          <span className="vp-status">
            {failed ? <span className="chip chip-red" role="alert">{failed}</span>
              : completed ? <span className="chip chip-green"><Icon name="check" /> Completed — threshold met</span>
                : <span className="chip chip-amber">{Math.round(pct)}% of mandatory watch</span>}
          </span>
        </div>
      </div>
      <aside className="vp-drawer" aria-label="Notes">
        <header><b>Notes</b><button className="vp-btn vp-close" aria-label="Close notes" onClick={() => setDrawer(false)}><Icon name="x" /></button></header>
        <div className="vp-add">
          <textarea ref={taRef} rows={3} placeholder="Jot something at the current timestamp…" />
          <button className="btn btn-sm btn-primary vp-add-btn" onClick={addNote}>Add at <span className="mono at" ref={atEl}>0:00</span></button>
        </div>
        <ul className="vp-notes">
          {notes.length ? notes.map((n) => (
            <li key={n.id}>
              <button className="ts mono" disabled={n.t > verifiedForNotes + 0.5} onClick={() => { media().currentTime = Math.min(n.t, live.current.verified); }}>{fmt(n.t)}</button>
              <p>{n.text}</p>
              <button className="vp-btn del" aria-label="Delete note" onClick={() => delNote(n.id)}><Icon name="x" /></button>
            </li>
          )) : <li className="empty">No notes yet. Notes are saved with the timestamp so you can jump back.</li>}
        </ul>
      </aside>
    </div>
  );
}
