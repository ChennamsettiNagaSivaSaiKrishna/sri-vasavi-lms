// Proctored examination suite: randomized bank, locked submit, question bar, proctoring HUD, auto-save.
import { icon } from './icons.js';
import { store, student, tests, defaultBank, mulberry32, hashStr } from './data.js';
import { toast, modal, fmt, esc } from './ui.js';

const MAX_VIOLATIONS = 3;
const LETTERS = ['A', 'B', 'C', 'D', 'E', 'F'];

function shuffle(arr, rnd) {
  const a = arr.slice();
  for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(rnd() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; }
  return a;
}

// Rows: [question, optA, optB, optC, optD, correctLetter]
export function bankFor(testId) {
  const rows = store.get(`veda.bank.${testId}`, null) || defaultBank;
  return rows.map(([q, ...rest]) => {
    const letter = String(rest.pop()).trim().toUpperCase();
    const options = rest.filter((o) => String(o).trim() !== '');
    return { q, options, answer: Math.max(0, LETTERS.indexOf(letter)) };
  });
}

// Per-student randomization: seeded by registration ID + test ID so a refresh keeps the same order.
function buildPaper(testId) {
  const rnd = mulberry32(hashStr(`${student.regId}:${testId}`));
  const bank = bankFor(testId);
  return shuffle(bank.map((_, i) => i), rnd).map((qi) => ({ qi, opts: shuffle(bank[qi].options.map((_, i) => i), rnd) }));
}

const statusOf = (s) => (s.flag ? 'flagged' : s.ans != null ? 'answered' : s.seen ? 'visited' : 'unvisited');

