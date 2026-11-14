import Loader from '../components/Loader.jsx';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import Icon from '../components/Icon.jsx';
import { api } from '../api/client.js';
import { useAuth } from '../context/AuthContext.jsx';
import { useUI } from '../context/UIContext.jsx';
import { drawDesign, forgetTemplate, layoutText, prepare, renderCertificate } from '../utils/certificate.js';
import { FONTS, H, PAPERS, PLACEHOLDERS, SAMPLE, SAMPLE_PATH, W, WEIGHTS, eid, newElement, withElements } from '../utils/certificateModel.js';
import { loadCertFonts } from '../utils/fonts.js';
import '../styles/certeditor.css';

const HANDLES = { nw: [-1, -1], n: [0, -1], ne: [1, -1], e: [1, 0], se: [1, 1], s: [0, 1], sw: [-1, 1], w: [-1, 0] };
const RAW = Object.fromEntries(PLACEHOLDERS.map(([t]) => [t.slice(1, -1), t])); // shows the {tokens} themselves instead of sample values
const round1 = (v) => Math.round(v * 10) / 10;
const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
const TYPE_ICON = { text: 'type', image: 'image', rect: 'square', ellipse: 'circle', line: 'minus' };
const labelOf = (e) => e.name || (e.type === 'text' ? (e.text || 'Text').replace(/\s+/g, ' ').slice(0, 26) : { image: 'Image', rect: 'Rectangle', ellipse: 'Circle', line: 'Line' }[e.type]);

