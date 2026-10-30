// Free-form certificate model, shared by the editor and the renderer. Coordinates live in a 1600 x 1130 design space.
export const W = 1600, H = 1130;
export const FONTS = ['Fraunces', 'Plus Jakarta Sans', 'Playfair Display', 'Cinzel', 'Cormorant Garamond', 'Great Vibes', 'Dancing Script', 'Montserrat', 'Lora'];
export const WEIGHTS = [[400, 'Regular'], [500, 'Medium'], [600, 'Semibold'], [700, 'Bold'], [800, 'Extra bold']];
export const PLACEHOLDERS = [['{name}', 'Student name'], ['{regId}', 'Registration ID'], ['{department}', 'Department'], ['{course}', 'Course or path'], ['{instructor}', 'Instructor'], ['{date}', 'Issue date'], ['{id}', 'Certificate ID']];
export const PAPERS = { cream: ['#fffaf0', '#f7ead2'], white: ['#ffffff', '#f4f1ea'], sky: ['#f3f8ff', '#dbe9fb'], mint: ['#f2fbf6', '#d5efe1'], blush: ['#fff5f7', '#fadde4'] };

let n = 0;
export const eid = () => `e${Date.now().toString(36)}${(n++).toString(36)}`;

const TEXT = { type: 'text', text: 'New text', font: 'Plus Jakarta Sans', size: 40, weight: 500, italic: false, color: '#2a2140', align: 'center', spacing: 0, lh: 1.25, upper: false, shrink: false };
const SHAPE = { fill: '#c99434', stroke: '', strokeW: 0, radius: 0, dash: false };

// A fresh element, centred on the page.
export function newElement(kind, over = {}) {
  const base = { id: eid(), x: 0, y: 0, w: 100, h: 100, rot: 0, opacity: 1, hidden: false, locked: false, only: '' };
  let e;
  switch (kind) {
    case 'heading': e = { ...base, ...TEXT, text: 'Add a heading', font: 'Fraunces', size: 72, weight: 700, w: 1000, h: 90, color: '#3b2f7a' }; break;
    case 'subheading': e = { ...base, ...TEXT, text: 'Add a subheading', size: 36, weight: 600, w: 900, h: 46 }; break;
    case 'text': e = { ...base, ...TEXT, text: 'Add a little bit of body text', size: 28, w: 800, h: 36 }; break;
    case 'rect': e = { ...base, type: 'rect', ...SHAPE, w: 400, h: 240 }; break;
    case 'ellipse': e = { ...base, type: 'ellipse', ...SHAPE, w: 260, h: 260 }; break;
    case 'line': e = { ...base, type: 'line', ...SHAPE, fill: '', stroke: '#b9ad9a', strokeW: 3, w: 400, h: 3 }; break;
    case 'image': e = { ...base, type: 'image', src: '', fit: 'contain', w: 300, h: 200 }; break;
    default: throw new Error('unknown element ' + kind);
  }
  e = { ...e, ...over };
  if (over.x === undefined) e.x = Math.round((W - e.w) / 2);
  if (over.y === undefined) e.y = Math.round((H - e.h) / 2);
  return e;
}

// The text drawn for an element: placeholders filled from the certificate data.
export const fillText = (t, data) => String(t || '').replace(/\{(\w+)\}/g, (_, k) => ({ name: data.name, regId: data.regId, department: data.department, course: data.course, instructor: data.instructor, date: data.date, id: data.id }[k] ?? ''));

export const SAMPLE = { name: 'Aarav Krishnan', regId: 'VA22CSE1047', department: 'Computer Science & Engineering', course: 'Data Structures & Algorithms', instructor: 'Prof. Rahul Menon', issued: Date.now(), id: 'VA-CERT-2026-0001', kind: 'course' };
export const SAMPLE_PATH = { ...SAMPLE, course: 'Data Science Starter Path', kind: 'path' };

