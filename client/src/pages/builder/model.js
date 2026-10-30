// Widget registry, property editors and tree helpers for the UI builder.
//
// Every component type is declared once with registerWidget({ type, label, category, icon, acceptsChildren, props, defaults, defaultStyles, render }).
// PALETTE / LABEL / DEFAULTS / PROPS / CONTAINERS below are views of that registry, so a module registered later (from any file) shows up in the
// palette, the property panel and the renderer without touching the builder.
export const PALETTE = [];            // [{ group, items: [[type, label, icon]] }]
export const LABEL = {};              // type -> { label, icon }
export const CONTAINERS = [];         // types that accept children
export const DEFAULTS = {};           // type -> default props
export const PROPS = {};              // type -> property editor fields
export const REGISTRY = new Map();    // type -> full definition

export const CATEGORIES = ['Layout', 'Form inputs', 'Filters & Controls', 'Actions & media', 'Live data'];

export function registerWidget(def) {
  const { type, label, category = 'Layout', icon = 'layers', acceptsChildren = false, props = [], defaults = {}, defaultStyles = {}, render = null, size } = def;
  if (!type || !label) throw new Error('registerWidget needs a type and a label');
  REGISTRY.set(type, { type, label, category, icon, acceptsChildren, props, defaults, defaultStyles, render, size });
  LABEL[type] = { label, icon };
  DEFAULTS[type] = defaults;
  PROPS[type] = props;
  const at = CONTAINERS.indexOf(type);
  if (acceptsChildren && at < 0) CONTAINERS.push(type); else if (!acceptsChildren && at >= 0) CONTAINERS.splice(at, 1);
  let g = PALETTE.find((x) => x.group === category);
  if (!g) { g = { group: category, items: [] }; PALETTE.push(g); PALETTE.sort((a, b) => (CATEGORIES.indexOf(a.group) + 1 || 99) - (CATEGORIES.indexOf(b.group) + 1 || 99)); }
  const entry = [type, label, icon], i = g.items.findIndex((x) => x[0] === type);
  if (i >= 0) g.items[i] = entry; else g.items.push(entry);
}
export const getWidget = (type) => REGISTRY.get(type);
export const setRenderer = (type, fn) => { const d = REGISTRY.get(type); if (d) d.render = fn; };

const Y = (k, label, kind = 'text', extra = {}) => ({ k, label, kind, ...extra });
const FIELD = [Y('name', 'Field name (key in the saved data)'), Y('label', 'Label'), Y('required', 'Required', 'bool'), Y('help', 'Help text')];
const BIND = Y('bind', 'Filtered by (filter key)', 'text', { hint: 'Type the key of a filter on this page, e.g. dept' });
const KEY = Y('stateKey', 'Filter key (shared name)');
const OPTS_FROM = Y('optionsFrom', 'Options come from', 'select', { options: { custom: 'My own list', departments: 'Departments' } });

export const SOURCES = (data) => ({ metric: Object.fromEntries(data.metrics.map((m) => [m, m])), table: Object.fromEntries(data.tables.map((m) => [m, m])), chart: Object.fromEntries(data.charts.map((m) => [m, m])), pie: Object.fromEntries((data.pies || []).map((m) => [m, m])), model3d: Object.fromEntries(data.models.map((m) => [m, m])) });

const L = (type, label, icon, defaults, props, extra = {}) => registerWidget({ type, label, icon, category: 'Layout', defaults, props, ...extra });
const I = (type, label, icon, defaults, props) => registerWidget({ type, label, icon, category: 'Form inputs', defaults, props });
const D = (type, label, icon, defaults, props, category = 'Live data') => registerWidget({ type, label, icon, category, defaults, props });
const align = Y('align', 'Align', 'select', { options: { left: 'Left', center: 'Centre', right: 'Right' } });

