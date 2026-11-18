import { useEffect, useMemo, useRef, useState } from 'react';
import Icon from './Icon.jsx';
import { useUI } from '../context/UIContext.jsx';
import * as E from '../utils/outlineEditor.js';

// The course outline editor: fix an uploaded file before it is saved (mode "upload"), or change the order, units and wording of the course as it is
// now (mode "layout"). Drag the grip or use the arrows to reorder; the picker moves a topic to another unit; nothing is saved until Confirm.
// The server checks everything again before it changes anything (a dry run first), and a layout is all or nothing. The rules live in utils/outlineEditor.js.
const CHIP = { err: ['Needs a fix', 'chip-red'], new: ['New', 'chip-green'], upd: ['Update', 'chip-amber'], ok: ['Skipped', ''] };
const short = (s, n = 28) => (s.length > n ? `${s.slice(0, n - 1)}…` : s);

// a text box that changes the outline only when the person leaves it (or presses Enter), so undo steps are whole edits and not single letters
function Cell({ value, onCommit, area, ...rest }) {
  const [v, setV] = useState(value);
  useEffect(() => { setV(value); }, [value]);
  const done = () => { if (v !== value) onCommit(v); };
  const P = { ...rest, value: v, onChange: (e) => setV(e.target.value), onBlur: done };
  return area ? <textarea rows={3} {...P} /> : <input {...P} onKeyDown={(e) => { if (e.key === 'Enter') e.currentTarget.blur(); }} />;
}