// ---- the fixed layout of earlier versions, as elements, so an existing design opens in the editor looking the same ----
// A text line with its first baseline at `base` (the old renderer positioned text by baseline); `middle` of the line box sits about 0.33 em above it.
const topFor = (base, size, lh) => Math.round(base - 0.33 * size - (lh * size) / 2);
export function legacyElements(cfg) {
  const out = [];
  const add = (e) => out.push({ id: eid(), hidden: false, locked: false, opacity: 1, rot: 0, only: '', ...e });
  const text = (txt, base, size, o = {}) => { const lh = o.lh || 1.25; add({ type: 'text', ...TEXT, text: txt, size, lh, x: o.x ?? 100, w: o.w ?? 1400, h: Math.round(size * lh), y: topFor(base, size, lh), ...o }); };
  const heading = cfg.font === 'sans' ? 'Plus Jakarta Sans' : 'Fraunces';
  const gold = cfg.gold || '#c99434', primary = cfg.primary || '#3b2f7a', accent = cfg.accent || '#c2571f';
  const frame = (inset, strokeW, dash) => add({ type: 'rect', ...SHAPE, fill: '', stroke: gold, strokeW, dash: !!dash, x: inset, y: inset, w: W - 2 * inset, h: H - 2 * inset, name: 'Border' });

  if (cfg.border && cfg.border !== 'none') {
    frame(40, cfg.border === 'single' ? 10 : 14);
    if (cfg.border !== 'single') frame(70, 2);
    if (cfg.border === 'ornate') {
      for (const [x, y] of [[40, 40], [W - 40, 40], [40, H - 40], [W - 40, H - 40]]) add({ type: 'ellipse', ...SHAPE, fill: gold, x: x - 26, y: y - 26, w: 52, h: 52, name: 'Corner' });
      frame(92, 2, true);
    }
  }
  if (cfg.watermark === 'glyph' && cfg.watermarkText) add({ type: 'text', ...TEXT, text: cfg.watermarkText, font: heading, size: 520, weight: 600, color: primary, opacity: 0.07, lh: 1, x: 0, w: W, y: 330, h: 520, name: 'Watermark' });
  if (cfg.watermark === 'logo' && cfg.logo) add({ type: 'image', src: cfg.logo, fit: 'contain', opacity: 0.08, x: 520, y: 280, w: 560, h: 560, name: 'Watermark logo' });
  let y = 190;
  if (cfg.logo) { add({ type: 'image', src: cfg.logo, fit: 'contain', x: 725, y: 92, w: 150, h: 84, name: 'Logo' }); y = 214; }
  text(cfg.institution, y, 42, { font: heading, weight: 700, color: primary, shrink: true });
  if (cfg.tagline) text(cfg.tagline, y + 34, 22, { color: '#776b8a' });
  text(cfg.title, y + (cfg.tagline ? 80 : 50), 22, { weight: 600, color: gold, spacing: 2 });
  text(cfg.intro, 360, 28, { color: '#5c5270' });
  text('{name}', 460, 84, { font: heading, weight: 600, color: '#2a2140', shrink: true, name: 'Student name' });
  if (cfg.idLine) text(cfg.idLine, 510, 28, { color: '#5c5270' });
  text(cfg.bodyLine, 600, 28, { color: '#5c5270', only: 'course' });
  text(cfg.pathBodyLine, 600, 28, { color: '#5c5270', only: 'path' });
  text('{course}', 680, 54, { font: heading, weight: 600, color: accent, shrink: true, name: 'Course' });
  text(cfg.footerNote, 735, 26, { color: '#5c5270' });

  const second = !!(cfg.secondLabel || cfg.secondName);
  const lx = second ? 280 : 420, rx = second ? W - 280 : W - 420, sy = 930;
  const sign = (cx, name, label) => {
    text(name, sy, 24, { x: cx - 160, w: 320, weight: 600, color: '#2a2140', shrink: true });
    add({ type: 'line', ...SHAPE, fill: '', stroke: '#b9ad9a', strokeW: 2, x: cx - 150, y: sy + 13, w: 300, h: 2, name: 'Signature line' });
    text(label, sy + 42, 20, { x: cx - 160, w: 320, color: '#776b8a' });
  };
  sign(lx, '{date}', cfg.leftLabel);
  sign(rx, cfg.rightName || '{instructor}', cfg.rightLabel);
  if (second) sign(W / 2, cfg.secondName, cfg.secondLabel);
  if (cfg.sealText) {
    const r = second ? 54 : 62, sY = second ? 800 : 920;
    add({ type: 'ellipse', ...SHAPE, fill: gold, x: 800 - r, y: sY - r, w: 2 * r, h: 2 * r, name: 'Seal' });
    const size = cfg.sealText.length > 9 ? 18 : 26;
    text(cfg.sealText, sY + 10, size, { font: heading, weight: 700, color: '#fff8ec', x: 800 - r, w: 2 * r, name: 'Seal text' });
  }
  if (cfg.showId) text('Certificate ID {id}', 1030, 20, { color: '#776b8a' });
  return out;
}

// The design the editor and the renderer work from: the saved elements, or the old layout converted.
export function withElements(cfg) {
  const paper = PAPERS[cfg.paper] || PAPERS.cream;
  const canvas = cfg.canvas && cfg.elements ? cfg.canvas : { bg1: paper[0], bg2: paper[1], angle: 45 };
  return { ...cfg, canvas, elements: cfg.elements || legacyElements(cfg) };
}