// ---- Layout ----
L('heading', 'Heading', 'file', { text: 'New heading', level: 2, align: 'left' }, [Y('text', 'Text'), Y('level', 'Size', 'select', { options: { 1: 'Largest', 2: 'Large', 3: 'Medium', 4: 'Small' }, number: true }), align]);
L('text', 'Text block', 'notes', { text: 'Write something…' }, [Y('text', 'Text', 'textarea')]);
L('richtext', 'Rich text', 'notes', { html: '<p>Write <b>formatted</b> text here.</p>' }, [Y('html', 'Content', 'html')]);
L('image', 'Image', 'camera', { url: '', alt: '', height: 220 }, [Y('url', 'Image address (https://… or /…)'), Y('alt', 'Description'), Y('height', 'Height (px)', 'number')]);
L('divider', 'Divider', 'layers', {}, []);
L('spacer', 'Spacer', 'layers', { height: 24 }, [Y('height', 'Height (px)', 'number')]);
L('card', 'Card (container)', 'layers', { title: 'Card title' }, [Y('title', 'Title')], { acceptsChildren: true });
L('columns', 'Columns (container)', 'layers', { count: 2 }, [Y('count', 'Columns', 'select', { options: { 2: '2', 3: '3', 4: '4' }, number: true })], { acceptsChildren: true });
L('tabs', 'Tabs (container)', 'layers', { titles: ['Tab 1', 'Tab 2'] }, [Y('titles', 'Tab titles (one per line)', 'options')], { acceptsChildren: true });
L('steps', 'Steps (wizard)', 'layers', { titles: ['Step 1', 'Step 2', 'Step 3'], progress: 'dots' }, [Y('titles', 'Step titles (one per line)', 'options'), Y('progress', 'Progress indicator', 'select', { options: { dots: 'Numbered steps', bar: 'Progress bar', none: 'None' } })], { acceptsChildren: true });
L('flex', 'Flexbox (container)', 'layers', { direction: 'row', wrap: true, justify: 'start', align: 'stretch', gap: 14 }, [
  Y('direction', 'Direction', 'select', { options: { row: 'Row', column: 'Column' } }), Y('wrap', 'Wrap items', 'bool'),
  Y('justify', 'Justify (main axis)', 'select', { options: { start: 'Start', center: 'Centre', end: 'End', between: 'Space between', around: 'Space around' } }),
  Y('align', 'Align (cross axis)', 'select', { options: { stretch: 'Stretch', start: 'Start', center: 'Centre', end: 'End' } }), Y('gap', 'Gap (px)', 'number')],
{ acceptsChildren: true, defaultStyles: { minHeight: 56 } });
L('grid', 'Auto-fit grid (container)', 'layers', { minSize: 220, gap: 14 }, [Y('minSize', 'Smallest column (px)', 'number'), Y('gap', 'Gap (px)', 'number')], { acceptsChildren: true, defaultStyles: { minHeight: 56 } });

