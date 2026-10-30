// Non-skippable video player with verified-watch tracking.
import { icon } from './icons.js';
import { store, progress, markTopic } from './data.js';
import { toast, fmt, esc } from './ui.js';

const MAX_RATE = 1.5;
const THRESHOLD = 0.9;

export function mountPlayer(host, topic, { onComplete } = {}) {
  const wKey = `veda.watch.${topic.id}`;
  const nKey = `veda.notes.${topic.id}`;
  const saved = store.get(wKey, { w: progress[topic.id]?.done ? topic.duration : 0, t: 0 });
  let verified = Math.min(saved.w || 0, topic.duration);
  let notes = store.get(nKey, []);
  let dur = topic.duration;
  let threshold = Math.ceil(topic.duration * THRESHOLD);
  let completed = !!progress[topic.id]?.done;
  let lastSave = 0;

  host.innerHTML = `
  <div class="vp">
    <div class="vp-main">
      <div class="vp-stage">
        <video playsinline preload="metadata" src="${topic.src}" disablepictureinpicture controlslist="nodownload noplaybackrate noremoteplayback"></video>
        <button class="vp-big" aria-label="Play">${icon('play')}</button>
        <div class="vp-flash" role="status"></div>
        <div class="vp-paused-blur"><div>${icon('eyeOff')}<b>Paused — you left this tab</b><span>Playback auto-pauses when the window loses focus.</span></div></div>
      </div>
      <div class="vp-bar">
        <div class="vp-track" title="You can only seek within your verified watch time">
          <div class="vp-verified"></div><div class="vp-played"></div>
          <div class="vp-thresh" title="Mandatory 90% mark"></div>
          <input class="vp-scrub" type="range" min="0" step="0.1" value="0" aria-label="Seek (limited to verified time)" />
        </div>
        <div class="vp-controls">
          <button class="vp-btn vp-toggle" aria-label="Play">${icon('play')}</button>
          <span class="vp-time mono"><span class="cur">0:00</span> / <span class="dur">${fmt(dur)}</span></span>
          <span class="vp-verif"><i></i>Verified <b class="mono vw">0:00</b> · need <b class="mono th">${fmt(threshold)}</b></span>
          <span class="grow"></span>
          <label class="vp-speed">Speed
            <select aria-label="Playback speed (max 1.5x)">
              ${[0.5, 0.75, 1, 1.25, 1.5].map((r) => `<option value="${r}" ${r === 1 ? 'selected' : ''}>${r}x</option>`).join('')}
            </select>
          </label>
          <button class="vp-btn vp-notes-btn" aria-label="Notes" data-tip="Timestamped notes">${icon('notes')}<span class="nbadge">${notes.length || ''}</span></button>
          <button class="vp-btn vp-fs" aria-label="Fullscreen">${icon('maximize')}</button>
        </div>
      </div>
      <div class="vp-meta">
        <span>${icon('clock')} Faculty duration <b>${fmt(topic.duration)}</b></span>
        <span>${icon('target')} Mandatory watch (90%) <b>${fmt(threshold)}</b></span>
        <span class="vp-status"></span>
      </div>
    </div>
    <aside class="vp-drawer" aria-label="Notes">
      <header><b>Notes</b><button class="vp-btn vp-close" aria-label="Close notes">${icon('x')}</button></header>
      <div class="vp-add">
        <textarea rows="3" placeholder="Jot something at the current timestamp…"></textarea>
        <button class="btn btn-sm btn-primary vp-add-btn">Add at <span class="mono at">0:00</span></button>
      </div>
      <ul class="vp-notes"></ul>
    </aside>
  </div>`;

  const $ = (s) => host.querySelector(s);
  const video = $('video'), scrub = $('.vp-scrub'), stage = $('.vp-stage');
  scrub.max = dur;
  const flashEl = $('.vp-flash');
  let flashT;
  const flash = (msg) => { flashEl.textContent = msg; flashEl.classList.add('on'); clearTimeout(flashT); flashT = setTimeout(() => flashEl.classList.remove('on'), 2200); };

  function renderStatus() {
    const pct = Math.min(100, (verified / threshold) * 100);
    $('.vp-status').innerHTML = completed
      ? `<span class="chip chip-green">${icon('check')} Completed — threshold met</span>`
      : `<span class="chip chip-amber">${Math.round(pct)}% of mandatory watch</span>`;
  }
  function paint() {
    const d = dur || 1;
    $('.vp-verified').style.width = `${(verified / d) * 100}%`;
    $('.vp-played').style.width = `${(video.currentTime / d) * 100}%`;
    $('.vp-thresh').style.left = `${(threshold / d) * 100}%`;
    $('.cur').textContent = fmt(video.currentTime);
    $('.vw').textContent = fmt(verified);
    $('.at').textContent = fmt(video.currentTime);
    if (document.activeElement !== scrub) scrub.value = video.currentTime;
  }
  function persist(force) {
    const now = Date.now();
    if (!force && now - lastSave < 1000) return;
    lastSave = now;
    store.set(wKey, { w: verified, t: video.currentTime });
    markTopic(topic.id, { w: verified });
  }
  function checkComplete() {
    if (!completed && verified >= threshold - 0.05) {
      completed = true;
      markTopic(topic.id, { done: true, w: verified });
      renderStatus();
      toast(`“${topic.title}” marked complete`, 'success');
      onComplete?.();
    }
  }
  function setPlayingUI(on) {
    $('.vp-toggle').innerHTML = icon(on ? 'pause' : 'play');
    stage.classList.toggle('playing', on);
  }

  video.addEventListener('loadedmetadata', () => {
    // Faculty-entered duration drives the threshold; clamp to the real media length if it is shorter.
    dur = Math.min(topic.duration, video.duration || topic.duration);
    threshold = Math.min(Math.ceil(topic.duration * THRESHOLD), Math.floor(dur * THRESHOLD * 10) / 10);
    $('.dur').textContent = fmt(dur); $('.th').textContent = fmt(threshold);
    scrub.max = dur;
    const resumeAt = Math.min(saved.t || verified, verified, Math.max(0, dur - 0.5));
    if (resumeAt > 0.5) { video.currentTime = resumeAt; flash(`Resumed at ${fmt(resumeAt)}`); }
    renderStatus(); paint();
  });
  video.addEventListener('error', () => { $('.vp-status').innerHTML = `<span class="chip chip-red">Video failed to load — check your connection</span>`; });

  video.addEventListener('timeupdate', () => {
    const t = video.currentTime;
    // Only natural forward playback extends verified time (small delta = no jump).
    if (!video.seeking && t > verified && t - verified < 1.6) verified = Math.min(t, dur);
    if (t > dur) { video.pause(); video.currentTime = dur; }
    paint(); persist(); checkComplete();
  });

  // Seek guard: snap back to the verified watch time on any forward skip.
  video.addEventListener('seeking', () => {
    if (video.currentTime > verified + 0.6) {
      video.currentTime = verified;
      flash('Skipping ahead is disabled — snapped back to your verified time');
    }
  });

  video.addEventListener('ratechange', () => {
    if (video.playbackRate > MAX_RATE) { video.playbackRate = MAX_RATE; flash('Playback speed is capped at 1.5x'); }
    $('.vp-speed select').value = String(video.playbackRate);
  });
  video.addEventListener('play', () => setPlayingUI(true));
  video.addEventListener('pause', () => { setPlayingUI(false); persist(true); });
  video.addEventListener('ended', () => { verified = Math.max(verified, dur); persist(true); checkComplete(); });
  video.addEventListener('contextmenu', (e) => e.preventDefault());

  const toggle = () => {
    stage.classList.remove('left-tab');
    if (video.paused) video.play().catch(() => flash('Press play again to start')); else video.pause();
  };
  $('.vp-big').onclick = toggle;
  $('.vp-toggle').onclick = toggle;
  video.onclick = toggle;
  $('.vp-paused-blur').onclick = toggle;

  scrub.addEventListener('input', () => {
    const want = Number(scrub.value);
    if (want > verified + 0.3) { scrub.value = verified; video.currentTime = verified; flash('You can only seek within verified watch time'); }
    else video.currentTime = want;
  });
  $('.vp-speed select').onchange = (e) => { video.playbackRate = Math.min(MAX_RATE, Number(e.target.value)); };
  $('.vp-fs').onclick = () => (document.fullscreenElement ? document.exitFullscreen() : stage.requestFullscreen?.());

  // Tab-switch / window blur auto-pause.
  const onAway = () => {
    if (!video.paused) { video.pause(); stage.classList.add('left-tab'); }
  };
  const onVis = () => { if (document.hidden) onAway(); };
  window.addEventListener('blur', onAway);
  document.addEventListener('visibilitychange', onVis);

  // Notes drawer
  const vp = $('.vp');
  const renderNotes = () => {
    $('.vp-notes').innerHTML = notes.length
      ? notes.map((n, i) => `<li><button class="ts mono" data-t="${n.t}" ${n.t > verified + 0.5 ? 'disabled' : ''}>${fmt(n.t)}</button><p>${esc(n.text)}</p><button class="vp-btn del" data-i="${i}" aria-label="Delete note">${icon('x')}</button></li>`).join('')
      : '<li class="empty">No notes yet. Notes are saved with the timestamp so you can jump back.</li>';
    $('.nbadge').textContent = notes.length || '';
  };
  $('.vp-notes-btn').onclick = () => vp.classList.toggle('drawer-open');
  $('.vp-close').onclick = () => vp.classList.remove('drawer-open');
  $('.vp-add-btn').onclick = () => {
    const ta = $('.vp-add textarea'); const text = ta.value.trim();
    if (!text) { ta.focus(); return; }
    notes.push({ t: Math.round(video.currentTime * 10) / 10, text });
    notes.sort((a, b) => a.t - b.t); store.set(nKey, notes); ta.value = ''; renderNotes();
  };
  $('.vp-notes').onclick = (e) => {
    const ts = e.target.closest('.ts'); const del = e.target.closest('.del');
    if (ts) video.currentTime = Math.min(Number(ts.dataset.t), verified);
    if (del) { notes.splice(Number(del.dataset.i), 1); store.set(nKey, notes); renderNotes(); }
  };
  renderNotes(); renderStatus(); paint();

  return function destroy() {
    persist(true);
    video.pause(); video.removeAttribute('src'); video.load();
    window.removeEventListener('blur', onAway);
    document.removeEventListener('visibilitychange', onVis);
  };
}