export default function OutlineEditor({ initial, mode, title, intro, onCheck, onApply, onClose }) {
  const { toast, modal } = useUI();
  const [m, setM] = useState(initial);
  const [past, setPast] = useState([]);
  const [future, setFuture] = useState([]);
  const [sel, setSel] = useState(() => new Set());
  const [q, setQ] = useState('');
  const [flt, setFlt] = useState('all');
  const [open, setOpen] = useState(() => new Set());                        // topics whose details are open
  const big = E.countTopics(initial) > 200;
  const [shut, setShut] = useState(() => new Set(big ? initial.units.slice(1).map((u) => u.key) : [])); // a long course starts with only its first unit open
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState('');
  const [over, setOver] = useState(null);
  const [moveTo, setMoveTo] = useState('');
  const drag = useRef(null);
  const start = useRef(initial);
  const layout = mode === 'layout';

  const commit = (next) => { setPast((p) => [...p.slice(-59), m]); setFuture([]); setM(next); setNote(''); };
  const undo = () => { if (!past.length) return; setFuture((f) => [m, ...f]); setM(past[past.length - 1]); setPast((p) => p.slice(0, -1)); };
  const redo = () => { if (!future.length) return; setPast((p) => [...p, m]); setM(future[0]); setFuture((f) => f.slice(1)); };

  const sum = useMemo(() => E.summarize(m, start.current), [m]);
  const bad = useMemo(() => E.problems(m), [m]);
  const unitBad = useMemo(() => new Map(E.unitProblems(m).map(([u, msg]) => [u.key, msg])), [m]);
  const dirty = E.dirty(m, start.current);
  const total = E.countTopics(m);
  const needle = q.trim().toLowerCase();
  const show = (u, t) => {
    const c = E.check(t, m.mode)[0];
    if (flt === 'err' && c !== 'err' && !t.serverErr) return false;
    if (flt === 'new' && c !== 'new') return false;
    if (flt === 'upd' && c !== 'upd') return false;
    return !needle || t.title.toLowerCase().includes(needle) || u.title.toLowerCase().includes(needle);
  };

  const toggle = (set, setter, key) => setter((s) => { const n = new Set(s); n.has(key) ? n.delete(key) : n.add(key); return n; });
  const addTopicTo = (ukey) => {
    const next = E.addTopic(m, ukey);
    const u = next.units.find((x) => x.key === ukey);
    const k = u.topics[u.topics.length - 1].key;
    commit(next); setOpen((s) => new Set(s).add(k)); setShut((s) => { const n = new Set(s); n.delete(ukey); return n; });
  };
  const ask = (heading, body, label) => new Promise((resolve) => modal({ title: heading, body, actions: [{ label: 'Keep editing', onClick: (c) => { c(); resolve(false); } }, { label, cls: 'btn-primary', onClick: (c) => { c(); resolve(true); } }] }));
  const close = () => { if (!dirty) return onClose(); ask('Discard your changes?', <p>The changes you made here are not saved.</p>, 'Discard').then((ok) => ok && onClose()); };

  // ---- Confirm: the page checks the rules, the server checks them again (a dry run), and only a clean outline is saved
  const confirm = async (leaveOutProblems = false) => {
    if (unitBad.size) { toast([...unitBad.values()][0], 'warn'); return; }
    let cur = m;
    if (bad.length) {
      if (!leaveOutProblems) { setNote(`${bad.length} topic${bad.length === 1 ? '' : 's'} need${bad.length === 1 ? 's' : ''} a fix before this can be saved.`); setFlt('err'); return; }
      cur = E.removeTopics(m, bad.map((x) => x.t.key));
      if (E.problems(cur).length) { setNote('Topics that are already in the course cannot be left out: fix those.'); setFlt('err'); return; }
    }
    if (!E.countTopics(cur)) { toast('Nothing to save: the outline has no topics', 'warn'); return; }
    setBusy(true); setNote('');
    try {
      const { refs } = E.toRows(cur);
      const plan = await onCheck(cur);
      const errs = (plan.rows || []).filter((r) => r.status === 'error');
      if (errs.length) {
        setM(E.applyPlan(cur, refs, plan)); setFlt('err');
        setNote(`The server found ${errs.length} problem${errs.length === 1 ? '' : 's'}: ${errs[0].message}. Nothing was saved.`);
        return;
      }
      if (layout) {
        const s = E.summarize(cur, start.current);
        const parts = [s.moved && `${s.moved} topic${s.moved === 1 ? '' : 's'} moved to another unit`, s.reordered && `${s.reordered} reordered`, s.renamed && `${s.renamed} unit${s.renamed === 1 ? '' : 's'} renamed`, s.newUnits && `${s.newUnits} new unit${s.newUnits === 1 ? '' : 's'}`, s.newTopics && `${s.newTopics} new topic${s.newTopics === 1 ? '' : 's'}`, s.changedTopics && `${s.changedTopics} topic${s.changedTopics === 1 ? '' : 's'} edited`].filter(Boolean);
        const ok = await ask('Save these changes to the course?', <><p>{parts.length ? parts.join(', ') : 'No change to the order or content'}.</p><p className="muted small">Every student keeps their progress. Students see the new order straight away.</p></>, 'Save changes');
        if (!ok) return;
      }
      await onApply(cur);
    } catch (e) { toast(e.message || 'Could not save', 'warn'); } finally { setBusy(false); }
  };

  // ---- drag and drop (mouse); the arrows and the unit picker do the same on a phone
  const rowOver = (e, t) => {
    if (!drag.current) return;
    e.preventDefault();
    const r = e.currentTarget.getBoundingClientRect();
    setOver({ key: t.key, where: e.clientY < r.top + r.height / 2 ? 'before' : 'after' });
  };
  const rowDrop = (e, u, t) => {
    if (!drag.current || drag.current === t.key) return;
    e.preventDefault();
    const r = e.currentTarget.getBoundingClientRect(), after = e.clientY >= r.top + r.height / 2;
    const idx = u.topics.findIndex((x) => x.key === t.key) + (after ? 1 : 0);
    commit(E.moveTopic(m, drag.current, u.key, idx)); drag.current = null; setOver(null);
  };
  const endDrop = (e, u) => { if (!drag.current) return; e.preventDefault(); commit(E.moveTopic(m, drag.current, u.key, null)); drag.current = null; setOver(null); };

  const selKeys = [...sel].filter((k) => E.find(m, k));
  const stay = selKeys.filter((k) => !E.canRemoveTopic(E.find(m, k).t)).length;

  return (
    <section className="oe" aria-label={title}>
      <div className="oe-bar clay">
        <div className="row gap" style={{ flexWrap: 'wrap', alignItems: 'center' }}>
          <b>{title}</b>
          <span className="chip">{sum.units} unit{sum.units === 1 ? '' : 's'}</span><span className="chip">{total} topic{total === 1 ? '' : 's'}</span>
          {layout && (sum.moved + sum.reordered + sum.renamed + sum.newUnits + sum.changedTopics + sum.newTopics) > 0 && <span className="chip chip-amber">Not saved yet</span>}
          {bad.length > 0 && <button type="button" className="chip chip-red oe-chipbtn" onClick={() => setFlt(flt === 'err' ? 'all' : 'err')}>{bad.length} need a fix</button>}
          <span className="grow" />
          <button type="button" className="btn btn-sm" disabled={!past.length} onClick={undo}><Icon name="undo" /> Undo</button>
          <button type="button" className="btn btn-sm" disabled={!future.length} onClick={redo}><Icon name="redo" /> Redo</button>
        </div>
        {intro && <p className="muted small" style={{ margin: '8px 0 0' }}>{intro}</p>}
        <div className="row gap" style={{ flexWrap: 'wrap', marginTop: 10 }}>
          <label className="oe-search"><Icon name="search" /><input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search a topic or unit…" aria-label="Search" /></label>
          <select className="oe-sel" value={flt} onChange={(e) => setFlt(e.target.value)} aria-label="Show">
            <option value="all">All topics</option><option value="err">Needs a fix</option><option value="new">New</option><option value="upd">{layout ? 'Changed or in the course' : 'Updates'}</option>
          </select>
          <button type="button" className="btn btn-sm" onClick={() => commit(E.addUnit(m))}><Icon name="plus" /> Add unit</button>
          <button type="button" className="btn btn-sm" onClick={() => { const any = m.units.some((u) => !shut.has(u.key)); setShut(any ? new Set(m.units.map((u) => u.key)) : new Set()); }}><Icon name={m.units.some((u) => !shut.has(u.key)) ? 'collapse' : 'expand'} /> {m.units.some((u) => !shut.has(u.key)) ? 'Collapse all' : 'Expand all'}</button>
        </div>
        {selKeys.length > 0 && (
          <div className="oe-sel-bar row gap" style={{ flexWrap: 'wrap', alignItems: 'center' }}>
            <b>{selKeys.length} selected</b>
            <select className="oe-sel" value={moveTo} onChange={(e) => setMoveTo(e.target.value)} aria-label="Move the selected topics to"><option value="">Move to unit…</option>{m.units.map((u, i) => <option key={u.key} value={u.key}>{i + 1}. {short(u.title)}</option>)}</select>
            <button type="button" className="btn btn-sm btn-primary" disabled={!moveTo} onClick={() => { commit(E.moveMany(m, selKeys, moveTo)); setSel(new Set()); setMoveTo(''); }}>Move</button>
            <button type="button" className="btn btn-sm" disabled={stay === selKeys.length} onClick={() => { commit(E.removeTopics(m, selKeys)); setSel(new Set()); }}><Icon name="trash" /> Remove from this {layout ? 'course view' : 'upload'}{stay ? ` (${stay} stay)` : ''}</button>
            <button type="button" className="btn btn-sm" onClick={() => setSel(new Set())}>Clear</button>
          </div>
        )}
        {note && <p className="oe-note" role="alert"><Icon name="alert" /> {note}{bad.length > 0 && !layout && <> <button type="button" className="btn btn-sm" onClick={() => confirm(true)}>Leave out the topics with problems and save the rest</button></>}</p>}
      </div>

      <div className="oe-units">
        {m.units.map((u, ui) => {
          const closed = shut.has(u.key);
          const visible = u.topics.filter((t) => show(u, t));
          const allSel = u.topics.length > 0 && u.topics.every((t) => sel.has(t.key));
          return (
            <div key={u.key} className="oe-unit clay">
              <div className="oe-uh">
                <span className="oe-un">{ui + 1}</span>
                <Cell className="oe-ut" value={u.title} onCommit={(v) => commit(E.setUnitTitle(m, u.key, v))} aria-label={`Name of unit ${ui + 1}`} />
                <span className="chip">{u.topics.length} topic{u.topics.length === 1 ? '' : 's'}</span>
                <span className="oe-ua">
                  <button type="button" className="btn btn-sm" disabled={ui === 0} onClick={() => commit(E.shiftUnit(m, u.key, -1))} aria-label="Move unit up"><Icon name="chevU" /></button>
                  <button type="button" className="btn btn-sm" disabled={ui === m.units.length - 1} onClick={() => commit(E.shiftUnit(m, u.key, 1))} aria-label="Move unit down"><Icon name="chevD" /></button>
                  <button type="button" className="btn btn-sm" disabled={!u.topics.length} onClick={() => setSel((s) => { const n = new Set(s); u.topics.forEach((t) => (allSel ? n.delete(t.key) : n.add(t.key))); return n; })}>{allSel ? 'Untick all' : 'Tick all'}</button>
                  <button type="button" className="btn btn-sm" onClick={() => addTopicTo(u.key)}><Icon name="plus" /> Topic</button>
                  {u.topics.length > 1 && <button type="button" className="btn btn-sm" title="Sort the topics of this unit by name" onClick={() => commit(E.sortTopics(m, u.key))}>A–Z</button>}
                  {E.canRemoveUnit(u) && <button type="button" className="btn btn-sm" onClick={() => commit(E.removeUnit(m, u.key))} aria-label="Remove this unit"><Icon name="trash" /></button>}
                  <button type="button" className="btn btn-sm" onClick={() => toggle(shut, setShut, u.key)} aria-expanded={!closed} aria-label={closed ? 'Open the unit' : 'Close the unit'}><Icon name={closed ? 'chevD' : 'chevU'} /></button>
                </span>
              </div>
              {unitBad.has(u.key) && <p className="oe-msg err"><Icon name="alert" /> {unitBad.get(u.key)}</p>}
              {!closed && (
                <>
                  <ul className="oe-list">
                    {visible.map((t) => {
                      const [st, msg] = E.check(t, m.mode);
                      const err = st === 'err' || !!t.serverErr;
                      const chip = t.existing ? (E.changedFields(t).length ? ['Changed', 'chip-amber'] : ['In course', '']) : CHIP[st];
                      const idx = u.topics.indexOf(t);
                      const isOpen = open.has(t.key);
                      return (
                        <li key={t.key} className={`oe-t ${err ? 'err' : ''} ${over && over.key === t.key ? `over-${over.where}` : ''}`} onDragOver={(e) => rowOver(e, t)} onDragLeave={() => setOver((o) => (o && o.key === t.key ? null : o))} onDrop={(e) => rowDrop(e, u, t)}>
                          <div className="oe-tl">
                            <input type="checkbox" checked={sel.has(t.key)} onChange={() => toggle(sel, setSel, t.key)} aria-label={`Select ${t.title}`} />
                            <span className="oe-grip" draggable onDragStart={(e) => { drag.current = t.key; e.dataTransfer.effectAllowed = 'move'; e.dataTransfer.setData('text/plain', t.key); if (e.dataTransfer.setDragImage) e.dataTransfer.setDragImage(e.currentTarget.closest('li'), 16, 16); }} onDragEnd={() => { drag.current = null; setOver(null); }} title="Drag to reorder or to another unit" aria-hidden="true"><Icon name="grip" /></span>
                            <span className="oe-no">{idx + 1}</span>
                            <Cell className="oe-tt" value={t.title} onCommit={(v) => commit(E.setTopic(m, t.key, { title: v }))} aria-label="Topic name" />
                            <span className="oe-chips"><span className={`chip ${chip[1]}`}>{chip[0]}</span>{t.video && <span className="chip">▶ {E.clock(E.seconds(t.dur)) || '?'}</span>}{t.notes && <span className="chip">notes</span>}</span>
                          </div>
                          <div className="oe-ta">
                            <button type="button" className="btn btn-sm" onClick={() => commit(E.shiftTopic(m, t.key, -1))} aria-label="Move up"><Icon name="chevU" /></button>
                            <button type="button" className="btn btn-sm" onClick={() => commit(E.shiftTopic(m, t.key, 1))} aria-label="Move down"><Icon name="chevD" /></button>
                            <select className="oe-sel" value="" onChange={(e) => e.target.value && commit(E.moveTopic(m, t.key, e.target.value, null))} aria-label="Move to another unit">
                              <option value="">Move to unit…</option>{m.units.filter((x) => x !== u).map((x) => <option key={x.key} value={x.key}>{m.units.indexOf(x) + 1}. {short(x.title)}</option>)}
                            </select>
                            <button type="button" className="btn btn-sm" aria-expanded={isOpen} onClick={() => toggle(open, setOpen, t.key)}><Icon name="notes" /> {isOpen ? 'Hide details' : 'Details'}</button>
                            <button type="button" className="btn btn-sm" onClick={() => commit(E.duplicateTopic(m, t.key))} aria-label="Duplicate" title="Duplicate as a new topic"><Icon name="copy" /></button>
                            {E.canRemoveTopic(t) && <button type="button" className="btn btn-sm" onClick={() => { commit(E.removeTopics(m, [t.key])); toast('Removed (Undo brings it back)'); }} aria-label="Remove" title="Remove"><Icon name="trash" /></button>}
                          </div>
                          {isOpen && (
                            <div className="oe-det">
                              <label className="field"><span>Video link (YouTube or an https video file)</span><div className="input-wrap"><Cell value={t.video} onCommit={(v) => commit(E.setTopic(m, t.key, { video: v.trim() }))} placeholder="https://www.youtube.com/watch?v=…" /></div></label>
                              <label className="field"><span>Duration (seconds or mm:ss)</span><div className="input-wrap"><Cell value={t.dur} onCommit={(v) => commit(E.setTopic(m, t.key, { dur: v.trim() }))} placeholder="12:30" /></div></label>
                              <label className="field oe-full"><span>Notes shown under the video</span><div className="input-wrap"><Cell area value={t.notes} onCommit={(v) => commit(E.setTopic(m, t.key, { notes: v }))} /></div></label>
                            </div>
                          )}
                          <p className={`oe-msg ${err ? 'err' : ''}`}>{err && <Icon name="alert" />} {t.serverErr || msg}</p>
                        </li>
                      );
                    })}
                    {!visible.length && <li className="oe-t"><p className="oe-msg">{u.topics.length ? 'No topics match the search or filter in this unit.' : 'No topics yet. Add one, or drag a topic here.'}</p></li>}
                  </ul>
                  <div className={`oe-end ${over && over.unit === u.key ? 'over' : ''}`} onDragOver={(e) => { if (drag.current) { e.preventDefault(); setOver({ unit: u.key }); } }} onDragLeave={() => setOver((o) => (o && o.unit === u.key ? null : o))} onDrop={(e) => endDrop(e, u)}>Drop here to put a topic at the end of this unit</div>
                </>
              )}
            </div>
          );
        })}
      </div>

      <div className="oe-foot clay">
        <div className="grow">
          <b>{sum.units} unit{sum.units === 1 ? '' : 's'} · {total} topic{total === 1 ? '' : 's'}</b>
          <div className="muted small">{layout
            ? 'The order here is the order students see. Students keep their progress when a topic moves. Topics that are already in the course are deleted in the Studio, not here.'
            : (bad.length ? `${bad.length} topic${bad.length === 1 ? '' : 's'} with a problem. Fix them or leave them out.` : 'Everything looks ready. Removing a row only leaves it out of this upload.')}</div>
        </div>
        <button type="button" className="btn" onClick={close} disabled={busy}>Cancel</button>
        <button type="button" className="btn btn-primary" disabled={busy || !total} onClick={() => confirm(false)}><Icon name="check" /> {busy ? 'Checking…' : layout ? 'Save changes' : `Confirm: save ${total} topic${total === 1 ? '' : 's'}`}</button>
      </div>
    </section>
  );
}