// ---- Form inputs ----
I('textbox', 'Text box', 'user', { name: 'text1', label: 'Text box', inputType: 'text', placeholder: '', maxLength: 200, required: false, help: '' }, [...FIELD, Y('inputType', 'Type', 'select', { options: { text: 'Text', email: 'Email', tel: 'Phone', url: 'Web address' } }), Y('placeholder', 'Placeholder'), Y('maxLength', 'Max length', 'number')]);
I('textarea', 'Text area', 'notes', { name: 'details', label: 'Text area', placeholder: '', rows: 4, maxLength: 1000, required: false, help: '' }, [...FIELD, Y('placeholder', 'Placeholder'), Y('rows', 'Rows', 'number'), Y('maxLength', 'Max length', 'number')]);
I('editor', 'Rich text editor', 'notes', { name: 'editor1', label: 'Rich text editor', required: false, help: '' }, [...FIELD]);
I('number', 'Number', 'target', { name: 'number1', label: 'Number', min: 0, max: 1000, step: 1, required: false, help: '' }, [...FIELD, Y('min', 'Minimum', 'number'), Y('max', 'Maximum', 'number'), Y('step', 'Step', 'number')]);
I('date', 'Date / time', 'clock', { name: 'date1', label: 'Date', mode: 'date', min: '', max: '', required: false, help: '' }, [...FIELD, Y('mode', 'Kind', 'select', { options: { date: 'Date', time: 'Time', 'datetime-local': 'Date and time' } }), Y('min', 'Earliest (optional)'), Y('max', 'Latest (optional)')]);
I('select', 'Dropdown', 'chevD', { name: 'choice1', label: 'Dropdown', options: ['Option 1', 'Option 2'], required: false, help: '' }, [...FIELD, Y('options', 'Options (one per line)', 'options')]);
I('multiselect', 'Checkbox group', 'check', { name: 'choices1', label: 'Checkbox group', options: ['Option 1', 'Option 2'], required: false, help: '' }, [...FIELD, Y('options', 'Options (one per line)', 'options')]);
I('radio', 'Radio group', 'check', { name: 'radio1', label: 'Radio group', options: ['Option 1', 'Option 2'], required: false, help: '' }, [...FIELD, Y('options', 'Options (one per line)', 'options')]);
I('checkbox', 'Checkbox', 'check', { name: 'agree', label: '', text: 'I agree', required: false, help: '' }, [...FIELD, Y('text', 'Checkbox text')]);
I('switch', 'Switch', 'zap', { name: 'switch1', label: 'Switch', required: false, help: '' }, [...FIELD]);
I('slider', 'Slider', 'target', { name: 'slider1', label: 'Slider', min: 0, max: 100, step: 1, required: false, help: '' }, [...FIELD, Y('min', 'Minimum', 'number'), Y('max', 'Maximum', 'number'), Y('step', 'Step', 'number')]);
I('rating', 'Rating', 'star', { name: 'rating1', label: 'Rating', max: 5, required: false, help: '' }, [...FIELD, Y('max', 'Stars', 'number')]);
I('file', 'File upload', 'upload', { name: 'file1', label: 'Attach a file', accept: 'pdf', required: false, help: '' }, [...FIELD, Y('accept', 'Accepts', 'select', { options: { pdf: 'PDF only', image: 'Images', any: 'PDF or image' } })]);

// ---- Filters & Controls: each one publishes its value to filters.<stateKey>; widgets with a matching "Filtered by" key react live ----
const FC = (type, label, icon, defaults, props) => registerWidget({ type, label, icon, category: 'Filters & Controls', defaults, props });
FC('search', 'Search bar', 'search', { stateKey: 'search', label: 'Search', placeholder: 'Search…' }, [KEY, Y('label', 'Label'), Y('placeholder', 'Placeholder')]);
FC('filterselect', 'Dropdown filter', 'chevD', { stateKey: 'dept', label: 'Department', optionsFrom: 'departments', options: ['Option 1', 'Option 2'], allLabel: 'All' }, [KEY, Y('label', 'Label'), OPTS_FROM, Y('options', 'Options (one per line)', 'options', { when: (p) => p.optionsFrom === 'custom' }), Y('allLabel', 'Label for "no filter"')]);
FC('daterange', 'Date range picker', 'clock', { stateKey: 'dates', label: 'Date range' }, [KEY, Y('label', 'Label')]);
FC('tagfilter', 'Multi-select tag filter', 'tag', { stateKey: 'tags', label: 'Departments', optionsFrom: 'departments', options: ['Option 1', 'Option 2'] }, [KEY, Y('label', 'Label'), OPTS_FROM, Y('options', 'Options (one per line)', 'options', { when: (p) => p.optionsFrom === 'custom' })]);

// ---- Actions & media ----
const A = (type, label, icon, defaults, props) => registerWidget({ type, label, icon, category: 'Actions & media', defaults, props });
export const ACTIONS = { link: 'Open a page or link', submit: 'Submit the form on this page', next: 'Next step / tab', prev: 'Previous step / tab', reset: 'Clear the form', back: 'Go back one page' };
export const actionOf = (p) => p.action || (p.kind === 'submit' ? 'submit' : 'link'); // pages saved before actions existed only have `kind`
A('button', 'Button', 'play', { label: 'Button', action: 'link', href: '/', variant: 'primary', success: 'Submitted. Thank you.', validate: true }, [Y('label', 'Label'), Y('action', 'When clicked', 'select', { options: ACTIONS, hint: 'Next and Previous work inside a Steps or Tabs container: put the button inside it.' }),
  Y('href', 'Link (/page or https://…)', 'text', { when: (p) => actionOf(p) === 'link' }),
  Y('validate', 'Check required fields before moving on', 'bool', { when: (p) => actionOf(p) === 'next' }),
  Y('variant', 'Style', 'select', { options: { primary: 'Primary', gold: 'Gold', default: 'Plain' } }), Y('success', 'Message after submit', 'text', { when: (p) => actionOf(p) === 'submit' })]);
