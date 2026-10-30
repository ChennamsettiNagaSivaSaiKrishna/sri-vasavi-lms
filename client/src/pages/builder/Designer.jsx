import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import Icon from '../../components/Icon.jsx';
import { WidgetGrid, FilterProvider, METRIC_LABEL, CHART_LABEL, TABLE_LABEL, PIE_LABEL } from '../../components/widgets.jsx';
import { EditCtx } from '../../components/editContext.js';
import { widthCss, prefPct } from '../../utils/widgetLayout.js';
import { PALETTE, LABEL, CONTAINERS, PROPS, SOURCES, newNode, mapNode, findNode, removeNode, insertNode, moveNode, reorderWithin, duplicateNode, wrapNode, parentOf, allNodes } from './model.js';

const sel = { width: '100%', border: 0, background: 'transparent', font: 'inherit', color: 'inherit' };
const SOURCE_NAMES = { metric: METRIC_LABEL, chart: CHART_LABEL, table: TABLE_LABEL, pie: PIE_LABEL };
const PRESETS = [[100, 'Full'], [75, '3/4'], [66.67, '2/3'], [50, '1/2'], [33.33, '1/3'], [25, '1/4']];
const SNAPS = PRESETS.map((p) => p[0]).concat([20, 16.67, 8.33]);
const DEVICES = [['desktop', 'Desktop', null], ['tablet', 'Tablet', 768], ['phone', 'Phone', 390]];
const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
// Only these roles receive the college-wide analytics, so metric / chart / table widgets show "not available" to everyone else.
const ANALYTICS_ROLES = ['management', 'principal', 'hod', 'admin'];
const NEEDS_ANALYTICS = (w) => ['chart', 'table'].includes(w.type) || (w.type === 'metric' && w.props.source !== 'myAttendance');

