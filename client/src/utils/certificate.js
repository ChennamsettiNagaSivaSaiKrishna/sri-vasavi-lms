import { api } from '../api/client.js';
import { W, H, fillText, withElements } from './certificateModel.js';
import { loadCertFonts } from './fonts.js';

// Certificates are drawn on a canvas (PNG) from the design the Admin made in "Certificate Template": a list of free-form elements (text, images, shapes)
// over a background. Designs saved before the free-form editor existed are converted to elements first (withElements), so one renderer draws everything.
let cached = null;
export const forgetTemplate = () => { cached = null; };
export async function loadTemplate() {
  cached ||= api.get('/certificate/template').then((d) => d.template).catch((e) => { cached = null; throw e; });
  return cached;
}

const images = new Map();
const loadImage = (src) => {
  if (!src) return Promise.resolve(null);
  if (!images.has(src)) images.set(src, new Promise((res) => { const i = new Image(); i.onload = () => res(i); i.onerror = () => res(null); i.src = src; }));
  return images.get(src);
};

// Fonts and images must be ready before anything is drawn; returns the loaded images by source.
export async function prepare(design) {
  await loadCertFonts();
  const wanted = new Set(design.elements.filter((e) => e.type === 'text').map((e) => `${e.italic ? 'italic ' : ''}${e.weight} 40px "${e.font}"`));
  await Promise.all([...wanted].map((f) => document.fonts.load(f).catch(() => {})));
  await document.fonts.ready;
  const srcs = [...new Set(design.elements.filter((e) => e.type === 'image' && e.src).map((e) => e.src))];
  const loaded = await Promise.all(srcs.map(loadImage));
  return new Map(srcs.map((x, i) => [x, loaded[i]]));
}

const fontOf = (e, size) => `${e.italic ? 'italic ' : ''}${e.weight} ${size}px "${e.font}", serif`;

// Wraps (or, for "shrink to fit" text, scales down) the element's text for its box. Returns the lines, the font size used and the height they need.
export function layoutText(g, e, data) {
  const raw = fillText(e.text, data), txt = e.upper ? raw.toUpperCase() : raw;
  const set = (sz) => { g.font = fontOf(e, sz); g.letterSpacing = `${e.spacing || 0}px`; };
  let size = e.size, lines;
  if (e.shrink) {
    const paras = txt.split('\n'), widest = (sz) => { set(sz); return Math.max(...paras.map((p) => g.measureText(p).width)); };
    while (size > e.size * 0.4 && widest(size) > e.w) size = Math.floor(size * 0.96);
    lines = paras;
  } else {
    set(size); lines = [];
    for (const para of txt.split('\n')) {
      let line = '';
      for (const w of para.split(' ')) { const t = line ? `${line} ${w}` : w; if (line && g.measureText(t).width > e.w) { lines.push(line); line = w; } else line = t; }
      lines.push(line);
    }
  }
  return { lines, size, height: Math.max(1, lines.length) * size * e.lh };
}

const shows = (e, data) => !e.hidden && (!e.only || e.only === (data.kind === 'path' ? 'path' : 'course'));

function drawElement(g, e, data, imgs) {
  g.save();
  g.globalAlpha = e.opacity;
  g.translate(e.x + e.w / 2, e.y + e.h / 2);
  if (e.rot) g.rotate((e.rot * Math.PI) / 180);
  g.translate(-e.w / 2, -e.h / 2);
  if (e.type === 'text') {
    const { lines, size } = layoutText(g, e, data);
    g.fillStyle = e.color; g.textBaseline = 'middle'; g.textAlign = e.align;
    const x = e.align === 'center' ? e.w / 2 : e.align === 'right' ? e.w : 0;
    lines.forEach((l, i) => { if (l) g.fillText(l, x, (i + 0.5) * size * e.lh); });
  } else if (e.type === 'image') {
    const im = imgs.get(e.src);
    if (im) {
      const k = (e.fit === 'cover' ? Math.max : Math.min)(e.w / im.width, e.h / im.height), w = im.width * k, h = im.height * k;
      if (e.fit === 'cover') { g.beginPath(); g.rect(0, 0, e.w, e.h); g.clip(); }
      g.drawImage(im, (e.w - w) / 2, (e.h - h) / 2, w, h);
    }
  } else {
    g.lineWidth = e.strokeW; g.strokeStyle = e.stroke || 'transparent'; g.setLineDash(e.dash ? [Math.max(4, e.strokeW * 4), Math.max(4, e.strokeW * 4)] : []);
    if (e.type === 'line') { if (e.strokeW > 0 && e.stroke) { g.beginPath(); g.moveTo(0, e.h / 2); g.lineTo(e.w, e.h / 2); g.stroke(); } } else {
      g.beginPath();
      if (e.type === 'ellipse') g.ellipse(e.w / 2, e.h / 2, e.w / 2, e.h / 2, 0, 0, Math.PI * 2);
      else if (e.radius > 0 && g.roundRect) g.roundRect(0, 0, e.w, e.h, Math.min(e.radius, e.w / 2, e.h / 2)); else g.rect(0, 0, e.w, e.h);
      if (e.fill) { g.fillStyle = e.fill; g.fill(); }
      if (e.strokeW > 0 && e.stroke) g.stroke();
    }
  }
  g.restore();
}

// Draws the whole certificate synchronously (call prepare() first). `skip` lists element ids the editor draws itself while they are being edited.
export function drawDesign(g, design, data, imgs, skip) {
  const { bg1, bg2, angle } = design.canvas, a = (angle * Math.PI) / 180, len = Math.abs(W * Math.sin(a)) + Math.abs(H * Math.cos(a));
  const dx = (Math.sin(a) * len) / 2, dy = (-Math.cos(a) * len) / 2;
  const bg = g.createLinearGradient(W / 2 - dx, H / 2 - dy, W / 2 + dx, H / 2 + dy); bg.addColorStop(0, bg1); bg.addColorStop(1, bg2);
  g.fillStyle = bg; g.fillRect(0, 0, W, H);
  for (const e of design.elements) if (shows(e, data) && !(skip && skip.has(e.id))) drawElement(g, e, data, imgs);
}

// data: { name, regId, department, course, instructor, issued (ms or ISO), id, kind: 'course' | 'path' }
export async function renderCertificate(cfg, data) {
  const design = withElements(cfg);
  const imgs = await prepare(design);
  const cv = document.createElement('canvas'); cv.width = W; cv.height = H;
  const date = new Date(data.issued).toLocaleDateString('en-IN', { day: 'numeric', month: 'long', year: 'numeric' });
  drawDesign(cv.getContext('2d'), design, { ...data, date }, imgs);
  return cv;
}

const save = (cv, name) => new Promise((resolve) => cv.toBlob((blob) => {
  const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = name; a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  resolve();
}));

// `cert` comes from the API: { id, course, instructor, issued, kind? }.
export async function downloadCertificate(user, cert) {
  const cfg = await loadTemplate();
  const cv = await renderCertificate(cfg, { name: user.name, regId: user.regId, department: user.department, course: cert.course, instructor: cert.instructor, issued: cert.issued, id: cert.id, kind: cert.kind });
  await save(cv, `SriVasavi_Certificate_${cert.course.replace(/[^\w]+/g, '_')}.png`);
}

export function downloadText(filename, text, type = 'text/plain') {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([text], { type }));
  a.download = filename; a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}