// ---- small controls ----
const Num = ({ label, value, onChange, min, max, step = 1, wide }) => (
  <label className={`field ${wide ? 'span2' : ''}`}><span>{label}</span><div className="input-wrap"><input type="number" value={value ?? ''} min={min} max={max} step={step} onChange={(e) => e.target.value !== '' && onChange(clamp(Number(e.target.value), min ?? -1e6, max ?? 1e6))} /></div></label>
);
const Col = ({ label, value, onChange, none }) => (
  <label className="field"><span>{label}</span><div className="input-wrap"><input type="color" value={value || '#000000'} onChange={(e) => onChange(e.target.value)} style={{ padding: 0, height: 32, width: 44, flex: 'none' }} /><input value={value || ''} placeholder={none ? 'none' : ''} maxLength={7} onChange={(e) => (/^#[0-9a-fA-F]{6}$/.test(e.target.value) || (none && e.target.value === '')) && onChange(e.target.value)} />{none && value && <button type="button" className="btn btn-sm" onClick={() => onChange('')} aria-label="No colour"><Icon name="x" /></button>}</div></label>
);
const Tool = ({ icon, label, onClick, on, disabled }) => <button type="button" className={`btn btn-sm ce-tool ${on ? 'btn-primary' : ''}`} title={label} aria-label={label} disabled={disabled} onClick={onClick}><Icon name={icon} /></button>;

// Admin: design the certificate every student downloads, on a free canvas. The canvas is drawn by the same renderer the students' download uses.
export default function CertificateStudio() {
  useEffect(() => { loadCertFonts(); }, []); // the font picker previews each family
  const { user } = useAuth();
  const { toast } = useUI();
  const [f, setF] = useState(null);
  const [saved, setSaved] = useState('');
  const [sel, setSel] = useState(null);
  const [hover, setHover] = useState(null);
  const [kind, setKind] = useState('course');
  const [sample, setSample] = useState(true);
  const [guides, setGuides] = useState({ x: [], y: [] });
  const [busy, setBusy] = useState(false);
  const fRef = useRef(null);
  const hist = useRef({ past: [], future: [], key: null, at: 0 });
  const canvasRef = useRef(null), stageRef = useRef(null), drag = useRef(null), gesture = useRef(0), imgs = useRef(new Map());

  const dataFor = useCallback(() => {
    const base = kind === 'path' ? SAMPLE_PATH : SAMPLE;
    return { ...(sample ? base : { ...base, ...RAW }), date: sample ? new Date(base.issued).toLocaleDateString('en-IN', { day: 'numeric', month: 'long', year: 'numeric' }) : '{date}', kind };
  }, [kind, sample]);

  // ---- history: every edit is a snapshot; edits with the same key within 0.7 s (typing, dragging a slider) count as one step ----
  const apply = useCallback((next, key) => {
    const h = hist.current, cur = fRef.current, now = Date.now();
    if (!(key && h.key === key && now - h.at < 700)) { h.past.push(cur); if (h.past.length > 80) h.past.shift(); }
    h.future = []; h.key = key || null; h.at = now; fRef.current = next; setF(next);
  }, []);
  const undo = () => { const h = hist.current; if (!h.past.length) return; h.future.push(fRef.current); fRef.current = h.past.pop(); h.key = null; setF(fRef.current); };
  const redo = () => { const h = hist.current; if (!h.future.length) return; h.past.push(fRef.current); fRef.current = h.future.pop(); h.key = null; setF(fRef.current); };
  const els = f?.elements || [];
  const setEls = (fn, key) => apply({ ...fRef.current, elements: fn(fRef.current.elements) }, key);
  const upd = (id, patch, key) => setEls((l) => l.map((e) => (e.id === id ? { ...e, ...patch } : e)), key);
  const selEl = els.find((e) => e.id === sel) || null;

  useEffect(() => {
    api.get('/certificate/template').then((d) => { const t = withElements(d.template); fRef.current = t; setF(t); setSaved(JSON.stringify(t)); }).catch((e) => toast(e.message, 'warn'));
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  // ---- drawing (fonts and images first, then one synchronous pass) ----
  useEffect(() => {
    if (!f) return undefined;
    let live = true;
    (async () => {
      const imgMap = await prepare(f);
      if (!live || !canvasRef.current) return;
      imgs.current = imgMap;
      const g = canvasRef.current.getContext('2d');
      drawDesign(g, f, dataFor(), imgMap);
      // text boxes grow and shrink with their text (measured with the sample data so the box does not change when the tokens are shown)
      const m = { ...SAMPLE, date: '12 June 2026', kind };
      const fix = f.elements.filter((e) => e.type === 'text' && !e.shrink).map((e) => [e, Math.round(layoutText(g, e, m).height)]).filter(([e, h]) => Math.abs(h - e.h) > 1);
      if (fix.length) { const ids = new Map(fix.map(([e, h]) => [e.id, h])); const next = { ...fRef.current, elements: fRef.current.elements.map((e) => (ids.has(e.id) ? { ...e, h: ids.get(e.id) } : e)) }; fRef.current = next; setF(next); }
    })();
    return () => { live = false; };
  }, [f, dataFor, kind]);

  // ---- geometry helpers ----
  const toDesign = (ev) => { const r = canvasRef.current.getBoundingClientRect(); return { x: ((ev.clientX - r.left) * W) / r.width, y: ((ev.clientY - r.top) * H) / r.height, k: r.width / W }; };
  const visible = (e) => !e.hidden && (!e.only || e.only === kind);
  const hit = (p) => {
    for (let i = els.length - 1; i >= 0; i--) {
      const e = els[i]; if (!visible(e) || e.locked) continue;
      const a = (-e.rot * Math.PI) / 180, dx = p.x - (e.x + e.w / 2), dy = p.y - (e.y + e.h / 2), lx = dx * Math.cos(a) - dy * Math.sin(a), ly = dx * Math.sin(a) + dy * Math.cos(a);
      if (Math.abs(lx) <= e.w / 2 + 2 && Math.abs(ly) <= Math.max(e.h, 16) / 2 + 2) return e;
    }
    return null;
  };
  // Snap a moving box to the page edges / centre and to the edges and centres of the other elements.
  const snap = (id, x, y, w, h, th) => {
    const xs = [0, W / 2, W], ys = [0, H / 2, H];
    for (const o of els) if (o.id !== id && visible(o)) { xs.push(o.x, o.x + o.w / 2, o.x + o.w); ys.push(o.y, o.y + o.h / 2, o.y + o.h); }
    const pick = (cands, edges) => { let best = null; for (const c of cands) for (const e of edges) { const d = c - e; if (Math.abs(d) <= th && (!best || Math.abs(d) < Math.abs(best.d))) best = { d, at: c }; } return best; };
    const bx = pick(xs, [x, x + w / 2, x + w]), by = pick(ys, [y, y + h / 2, y + h]);
    return { x: bx ? x + bx.d : x, y: by ? y + by.d : y, gx: bx ? [bx.at] : [], gy: by ? [by.at] : [] };
  };

  const begin = (mode, e, ev, handle) => {
    gesture.current++; hist.current.key = null;
    drag.current = { mode, id: e.id, start: toDesign(ev), orig: { ...e }, handle, key: `g${gesture.current}` };
    stageRef.current.setPointerCapture(ev.pointerId);
  };
  const onDown = (ev) => {
    if (ev.button !== 0) return;
    stageRef.current.focus();
    const e = hit(toDesign(ev));
    if (!e) { setSel(null); return; }
    setSel(e.id); begin('move', e, ev);
  };
  const onHandleDown = (ev, handle) => { ev.stopPropagation(); ev.preventDefault(); begin(handle === 'rot' ? 'rotate' : 'resize', selEl, ev, handle); };
  const onMove = (ev) => {
    const d = drag.current;
    if (!d) { const e = hit(toDesign(ev)); if ((e?.id || null) !== hover) setHover(e?.id || null); return; }
    const p = toDesign(ev), o = d.orig;
    if (d.mode === 'move') {
      let x = o.x + p.x - d.start.x, y = o.y + p.y - d.start.y, gx = [], gy = [];
      if (!ev.altKey) ({ x, y, gx, gy } = snap(o.id, x, y, o.w, o.h, 8 / p.k));
      setGuides({ x: gx, y: gy });
      upd(d.id, { x: round1(x), y: round1(y) }, d.key);
    } else if (d.mode === 'rotate') {
      let a = (Math.atan2(p.y - (o.y + o.h / 2), p.x - (o.x + o.w / 2)) * 180) / Math.PI + 90;
      a = ((a + 540) % 360) - 180;
      const near = Math.round(a / 15) * 15;
      if (ev.shiftKey || Math.abs(a - near) < 4) a = near;
      upd(d.id, { rot: round1(a) }, d.key);
    } else {
      const [hx, hy] = HANDLES[d.handle], r = (o.rot * Math.PI) / 180, c = Math.cos(r), s = Math.sin(r);
      const dxw = p.x - d.start.x, dyw = p.y - d.start.y, dxl = dxw * c + dyw * s, dyl = -dxw * s + dyw * c;
      let nw = Math.max(12, o.w + hx * dxl), nh = Math.max(4, o.h + hy * dyl);
      const corner = hx !== 0 && hy !== 0;
      const ratio = corner && (o.type === 'image' || o.type === 'text' || ev.shiftKey);
      if (ratio) { const k = Math.max(nw / o.w, o.type === 'text' ? 0 : nh / o.h); nw = Math.max(12, o.w * k); nh = o.h * (nw / o.w); }
      if (hx === 0) nw = o.w; if (hy === 0) nh = o.h;
      const lx = (hx * (nw - o.w)) / 2, ly = (hy * (nh - o.h)) / 2, cx = o.x + o.w / 2 + lx * c - ly * s, cy = o.y + o.h / 2 + lx * s + ly * c;
      const patch = { x: round1(cx - nw / 2), y: round1(cy - nh / 2), w: round1(nw), h: round1(nh) };
      if (o.type === 'text') { if (corner) patch.size = clamp(Math.round(o.size * (nw / o.w)), 8, 700); patch.h = o.h; }
      upd(d.id, patch, d.key);
    }
  };
  const onUp = () => { drag.current = null; setGuides({ x: [], y: [] }); };

  // ---- editing actions ----
  const add = (e) => { setEls((l) => [...l, e]); setSel(e.id); };
  const addKind = (k, over) => add(newElement(k, over));
  const addToken = (t) => addKind('text', { text: t, size: 40, w: 700, h: 50, weight: 600 });
  const remove = (id) => { setEls((l) => l.filter((e) => e.id !== id)); setSel(null); };
  const dup = (id) => { const o = els.find((e) => e.id === id); if (!o) return; const c = { ...o, id: eid(), x: o.x + 24, y: o.y + 24, name: o.name ? `${o.name} copy` : undefined }; if (!c.name) delete c.name; add(c); };
  const order = (id, to) => setEls((l) => { const i = l.findIndex((e) => e.id === id), c = l.slice(), [e] = c.splice(i, 1), j = to === 'front' ? c.length : to === 'back' ? 0 : clamp(i + to, 0, c.length); c.splice(j, 0, e); return c; });
  const alignTo = (e, how) => upd(e.id, { left: { x: 0 }, center: { x: round1((W - e.w) / 2) }, right: { x: round1(W - e.w) }, top: { y: 0 }, middle: { y: round1((H - e.h) / 2) }, bottom: { y: round1(H - e.h) } }[how]);
  const addImage = (file) => {
    if (!file) return;
    if (!/^image\/(png|jpeg|webp)$/.test(file.type)) { toast('Use a PNG, JPEG or WebP image', 'warn'); return; }
    if (file.size > 200 * 1024) { toast('Images must be under 200 KB', 'warn'); return; }
    if (els.filter((e) => e.type === 'image').length >= 4) { toast('A certificate can hold up to 4 images', 'warn'); return; }
    const r = new FileReader();
    r.onload = () => { const im = new Image(); im.onload = () => { const k = Math.min(1, 420 / im.width, 320 / im.height); addKind('image', { src: r.result, w: Math.round(im.width * k), h: Math.round(im.height * k) }); }; im.src = r.result; };
    r.readAsDataURL(file);
  };
  const frame = (style) => {
    const gold = '#c99434', keep = els.filter((e) => e.name !== 'Border' && e.name !== 'Corner');
    const rect = (inset, w, dash) => ({ ...newElement('rect', { x: inset, y: inset, w: W - 2 * inset, h: H - 2 * inset, fill: '', stroke: gold, strokeW: w, dash, name: 'Border' }) });
    const made = [];
    if (style !== 'none') { made.push(rect(40, style === 'single' ? 10 : 14, false)); if (style !== 'single') made.push(rect(70, 2, false)); }
    if (style === 'ornate') { for (const [x, y] of [[40, 40], [W - 40, 40], [40, H - 40], [W - 40, H - 40]]) made.push(newElement('ellipse', { x: x - 26, y: y - 26, w: 52, h: 52, fill: gold, name: 'Corner' })); made.push(rect(92, 2, true)); }
    apply({ ...fRef.current, elements: [...made, ...keep] });
  };
  const paper = (k) => apply({ ...fRef.current, canvas: { ...fRef.current.canvas, bg1: PAPERS[k][0], bg2: PAPERS[k][1] } });

  const onKey = (ev) => {
    if (/^(INPUT|TEXTAREA|SELECT)$/.test(ev.target.tagName)) return;
    const k = ev.key.toLowerCase(), mod = ev.ctrlKey || ev.metaKey;
    if (mod && k === 'z') { ev.preventDefault(); ev.shiftKey ? redo() : undo(); return; }
    if (mod && k === 'y') { ev.preventDefault(); redo(); return; }
    if (!selEl) return;
    if (mod && k === 'd') { ev.preventDefault(); dup(selEl.id); }
    else if (k === 'delete' || k === 'backspace') { ev.preventDefault(); remove(selEl.id); }
    else if (k === 'escape') setSel(null);
    else if (k.startsWith('arrow') && !selEl.locked) { ev.preventDefault(); const s = ev.shiftKey ? 10 : 1; upd(selEl.id, { x: selEl.x + (k === 'arrowright' ? s : k === 'arrowleft' ? -s : 0), y: selEl.y + (k === 'arrowdown' ? s : k === 'arrowup' ? -s : 0) }, `nudge${selEl.id}`); }
  };

  const save = async () => {
    setBusy(true);
    try { const d = await api.put('/admin/certificate/template', fRef.current); forgetTemplate(); const t = withElements(d.template); fRef.current = t; setF(t); setSaved(JSON.stringify(t)); hist.current = { past: [], future: [], key: null, at: 0 }; toast('Certificate design saved — new downloads use it', 'success'); } catch (e) { toast(e.message, 'warn'); } finally { setBusy(false); }
  };
  const reset = async () => {
    setBusy(true);
    try { const d = await api.del('/admin/certificate/template'); forgetTemplate(); const t = withElements(d.template); fRef.current = t; setF(t); setSaved(JSON.stringify(t)); hist.current = { past: [], future: [], key: null, at: 0 }; setSel(null); toast('Back to the default design', 'success'); } catch (e) { toast(e.message, 'warn'); } finally { setBusy(false); }
  };
  const download = async () => { const cv = await renderCertificate(fRef.current, kind === 'path' ? SAMPLE_PATH : SAMPLE); cv.toBlob((b) => { const a = document.createElement('a'); a.href = URL.createObjectURL(b); a.download = 'certificate_preview.png'; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 1000); }); };

  const overlay = useMemo(() => (selEl && visible(selEl) ? selEl : null), [selEl, kind]); // eslint-disable-line react-hooks/exhaustive-deps
  if (!f) return <div className="page"><Loader label="Loading…" /></div>;
  const dirty = JSON.stringify(f) !== saved;
  const box = (e) => ({ left: `${(e.x / W) * 100}%`, top: `${(e.y / H) * 100}%`, width: `${(e.w / W) * 100}%`, height: `${(e.h / H) * 100}%`, transform: `rotate(${e.rot}deg)` });
  const hoverEl = hover && hover !== sel ? els.find((e) => e.id === hover) : null;
  const hs = overlay ? Object.keys(HANDLES).filter((h) => !(overlay.type === 'text' && (h === 'n' || h === 's')) && !(overlay.type === 'line' && (h === 'n' || h === 's'))) : [];

  return (
    <div className="page">
      <header className="page-head"><div><span className="eyebrow">{user.roleLabels?.admin || 'Admin'}</span><h1 className="display">Certificate Template</h1>
        <p className="muted">Design the certificate students download. Drag, resize and rotate anything on the page; type <span className="mono">{'{name} {course} {date}'}</span> and the rest to fill in each student's details.</p></div>
        <div className="row gap" style={{ flexWrap: 'wrap' }}>{dirty && <span className="chip chip-amber">Unsaved changes</span>}<button className="btn btn-sm" disabled={busy} onClick={reset}>Reset to default</button><button className="btn btn-primary" disabled={busy || !dirty} onClick={save}><Icon name="save" /> Save design</button></div></header>

      <div className="ce">
        <aside className="clay pad ce-left" aria-label="Add to the certificate">
          <h4>Add</h4>
          <button className="btn btn-sm" onClick={() => addKind('heading')}><Icon name="type" /> Heading</button>
          <button className="btn btn-sm" onClick={() => addKind('subheading')}><Icon name="type" /> Subheading</button>
          <button className="btn btn-sm" onClick={() => addKind('text')}><Icon name="notes" /> Body text</button>
          <label className="btn btn-sm" style={{ cursor: 'pointer' }}><Icon name="image" /> Image / logo<input type="file" hidden accept="image/png,image/jpeg,image/webp" onChange={(e) => { addImage(e.target.files[0]); e.target.value = ''; }} /></label>
          <h4>Shapes</h4>
          <div className="row gap" style={{ flexWrap: 'wrap' }}><Tool icon="square" label="Rectangle" onClick={() => addKind('rect')} /><Tool icon="circle" label="Circle" onClick={() => addKind('ellipse')} /><Tool icon="minus" label="Line" onClick={() => addKind('line')} /></div>
          <h4>Student details</h4>
          <p className="muted small">Adds text that fills in for each student.</p>
          {PLACEHOLDERS.map(([t, l]) => <button key={t} className="btn btn-sm" onClick={() => addToken(t)}>{l}</button>)}
          <h4>Frame</h4>
          <div className="row gap" style={{ flexWrap: 'wrap' }}>{[['double', 'Double'], ['single', 'Single'], ['ornate', 'Ornate'], ['none', 'None']].map(([k, l]) => <button key={k} className="btn btn-sm" onClick={() => frame(k)}>{l}</button>)}</div>
        </aside>

        <section className="ce-main">
          <div className="row gap ce-top">
            <Tool icon="undo" label="Undo (Ctrl+Z)" onClick={undo} disabled={!hist.current.past.length} /><Tool icon="redo" label="Redo (Ctrl+Y)" onClick={redo} disabled={!hist.current.future.length} />
            <span className="grow" />
            <label className="switch"><input type="checkbox" checked={sample} onChange={(e) => setSample(e.target.checked)} /><span></span> Show sample student</label>
            <div className="seg" role="tablist" aria-label="Certificate type"><button role="tab" className={kind === 'course' ? 'on' : ''} onClick={() => setKind('course')}>Course</button><button role="tab" className={kind === 'path' ? 'on' : ''} onClick={() => setKind('path')}>Learning path</button></div>
            <button className="btn btn-sm" onClick={download}><Icon name="download" /> Preview PNG</button>
          </div>
          <div className="ce-stage-wrap clay">
            <div className="ce-stage" ref={stageRef} tabIndex={0} aria-label="Certificate canvas. Arrow keys move the selected item; Delete removes it." onKeyDown={onKey}
              onPointerDown={onDown} onPointerMove={onMove} onPointerUp={onUp} onPointerCancel={onUp} onPointerLeave={() => !drag.current && setHover(null)}
              onDoubleClick={() => { if (selEl?.type === 'text') setTimeout(() => document.getElementById('ce-text')?.select(), 30); }}>
              <canvas ref={canvasRef} width={W} height={H} className="ce-canvas" />
              {hoverEl && visible(hoverEl) && <div className="ce-hover" style={box(hoverEl)} />}
              {guides.x.map((x) => <i key={`x${x}`} className="ce-guide v" style={{ left: `${(x / W) * 100}%` }} />)}
              {guides.y.map((y) => <i key={`y${y}`} className="ce-guide h" style={{ top: `${(y / H) * 100}%` }} />)}
              {overlay && (
                <div className={`ce-sel ${overlay.locked ? 'locked' : ''}`} style={box(overlay)}>
                  {!overlay.locked && hs.map((h) => <b key={h} className={`ce-h ${h}`} onPointerDown={(ev) => onHandleDown(ev, h)} />)}
                  {!overlay.locked && <><span className="ce-rline" /><b className="ce-h rot" title="Rotate (hold Shift for 15° steps)" onPointerDown={(ev) => onHandleDown(ev, 'rot')} /></>}
                </div>
              )}
            </div>
          </div>
          <p className="muted small">Hold <b>Alt</b> to move without snapping. Corner handles scale text; side handles change a text box's width. Shift keeps proportions.</p>
        </section>

        <aside className="ce-right">
          <section className="clay pad ce-props" aria-label="Properties">
            {!selEl ? (
              <div style={{ display: 'grid', gap: 10 }}>
                <h4>Page</h4>
                <div className="row gap" style={{ flexWrap: 'wrap' }}>{Object.keys(PAPERS).map((k) => <button key={k} className="btn btn-sm" onClick={() => paper(k)} style={{ background: `linear-gradient(135deg, ${PAPERS[k][0]}, ${PAPERS[k][1]})`, color: '#2a2140' }}>{k}</button>)}</div>
                <div className="form-grid">
                  <Col label="Background from" value={f.canvas.bg1} onChange={(v) => apply({ ...fRef.current, canvas: { ...fRef.current.canvas, bg1: v } }, 'bg1')} />
                  <Col label="Background to" value={f.canvas.bg2} onChange={(v) => apply({ ...fRef.current, canvas: { ...fRef.current.canvas, bg2: v } }, 'bg2')} />
                  <Num label="Gradient angle" value={f.canvas.angle} min={0} max={360} onChange={(v) => apply({ ...fRef.current, canvas: { ...fRef.current.canvas, angle: v } }, 'angle')} />
                </div>
                <p className="muted small">Click anything on the certificate to edit it. Elements are listed below, top layer first.</p>
              </div>
            ) : <Props e={selEl} upd={upd} dup={dup} remove={remove} order={order} alignTo={alignTo} />}
          </section>
          <section className="clay pad ce-layers" aria-label="Layers">
            <h4>Layers</h4>
            {!els.length && <p className="muted small">Nothing on the certificate yet.</p>}
            <ul>
              {[...els].reverse().map((e) => (
                <li key={e.id} className={e.id === sel ? 'on' : ''}>
                  <button type="button" className="ce-lname" onClick={() => setSel(e.id)}><Icon name={TYPE_ICON[e.type]} /><span>{labelOf(e)}</span>{e.only && <em>{e.only}</em>}</button>
                  <button type="button" className="ce-ib" aria-label={e.hidden ? 'Show' : 'Hide'} title={e.hidden ? 'Show' : 'Hide'} onClick={() => upd(e.id, { hidden: !e.hidden })}><Icon name={e.hidden ? 'eyeOff' : 'eye'} /></button>
                  <button type="button" className="ce-ib" aria-label={e.locked ? 'Unlock' : 'Lock'} title={e.locked ? 'Unlock' : 'Lock'} onClick={() => upd(e.id, { locked: !e.locked })}><Icon name={e.locked ? 'lock' : 'unlock'} /></button>
                </li>
              ))}
            </ul>
          </section>
        </aside>
      </div>
    </div>
  );
}

// ---- the selected element ----
function Props({ e, upd, dup, remove, order, alignTo }) {
  const set = (patch, key) => upd(e.id, patch, key ? `${key}${e.id}` : undefined);
  const text = e.type === 'text', shape = e.type === 'rect' || e.type === 'ellipse' || e.type === 'line';
  return (
    <div style={{ display: 'grid', gap: 10 }}>
      <div className="row gap"><Icon name={TYPE_ICON[e.type]} /><b className="grow">{labelOf(e)}</b></div>
      <div className="row gap ce-actions">
        <Tool icon="copy" label="Duplicate (Ctrl+D)" onClick={() => dup(e.id)} /><Tool icon="chevU" label="Bring forward" onClick={() => order(e.id, 1)} /><Tool icon="chevD" label="Send backward" onClick={() => order(e.id, -1)} />
        <Tool icon="expand" label="Bring to front" onClick={() => order(e.id, 'front')} /><Tool icon="collapse" label="Send to back" onClick={() => order(e.id, 'back')} /><span className="grow" /><Tool icon="trash" label="Delete" onClick={() => remove(e.id)} />
      </div>

      {text && (
        <>
          <label className="field"><span>Text</span><textarea id="ce-text" rows={3} value={e.text} maxLength={400} onChange={(ev) => set({ text: ev.target.value }, 'text')} /></label>
          <div className="row gap" style={{ flexWrap: 'wrap' }}>{PLACEHOLDERS.map(([t, l]) => <button key={t} type="button" className="tag" title={l} onClick={() => set({ text: `${e.text}${e.text && !e.text.endsWith(' ') ? ' ' : ''}${t}` })}>{t}</button>)}</div>
          <div className="form-grid">
            <label className="field span2"><span>Font</span><div className="input-wrap"><select value={e.font} onChange={(ev) => set({ font: ev.target.value })} style={{ width: '100%', border: 0, background: 'transparent', font: 'inherit', color: 'inherit', fontFamily: `"${e.font}"` }}>{FONTS.map((x) => <option key={x} value={x} style={{ fontFamily: `"${x}"` }}>{x}</option>)}</select></div></label>
            <Num label="Size" value={e.size} min={8} max={700} onChange={(v) => set({ size: v }, 'size')} />
            <label className="field"><span>Weight</span><div className="input-wrap"><select value={e.weight} onChange={(ev) => set({ weight: Number(ev.target.value) })} style={{ width: '100%', border: 0, background: 'transparent', font: 'inherit', color: 'inherit' }}>{WEIGHTS.map(([w, l]) => <option key={w} value={w}>{l}</option>)}</select></div></label>
            <Col label="Colour" value={e.color} onChange={(v) => set({ color: v }, 'color')} />
            <Num label="Letter spacing" value={e.spacing} min={-5} max={40} step={0.5} onChange={(v) => set({ spacing: v }, 'sp')} />
            <Num label="Line height" value={e.lh} min={0.8} max={3} step={0.05} onChange={(v) => set({ lh: v }, 'lh')} />
          </div>
          <div className="row gap" style={{ flexWrap: 'wrap' }}>
            <Tool icon="alignL" label="Align text left" on={e.align === 'left'} onClick={() => set({ align: 'left' })} /><Tool icon="alignC" label="Centre text" on={e.align === 'center'} onClick={() => set({ align: 'center' })} /><Tool icon="alignR" label="Align text right" on={e.align === 'right'} onClick={() => set({ align: 'right' })} />
            <button type="button" className={`btn btn-sm ce-tool ${e.italic ? 'btn-primary' : ''}`} aria-pressed={e.italic} onClick={() => set({ italic: !e.italic })}><i>I</i></button>
            <button type="button" className={`btn btn-sm ce-tool ${e.upper ? 'btn-primary' : ''}`} aria-pressed={e.upper} onClick={() => set({ upper: !e.upper })}>AA</button>
          </div>
          <label className="switch"><input type="checkbox" checked={!!e.shrink} onChange={(ev) => set({ shrink: ev.target.checked })} /><span></span> Shrink long text to fit one line</label>
        </>
      )}

      {shape && (
        <div className="form-grid">
          {e.type !== 'line' && <Col label="Fill" value={e.fill} none onChange={(v) => set({ fill: v }, 'fill')} />}
          <Col label={e.type === 'line' ? 'Colour' : 'Outline'} value={e.stroke} none onChange={(v) => set({ stroke: v }, 'stroke')} />
          <Num label={e.type === 'line' ? 'Thickness' : 'Outline width'} value={e.strokeW} min={0} max={60} step={0.5} onChange={(v) => set({ strokeW: v }, 'sw')} />
          {e.type === 'rect' && <Num label="Corner radius" value={e.radius} min={0} max={600} onChange={(v) => set({ radius: v }, 'rad')} />}
          <label className="switch span2"><input type="checkbox" checked={!!e.dash} onChange={(ev) => set({ dash: ev.target.checked })} /><span></span> Dashed</label>
        </div>
      )}

      {e.type === 'image' && (
        <label className="field"><span>Fit</span><div className="input-wrap"><select value={e.fit} onChange={(ev) => set({ fit: ev.target.value })} style={{ width: '100%', border: 0, background: 'transparent', font: 'inherit', color: 'inherit' }}><option value="contain">Whole image</option><option value="cover">Fill the box (crop)</option></select></div></label>
      )}

      <h4>Position</h4>
      <div className="form-grid" style={{ gridTemplateColumns: 'repeat(2, minmax(0, 1fr))' }}>
        <Num label="X" value={Math.round(e.x)} min={-600} max={2200} onChange={(v) => set({ x: v }, 'x')} /><Num label="Y" value={Math.round(e.y)} min={-600} max={1730} onChange={(v) => set({ y: v }, 'y')} />
        <Num label="Width" value={Math.round(e.w)} min={1} max={2400} onChange={(v) => set({ w: v }, 'w')} />{text ? <span /> : <Num label="Height" value={Math.round(e.h)} min={1} max={1800} onChange={(v) => set({ h: v }, 'h')} />}
        <Num label="Rotation °" value={Math.round(e.rot)} min={-360} max={360} onChange={(v) => set({ rot: v }, 'rot')} /><Num label="Opacity %" value={Math.round(e.opacity * 100)} min={0} max={100} onChange={(v) => set({ opacity: v / 100 }, 'op')} />
      </div>
      <div className="row gap" style={{ flexWrap: 'wrap' }}>
        <Tool icon="alignL" label="Align to the page's left" onClick={() => alignTo(e, 'left')} /><Tool icon="alignC" label="Centre on the page" onClick={() => alignTo(e, 'center')} /><Tool icon="alignR" label="Align to the page's right" onClick={() => alignTo(e, 'right')} />
        <Tool icon="alignT" label="Align to the top" onClick={() => alignTo(e, 'top')} /><Tool icon="alignM" label="Centre vertically" onClick={() => alignTo(e, 'middle')} /><Tool icon="alignB" label="Align to the bottom" onClick={() => alignTo(e, 'bottom')} />
      </div>
      <label className="field"><span>Show on</span><div className="input-wrap"><select value={e.only} onChange={(ev) => set({ only: ev.target.value })} style={{ width: '100%', border: 0, background: 'transparent', font: 'inherit', color: 'inherit' }}><option value="">Every certificate</option><option value="course">Course certificates only</option><option value="path">Learning path certificates only</option></select></div></label>
      <label className="field"><span>Layer name (optional)</span><div className="input-wrap"><input value={e.name || ''} maxLength={40} onChange={(ev) => set({ name: ev.target.value }, 'name')} /></div></label>
    </div>
  );
}
