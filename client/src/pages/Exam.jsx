import Loader from '../components/Loader.jsx';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link, useLocation, useNavigate, useParams } from 'react-router-dom';
import Icon from '../components/Icon.jsx';
import { api, uploadRaw } from '../api/client.js';
import { useUI } from '../context/UIContext.jsx';
import { fmt } from '../utils/format.js';
import ReportDownload from '../components/ReportDownload.jsx';
import { createTracker, statusOf as faceStatus, planFor, PHOTO_REASON, WARNING, WARNING_SHORT } from '../utils/faceRules.js';
import { loadFaceDetector, loadFaceDetectorWithin, loadFaceDetectorCpu, loadPhoneDetector, loadPhoneDetectorWithin, readFaces, readPhone } from '../utils/faceEngine.js';

const LETTERS = ['A', 'B', 'C', 'D', 'E', 'F'];
const statusOf = (s) => (s.flag ? 'flagged' : s.ans != null ? 'answered' : s.seen ? 'visited' : 'unvisited');

// ---- camera helpers -------------------------------------------------------------------------------------------------
function useCamera() {
  const streams = useRef([]);
  const start = useCallback(async (videoEl) => {
    try {
      const s = await navigator.mediaDevices.getUserMedia({ video: { width: 320, height: 240, facingMode: 'user' }, audio: false });
      streams.current.push(s);
      if (videoEl) videoEl.srcObject = s;
      return true;
    } catch { return false; }
  }, []);
  const stop = useCallback(() => { streams.current.forEach((s) => s.getTracks().forEach((t) => t.stop())); streams.current = []; }, []);
  useEffect(() => stop, [stop]);
  return { start, stop };
}

// the on-device face checks run when the camera is on and the admin has at least one of them switched on
const faceChecksOn = (px) => !!(px && px.on && px.face && Object.values(px.face).some((f) => f.on));