export function renderExam(main, testId, { onExit }) {
  const test = tests.find((t) => t.id === testId);
  if (!test || test.status !== 'live') { main.innerHTML = `<div class="page"><p>This test is not open.</p><a class="btn" href="#/tests">Back to tests</a></div>`; return () => {}; }
  const KEY = `veda.exam.${testId}`;
  const bank = bankFor(testId);
  let S = store.get(KEY, null);
  let cleanup = [];
  const later = (fn) => cleanup.push(fn);

  if (S?.submitted) result(); else if (!S) preflight(); else run();

  function preflight() {
    document.body.classList.add('exam-mode');
    main.innerHTML = `
    <div class="page exam-pre">
      <a class="back" href="#/tests">${icon('arrowL')} Back to tests</a>
      <div class="pre-grid">
        <section class="clay pad">
          <span class="eyebrow">Proctored examination</span>
          <h1 class="display">${esc(test.title)}</h1>
          <p class="muted">${esc(test.course)} · ${bank.length} questions · ${fmt(test.durationSec)} · ${test.marks} marks</p>
          <ul class="rules">
            <li>${icon('shield')} Your webcam stays on. A presence check runs every few seconds.</li>
            <li>${icon('alert')} Leaving this tab or window is a violation. <b>${MAX_VIOLATIONS} violations auto-submit</b> the exam.</li>
            <li>${icon('lock')} Submit stays locked for the first <b>${fmt(test.minSubmitSec)}</b> (faculty threshold).</li>
            <li>${icon('sparkles')} Questions and options are shuffled for you. Answers auto-save as you go.</li>
          </ul>
          <label class="check"><input type="checkbox" id="agree"/> I agree to the examination code of conduct.</label>
          <div class="row gap"><button class="btn btn-primary btn-lg" id="begin" disabled>${icon('play')} Begin exam</button></div>
        </section>
        <section class="clay pad cam-check">
          <h3>System check</h3>
          <div class="cam-box"><video autoplay muted playsinline></video><span class="cam-msg">Requesting camera…</span></div>
          <ul class="checks"><li id="ck-cam">${icon('camera')} Camera <b>pending</b></li><li>${icon('zap')} Connection <b class="ok">stable</b></li><li>${icon('save')} Auto-save <b class="ok">ready</b></li></ul>
        </section>
      </div>
    </div>`;
    const vid = main.querySelector('.cam-box video');
    let camOk = false;
    startCamera(vid).then((ok) => {
      camOk = ok;
      main.querySelector('.cam-msg').textContent = ok ? '' : 'Camera unavailable — allow camera access to continue';
      main.querySelector('#ck-cam b').textContent = ok ? 'connected' : 'blocked';
      main.querySelector('#ck-cam b').className = ok ? 'ok' : 'bad';
      sync();
    });
    const agree = main.querySelector('#agree'), begin = main.querySelector('#begin');
    const sync = () => { begin.disabled = !agree.checked; begin.title = camOk ? '' : 'Camera is blocked — proceeding will be logged'; };
    agree.onchange = sync;
    begin.onclick = () => {
      const paper = buildPaper(testId);
      S = { startedAt: Date.now(), paper, state: paper.map(() => ({ ans: null, flag: false, seen: false })), cur: 0, violations: 0, log: [], camOk };
      S.state[0].seen = true;
      store.set(KEY, S);
      stopStreams();
      document.documentElement.requestFullscreen?.().catch(() => {});
      run();
    };
  }

  let streams = [];
  async function startCamera(videoEl) {
    try {
      const s = await navigator.mediaDevices.getUserMedia({ video: { width: 320, height: 240, facingMode: 'user' }, audio: false });
      streams.push(s); videoEl.srcObject = s; return true;
    } catch { return false; }
  }
  function stopStreams() { streams.forEach((s) => s.getTracks().forEach((t) => t.stop())); streams = []; }
  later(stopStreams);

  function run() {
    document.body.classList.add('exam-mode');
    const endsAt = S.startedAt + test.durationSec * 1000;
    let filter = 'all';
    let saveT;

    main.innerHTML = `
    <div class="exam">
      <header class="exam-head clay">
        <div class="eh-title"><span class="eyebrow">${esc(test.course)}</span><b>${esc(test.title)}</b></div>
        <div class="autosave" id="autosave">${icon('check')}<span>All answers saved</span></div>
        <div class="timer mono" id="timer" role="timer" aria-live="off">--:--</div>
        <button class="btn btn-primary submit-btn" id="submit" disabled>${icon('lock')}<span>Submit</span></button>
      </header>

      <section class="qbar-wrap clay">
        <div class="qbar-row">
          <button class="qnav" id="qPrev" aria-label="Previous question">${icon('chevL')}</button>
          <div class="qbar" id="qbar" role="tablist" aria-label="Questions"></div>
          <button class="qnav" id="qNext" aria-label="Next question">${icon('chevR')}</button>
        </div>
        <div class="qbar-foot">
          <div class="filters" id="filters"></div>
          <div class="legend"><span><i class="dot answered"></i>Answered</span><span><i class="dot visited"></i>Visited</span><span><i class="dot flagged"></i>Flagged</span><span><i class="dot unvisited"></i>Not visited</span></div>
        </div>
      </section>

      <div class="exam-body">
        <article class="qcard clay" id="qcard"></article>
        <aside class="exam-side">
          <div class="hud clay" id="hud">
            <div class="hud-cam"><video autoplay muted playsinline></video><span class="rec"><i></i>REC</span><span class="hud-off">${icon('camera')} Camera off</span></div>
            <div class="hud-row" id="faceRow"><span class="led"></span><span>Presence check</span><b>starting…</b></div>
            <div class="hud-row viol"><span>${icon('alert')} Tab-switch violations</span><b id="violCount">0/${MAX_VIOLATIONS}</b></div>
            <div class="viol-bar"><i id="violBar"></i></div>
          </div>
          <div class="summary clay" id="summary"></div>
        </aside>
      </div>
    </div>`;

    const $ = (s) => main.querySelector(s);

    // --- timer + submit lock
    const tick = () => {
      const left = Math.max(0, endsAt - Date.now());
      const elapsed = (Date.now() - S.startedAt) / 1000;
      const t = $('#timer');
      t.textContent = fmt(left / 1000);
      t.classList.toggle('warn', left < 5 * 60e3); t.classList.toggle('crit', left < 60e3);
      const lockLeft = test.minSubmitSec - elapsed;
      const btn = $('#submit');
      if (lockLeft > 0) { btn.disabled = true; btn.innerHTML = `${icon('lock')}<span>Submit unlocks in <b class="mono">${fmt(lockLeft)}</b></span>`; }
      else if (btn.disabled) { btn.disabled = false; btn.innerHTML = `${icon('check')}<span>Review &amp; Submit</span>`; }
      if (left <= 0) finish('time');
    };
    const timer = setInterval(tick, 250); later(() => clearInterval(timer)); tick();

    // --- auto-save
    function save() {
      const el = $('#autosave');
      el.className = 'autosave saving'; el.innerHTML = `<span class="spin"></span><span>Saving…</span>`;
      store.set(KEY, S);
      clearTimeout(saveT);
      saveT = setTimeout(() => {
        const now = new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' });
        el.className = 'autosave'; el.innerHTML = `${icon('check')}<span>Saved · ${now}</span>`;
      }, 450);
    }

    // --- question bar
    function counts() {
      const c = { all: S.state.length, answered: 0, flagged: 0, visited: 0, unvisited: 0 };
      S.state.forEach((s) => c[statusOf(s)]++);
      return c;
    }
    const matches = (i) => filter === 'all' || statusOf(S.state[i]) === filter;
    function renderBar() {
      const c = counts();
      $('#filters').innerHTML = [['all', 'All'], ['answered', 'Answered'], ['flagged', 'Flagged'], ['visited', 'Visited'], ['unvisited', 'Unvisited']]
        .map(([k, l]) => `<button class="fchip ${k} ${filter === k ? 'on' : ''}" data-f="${k}">${l}<b>${c[k]}</b></button>`).join('');
      const items = S.state.map((s, i) => (matches(i) ? `<button class="qchip ${statusOf(s)} ${i === S.cur ? 'cur' : ''}" role="tab" aria-selected="${i === S.cur}" data-q="${i}" aria-label="Question ${i + 1}, ${statusOf(s)}">${i + 1}</button>` : '')).join('');
      $('#qbar').innerHTML = items || `<span class="qbar-empty">No questions match “${filter}”.</span>`;
      $('#qbar .cur')?.scrollIntoView({ block: 'nearest', inline: 'center', behavior: 'smooth' });
      renderSummary(c);
    }
    function renderSummary(c) {
      $('#summary').innerHTML = `<h4>Progress</h4>
        <div class="sum-grid"><div><b class="g">${c.answered}</b>Answered</div><div><b class="y">${c.visited}</b>Visited</div><div><b class="p">${c.flagged}</b>Flagged</div><div><b class="r">${c.unvisited}</b>Not visited</div></div>
        <div class="progress thin"><span style="width:${((c.answered + S.state.filter((s) => s.flag && s.ans != null).length) / c.all) * 100}%"></span></div>`;
    }

    function go(i) {
      if (i < 0 || i >= S.state.length) return;
      S.cur = i; S.state[i].seen = true; save(); renderQ(); renderBar();
    }
    // Arrow navigation respects the active filter.
    function step(dir) {
      for (let i = S.cur + dir; i >= 0 && i < S.state.length; i += dir) if (matches(i)) return go(i);
      if (filter === 'all') toast(dir > 0 ? 'This is the last question' : 'This is the first question');
    }

    function renderQ() {
      const i = S.cur, p = S.paper[i], q = bank[p.qi], s = S.state[i];
      $('#qcard').innerHTML = `
        <div class="q-head"><span class="q-no">Question ${i + 1} <small>of ${S.state.length}</small></span><span class="chip q-status ${statusOf(s)}">${statusOf(s).replace('unvisited', 'not visited')}</span><span class="q-marks">1 mark</span></div>
        <p class="q-text">${esc(q.q)}</p>
        <div class="opts" role="radiogroup">
          ${p.opts.map((oi, k) => `<label class="opt ${s.ans === oi ? 'on' : ''}"><input type="radio" name="opt" value="${oi}" ${s.ans === oi ? 'checked' : ''}/><span class="letter">${LETTERS[k]}</span><span>${esc(q.options[oi])}</span></label>`).join('')}
        </div>
        <div class="q-actions">
          <button class="btn" id="clear" ${s.ans == null ? 'disabled' : ''}>Clear response</button>
          <button class="btn flag-btn ${s.flag ? 'on' : ''}" id="flag">${icon('flag')} ${s.flag ? 'Unflag' : 'Flag for review'}</button>
          <span class="grow"></span>
          <button class="btn" id="prev" ${i === 0 ? 'disabled' : ''}>${icon('chevL')} Previous</button>
          <button class="btn btn-primary" id="next">${i === S.state.length - 1 ? 'Save' : 'Save &amp; Next'} ${icon('chevR')}</button>
        </div>`;
      $('#qcard').querySelectorAll('input[name=opt]').forEach((r) => r.onchange = () => { s.ans = Number(r.value); save(); renderQ(); renderBar(); });
      $('#clear').onclick = () => { s.ans = null; save(); renderQ(); renderBar(); };
      $('#flag').onclick = () => { s.flag = !s.flag; save(); renderQ(); renderBar(); };
      $('#prev').onclick = () => go(i - 1);
      $('#next').onclick = () => (i < S.state.length - 1 ? go(i + 1) : save());
    }

    $('#qbar').onclick = (e) => { const b = e.target.closest('[data-q]'); if (b) go(Number(b.dataset.q)); };
    $('#filters').onclick = (e) => { const b = e.target.closest('[data-f]'); if (b) { filter = b.dataset.f; renderBar(); } };
    $('#qPrev').onclick = () => step(-1);
    $('#qNext').onclick = () => step(1);
    const onKey = (e) => {
      if (document.querySelector('.modal-wrap')) return;
      if (e.key === 'ArrowRight') step(1); else if (e.key === 'ArrowLeft') step(-1);
      else if (/^[1-6]$/.test(e.key) && e.target.tagName !== 'INPUT') { const r = main.querySelectorAll('input[name=opt]')[Number(e.key) - 1]; if (r) { r.checked = true; r.onchange(); } }
    };
    document.addEventListener('keydown', onKey); later(() => document.removeEventListener('keydown', onKey));

    $('#submit').onclick = review;

    // --- proctoring HUD
    const hudVid = $('.hud-cam video');
    startCamera(hudVid).then((ok) => {
      $('#hud').classList.toggle('cam-off', !ok);
      if (!ok) { setFace('bad', 'Camera blocked'); return; }
      const detector = 'FaceDetector' in window ? new window.FaceDetector({ fastMode: true, maxDetectedFaces: 2 }) : null;
      const cv = document.createElement('canvas'); cv.width = 64; cv.height = 48; const cx = cv.getContext('2d', { willReadFrequently: true });
      const check = async () => {
        if (!hudVid.videoWidth) return;
        try {
          if (detector) {
            const faces = await detector.detect(hudVid);
            if (faces.length === 1) setFace('ok', 'Face verified'); else if (faces.length > 1) setFace('bad', 'Multiple faces'); else setFace('bad', 'No face detected');
            return;
          }
        } catch { /* fall through to heuristic */ }
        // Fallback presence heuristic: a covered/dark lens has low brightness and almost no variance.
        cx.drawImage(hudVid, 0, 0, 64, 48);
        const d = cx.getImageData(0, 0, 64, 48).data; let sum = 0, sq = 0; const n = d.length / 4;
        for (let k = 0; k < d.length; k += 4) { const l = 0.299 * d[k] + 0.587 * d[k + 1] + 0.114 * d[k + 2]; sum += l; sq += l * l; }
        const mean = sum / n, sd = Math.sqrt(sq / n - mean * mean);
        if (mean < 28 || sd < 9) setFace('bad', 'Camera obstructed'); else setFace('ok', 'Presence verified');
      };
      const fi = setInterval(check, 2000); later(() => clearInterval(fi)); setTimeout(check, 800);
    });
    function setFace(kind, text) { const r = $('#faceRow'); if (!r) return; r.className = `hud-row ${kind}`; r.querySelector('b').textContent = text; }

    // --- tab-switch violations (blur + visibilitychange fire together, so de-duplicate)
    let lastViol = 0;
    const violation = (why) => {
      if (S.submitted || Date.now() - lastViol < 1500) return;
      lastViol = Date.now();
      S.violations++; S.log.push({ at: Date.now(), why }); save(); paintViol();
      if (S.violations >= MAX_VIOLATIONS) { finish('violations'); return; }
      modal({ title: `${icon('alert')} Violation ${S.violations}/${MAX_VIOLATIONS} recorded`, tone: 'danger', body: `<p>You left the exam window (${esc(why)}). This has been logged and reported to your invigilator.</p><p><b>${MAX_VIOLATIONS - S.violations}</b> more violation${MAX_VIOLATIONS - S.violations === 1 ? '' : 's'} will auto-submit your exam.</p>`, actions: [{ label: 'Return to exam', cls: 'btn-primary', onClick: (c) => c() }] });
    };
    const onVis = () => { if (document.hidden) violation('tab switched'); };
    const onBlur = () => violation('window lost focus');
    document.addEventListener('visibilitychange', onVis); window.addEventListener('blur', onBlur);
    later(() => { document.removeEventListener('visibilitychange', onVis); window.removeEventListener('blur', onBlur); });
    function paintViol() {
      $('#violCount').textContent = `${S.violations}/${MAX_VIOLATIONS}`;
      $('#violBar').style.width = `${(S.violations / MAX_VIOLATIONS) * 100}%`;
      $('#hud').classList.toggle('has-viol', S.violations > 0);
    }

    function review() {
      const c = counts();
      const unanswered = S.state.map((s, i) => (s.ans == null ? i + 1 : null)).filter(Boolean);
      const flagged = S.state.map((s, i) => (s.flag ? i + 1 : null)).filter(Boolean);
      modal({
        title: 'Review before submitting',
        body: `<div class="rev-stats"><div><b class="g">${S.state.filter((s) => s.ans != null).length}</b>Answered</div><div><b class="r">${unanswered.length}</b>Unanswered</div><div><b class="p">${c.flagged}</b>Flagged</div><div><b>${fmt((endsAt - Date.now()) / 1000)}</b>Time left</div></div>
          <div class="rev-grid">${S.state.map((s, i) => `<span class="qchip sm ${statusOf(s)}">${i + 1}</span>`).join('')}</div>
          ${unanswered.length ? `<p class="warn-line">${icon('alert')} Unanswered: ${unanswered.join(', ')}</p>` : ''}
          ${flagged.length ? `<p class="warn-line p">${icon('flag')} Still flagged for review: ${flagged.join(', ')}</p>` : ''}
          <p class="muted">Once submitted, you cannot change your answers.</p>`,
        actions: [{ label: 'Keep working', onClick: (c2) => c2() }, { label: 'Confirm &amp; submit', cls: 'btn-primary', onClick: (c2) => { c2(); finish('manual'); } }],
      });
    }

    function finish(reason) {
      if (S.submitted) return;
      S.submitted = true; S.submittedAt = Date.now(); S.reason = reason;
      S.score = S.state.reduce((acc, s, i) => acc + (s.ans === bank[S.paper[i].qi].answer ? 1 : 0), 0);
      store.set(KEY, S);
      store.set(`veda.result.${testId}`, { score: S.score, of: S.state.length, at: S.submittedAt, violations: S.violations, reason });
      cleanup.forEach((f) => f()); cleanup = [];
      if (document.fullscreenElement) document.exitFullscreen().catch(() => {});
      document.querySelectorAll('.modal-wrap').forEach((m) => m.remove());
      result();
    }

    renderQ(); renderBar(); paintViol(); save();
  }

  function result() {
    document.body.classList.remove('exam-mode');
    const pct = Math.round((S.score / S.state.length) * 100);
    const why = { manual: 'Submitted by you', time: 'Auto-submitted — time expired', violations: `Auto-submitted — ${MAX_VIOLATIONS} proctoring violations` }[S.reason];
    main.innerHTML = `<div class="page"><section class="clay pad result">
      <span class="eyebrow">${esc(why)}</span>
      <h1 class="display">${S.score}<small>/${S.state.length}</small></h1>
      <p class="muted">${esc(test.title)}</p>
      <div class="rev-stats"><div><b>${pct}%</b>Score</div><div><b>${fmt((S.submittedAt - S.startedAt) / 1000)}</b>Time taken</div><div><b class="${S.violations ? 'r' : 'g'}">${S.violations}</b>Violations</div><div><b class="g">+${S.score * 15}</b>XP (1.5x)</div></div>
      <div class="row gap center"><a class="btn btn-primary" href="#/tests">Back to Tests</a><button class="btn" id="retake">Reset demo attempt</button></div>
    </section></div>`;
    main.querySelector('#retake').onclick = () => { localStorage.removeItem(KEY); localStorage.removeItem(`veda.result.${testId}`); onExit?.(); location.hash = '#/tests'; };
  }

  return () => { cleanup.forEach((f) => f()); cleanup = []; document.body.classList.remove('exam-mode'); };
}
