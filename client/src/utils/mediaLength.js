// The real length of a video, read in the browser (the faculty's own browser, while they build a course), and a check against the duration they entered.
// Students finish a video by watching the mandatory share (90%) of the duration the FACULTY entered, so a duration longer than the real video can never be
// reached and a duration shorter than the real video lets students stop early. Both are shown to the faculty so they can fix them.
import { YouTubeMedia, youtubeId } from './youtube.js';

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// Seconds (rounded) or null when it could not be read (offline, private video, a stream the browser cannot open).
export async function probeLength(src, timeoutMs = 15000) {
  const yt = youtubeId(src);
  if (yt) {
    const holder = document.createElement('div');
    holder.style.cssText = 'position:fixed;left:-9999px;top:0;width:320px;height:180px;opacity:0;pointer-events:none';
    const slot = document.createElement('div'); holder.appendChild(slot); document.body.appendChild(holder);
    const m = new YouTubeMedia();
    try {
      const t0 = Date.now();
      await Promise.race([m.mount(slot, yt), sleep(timeoutMs)]);
      while (!m.errorCode && Date.now() - t0 < timeoutMs) {
        const d = m.player && m.player.getDuration ? m.player.getDuration() : 0;
        if (d > 0) return Math.round(d);
        await sleep(300);
      }
      return null;
    } catch { return null; } finally { m.destroy(); holder.remove(); }
  }
  return new Promise((resolve) => {
    const v = document.createElement('video');
    v.preload = 'metadata'; v.muted = true;
    let t = 0;
    const end = (x) => { clearTimeout(t); v.onloadedmetadata = null; v.onerror = null; v.removeAttribute('src'); try { v.load(); } catch { /* already gone */ } resolve(x); };
    t = setTimeout(() => end(null), timeoutMs);
    v.onloadedmetadata = () => end(Number.isFinite(v.duration) && v.duration > 0 ? Math.round(v.duration) : null);
    v.onerror = () => end(null);
    v.src = src;
  });
}

// null when the entered duration matches the real length (a small tolerance for rounding), otherwise 'long' (entered > real: students can never finish)
// or 'short' (entered < real: students could stop before the end).
export function lengthIssue(entered, real) {
  const e = Number(entered), r = Number(real);
  if (!(e > 0) || !(r > 0)) return null;
  const tol = Math.max(3, Math.round(r * 0.03));
  if (e > r + tol) return 'long';
  if (e < r - tol) return 'short';
  return null;
}