// ---- preflight --------------------------------------------------------------------------------------------------------
function Preflight({ test, questionCount, onBegin }) {
  const px = test.proctor || { on: true, cameraRequired: false }; // what the admin and the faculty decided for this quiz
  const { start, stop } = useCamera();
  const vid = useRef(null);
  const [camOk, setCamOk] = useState(null);
  const [agree, setAgree] = useState(false);
  const [busy, setBusy] = useState(false);

  useEffect(() => { document.body.classList.add('exam-mode'); if (px.on) start(vid.current).then(setCamOk); }, [start, px.on]);
  useEffect(() => { // download the models now, while the rules are being read
    if (!faceChecksOn(px)) return;
    const f = px.face;
    if (f.none?.on || f.multi?.on || f.away?.on) loadFaceDetector().catch(() => {});
    if (f.phone?.on) loadPhoneDetector(f.phone.conf / 100).catch(() => {});
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const begin = async () => {
    setBusy(true);
    stop();
    if (px.on && px.fullscreen > 0) document.documentElement.requestFullscreen?.().catch(() => {});
    await onBegin(px.on && !!camOk);
    setBusy(false);
  };

  return (
    <div className="page exam-pre">
      <Link className="back" to="/tests"><Icon name="arrowL" /> Back to tests</Link>
      <div className="pre-grid">
        <section className="clay pad">
          <span className="eyebrow">{px.on ? 'Proctored examination' : 'Online quiz'}</span>
          <h1 className="display">{test.title}</h1>
          <p className="muted">{test.course} · {questionCount} questions · {fmt(test.durationSec)} · {test.marks} marks</p>
          <ul className="rules">
            {px.on && px.fullscreen > 0 && <li><Icon name="lock" /> The exam opens in fullscreen. {px.fullscreen === 2 ? 'Leaving fullscreen counts as a violation.' : 'Leaving fullscreen is recorded.'}{px.blockCopy ? ` Copy, paste and the right-click menu are turned off${px.blockCopy === 2 ? ' and tries are recorded' : ''}.` : ''}</li>}
            {px.on ? <li><Icon name="shield" /> Your webcam stays on. {faceChecksOn(px) ? `Keep your face in view and stay alone in front of the camera.${px.face.phone?.on ? ' Keep phones and other devices out of view.' : ''} If something is not right, you will be told on screen.` : 'A presence check runs every few seconds.'}{px.cameraRequired ? ' The camera is required to begin.' : ''}</li> : <li><Icon name="shield" /> This quiz does not use your camera.</li>}
            <li><Icon name="alert" /> Leaving this tab or window is a violation, and so is closing the exam and coming back later. <b>3 violations auto-submit</b> the exam, and the timer keeps running while you are away.</li>
            <li><Icon name="lock" /> Submit stays locked for the first <b>{fmt(test.minSubmitSec)}</b> (faculty threshold).</li>
            <li><Icon name="sparkles" /> Questions and options are shuffled for you. Answers auto-save as you go.</li>
          </ul>
          <label className="check"><input type="checkbox" id="agree" checked={agree} onChange={(e) => setAgree(e.target.checked)} /> I agree to the examination code of conduct.</label>
          <div className="row gap"><button className="btn btn-primary btn-lg" id="begin" disabled={!agree || busy || (px.on && px.cameraRequired && camOk !== true)} title={!px.on || camOk ? '' : px.cameraRequired ? 'Allow the camera to begin' : 'Camera is blocked — proceeding will be logged'} onClick={begin}><Icon name="play" /> Begin exam</button></div>
        </section>
        {px.on && <section className="clay pad cam-check">
          <h3>System check</h3>
          <div className="cam-box"><video ref={vid} autoPlay muted playsInline /><span className="cam-msg">{camOk === null ? 'Requesting camera…' : camOk ? '' : 'Camera unavailable — allow camera access to continue'}</span></div>
          <ul className="checks"><li id="ck-cam"><Icon name="camera" /> Camera <b className={camOk ? 'ok' : camOk === false ? 'bad' : ''}>{camOk === null ? 'pending' : camOk ? 'connected' : 'blocked'}</b></li>
            <li><Icon name="zap" /> Connection <b className="ok">stable</b></li><li><Icon name="save" /> Auto-save <b className="ok">ready</b></li></ul>
        </section>}
      </div>
    </div>
  );
}

// ---- the exam itself --------------------------------------------------------------------------------------------------
function Run({ attempt, test, onFinished }) {
  const px = test.proctor || { on: true, maxCaptures: 3, pingSec: 5, fullscreen: 0, blockCopy: 0 };
  const { toast, modal, closeAllModals } = useUI();
  const { start: startCam, stop: stopCam } = useCamera();
  const { paper, bank, maxViolations } = attempt;

  const [S, setS] = useState({ state: attempt.state, cur: attempt.cur, violations: attempt.violations });
  const latest = useRef(S); latest.current = S;
  const [filter, setFilter] = useState('all');
  const [now, setNow] = useState(() => attempt.serverNow);
  const [save, setSave] = useState({ phase: 'saved', at: null });
  const [face, setFace] = useState({ kind: '', text: 'starting…' });
  const [camOff, setCamOff] = useState(false);
  const [banner, setBanner] = useState(null);   // 'none' | 'multi' | 'away': a face problem that has lasted long enough and the student is to be told about
  const faceFlush = useRef(null);               // closes an open face episode (sends it) when the exam ends
  const mode = px.mode || (px.on ? 'full' : 'off');
  const clock = useRef({ offset: attempt.serverNow - Date.now() });
  const finishing = useRef(false);
  const saveT = useRef(0);
  const hudVid = useRef(null);
  const qcur = useRef(null);
  const lastViol = useRef(0);
  const snaps = useRef({ n: 0, at: {} }); // photos taken so far, and when the last one was taken for each reason

  // Proctoring photo: on an anomaly, send a small JPEG of the camera to the server (the admin's limit per attempt; the same reason at most every 8 s, so a different
  // problem a moment later still gets its own photo).
  const snap = useCallback((reason) => {
    const v = hudVid.current, s = snaps.current;
    if (!v || !v.videoWidth || s.n >= (px.maxCaptures ?? 3) || Date.now() - (s.at[reason] || 0) < 8000 || finishing.current) return;
    s.at[reason] = Date.now();
    const cv = document.createElement('canvas'); cv.width = 320; cv.height = 240;
    cv.getContext('2d').drawImage(v, 0, 0, 320, 240);
    cv.toBlob((blob) => {
      if (!blob) return;
      uploadRaw('POST', `/attempts/${attempt.id}/captures`, blob, 'image/jpeg', { 'X-Reason': reason }).then((r) => { if (r.stored) s.n = r.n; else s.n = 999; }).catch(() => { s.at[reason] = 0; });
    }, 'image/jpeg', 0.6);
  }, [attempt.id, px.maxCaptures]);

  const endsAt = test.closesAt ? Math.min(attempt.startedAt + test.durationSec * 1000, Number(test.closesAt)) : attempt.startedAt + test.durationSec * 1000;
  const left = Math.max(0, endsAt - now);
  const elapsed = (now - attempt.startedAt) / 1000;
  const lockLeft = test.minSubmitSec - elapsed;

  useEffect(() => { document.body.classList.add('exam-mode'); return () => document.body.classList.remove('exam-mode'); }, []);

  // ---- autosave (debounced; always sends the latest answers) ----
  const flush = useCallback(async () => {
    clearTimeout(saveT.current);
    if (finishing.current) return;
    setSave((s) => ({ ...s, phase: 'saving' }));
    try {
      const r = await api.put(`/attempts/${attempt.id}`, { state: latest.current.state, cur: latest.current.cur });
      if (r.submitted) { finishing.current = true; onFinished(r.result); return; }
      setSave({ phase: 'saved', at: new Date() });
    } catch (e) {
      if (e.status === 409) { finishing.current = true; onFinished(null); return; }
      setSave((s) => ({ ...s, phase: 'error' }));
      saveT.current = setTimeout(flush, 4000); // keep retrying while offline
    }
  }, [attempt.id, onFinished]);
  const scheduleSave = useCallback(() => { setSave((s) => ({ ...s, phase: 'saving' })); clearTimeout(saveT.current); saveT.current = setTimeout(flush, 500); }, [flush]);
  const update = useCallback((fn) => { setS((prev) => fn(prev)); scheduleSave(); }, [scheduleSave]);
  useEffect(() => () => { clearTimeout(saveT.current); }, []);

  const mutate = (i, patch) => update((p) => ({ ...p, state: p.state.map((s, k) => (k === i ? { ...s, ...patch } : s)) }));

  // ---- submit / auto-submit ----
  const finish = useCallback(async () => {
    if (finishing.current) return;
    finishing.current = true;
    clearTimeout(saveT.current);
    try { await Promise.race([faceFlush.current?.(), new Promise((r) => setTimeout(r, 1500))]); } catch { /* the exam still ends */ }
    try {
      const r = await api.post(`/attempts/${attempt.id}/submit`, { state: latest.current.state });
      closeAllModals(); stopCam();
      if (document.fullscreenElement) document.exitFullscreen().catch(() => {});
      onFinished(r.result);
    } catch (e) {
      finishing.current = false;
      toast(e.message, 'warn');
    }
  }, [attempt.id, closeAllModals, onFinished, stopCam, toast]);

  // ---- timer ----
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now() + clock.current.offset), 250);
    return () => clearInterval(t);
  }, []);
  useEffect(() => { if (left <= 0) finish(); }, [left, finish]);

  // ---- tab-switch violations (blur and visibilitychange fire together, so de-duplicate locally; the server de-duplicates too) ----
  useEffect(() => {
    const violation = async (why) => {
      if (finishing.current || Date.now() - lastViol.current < 1500) return;
      lastViol.current = Date.now();
      snap('Left the exam window');
      try {
        const r = await api.post(`/attempts/${attempt.id}/violations`, { why });
        setS((p) => ({ ...p, violations: r.violations }));
        if (r.submitted) { finishing.current = true; closeAllModals(); stopCam(); onFinished(r.result); return; }
        const more = maxViolations - r.violations;
        modal({
          title: <><Icon name="alert" /> Violation {r.violations}/{maxViolations} recorded</>, tone: 'danger',
          body: <><p>You left the exam window ({why}). This has been logged and reported to your invigilator.</p><p><b>{more}</b> more violation{more === 1 ? '' : 's'} will auto-submit your exam.</p></>,
          actions: [{ label: 'Return to exam', cls: 'btn-primary', onClick: (c) => { if (px.on && px.fullscreen > 0 && !document.fullscreenElement) document.documentElement.requestFullscreen?.().catch(() => {}); c(); } }],
        });
      } catch { /* offline: the next blur is recorded once the connection returns */ }
    };
    // fullscreen: only watched when the exam really started in fullscreen (some phones cannot); 1 = recorded and a reminder, 2 = a violation
    let wasFs = !!document.fullscreenElement;
    const onFs = () => {
      if (document.fullscreenElement) { wasFs = true; return; }
      if (!wasFs || finishing.current) return;
      if (px.fullscreen === 2) { violation('left fullscreen'); return; }
      api.post(`/attempts/${attempt.id}/events`, { kind: 'fullscreen_exit' }).catch(() => {});
      modal({ title: <><Icon name="alert" /> Please stay in fullscreen</>, tone: 'danger', body: <p>You left fullscreen. This is recorded and your invigilator can see it. Return to fullscreen to continue.</p>, actions: [{ label: 'Return to fullscreen', cls: 'btn-primary', onClick: (c) => { document.documentElement.requestFullscreen?.().catch(() => {}); c(); } }] });
    };
    if (px.on && px.fullscreen > 0) document.addEventListener('fullscreenchange', onFs);
    const onVis = () => { if (document.hidden) violation('tab switched'); };
    const onBlur = () => violation('window lost focus');
    document.addEventListener('visibilitychange', onVis); window.addEventListener('blur', onBlur);
    return () => { document.removeEventListener('visibilitychange', onVis); window.removeEventListener('blur', onBlur); document.removeEventListener('fullscreenchange', onFs); };
  }, [attempt.id, closeAllModals, maxViolations, modal, onFinished, stopCam, px.on, px.fullscreen]); // eslint-disable-line react-hooks/exhaustive-deps

  // copy, cut, paste and the right-click menu are blocked while the quiz is open; each try is recorded (at most one every 10 s from this page, 40 an attempt on the server)
  useEffect(() => {
    if (!px.on || !px.blockCopy) return undefined; // 1 = block and warn only (nothing is sent to the server), 2 = block, warn and record
    let last = 0;
    const stop = (e) => {
      e.preventDefault();
      if (Date.now() - last < 10000) return;
      last = Date.now();
      if (px.blockCopy === 2) api.post(`/attempts/${attempt.id}/events`, { kind: 'copy_attempt', detail: e.type }).catch(() => {});
      toast('Copying, pasting and the right-click menu are turned off during this quiz.', 'warn');
    };
    const names = ['copy', 'cut', 'paste', 'contextmenu'];
    names.forEach((n) => document.addEventListener(n, stop));
    return () => names.forEach((n) => document.removeEventListener(n, stop));
  }, [attempt.id, px.on, px.blockCopy, toast]);

  // ---- "still here": the open exam page tells the server every few seconds. Closing it, opening another page or shutting the browser, then coming back later,
  // is counted by the server as leaving the exam (a violation, the same as switching tabs). The ping also ends the exam on time if the page missed the clock. ----
  useEffect(() => {
    const ping = () => {
      if (finishing.current) return;
      api.post(`/attempts/${attempt.id}/ping`, {}).then((r) => { if (r.submitted && !finishing.current) { finishing.current = true; closeAllModals(); stopCam(); onFinished(r.result); } }).catch(() => { /* offline: the next ping tells the server */ });
    };
    const t = setInterval(ping, (px.pingSec || 5) * 1000);
    return () => clearInterval(t);
  }, [attempt.id, closeAllModals, onFinished, stopCam, px.pingSec]);

  // coming back to an exam that had been left open: say so, and count it
  const shownAway = useRef(false);
  useEffect(() => {
    if (!attempt.away || shownAway.current) return;
    shownAway.current = true;
    const more = maxViolations - attempt.violations;
    modal({
      title: <><Icon name="alert" /> Violation {attempt.violations}/{maxViolations} recorded</>, tone: 'danger',
      body: <><p>You left the exam page for {attempt.away.sec >= 60 ? `${Math.floor(attempt.away.sec / 60)} min ${attempt.away.sec % 60} s` : `${attempt.away.sec} seconds`} and came back. Leaving the exam, closing it or opening another page, is logged and reported to your invigilator. The timer kept running while you were away.</p><p><b>{more}</b> more violation{more === 1 ? '' : 's'} will auto-submit your exam.</p></>,
      actions: [{ label: 'Return to exam', cls: 'btn-primary', onClick: (c) => c() }],
    });
  }, [attempt.away, attempt.violations, maxViolations, modal]);

  // ---- proctoring HUD: camera + camera checks ----
  // Face checks (no face, a second face, looking away): two looks a second. Phone check: one look a second (every 2 or 3 s on a slow device). Each feeds its own
  // tracker: the student is warned within about 1.5 s (a phone the detector is very sure of: at once), and the episode counts once it lasts as long as the admin set.
  // Warnings only: the student is warned and nothing is kept. Full: the episode is recorded with its length and a photo is taken (a phone: at the first warning, so a
  // quick photo of the screen is still caught). Each check starts as soon as its own model is ready; until the face model is ready (or if it cannot load or run on
  // this device), the simple presence check runs and warns too. A camera picture that freezes is restarted.
  useEffect(() => {
    if (!px.on) return undefined; // a quiz with no proctoring: no camera, no presence check
    let alive = true, lastFace = null, legacy = null, phoneSeen = false, camNote = null, legacyTimer = null;
    const timers = [], trackers = {};
    const every = (fn, ms) => { const t = setInterval(fn, ms); timers.push(t); return t; };
    const once = (fn, ms) => { timers.push(setTimeout(fn, ms)); };
    const cfg = px.face || {};
    const faceOn = !!(cfg.none?.on || cfg.multi?.on || cfg.away?.on), phoneOn = !!cfg.phone?.on;
    const FACE_MS = 500, QUICK = { warnSec: 1.5 };
    const sendFace = (kind, sec) => api.post(`/attempts/${attempt.id}/events`, { kind: `face_${kind}`, detail: `${sec}s` }).catch(() => {});
    const weak = (which) => { if (px.save) api.post(`/attempts/${attempt.id}/events`, { kind: 'face_weak', detail: which }).catch(() => {}); };
    const status = () => setFace(camNote || (phoneSeen ? { kind: 'bad', text: 'Phone in view' } : lastFace ? faceStatus(lastFace, cfg) : legacy || { kind: '', text: 'starting…' }));
    const apply = (events) => {
      for (const e of events) {
        const plan = planFor(mode, cfg[e.kind].tell);
        if (plan.photo && (e.kind === 'phone' ? e.type === 'warn' : e.type === 'start')) snap(PHOTO_REASON[e.kind]);
        if (e.type === 'end' && plan.record) sendFace(e.kind, e.sec);
      }
      const act = [trackers.phone, trackers.face, trackers.legacy].map((t) => t && t.active()).find((k) => k && planFor(mode, cfg[k].tell).warn); // a phone is said first
      setBanner(act || null);
    };
    const video = () => { const v = hudVid.current; return v && v.videoWidth && !document.hidden && !finishing.current ? v : null; }; // not while the page is hidden: that is a tab switch

    // a paused or frozen camera picture would hide a missing face or a phone (some phones pause a video that is scrolled off the screen): restart it
    let lastTime = -1, still = 0;
    const keepAlive = () => {
      const v = hudVid.current;
      if (!v || !v.srcObject || document.hidden || finishing.current) return;
      if (v.paused) v.play().catch(() => {});
      still = v.currentTime === lastTime ? still + 1 : 0; lastTime = v.currentTime;
      const note = still >= 3 ? { kind: 'bad', text: 'Camera picture frozen' } : null;
      if (note && still % 3 === 0) v.play().catch(() => {});
      if (!!note !== !!camNote) { camNote = note; status(); }
    };

    // the simple presence check: the browser's own face detector where there is one, otherwise a covered or dark lens
    const native = 'FaceDetector' in window ? new window.FaceDetector({ fastMode: true, maxDetectedFaces: 2 }) : null;
    const cv = document.createElement('canvas'); cv.width = 64; cv.height = 48; const cx = cv.getContext('2d', { willReadFrequently: true });
    const verdict = (kind, text, faces) => {
      legacy = { kind, text }; status();
      if (trackers.legacy) apply(trackers.legacy.push({ t: Date.now(), faces, yaw: null }));
      else if (kind === 'bad' && px.save) snap(text);
    };
    const check = async () => {
      const v = video();
      if (!v || !legacyTimer) return;
      try {
        if (native) {
          const faces = await native.detect(v);
          if (faces.length === 1) verdict('ok', 'Face verified', 1); else if (faces.length > 1) verdict('bad', 'Multiple faces', faces.length); else verdict('bad', 'No face detected', 0);
          return;
        }
      } catch { /* fall through to the heuristic */ }
      cx.drawImage(v, 0, 0, 64, 48);
      const d = cx.getImageData(0, 0, 64, 48).data; let sum = 0, sq = 0; const n = d.length / 4;
      for (let k = 0; k < d.length; k += 4) { const l = 0.299 * d[k] + 0.587 * d[k + 1] + 0.114 * d[k + 2]; sum += l; sq += l * l; }
      const mean = sum / n, sd = Math.sqrt(sq / n - mean * mean);
      if (mean < 28 || sd < 9) verdict('bad', 'Camera obstructed', 0); else verdict('ok', 'Presence verified', 1);
    };
    const startLegacy = () => {
      if (legacyTimer) return;
      if (faceOn) trackers.legacy = createTracker(cfg, null, QUICK);
      legacyTimer = every(check, 1000); once(check, 300);
    };
    const stopLegacy = () => {
      if (!legacyTimer) return;
      clearInterval(legacyTimer); legacyTimer = null; legacy = null;
      if (trackers.legacy) { const ev = trackers.legacy.flush(); delete trackers.legacy; apply(ev); }
    };

    const startFace = async () => {
      let fd = await loadFaceDetectorWithin().catch(() => null);
      if (!alive) return;
      if (!fd) { weak('face'); return; } // the simple presence check keeps running
      stopLegacy();
      trackers.face = createTracker(cfg, null, QUICK);
      let fails = 0, cpu = false, faceTimer = null;
      const giveUp = () => { const ev = trackers.face.flush(); delete trackers.face; lastFace = null; apply(ev); weak('face'); startLegacy(); };
      const look = async () => {
        const v = video(); if (!v || !trackers.face) return;
        let r;
        try { r = readFaces(fd, v); fails = 0; } catch {
          if (++fails < 3) return;
          // the graphics chip cannot run it on this device: try the processor once, then the simple presence check
          fails = 0; clearInterval(faceTimer);
          if (!cpu) { cpu = true; const c = await loadFaceDetectorCpu().catch(() => null); if (!alive) return; if (c) { fd = c; faceTimer = every(look, FACE_MS); return; } }
          giveUp(); return;
        }
        lastFace = r; status();
        apply(trackers.face.push({ t: Date.now(), faces: r.faces, yaw: r.yaw }));
      };
      faceTimer = every(look, FACE_MS); once(look, 200);
    };

    const startPhone = async () => {
      const pd = await loadPhoneDetectorWithin(cfg.phone.conf / 100).catch(() => null);
      if (!alive) return;
      if (!pd) { weak('phone'); return; }
      const sure = Math.max(0.6, cfg.phone.conf / 100 + 0.15); // this sure: warn at once
      trackers.phone = createTracker({ phone: cfg.phone }, (s) => (s.phone ? 'phone' : null), { warnSec: 1, instant: (s) => s.score >= sure });
      let next = 0, fails = 0, phoneTimer = null;
      const lookPhone = () => {
        if (Date.now() < next) return;
        const v = video(); if (!v || !trackers.phone) return;
        let r;
        try { r = readPhone(pd, v); fails = 0; } catch {
          if (++fails >= 5) { clearInterval(phoneTimer); const ev = trackers.phone.flush(); delete trackers.phone; phoneSeen = false; apply(ev); status(); weak('phone'); }
          return;
        }
        next = Date.now() + (r.ms > 900 ? 3000 : r.ms > 400 ? 2000 : 1000) - 100; // a slow device looks less often, so the exam stays smooth
        phoneSeen = r.phone; status();
        apply(trackers.phone.push({ t: Date.now(), phone: r.phone, score: r.score }));
      };
      phoneTimer = every(lookPhone, 250); once(lookPhone, 600);
    };

    startCam(hudVid.current).then((ok) => {
      if (!alive) return;
      setCamOff(!ok);
      if (!ok) { setFace({ kind: 'bad', text: 'Camera blocked' }); return; }
      every(keepAlive, 1000);
      faceFlush.current = async () => { await Promise.all(Object.values(trackers).flatMap((t) => t.flush()).filter((e) => e.type === 'end' && planFor(mode, cfg[e.kind].tell).record).map((e) => sendFace(e.kind, e.sec))); };
      startLegacy(); // covers the moments the face model takes to load, and stays if it cannot load
      if (faceOn) startFace();
      if (phoneOn) startPhone(); // each check starts as soon as its own model is ready: the face check never waits for the larger phone model
    });
    return () => { alive = false; timers.forEach((t) => { clearInterval(t); clearTimeout(t); }); faceFlush.current = null; stopCam(); };
  }, [startCam, stopCam, px.on]); // eslint-disable-line react-hooks/exhaustive-deps -- the rules of a quiz do not change during an exam

  // a new warning: the phone vibrates once (Android; iPhones do not allow it)
  useEffect(() => { if (banner) try { navigator.vibrate?.(120); } catch { /* not allowed here */ } }, [banner]);

  // ---- navigation ----
  const counts = useMemo(() => {
    const c = { all: S.state.length, answered: 0, flagged: 0, visited: 0, unvisited: 0 };
    S.state.forEach((s) => { c[statusOf(s)]++; });
    return c;
  }, [S.state]);
  const matches = (i) => filter === 'all' || statusOf(S.state[i]) === filter;
  const go = useCallback((i) => {
    if (i < 0 || i >= latest.current.state.length) return;
    update((p) => ({ ...p, cur: i, state: p.state.map((s, k) => (k === i ? { ...s, seen: true } : s)) }));
  }, [update]);
  const step = (dir) => {
    for (let i = S.cur + dir; i >= 0 && i < S.state.length; i += dir) if (matches(i)) { go(i); return; }
    if (filter === 'all') toast(dir > 0 ? 'This is the last question' : 'This is the first question');
  };
  useEffect(() => { qcur.current?.scrollIntoView({ block: 'nearest', inline: 'center', behavior: 'smooth' }); }, [S.cur, filter]);

  const choose = (i, oi) => mutate(i, { ans: oi });
  const stepRef = useRef(step); stepRef.current = step;
  const curRef = useRef(S.cur); curRef.current = S.cur;
  const chooseRef = useRef(choose); chooseRef.current = choose;
  useEffect(() => {
    const onKey = (e) => {
      if (document.querySelector('.modal-wrap')) return;
      if (e.target.tagName === 'INPUT' && e.target.type === 'text') return; // typing an answer: the keys belong to the box
      if (e.key === 'ArrowRight') stepRef.current(1); else if (e.key === 'ArrowLeft') stepRef.current(-1);
      else if (/^[1-6]$/.test(e.key) && e.target.tagName !== 'INPUT') {
        const p = paper[curRef.current], k = Number(e.key) - 1;
        if (k < p.opts.length) chooseRef.current(curRef.current, p.opts[k]);
      }
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [paper]);

  const review = () => {
    const unanswered = S.state.map((s, i) => (s.ans == null ? i + 1 : null)).filter(Boolean);
    const flagged = S.state.map((s, i) => (s.flag ? i + 1 : null)).filter(Boolean);
    modal({
      title: 'Review before submitting',
      body: (
        <>
          <div className="rev-stats"><div><b className="g">{S.state.filter((s) => s.ans != null).length}</b>Answered</div><div><b className="r">{unanswered.length}</b>Unanswered</div><div><b className="p">{counts.flagged}</b>Flagged</div><div><b>{fmt(left / 1000)}</b>Time left</div></div>
          <div className="rev-grid">{S.state.map((s, i) => <span key={i} className={`qchip sm ${statusOf(s)}`}>{i + 1}</span>)}</div>
          {unanswered.length > 0 && <p className="warn-line"><Icon name="alert" /> Unanswered: {unanswered.join(', ')}</p>}
          {flagged.length > 0 && <p className="warn-line p"><Icon name="flag" /> Still flagged for review: {flagged.join(', ')}</p>}
          <p className="muted">Once submitted, you cannot change your answers.</p>
        </>
      ),
      actions: [{ label: 'Keep working', onClick: (c) => c() }, { label: 'Confirm & submit', cls: 'btn-primary', onClick: (c) => { c(); finish(); } }],
    });
  };

  const i = S.cur, p = paper[i], q = bank[p.qi], s = S.state[i];
  const locked = lockLeft > 0;
  const FILTERS = [['all', 'All'], ['answered', 'Answered'], ['flagged', 'Flagged'], ['visited', 'Visited'], ['unvisited', 'Unvisited']];
  const visible = S.state.map((_, k) => k).filter(matches);

  return (
    <div className={`exam ${px.on ? 'has-cam' : ''} ${banner ? 'warning' : ''}`}>
      {/* the warning (design D): an amber screen edge and a short tag under the camera picture; nothing is drawn over the question */}
      {banner && <div className="warn-edge" aria-hidden="true" />}
      <div className="sr-only" role="alert">{banner ? WARNING[banner] : ''}</div>
      <header className="exam-head clay">
        <div className="eh-title"><span className="eyebrow">{test.course}</span><b>{test.title}</b></div>
        <div className={`autosave ${save.phase === 'saving' ? 'saving' : ''}`} id="autosave">
          {save.phase === 'saving' ? <><span className="spin" /><span>Saving…</span></> : save.phase === 'error' ? <><Icon name="alert" /><span>Offline — retrying</span></>
            : <><Icon name="check" /><span>{save.at ? `Saved · ${save.at.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' })}` : 'All answers saved'}</span></>}
        </div>
        <div className={`timer mono ${left < 5 * 60e3 ? 'warn' : ''} ${left < 60e3 ? 'crit' : ''}`} id="timer" role="timer" aria-live="off">{fmt(left / 1000)}</div>
        <button className="btn btn-primary submit-btn" id="submit" disabled={locked} onClick={review}>
          {locked ? <><Icon name="lock" /><span>Submit unlocks in <b className="mono">{fmt(lockLeft)}</b></span></> : <><Icon name="check" /><span>Review &amp; Submit</span></>}
        </button>
      </header>

      <section className="qbar-wrap clay">
        <div className="qbar-row">
          <button className="qnav" id="qPrev" aria-label="Previous question" onClick={() => step(-1)}><Icon name="chevL" /></button>
          <div className="qbar" id="qbar" role="tablist" aria-label="Questions">
            {visible.length ? visible.map((k) => (
              <button key={k} ref={k === S.cur ? qcur : null} className={`qchip ${statusOf(S.state[k])} ${k === S.cur ? 'cur' : ''}`} role="tab" aria-selected={k === S.cur} aria-label={`Question ${k + 1}, ${statusOf(S.state[k])}`} onClick={() => go(k)}>{k + 1}</button>
            )) : <span className="qbar-empty">No questions match “{filter}”.</span>}
          </div>
          <button className="qnav" id="qNext" aria-label="Next question" onClick={() => step(1)}><Icon name="chevR" /></button>
        </div>
        <div className="qbar-foot">
          <div className="filters" id="filters">{FILTERS.map(([k, l]) => <button key={k} className={`fchip ${k} ${filter === k ? 'on' : ''}`} onClick={() => setFilter(k)}>{l}<b>{counts[k]}</b></button>)}</div>
          <div className="legend"><span><i className="dot answered" />Answered</span><span><i className="dot visited" />Visited</span><span><i className="dot flagged" />Flagged</span><span><i className="dot unvisited" />Not visited</span></div>
        </div>
      </section>

      <div className="exam-body">
        <article className="qcard clay" id="qcard">
          <div className="q-head"><span className="q-no">Question {i + 1} <small>of {S.state.length}</small></span><span className={`chip q-status ${statusOf(s)}`}>{statusOf(s).replace('unvisited', 'not visited')}</span>{q.kind && q.kind !== 'mcq' && <span className="chip q-kind"><Icon name={q.kind === 'tf' ? 'qTf' : 'qTyped'} />{q.kind === 'tf' ? 'True or false' : 'Type your answer'}</span>}<span className="q-marks">1 mark</span></div>
          <p className="q-text">{q.q}</p>
          {q.kind === 'typed' ? (
            <div className="ex-typed">
              <input type="text" value={typeof s.ans === 'string' ? s.ans : ''} maxLength={300} autoComplete="off" autoCapitalize="off" spellCheck={false} enterKeyHint="next" placeholder="Type your answer"
                aria-label={`Your answer to question ${i + 1}`} onChange={(e) => mutate(i, { ans: e.target.value.trim() ? e.target.value : null })}
                onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); if (i < S.state.length - 1) go(i + 1); else flush(); } }} />
              <small className="muted">One short answer. It saves as you type.</small>
            </div>
          ) : q.kind === 'tf' ? (
            <div className="ex-tf" role="radiogroup" aria-label="True or false">
              {p.opts.map((oi) => (
                <label key={oi} className={`ex-tfb ${oi === 0 ? 't' : 'f'} ${s.ans === oi ? 'on' : ''}`}><input type="radio" name="opt" value={oi} checked={s.ans === oi} onChange={() => choose(i, oi)} /><Icon name={oi === 0 ? 'check' : 'x'} /><span>{q.options[oi]}</span></label>
              ))}
            </div>
          ) : (
            <div className="opts" role="radiogroup">
              {p.opts.map((oi, k) => (
                <label key={oi} className={`opt ${s.ans === oi ? 'on' : ''}`}><input type="radio" name="opt" value={oi} checked={s.ans === oi} onChange={() => choose(i, oi)} /><span className="letter">{LETTERS[k]}</span><span>{q.options[oi]}</span></label>
              ))}
            </div>
          )}
          <div className="q-actions">
            <button className="btn" id="clear" disabled={s.ans == null} onClick={() => mutate(i, { ans: null })}>Clear response</button>
            <button className={`btn flag-btn ${s.flag ? 'on' : ''}`} id="flag" onClick={() => mutate(i, { flag: !s.flag })}><Icon name="flag" /> {s.flag ? 'Unflag' : 'Flag for review'}</button>
            <span className="grow" />
            <button className="btn" id="prev" disabled={i === 0} onClick={() => go(i - 1)}><Icon name="chevL" /> Previous</button>
            <button className="btn btn-primary" id="next" onClick={() => (i < S.state.length - 1 ? go(i + 1) : flush())}>{i === S.state.length - 1 ? 'Save' : 'Save & Next'} <Icon name="chevR" /></button>
          </div>
        </article>
        <aside className="exam-side">
          <div className={`hud clay ${px.on && camOff ? 'cam-off' : ''} ${S.violations > 0 ? 'has-viol' : ''}`} id="hud">
            {px.on && <div className={`hud-cam ${banner ? 'warn' : face.kind === 'ok' ? 'ok' : ''}`}><video ref={hudVid} autoPlay muted playsInline /><span className="rec"><i /><span>REC</span></span><span className="hud-off"><Icon name="camera" /><span>Camera off</span></span></div>}
            {px.on && banner && <span className="cam-tag" aria-hidden="true"><Icon name="alert" /> {WARNING_SHORT[banner]}</span>}
            {px.on && <div className={`hud-row ${face.kind}`} id="faceRow"><span className="led" /><span>Presence check</span><b>{face.text}</b></div>}
            <div className="hud-row viol"><span><Icon name="alert" /> Tab-switch violations</span><b id="violCount">{S.violations}/{maxViolations}</b></div>
            <div className="viol-bar"><i id="violBar" style={{ width: `${(S.violations / maxViolations) * 100}%` }} /></div>
          </div>
          <div className="summary clay" id="summary">
            <h4>Progress</h4>
            <div className="sum-grid"><div><b className="g">{counts.answered}</b>Answered</div><div><b className="y">{counts.visited}</b>Visited</div><div><b className="p">{counts.flagged}</b>Flagged</div><div><b className="r">{counts.unvisited}</b>Not visited</div></div>
            <div className="progress thin"><span style={{ width: `${((counts.answered + S.state.filter((x) => x.flag && x.ans != null).length) / counts.all) * 100}%` }} /></div>
          </div>
        </aside>
      </div>
    </div>
  );
}