// ---------- property editor ----------
function Prop({ f, w, onChange, data }) {
  const p = w.props, v = p[f.k];
  if (f.when && !f.when(p)) return null;
  const set = (x) => onChange({ ...p, [f.k]: x });
  let input;
  if (f.kind === 'bool') input = <label className="switch"><input type="checkbox" checked={!!v} onChange={(e) => set(e.target.checked)} /><span></span>{f.label}</label>;
  else if (f.kind === 'select') input = <div className="input-wrap"><select style={sel} value={v} onChange={(e) => set(f.number ? Number(e.target.value) : e.target.value)}>{Object.entries(f.options).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></div>;
  else if (f.kind === 'source') { const map = SOURCES(data)[w.type]; input = <div className="input-wrap"><select style={sel} value={v} onChange={(e) => set(e.target.value)}>{Object.keys(map).map((k) => <option key={k} value={k}>{SOURCE_NAMES[w.type]?.[k] || k}</option>)}</select></div>; }
  else if (f.kind === 'textarea') input = <textarea rows={3} value={v ?? ''} onChange={(e) => set(e.target.value)} />;
  else if (f.kind === 'options') input = <textarea rows={4} value={(v || []).join('\n')} onChange={(e) => set(e.target.value.split('\n'))} />;
  else if (f.kind === 'html') input = <textarea rows={6} className="mono" value={v ?? ''} onChange={(e) => set(e.target.value)} placeholder="<p>Allowed: p, b, i, u, ul, ol, li, h1-h4, a, blockquote</p>" />;
  else if (f.kind === 'number') input = <div className="input-wrap"><input type="number" value={v ?? ''} onChange={(e) => set(e.target.value === '' ? '' : Number(e.target.value))} /></div>;
  else input = <div className="input-wrap"><input value={v ?? ''} onChange={(e) => set(e.target.value)} /></div>;
  return f.kind === 'bool' ? <div>{input}</div> : <label className="field"><span>{f.label}</span>{input}{f.hint && <small className="muted">{f.hint}</small>}</label>;
}

export function Size({ w, set, inFlow }) {
  const pref = Math.round(prefPct(w) * 10) / 10, s = w.size || {};
  const put = (patch) => { const { span, ...rest } = w; set({ ...rest, size: { pref, ...s, ...patch } }); };
  const num = (k) => (e) => put({ [k]: e.target.value === '' ? null : Math.max(0, Number(e.target.value)) });
  return (
    <fieldset className="sizebox" style={{ border: 0, padding: 0, margin: 0, display: 'grid', gap: 8 }}>
      <legend className="muted small" style={{ fontWeight: 700 }}>Width (fluid)</legend>
      <div className="row gap">{PRESETS.map(([n, l]) => <button key={n} type="button" className={`btn btn-sm ${Math.abs(pref - n) < 0.6 ? 'btn-primary' : ''}`} onClick={() => put({ pref: n })}>{l}</button>)}</div>
      <div className="form-grid" style={{ gridTemplateColumns: 'repeat(3, minmax(0, 1fr))', gap: 8 }}>
        <label className="field"><span>Share %</span><div className="input-wrap"><input type="number" min="5" max="100" value={pref} onChange={(e) => put({ pref: clamp(Number(e.target.value) || 100, 5, 100) })} /></div></label>
        <label className="field"><span>Min px</span><div className="input-wrap"><input type="number" min="0" value={s.min ?? ''} placeholder="none" onChange={num('min')} /></div></label>
        <label className="field"><span>Max px</span><div className="input-wrap"><input type="number" min="0" value={s.max ?? ''} placeholder="none" onChange={num('max')} /></div></label>
      </div>
      <code className="mono small" style={{ wordBreak: 'break-all' }}>width: {widthCss({ ...w, size: { pref, ...s } })}</code>
      <small className="muted">Drag the right edge of a selected component to resize it. The share is relative to its container, so it adapts in sidebars, columns and phones. {inFlow && 'Inside a Flexbox the share applies to the row.'}</small>
      {(w.size || w.span) && <button type="button" className="btn btn-sm" onClick={() => { const { size, span, ...rest } = w; set(rest); }}>Reset to full width</button>}
    </fieldset>
  );
}

function Properties({ w, set, data, parentType, dupName, blindRoles }) {
  const inGrid = parentType === 'grid';
  return (
    <div style={{ display: 'grid', gap: 10 }}>
      <div className="row gap"><Icon name={LABEL[w.type].icon} /><b>{LABEL[w.type].label}</b></div>
      {(PROPS[w.type] || []).map((f) => <Prop key={f.k} f={f} w={w} data={data} onChange={(props) => set({ ...w, props })} />)}
      {dupName && <p className="err small" role="alert">Another field on this page is also called "{w.props.name}". Give each field its own name or the page cannot be saved.</p>}
      {blindRoles.length > 0 && <p className="small" style={{ color: 'var(--amber)' }}>Not shown to: {blindRoles.join(', ')}. These roles do not receive college-wide analytics, so this component would read "not available" for them.</p>}
      {inGrid ? <p className="muted small">Cells of an auto-fit grid share the row equally; change the grid's smallest column to resize them.</p> : <Size w={w} set={set} inFlow={parentType === 'flex'} />}
    </div>
  );
}

// ---------- editing harness (rendered around every live widget) ----------
const DCtx = createContext(null);

function Harness({ w, style, children }) {
  const d = useContext(DCtx);
  const ref = useRef(null);
  const selected = d.selId === w.id, hover = d.hoverId === w.id && !d.dragging, active = selected || hover;
  const [dim, setDim] = useState('');
  const meta = LABEL[w.type] || { label: w.type, icon: 'layers' };
  const drop = d.dropAt?.id === w.id ? d.dropAt : null;

  useEffect(() => {
    if (!active || !ref.current) return undefined;
    const el = ref.current, measure = () => setDim(`${Math.round(el.offsetWidth)} × ${Math.round(el.offsetHeight)}`);
    measure();
    const ro = new ResizeObserver(measure); ro.observe(el);
    return () => ro.disconnect();
  }, [active]);

  const place = (e) => {
    const r = ref.current.getBoundingClientRect(), pw = ref.current.parentElement.clientWidth;
    const row = r.width < pw * 0.92;
    return { id: w.id, row, before: row ? e.clientX < r.left + r.width / 2 : e.clientY < r.top + r.height / 2 };
  };
  const over = (e) => {
    if (!d.isDragging(e)) return;
    e.preventDefault(); e.stopPropagation();
    const pl = place(e);
    if (!d.dropAt || d.dropAt.id !== pl.id || d.dropAt.before !== pl.before) d.setDropAt(pl);
  };
  const dropped = (e) => {
    if (!d.isDragging(e)) return;
    e.preventDefault(); e.stopPropagation();
    const pl = place(e), at = d.locate(w.id);
    if (at) d.drop(e, at.parentId, at.slot, at.index + (pl.before ? 0 : 1));
  };

  const startResize = (e) => {
    e.preventDefault(); e.stopPropagation();
    const el = ref.current, pw = el.parentElement.clientWidth, startW = el.getBoundingClientRect().width, x0 = e.clientX, handle = e.currentTarget;
    handle.setPointerCapture(e.pointerId);
    let pref = prefPct(w);
    const move = (ev) => {
      pref = clamp(((startW + ev.clientX - x0) / pw) * 100, 8, 100);
      if (!ev.altKey) { const near = SNAPS.find((s) => Math.abs(s - pref) < 2); if (near) pref = near; }
      pref = Math.round(pref * 10) / 10;
      el.style.width = widthCss({ size: { ...w.size, pref } }); el.style.flex = '0 1 auto';
      setDim(`${pref}% · ${Math.round(el.getBoundingClientRect().width)}px`);
    };
    const up = () => {
      handle.removeEventListener('pointermove', move); handle.removeEventListener('pointerup', up); handle.removeEventListener('pointercancel', up);
      const { span, ...rest } = w;
      d.patch(w.id, { ...rest, size: { min: w.size?.min ?? 160, max: w.size?.max ?? null, ...w.size, pref } });
    };
    handle.addEventListener('pointermove', move); handle.addEventListener('pointerup', up); handle.addEventListener('pointercancel', up);
  };

  const stop = (fn) => (e) => { e.stopPropagation(); fn(); };
  const container = CONTAINERS.includes(w.type);
  return (
    <div ref={ref} className={`ed-item ${selected ? 'sel' : ''} ${hover ? 'hov' : ''} ${container ? 'is-container' : ''} ${drop ? `drop-${drop.before ? 'before' : 'after'}${drop.row ? '-row' : ''}` : ''}`} style={style}
      onMouseOver={(e) => { e.stopPropagation(); if (d.hoverId !== w.id) d.setHoverId(w.id); }}
      onClick={(e) => { e.stopPropagation(); d.setSelId(w.id); }}
      onDragOver={over} onDrop={dropped} data-wid={w.id}>
      {active && (
        <div className="ed-bar" onClick={(e) => e.stopPropagation()} onMouseOver={(e) => e.stopPropagation()}>
          <span className="ed-grip" draggable title="Drag to move" onDragStart={(e) => { e.stopPropagation(); d.startMove(w.id); e.dataTransfer.effectAllowed = 'move'; e.dataTransfer.setData('text/plain', w.id); e.dataTransfer.setDragImage(ref.current, 12, 12); }} onDragEnd={d.endDrag}><Icon name="grip" /></span>
          <span className="ed-name"><Icon name={meta.icon} /> {meta.label}</span>
          {dim && <span className="ed-dim mono">{dim}</span>}
          <button type="button" aria-label="Move up" title="Move up" onClick={stop(() => d.setTree(reorderWithin(d.tree, w.id, -1)))}><Icon name="chevU" /></button>
          <button type="button" aria-label="Move down" title="Move down" onClick={stop(() => d.setTree(reorderWithin(d.tree, w.id, 1)))}><Icon name="chevD" /></button>
          <button type="button" aria-label="Duplicate" title="Duplicate" onClick={stop(() => d.setTree(duplicateNode(d.tree, w.id)))}><Icon name="copy" /></button>
          <button type="button" aria-label="Wrap in Flexbox" title="Wrap in Flexbox" onClick={stop(() => { const t = wrapNode(d.tree, w.id, 'flex'); d.setTree(t); })}><Icon name="flexbox" /></button>
          <button type="button" aria-label="Wrap in Grid" title="Wrap in auto-fit Grid" onClick={stop(() => { const t = wrapNode(d.tree, w.id, 'grid'); d.setTree(t); })}><Icon name="gridbox" /></button>
          <button type="button" aria-label="Delete" title="Delete" className="danger" onClick={stop(() => { d.setTree(removeNode(d.tree, w.id)); d.setSelId(null); })}><Icon name="trash" /></button>
        </div>
      )}
      <div className="ed-body">{children}</div>
      {selected && d.parentKind(w.id) !== 'grid' && <span className="ed-rs" title="Drag to resize (hold Alt to skip snapping)" onPointerDown={startResize} />}
    </div>
  );
}

// A list of children (top level, or one slot of a container). Catches drops that land in the gaps or on an empty lane.
function Lane({ parentId, slot, className, style, count, children }) {
  const d = useContext(DCtx);
  const key = `${parentId || 'root'}:${slot}`;
  return (
    <div className={`${className} ed-lane ${count ? '' : 'empty'} ${d.dropAt?.lane === key ? 'on' : ''}`} style={style} data-empty={parentId ? 'Drop components here' : 'Drag components here to start designing'}
      onDragOver={(e) => { if (!d.isDragging(e)) return; e.preventDefault(); e.stopPropagation(); if (d.dropAt?.lane !== key) d.setDropAt({ lane: key }); }}
      onDrop={(e) => { if (!d.isDragging(e)) return; e.preventDefault(); e.stopPropagation(); d.drop(e, parentId, slot, count); }}>
      {children}
    </div>
  );
}
const EDIT = { Harness, Lane };

// ---------- canvas ----------
export default function Designer({ doc, setDoc, data, ctx }) {
  const [selId, setSelId] = useState(null);
  const [hoverId, setHoverId] = useState(null);
  const [dropAt, setDropAt] = useState(null);
  const [dragging, setDragging] = useState(false);
  const [device, setDevice] = useState('desktop');
  const moving = useRef(null);
  const tree = doc.layout;
  const treeRef = useRef(tree); treeRef.current = tree;
  const setTree = useCallback((t) => setDoc({ ...doc, layout: t }), [doc, setDoc]);
  const selNode = selId ? findNode(tree, selId) : null;

  useEffect(() => { if (selId && !findNode(tree, selId)) setSelId(null); }, [tree, selId]);

  const locate = useCallback((id) => {
    const par = parentOf(treeRef.current, id);
    if (par === undefined) return null;
    const node = findNode(treeRef.current, id);
    const list = par ? par.children.filter((k) => (k.slot || 0) === (node.slot || 0)) : treeRef.current;
    return { parentId: par ? par.id : null, slot: par ? node.slot || 0 : 0, index: list.findIndex((k) => k.id === id) };
  }, []);

  const endDrag = useCallback(() => { moving.current = null; setDragging(false); setDropAt(null); }, []);
  const api = useMemo(() => ({
    tree, setTree, selId, setSelId, hoverId, setHoverId, dropAt, setDropAt, dragging, locate, endDrag,
    isDragging: (e) => !!moving.current || Array.from(e.dataTransfer?.types || []).includes('application/x-palette'),
    startMove: (id) => { moving.current = id; setDragging(true); setSelId(id); },
    patch: (id, nw) => setTree(mapNode(tree, id, () => nw)),
    parentKind: (id) => { const p = parentOf(tree, id); return p ? p.type : 'root'; },
    drop: (e, parentId, slot, index) => {
      const pal = e.dataTransfer.getData('application/x-palette');
      if (pal) { const node = newNode(pal, tree); setTree(insertNode(tree, parentId, slot, index, node)); setSelId(node.id); }
      else if (moving.current) setTree(moveNode(tree, moving.current, parentId, slot, index));
      endDrag();
    },
  }), [tree, setTree, selId, hoverId, dropAt, dragging, locate, endDrag]);

  const addFromPalette = (t) => {
    const nd = newNode(t, tree), target = selNode && CONTAINERS.includes(selNode.type) ? selNode : null;
    if (target) { const slot = 0, n = (target.children || []).filter((c) => (c.slot || 0) === slot).length; setTree(insertNode(tree, target.id, slot, n, nd)); }
    else setTree(insertNode(tree, null, 0, tree.length, nd));
    setSelId(nd.id);
  };
  const onKey = (e) => {
    if (/^(INPUT|TEXTAREA|SELECT)$/.test(e.target.tagName) || e.target.isContentEditable) return;
    if ((e.key === 'Delete' || e.key === 'Backspace') && selId) { e.preventDefault(); setTree(removeNode(tree, selId)); setSelId(null); }
    if (e.key === 'Escape') setSelId(null);
  };
  const width = DEVICES.find((x) => x[0] === device)[2];
  const parent = selNode ? parentOf(tree, selNode.id) : null;

  return (
    <div style={{ display: 'grid', gap: 12 }}>
      <div className="row gap">
        <div className="seg" role="group" aria-label="Canvas width">{DEVICES.map(([k, l]) => <button key={k} className={device === k ? 'on' : ''} aria-pressed={device === k} onClick={() => setDevice(k)}>{l}</button>)}</div>
        <span className="muted small grow">The canvas is the live page: filters work, charts show real data. Drag a component by its grip, drag the right edge to resize, drop anywhere — even inside other containers.</span>
      </div>
      <div className="builder">
        <aside className="clay pad" aria-label="Component palette" style={{ maxHeight: '75vh', overflow: 'auto' }}>
          {PALETTE.map((g) => (
            <div key={g.group} style={{ marginBottom: 12 }}>
              <h4 className="muted small" style={{ textTransform: 'uppercase', letterSpacing: '.08em', marginBottom: 6 }}>{g.group}</h4>
              <div style={{ display: 'grid', gap: 6 }}>
                {g.items.map(([t, l, ic]) => (
                  <button key={t} type="button" className="btn btn-sm" draggable onDragStart={(e) => { e.dataTransfer.setData('application/x-palette', t); e.dataTransfer.effectAllowed = 'copy'; setDragging(true); }} onDragEnd={endDrag}
                    onClick={() => addFromPalette(t)} style={{ justifyContent: 'flex-start' }}><Icon name={ic} /> {l}</button>
                ))}
              </div>
            </div>
          ))}
        </aside>
        <section className="clay pad builder-canvas" aria-label="Canvas" tabIndex={0} onKeyDown={onKey} onClick={() => setSelId(null)} onMouseLeave={() => setHoverId(null)} onDragEnd={endDrag} style={{ minHeight: 360 }}>
          <div className="ed-device" style={{ maxWidth: width || '100%' }}>
            <EditCtx.Provider value={EDIT}>
              <DCtx.Provider value={api}>
                <FilterProvider>
                  <WidgetGrid widgets={tree} ctx={ctx} parentId={null} slot={0} />
                </FilterProvider>
              </DCtx.Provider>
            </EditCtx.Provider>
          </div>
        </section>
        <aside className="clay pad" aria-label="Properties" style={{ maxHeight: '75vh', overflow: 'auto' }}>
          <h3>Properties</h3>
          {selNode ? <Properties key={selNode.id} w={selNode} data={data} parentType={parent?.type}
            dupName={!!selNode.props?.name && allNodes(tree).filter((x) => x.props?.name === selNode.props.name).length > 1}
            blindRoles={NEEDS_ANALYTICS(selNode) ? (doc.kind === 'home' ? [doc.role] : doc.roles || []).filter((r) => !ANALYTICS_ROLES.includes(r)) : []} set={(nw) => setTree(mapNode(tree, nw.id, () => nw))} /> : <p className="muted small">Click any component on the canvas to edit it. Click a container first, then a palette item, to add into it.</p>}
        </aside>
      </div>
    </div>
  );
}
