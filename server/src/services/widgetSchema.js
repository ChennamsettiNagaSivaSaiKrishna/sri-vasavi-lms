const sanitizeHtml = require('sanitize-html');
const { bad } = require('../utils/errors');

// Single source of truth for dashboard / page components: validates what the builder saves and what forms submit.
const METRICS = ['students', 'faculty', 'loggedToday', 'presentToday', 'avgAttendance', 'avgMarks', 'progress', 'myAttendance', 'enrolments', 'certificates', 'quizAttempts', 'passRate', 'videoHours', 'proctorEvents'];
const TABLES = ['departments', 'topCourses', 'quizBandsByDept', 'completionByDept'];
const CHARTS = ['loginTrend', 'deptAttendance', 'deptProgress', 'loginsByWeekday', 'certificatesByMonth', 'enrolmentsByDept', 'studentsByDept', 'videoHours', 'topCourses'];
// Pie / donut charts read the college statistics (statsService); each one cuts the same numbers a different way.
const PIES = ['studentsByDept', 'facultyByDept', 'roleSplit', 'enrolmentsByDept', 'quizBands', 'quizOutcome', 'completion', 'attendanceBands', 'proctorEvents', 'topCourses'];
const MODELS = ['gears', 'laptop', 'chip', 'truss', 'cap'];
const INPUT_TYPES = ['textbox', 'textarea', 'editor', 'number', 'date', 'select', 'multiselect', 'radio', 'checkbox', 'switch', 'slider', 'rating', 'file'];
const CONTAINERS = { card: 1, columns: 4, tabs: 6, steps: 6, flex: 1, grid: 1 };
// What a button does: open a link, send the form, move to the next / previous step (or tab) of the Steps / Tabs it sits in, clear the form, or go back one page.
const ACTIONS = ['link', 'submit', 'next', 'prev', 'reset', 'back'];
const FILTER_TYPES = ['search', 'filterselect', 'daterange', 'tagfilter'];
const LEAVES = ['heading', 'text', 'richtext', 'divider', 'spacer', 'image', 'button', 'video', 'model3d', 'metric', 'table', 'chart', 'pie', 'notices', 'inbox', 'courses', 'attendance', ...FILTER_TYPES, ...INPUT_TYPES];
const MAX_WIDGETS = 250, MAX_DEPTH = 12;