A('video', 'Video', 'video', { url: '', caption: '' }, [Y('url', 'YouTube link or https .mp4'), Y('caption', 'Caption')]);
A('model3d', '3D model', 'sparkles', { model: 'gears', caption: '' }, [Y('model', 'Model', 'source'), Y('caption', 'Caption')]);

// ---- Live data ----
D('metric', 'Metric card', 'target', { label: 'Students', source: 'students', bind: '' }, [Y('label', 'Label'), Y('source', 'Data', 'source'), BIND]);
D('table', 'Table', 'layers', { title: 'Departments', source: 'departments', bind: '' }, [Y('title', 'Title'), Y('source', 'Data', 'source'), BIND]);
D('chart', 'Chart', 'zap', { title: 'Daily logins', source: 'loginTrend', bind: '' }, [Y('title', 'Title'), Y('source', 'Data', 'source'), BIND]);
D('pie', 'Pie / donut chart', 'target', { title: 'Students by department', source: 'studentsByDept', variant: 'donut', maxSlices: 6, legend: true, bind: '' }, [Y('title', 'Title'), Y('source', 'Data', 'source'), Y('variant', 'Style', 'select', { options: { donut: 'Donut (ring with the total in the middle)', pie: 'Pie (full disc)' } }), Y('maxSlices', 'Most slices before the rest become "Others"', 'number'), Y('legend', 'Show the legend', 'bool'), BIND]);
D('notices', 'Notice board', 'megaphone', { title: 'Notices', limit: 5, bind: '' }, [Y('title', 'Title'), Y('limit', 'How many', 'number'), BIND]);
D('inbox', 'Latest messages', 'bell', { title: 'Latest messages', limit: 5, bind: '' }, [Y('title', 'Title'), Y('limit', 'How many', 'number'), BIND]);
D('courses', 'My courses', 'book', { title: 'My courses', bind: '' }, [Y('title', 'Title'), BIND]);
D('attendance', 'Attendance', 'shield', { title: 'Attendance' }, [Y('title', 'Title')]);

export const defaultsOf = (type) => (getWidget(type)?.defaultStyles) || {};

let n = 0;
export const uid = () => `w${Date.now().toString(36)}${(n++).toString(36)}`;
// Field names are the keys of the saved data, so each must be unique on a page: pick the first free `<base>_<number>` from the names already in the tree.
const namesIn = (tree) => new Set(allNodes(tree || []).map((w) => w.props?.name).filter(Boolean));
const uniqueName = (base, taken) => { const root = String(base).replace(/_(copy)?\d+$/, ''); let i = 1; while (taken.has(`${root}_${i}`)) i++; const name = `${root}_${i}`; taken.add(name); return name; };
export const newNode = (type, tree = []) => {
  const props = JSON.parse(JSON.stringify(DEFAULTS[type]));
  if (props.name) props.name = uniqueName(props.name, namesIn(tree));
  const node = { id: uid(), type, props, ...(CONTAINERS.includes(type) ? { children: [] } : {}) };
  if (type === 'metric') node.size = { pref: 33.33, min: 180 };
  if (type === 'pie') node.size = { pref: 50, min: 300 };
  if (['search', 'filterselect', 'daterange', 'tagfilter'].includes(type)) node.size = { pref: 33.33, min: 200 };
  return node;
};