// ---- result -----------------------------------------------------------------------------------------------------------
function Result({ test, result, onReset, onRetake, back }) {
  useEffect(() => { document.body.classList.remove('exam-mode'); }, []);
  const left = Math.max(0, Number(test.attemptsAllowed || 1) - Number(test.attemptsUsed || 0));
  const canRetake = test.status === 'live' && left > 0 && !(Number(test.attemptsOpen) > 0); // attempts are left and the quiz is still open
  const pct = Math.round((result.score / result.total) * 100);
  const why = { manual: 'Submitted by you', time: 'Auto-submitted — time expired', violations: 'Auto-submitted — 3 proctoring violations' }[result.reason];
  return (
    <div className="page"><section className="clay pad result">
      <span className="eyebrow">{why}{Number(test.attemptsAllowed) > 1 ? ` · attempt ${result.attemptNo || 1} of ${test.attemptsAllowed}` : ''}</span>
      <h1 className="display">{result.score}<small>/{result.total}</small></h1>
      <p className="muted">{test.title}</p>
      <div className="rev-stats"><div><b>{pct}%</b>Score</div><div><b>{fmt((result.submittedAt - result.startedAt) / 1000)}</b>Time taken</div><div><b className={result.violations ? 'r' : 'g'}>{result.violations}</b>Violations</div><div><b className="g">+{result.xp}</b>XP (1.5x)</div></div>
      {Number(test.attemptsAllowed) > 1 && <p className="muted small" style={{ margin: 0 }}>{canRetake ? `You have ${left} ${left === 1 ? 'attempt' : 'attempts'} left. Your best score counts.` : 'Your best score counts.'}</p>}
      {test.allowReport ? <div className="row gap center"><ReportDownload kind="report" label="Download report" getData={() => api.get(`/tests/${test.id}/report`)} /></div> : null}
      <div className="row gap center">{canRetake && <button type="button" className="btn btn-primary" onClick={onRetake}><Icon name="redo" /> Take again ({left} left)</button>}<Link className={canRetake ? 'btn' : 'btn btn-primary'} to={back || '/tests'}>{back ? 'Back to the course' : 'Back to Tests'}</Link>{!import.meta.env.PROD && <button className="btn" id="retake" onClick={onReset}>Reset demo attempt</button>}</div>
    </section></div>
  );
}