const str = (v, n) => String(v ?? '').trim().slice(0, n);
const int = (v, lo, hi, d) => { const n = Number(v); return Number.isFinite(n) ? Math.max(lo, Math.min(hi, Math.round(n))) : d; };
const num = (v, d) => { const n = Number(v); return Number.isFinite(n) ? n : d; };
const opts = (v) => (Array.isArray(v) ? v : String(v ?? '').split('\n')).map((o) => str(o, 80)).filter(Boolean).slice(0, 30);
const YT = /^https:\/\/(www\.|m\.)?(youtube\.com\/(watch\?(.*&)?v=|embed\/)|youtu\.be\/)[\w-]{11}/;
const SAFE_LINK = /^(\/(?!\/)[\w\-/#?=&.%]*|https:\/\/[^\s]+)$/; // a page of this site (never //host) or an https address

const RICH = { allowedTags: ['p', 'br', 'b', 'strong', 'i', 'em', 'u', 's', 'ul', 'ol', 'li', 'h1', 'h2', 'h3', 'h4', 'blockquote', 'a', 'hr'], allowedAttributes: { a: ['href', 'target', 'rel'] },
  allowedSchemes: ['http', 'https', 'mailto'], transformTags: { a: (t, a) => ({ tagName: 'a', attribs: { href: a.href || '', target: '_blank', rel: 'noopener noreferrer' } }) } };
const clean = (html, max) => sanitizeHtml(String(html ?? '').slice(0, max), RICH);

const bind = (p) => str(p.bind, 30).replace(/[^\w]/g, '');
const stateKey = (p, d) => str(p.stateKey, 30).replace(/[^\w]/g, '') || d;
const oneOf = (v, list, d) => (list.includes(v) ? v : d);
const fieldBase = (p) => ({ name: str(p.name, 40).replace(/[^\w-]/g, '_'), label: str(p.label, 100), required: !!p.required, help: str(p.help, 200) });

function props(type, p) {
  switch (type) {
    case 'heading': return { text: str(p.text, 200) || 'Heading', level: int(p.level, 1, 4, 2), align: ['left', 'center', 'right'].includes(p.align) ? p.align : 'left' };
    case 'text': return { text: str(p.text, 4000) };
    case 'richtext': return { html: clean(p.html, 20000) };
    case 'divider': return {};
    case 'spacer': return { height: int(p.height, 4, 240, 24) };
    case 'image': { const url = str(p.url, 400); if (url && !SAFE_LINK.test(url)) throw bad('Image URL must start with https:// or /', 'validation'); return { url, alt: str(p.alt, 120), height: int(p.height, 40, 600, 220) }; }
    case 'button': {
      // `action` is the setting; older pages only have `kind` (link | submit), which maps onto it. `kind` stays in the output for anything that still reads it.
      const action = ACTIONS.includes(p.action) ? p.action : p.kind === 'submit' ? 'submit' : 'link', href = str(p.href, 300);
      if (action === 'link' && href && !SAFE_LINK.test(href)) throw bad('Button link must be a page path (/…) or an https:// URL', 'validation');
      return { label: str(p.label, 60) || 'Button', action, kind: action === 'submit' ? 'submit' : 'link', href, variant: ['primary', 'default', 'gold'].includes(p.variant) ? p.variant : 'primary', success: str(p.success, 200) || 'Submitted. Thank you.', validate: p.validate !== false };
    }
    case 'video': { const url = str(p.url, 400); if (url && !(YT.test(url) || /^https:\/\/[^\s]+\.(mp4|webm)(\?.*)?$/i.test(url))) throw bad('Video must be a YouTube link or an https .mp4/.webm file', 'validation'); return { url, caption: str(p.caption, 120) }; }
    case 'model3d': if (!MODELS.includes(p.model)) throw bad('Pick a 3D model', 'validation'); return { model: p.model, caption: str(p.caption, 80) };
    case 'metric': if (!METRICS.includes(p.source)) throw bad('Pick a data source for the metric card', 'validation'); return { label: str(p.label, 60) || p.source, source: p.source, bind: bind(p) };
    case 'table': if (!TABLES.includes(p.source)) throw bad('Pick a data source for the table', 'validation'); return { title: str(p.title, 80), source: p.source, bind: bind(p) };
    case 'chart': if (!CHARTS.includes(p.source)) throw bad('Pick a data source for the chart', 'validation'); return { title: str(p.title, 80), source: p.source, bind: bind(p) };
    case 'pie': if (!PIES.includes(p.source)) throw bad('Pick a data source for the pie chart', 'validation'); return { title: str(p.title, 80), source: p.source, variant: oneOf(p.variant, ['donut', 'pie'], 'donut'), maxSlices: int(p.maxSlices, 3, 8, 6), legend: p.legend !== false, bind: bind(p) };
    case 'notices': return { title: str(p.title, 80) || 'Notices', limit: int(p.limit, 1, 20, 5), bind: bind(p) };
    case 'inbox': return { title: str(p.title, 80) || 'Latest messages', limit: int(p.limit, 1, 20, 5), bind: bind(p) };
    case 'courses': return { title: str(p.title, 80) || 'My courses', bind: bind(p) };
    case 'attendance': return { title: str(p.title, 80) || 'Attendance' };
    case 'search': return { stateKey: stateKey(p, 'search'), label: str(p.label, 60), placeholder: str(p.placeholder, 80) };
    case 'filterselect': case 'tagfilter': { const o = opts(p.options); return { stateKey: stateKey(p, type === 'tagfilter' ? 'tags' : 'dept'), label: str(p.label, 60), optionsFrom: oneOf(p.optionsFrom, ['custom', 'departments'], 'custom'), options: o, ...(type === 'filterselect' ? { allLabel: str(p.allLabel, 40) || 'All' } : {}) }; }
    case 'daterange': return { stateKey: stateKey(p, 'dates'), label: str(p.label, 60) };
    case 'flex': return { direction: oneOf(p.direction, ['row', 'column'], 'row'), wrap: p.wrap !== false, justify: oneOf(p.justify, ['start', 'center', 'end', 'between', 'around'], 'start'), align: oneOf(p.align, ['stretch', 'start', 'center', 'end'], 'stretch'), gap: int(p.gap, 0, 80, 14) };
    case 'grid': return { minSize: int(p.minSize, 80, 800, 220), gap: int(p.gap, 0, 80, 14) };
    case 'card': return { title: str(p.title, 100) };
    case 'columns': return { count: int(p.count, 2, 4, 2) };
    case 'tabs': { const titles = opts(p.titles).slice(0, 6); return { titles: titles.length >= 2 ? titles : ['Tab 1', 'Tab 2'] }; }
    case 'steps': { const titles = opts(p.titles).slice(0, 6); return { titles: titles.length >= 2 ? titles : ['Step 1', 'Step 2'], progress: oneOf(p.progress, ['dots', 'bar', 'none'], 'dots') }; }
    case 'textbox': return { ...fieldBase(p), inputType: ['text', 'email', 'tel', 'url'].includes(p.inputType) ? p.inputType : 'text', placeholder: str(p.placeholder, 100), maxLength: int(p.maxLength, 1, 1000, 200) };
    case 'textarea': return { ...fieldBase(p), placeholder: str(p.placeholder, 100), rows: int(p.rows, 2, 12, 4), maxLength: int(p.maxLength, 1, 5000, 1000) };
    case 'editor': return { ...fieldBase(p) };
    case 'number': return { ...fieldBase(p), min: num(p.min, 0), max: num(p.max, 1000000), step: num(p.step, 1) || 1 };
    case 'date': return { ...fieldBase(p), mode: ['date', 'time', 'datetime-local'].includes(p.mode) ? p.mode : 'date', min: str(p.min, 20), max: str(p.max, 20) };
    case 'select': case 'multiselect': case 'radio': { const o = opts(p.options); return { ...fieldBase(p), options: o.length ? o : ['Option 1', 'Option 2'] }; }
    case 'checkbox': return { ...fieldBase(p), text: str(p.text, 200) };
    case 'switch': return { ...fieldBase(p) };
    case 'slider': return { ...fieldBase(p), min: num(p.min, 0), max: num(p.max, 100), step: num(p.step, 1) || 1 };
    case 'rating': return { ...fieldBase(p), max: int(p.max, 3, 10, 5) };
    case 'file': return { ...fieldBase(p), accept: ['pdf', 'image', 'any'].includes(p.accept) ? p.accept : 'pdf' };
    default: throw bad(`Unknown component type: ${type}`, 'validation');
  }
}

// Fluid width: preferred share of the container in percent plus optional min / max pixels (rendered as clamp()).
function size(v) {
  if (!v || typeof v !== 'object') return undefined;
  const pref = Number(v.pref);
  if (!Number.isFinite(pref)) return undefined;
  const px = (x, hi) => (x === null || x === undefined || x === '' || !Number.isFinite(Number(x)) || Number(x) <= 0 ? null : Math.min(hi, Math.round(Number(x))));
  return { pref: Math.round(Math.max(5, Math.min(100, pref)) * 100) / 100, min: px(v.min, 2000), max: px(v.max, 4000) };
}

// Validates and normalises a whole layout tree. Returns the clean tree.
function layout(widgets) {
  if (!Array.isArray(widgets)) throw bad('Layout must be a list of components', 'validation');
  let count = 0;
  const seen = new Set();
  const walk = (list, depth) => list.map((w, i) => {
    if (!w || typeof w !== 'object') throw bad(`Component ${i + 1} is invalid`, 'validation');
    if (++count > MAX_WIDGETS) throw bad(`A page can hold up to ${MAX_WIDGETS} components`, 'validation');
    const type = String(w.type);
    const isContainer = CONTAINERS[type] !== undefined;
    if (!isContainer && !LEAVES.includes(type)) throw bad(`Unknown component type: ${type}`, 'validation');
    const p = props(type, w.props || {});
    let id = str(w.id, 40).replace(/[^\w-]/g, '') || `w${count}`;
    if (seen.has(id)) id = `${id}-${count}`;
    seen.add(id);
    const out = { id, type, span: w.span !== undefined ? int(w.span, 1, 12, 12) : ({ half: 6, third: 4, full: 12 }[w.width] || 12), props: p };
    const sz = size(w.size); if (sz) out.size = sz;
    if (isContainer) {
      if (depth >= MAX_DEPTH) throw bad(`Containers can be nested ${MAX_DEPTH} levels deep at most`, 'validation');
      const slots = type === 'columns' ? p.count : type === 'tabs' || type === 'steps' ? p.titles.length : 1; // card, flex and grid have one slot
      out.children = walk(Array.isArray(w.children) ? w.children : [], depth + 1).map((c, k) => ({ ...c, slot: Math.min(slots - 1, Math.max(0, int((w.children[k] || {}).slot, 0, 5, 0))) }));
    }
    return out;
  });
  const tree = walk(widgets, 0);
  const names = new Set();
  for (const w of inputs(tree)) {
    const name = w.props.name || w.id;
    if (names.has(name)) throw bad(`Two fields are both called "${name}" - every field on a page needs its own name (it is the key in the saved data)`, 'validation');
    names.add(name);
  }
  return tree;
}

// All form inputs in a (clean) layout, flattened.
function inputs(tree, acc = []) {
  for (const w of tree) { if (INPUT_TYPES.includes(w.type)) acc.push(w); if (w.children) inputs(w.children, acc); }
  return acc;
}
const hasSubmit = (tree) => tree.some((w) => (w.type === 'button' && (w.props.action === 'submit' || (!w.props.action && w.props.kind === 'submit'))) || (w.children && hasSubmit(w.children)));

// Validates a submission against the page layout; returns the clean data object (only known fields).
function submission(tree, data) {
  if (!data || typeof data !== 'object') throw bad('Nothing to submit', 'validation');
  const out = {};
  for (const w of inputs(tree)) {
    const p = w.props, name = p.name || w.id, v = data[name], empty = v === undefined || v === null || v === '' || (Array.isArray(v) && !v.length);
    const label = p.label || name;
    if (empty) { if (p.required && !['checkbox', 'switch'].includes(w.type)) throw bad(`${label} is required`, 'validation'); if (['checkbox', 'switch'].includes(w.type)) out[name] = false; continue; }
    switch (w.type) {
      case 'textbox': {
        const s = String(v).trim();
        if (s.length > p.maxLength) throw bad(`${label} is too long`, 'validation');
        if (p.inputType === 'email' && !/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(s)) throw bad(`${label} must be a valid email`, 'validation');
        if (p.inputType === 'tel' && !/^[+\d][\d\s-]{6,18}$/.test(s)) throw bad(`${label} must be a valid phone number`, 'validation');
        if (p.inputType === 'url' && !/^https?:\/\/\S+$/.test(s)) throw bad(`${label} must be a valid URL`, 'validation');
        out[name] = s; break;
      }
      case 'textarea': { const s = String(v).trim(); if (s.length > p.maxLength) throw bad(`${label} is too long`, 'validation'); out[name] = s; break; }
      case 'editor': out[name] = clean(v, 20000); break;
      case 'number': case 'slider': { const n = Number(v); if (!Number.isFinite(n) || n < p.min || n > p.max) throw bad(`${label} must be between ${p.min} and ${p.max}`, 'validation'); out[name] = n; break; }
      case 'date': {
        const re = { date: /^\d{4}-\d{2}-\d{2}$/, time: /^\d{2}:\d{2}$/, 'datetime-local': /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/ }[p.mode];
        if (!re.test(String(v))) throw bad(`${label} is not a valid ${p.mode === 'time' ? 'time' : 'date'}`, 'validation');
        if (p.min && String(v) < p.min) throw bad(`${label} must not be before ${p.min}`, 'validation');
        if (p.max && String(v) > p.max) throw bad(`${label} must not be after ${p.max}`, 'validation');
        out[name] = String(v); break;
      }
      case 'select': case 'radio': if (!p.options.includes(String(v))) throw bad(`${label}: choose one of the listed options`, 'validation'); out[name] = String(v); break;
      case 'multiselect': { const a = Array.isArray(v) ? v.map(String) : []; if (a.some((x) => !p.options.includes(x))) throw bad(`${label}: choose from the listed options`, 'validation'); out[name] = a; break; }
      case 'checkbox': case 'switch': out[name] = v === true || v === 'true'; break;
      case 'rating': { const n = Number(v); if (!Number.isInteger(n) || n < 1 || n > p.max) throw bad(`${label}: rate 1 to ${p.max}`, 'validation'); out[name] = n; break; }
      case 'file': { if (!v || typeof v !== 'object' || !/^uploads\/[\w.-]+$/.test(String(v.path || ''))) throw bad(`${label}: upload the file first`, 'validation'); out[name] = { path: String(v.path), name: str(v.name, 150) }; break; }
      default: break;
    }
  }
  return out;
}

module.exports = { layout, inputs, hasSubmit, submission, clean, METRICS, TABLES, CHARTS, PIES, MODELS, INPUT_TYPES, FILTER_TYPES, CONTAINERS, LEAVES };