// ---- immutable tree helpers (any depth) ----
export const mapNode = (tree, id, fn) => tree.map((w) => (w.id === id ? fn(w) : w.children ? { ...w, children: mapNode(w.children, id, fn) } : w));
export const findNode = (tree, id) => { for (const w of tree) { if (w.id === id) return w; const f = w.children && findNode(w.children, id); if (f) return f; } return null; };
export const removeNode = (tree, id) => tree.filter((w) => w.id !== id).map((w) => (w.children ? { ...w, children: removeNode(w.children, id) } : w));
export const isInside = (node, id) => !!node.children && node.children.some((c) => c.id === id || isInside(c, id));
export const parentOf = (tree, id, parent = null) => { for (const w of tree) { if (w.id === id) return parent; const f = w.children && parentOf(w.children, id, w); if (f !== undefined) return f; } return undefined; };
export const allNodes = (tree, acc = []) => { for (const w of tree) { acc.push(w); if (w.children) allNodes(w.children, acc); } return acc; };

// Insert `node` into the list identified by (parentId, slot) at `index`. parentId null = top level.
export function insertNode(tree, parentId, slot, index, node) {
  const place = (list) => {
    if (!parentId) { const c = list.slice(); c.splice(index, 0, node); return c; }
    return list.map((w) => {
      if (w.id === parentId) {
        const kids = w.children || [], inSlot = kids.map((k, i) => [k, i]).filter(([k]) => (k.slot || 0) === slot);
        const at = index >= inSlot.length ? (inSlot.length ? inSlot[inSlot.length - 1][1] + 1 : kids.length) : inSlot[index][1];
        const c = kids.slice(); c.splice(at, 0, { ...node, slot }); return { ...w, children: c };
      }
      return w.children ? { ...w, children: place(w.children) } : w;
    });
  };
  return place(tree);
}
export function moveNode(tree, id, parentId, slot, index) {
  const node = findNode(tree, id);
  if (!node || id === parentId || (parentId && isInside(node, parentId))) return tree;
  // Index is relative to the destination list *after* the node has been lifted out.
  const par = parentOf(tree, id), samePlace = (par?.id || null) === (parentId || null) && (node.slot || 0) === slot;
  let at = index;
  if (samePlace) { const list = (par ? par.children.filter((k) => (k.slot || 0) === slot) : tree), from = list.findIndex((k) => k.id === id); if (from >= 0 && from < index) at = index - 1; }
  return insertNode(removeNode(tree, id), parentId, slot, at, node);
}
export const reorderWithin = (tree, id, dir) => {
  const swap = (list) => {
    const i = list.findIndex((w) => w.id === id);
    if (i >= 0) { const j = i + dir; if (j < 0 || j >= list.length) return list; const c = list.slice(); [c[i], c[j]] = [c[j], c[i]]; return c; }
    return list.map((w) => (w.children ? { ...w, children: swap(w.children) } : w));
  };
  return swap(tree);
};
export const cloneNode = (w, taken = new Set()) => { const c = JSON.parse(JSON.stringify(w)); c.id = uid(); if (c.props.name) c.props.name = uniqueName(c.props.name, taken); if (w.children) c.children = w.children.map((k) => cloneNode(k, taken)); return c; };

// Duplicate right after the original, wherever it lives (top level or any container slot).
export function duplicateNode(tree, id) {
  const taken = namesIn(tree);
  const dup = (list) => {
    const i = list.findIndex((w) => w.id === id);
    if (i >= 0) { const c = list.slice(); c.splice(i + 1, 0, cloneNode(list[i], taken)); return c; }
    return list.map((w) => (w.children ? { ...w, children: dup(w.children) } : w));
  };
  return dup(tree);
}
// Wrap a component in a new flex / grid container that takes over its place and width.
export function wrapNode(tree, id, type) {
  const target = findNode(tree, id);
  if (!target) return tree;
  const box = newNode(type), { size, span, slot, ...inner } = target;
  box.size = size; box.span = span; box.slot = slot; box.children = [{ ...inner, slot: 0 }];
  if (!box.size) delete box.size;
  if (box.span === undefined) delete box.span;
  if (box.slot === undefined) delete box.slot;
  return mapNode(tree, id, () => box);
}
