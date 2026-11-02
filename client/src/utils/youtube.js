// Wraps a YouTube IFrame player in the small slice of the HTMLMediaElement API that VideoPlayer uses
// (currentTime, paused, playbackRate, play/pause, and the loadedmetadata/timeupdate/seeking/... events),
// so the verified-watch logic, seek guard, speed cap and blur auto-pause work unchanged for YouTube links.

const YT_ID = /(?:youtube\.com\/(?:watch\?(?:.*&)?v=|embed\/|shorts\/)|youtu\.be\/)([\w-]{11})/;
export const youtubeId = (url) => (YT_ID.exec(url || '') || [])[1] || null;

let apiPromise;
function loadApi() {
  apiPromise ||= new Promise((resolve, reject) => {
    if (window.YT && window.YT.Player) { resolve(window.YT); return; }
    const prev = window.onYouTubeIframeAPIReady;
    window.onYouTubeIframeAPIReady = () => { prev?.(); resolve(window.YT); };
    const s = document.createElement('script'); s.src = 'https://www.youtube.com/iframe_api'; s.onerror = reject; document.head.appendChild(s);
  });
  return apiPromise;
}

export class YouTubeMedia extends EventTarget {
  constructor() {
    super();
    this._dead = false; this.errorCode = null; this.player = null; this._t = 0; this._paused = true; this._rate = 1; this._dur = 0; this._seeking = false; this._poll = 0; this._last = 0; this._lastWall = 0;
  }

  async mount(el, id) {
    const YT = await loadApi();
    if (this._dead) return this; // unmounted (e.g. React StrictMode remount) while the API script was loading
    await new Promise((resolve) => {
      this.player = new YT.Player(el, {
        videoId: id, host: 'https://www.youtube-nocookie.com',
        playerVars: { origin: location.origin, controls: 0, disablekb: 1, fs: 0, modestbranding: 1, rel: 0, iv_load_policy: 3, playsinline: 1 },
        events: {
          onReady: () => { this._dur = this.player.getDuration() || 0; this.dispatchEvent(new Event('loadedmetadata')); resolve(); },
          onStateChange: (e) => this._state(e.data),
          onError: (e) => { this.errorCode = e.data; this.dispatchEvent(new Event('error')); resolve(); },
        },
      });
    });
    return this;
  }

  _state(s) {
    const YT = window.YT.PlayerState;
    if (s === YT.PLAYING) {
      if (this._paused) { this._paused = false; this._last = this.player.getCurrentTime(); this._lastWall = performance.now(); this.dispatchEvent(new Event('play')); }
      this._startPoll();
    } else if (s === YT.PAUSED || s === YT.CUED) {
      if (!this._paused) { this._paused = true; this._stopPoll(); this.dispatchEvent(new Event('pause')); }
    } else if (s === YT.ENDED) {
      this._paused = true; this._stopPoll(); this.dispatchEvent(new Event('timeupdate')); this.dispatchEvent(new Event('ended'));
    }
  }

  _startPoll() {
    clearInterval(this._poll);
    this._poll = setInterval(() => {
      const t = this.player.getCurrentTime(), wall = performance.now();
      // A jump larger than elapsed wall time x rate (+ slack) is a seek, not playback.
      const expected = this._last + ((wall - this._lastWall) / 1000) * this._rate;
      if (Math.abs(t - expected) > 1.2) { this._seeking = true; this._t = t; this.dispatchEvent(new Event('seeking')); this._seeking = false; }
      this._last = this.player.getCurrentTime(); this._lastWall = wall; this._t = this._last;
      this.dispatchEvent(new Event('timeupdate'));
    }, 250);
  }
  _stopPoll() { clearInterval(this._poll); }

  get currentTime() { return this.player && this.player.getCurrentTime ? this.player.getCurrentTime() : this._t; }
  set currentTime(v) { this.player.seekTo(v, true); this._t = v; this._last = v; this._lastWall = performance.now(); }
  get duration() { return this._dur || (this.player?.getDuration?.() ?? 0); }
  get paused() { return this._paused; }
  get seeking() { return this._seeking; }
  get readyState() { return this.player ? 4 : 0; }
  get playbackRate() { return this._rate; }
  set playbackRate(r) { this._rate = r; this.player.setPlaybackRate(r); this.dispatchEvent(new Event('ratechange')); }
  play() { this.player.playVideo(); return Promise.resolve(); }
  pause() { try { this.player?.pauseVideo?.(); } catch { /* player already destroyed */ } }
  destroy() { this._dead = true; this._stopPoll(); try { this.player?.destroy(); } catch { /* already gone */ } }
}