export default function Exam() {
  const { id } = useParams();
  const navigate = useNavigate();
  const back = useLocation().state?.from; // set when the quiz was opened from inside a course topic
  const { toast } = useUI();
  const [boot, setBoot] = useState({ loading: true, attempt: null, test: null, error: null });
  const [result, setResult] = useState(null);

  useEffect(() => {
    let alive = true;
    api.get(`/tests/${id}/attempt`).then(({ attempt, test }) => {
      if (!alive) return;
      setBoot({ loading: false, attempt, test, error: null });
      if (attempt?.submitted) setResult(attempt.result);
    }).catch((error) => alive && setBoot({ loading: false, attempt: null, test: null, error }));
    return () => { alive = false; document.body.classList.remove('exam-mode'); };
  }, [id]);

  const begin = async (camOk) => {
    try { const { attempt } = await api.post(`/tests/${id}/attempts`, { camOk }); setBoot((b) => ({ ...b, attempt })); } catch (e) { toast(e.message, 'warn'); }
  };
  const onFinished = useCallback(async (r) => {
    if (r) setResult(r);
    try {
      const { attempt, test } = await api.get(`/tests/${id}/attempt`); // the stored result (submitted elsewhere, e.g. another tab) and the fresh count of attempts used
      setBoot((b) => ({ ...b, test }));
      if (!r) setResult(attempt?.result || null);
    } catch { /* the result is already on screen */ }
  }, [id]);
  // the next attempt: back to the check-in screen, and Begin starts a new paper
  const retake = () => { setResult(null); setBoot((b) => ({ ...b, attempt: null })); };
  const reset = async () => { try { await api.del(`/tests/${id}/attempt`); } catch { /* ignore */ } navigate('/tests'); };

  const { loading, attempt, test, error } = boot;
  if (loading) return <div className="page"><Loader label="Loading exam…" /></div>;
  if (error || !test || (test.status !== 'live' && !attempt)) {
    return <div className="page"><p>{error ? error.message : 'This test is not open.'}</p><Link className="btn" to={back || '/tests'}>{back ? 'Back to the course' : 'Back to tests'}</Link></div>;
  }
  if (result) return <Result test={test} result={result} onReset={reset} onRetake={retake} back={back} />;
  if (!attempt) return <Preflight test={test} questionCount={test.questionCount} onBegin={begin} />;
  return <Run attempt={attempt} test={test} onFinished={onFinished} />;
}
