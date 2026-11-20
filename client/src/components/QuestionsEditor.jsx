// The questions of a quiz (step 3 of the quiz form and "Manage questions"): upload a file, type a question, and for each question a drag handle and a
// "⋮" menu (Edit, Move up, Move down, Move to…, Delete). Dragging slides the other questions aside, shows the new number on the card and scrolls the list
// near its edges; "Move to…" jumps to the top, the bottom or any number. Once students have submitted (locked), the order, the correct answers and
// Delete are locked; the wording can still be fixed.
import { useEffect, useRef, useState } from 'react';
import Icon from './Icon.jsx';
import { useUI } from '../context/UIContext.jsx';
import { QTYPE } from '../utils/qtypes.js';

export const LETTERS = ['A', 'B', 'C', 'D', 'E', 'F'];
const blank = (kind = 'mcq') => ({ kind, q: '', options: Array(4).fill(''), answer: kind === 'tf' ? null : 0, explanation: '', accepted: [], acc: '', matchCase: false });

// a typed question -> { kind, q, options, answer, accepted, matchCase, explanation } as the server takes it, or what is missing
export function checkQuestion(d) {
  const q = d.q.trim();
  if (!q) return 'Type the question.';
  const explanation = d.explanation.trim();
  if (q.length > 1000 || explanation.length > 1000) return 'That is too long: up to 1000 characters for the question and the explanation.';
  if (d.kind === 'tf') {
    if (d.answer !== 0 && d.answer !== 1) return 'Tap True or False: the correct answer.';
    return { kind: 'tf', q, options: ['True', 'False'], answer: d.answer, accepted: [], matchCase: false, explanation };
  }
  if (d.kind === 'typed') {
    const accepted = [...new Set([...d.accepted, d.acc].map((x) => x.trim()).filter(Boolean))]; // a word still in the box counts too
    if (!accepted.length) return 'Add at least one accepted answer.';
    if (accepted.length > 20 || accepted.some((x) => x.length > 300)) return 'Up to 20 accepted answers, 300 characters each.';
    return { kind: 'typed', q, options: [], answer: null, accepted, matchCase: !!d.matchCase, explanation };
  }
  const filled = d.options.map((o, i) => ({ o: o.trim(), i })).filter((x) => x.o);
  if (filled.length < 2) return 'Fill in at least two options.';
  if (!d.options[d.answer] || !d.options[d.answer].trim()) return 'The option marked correct is empty: tap the letter of a filled option.';
  if (filled.some((x) => x.o.length > 300)) return 'An option can be up to 300 characters.';
  return { kind: 'mcq', q, options: filled.map((x) => x.o), answer: filled.findIndex((x) => x.i === d.answer), accepted: [], matchCase: false, explanation };
}

// the type buttons above a new question (only when the quiz uses more than one type)
function TypePicker({ types, value, onChange }) {
  if (types.length < 2) return null;
  return (
    <div className="qt-pick" role="radiogroup" aria-label="Question type" style={{ gridTemplateColumns: `repeat(${types.length}, minmax(0, 1fr))` }}>
      {types.map((k) => (
        <button key={k} type="button" role="radio" aria-checked={value === k} className={value === k ? 'on' : ''} onClick={() => onChange(k)}>
          <Icon name={QTYPE[k].icon} /><span>{QTYPE[k].label}</span>
        </button>
      ))}
    </div>
  );
}

// the form for a new question, and for changing one (initial). shape: students have submitted, so the correct answer stays as it is.
// types: the quiz's types; a question being changed keeps its own type.
function QuestionForm({ initial, n, onSubmit, onCancel, busy, shape, types = ['mcq'] }) {
  const slots = Math.max(4, initial && initial.kind !== 'typed' ? initial.options.length : 0);
  const [d, setD] = useState(() => (initial
    ? { ...blank(initial.kind || 'mcq'), q: initial.q, options: initial.kind === 'mcq' || !initial.kind ? Array.from({ length: slots }, (_, i) => initial.options[i] || '') : Array(4).fill(''), answer: initial.answer, explanation: initial.explanation || '', accepted: initial.accepted || [], matchCase: !!initial.matchCase }
    : blank(types[0])));
  const [err, setErr] = useState('');
  const qRef = useRef(null);
  useEffect(() => { if (initial && qRef.current) qRef.current.focus(); }, []); // eslint-disable-line react-hooks/exhaustive-deps
  // the quiz's types changed (a chip in the Questions step): a new question moves to a type that is still chosen
  useEffect(() => { if (!initial && !types.includes(d.kind)) setD((x) => ({ ...x, kind: types[0], answer: types[0] === 'tf' ? null : 0 })); }, [types.join()]); // eslint-disable-line react-hooks/exhaustive-deps
  const kind = d.kind;
  const submit = async () => {
    const r = checkQuestion(d);
    if (typeof r === 'string') { setErr(r); return; }
    if (shape && (kind === 'typed' ? JSON.stringify(r.accepted) !== JSON.stringify(initial.accepted || []) || r.matchCase !== !!initial.matchCase : r.options.length !== initial.options.length || r.answer !== initial.answer)) {
      setErr('Students have submitted this quiz: keep the same correct answer. You can change the wording.'); return;
    }
    setErr('');
    if ((await onSubmit(r)) && !initial) { setD(blank(kind)); if (qRef.current) qRef.current.focus(); }
  };
  const addAcc = () => { const v = d.acc.trim(); if (!v) return; setD({ ...d, accepted: d.accepted.includes(v) ? d.accepted : [...d.accepted, v], acc: '' }); };
  const shown = shape ? initial.options.length : d.options.length;
  const T = QTYPE[kind] || QTYPE.mcq;
  return (
    <div className={initial ? 'qe-add qe-editing' : 'qe-add'}>
      <b className="qe-add-h"><Icon name={initial ? 'pencil' : 'plus'} /> {initial ? `Edit question ${n}` : 'Type a question'}{initial && types.length > 1 ? <span className="qt-tag"><Icon name={T.icon} />{T.label}</span> : null}</b>
      {!initial && <TypePicker types={types} value={kind} onChange={(k) => { setErr(''); setD({ ...d, kind: k, answer: k === 'tf' ? null : 0 }); }} />}
      <textarea ref={qRef} rows={2} value={d.q} placeholder={kind === 'tf' ? 'e.g. A queue is First In First Out.' : kind === 'typed' ? 'e.g. Time complexity of binary search?' : 'e.g. Which structure is LIFO?'} aria-label="Question" onChange={(e) => setD({ ...d, q: e.target.value })} />
      {kind === 'mcq' && (
        <>
          <span className="muted small">{shape ? 'Students have submitted, so the correct answer stays as it is. You can fix the wording.' : 'Fill in the options and tap the letter of the correct one.'}</span>
          <div className="qe-optin">
            {d.options.slice(0, shown).map((o, i) => (
              <div key={i} className={`qe-opt ${d.answer === i ? 'on' : ''}`}>
                <button type="button" className="qe-mark" disabled={shape} aria-pressed={d.answer === i} aria-label={`Option ${LETTERS[i]} is the correct answer`} onClick={() => setD({ ...d, answer: i })}>{d.answer === i ? <Icon name="check" /> : LETTERS[i]}</button>
                <input value={o} placeholder={`Option ${LETTERS[i]}${i > 1 ? ' (optional)' : ''}`} aria-label={`Option ${LETTERS[i]}`} onChange={(e) => setD({ ...d, options: d.options.map((x, k) => (k === i ? e.target.value : x)) })} />
              </div>
            ))}
          </div>
        </>
      )}
      {kind === 'tf' && (
        <>
          <span className="muted small">{shape ? 'Students have submitted, so the correct answer stays as it is.' : 'Tap the correct answer.'}</span>
          <div className="qt-tf" role="radiogroup" aria-label="Correct answer">
            {[['True', 'check'], ['False', 'x']].map(([l, ic], k) => <button key={l} type="button" role="radio" aria-checked={d.answer === k} disabled={shape} className={d.answer === k ? 'on' : ''} onClick={() => setD({ ...d, answer: k })}><Icon name={ic} /> {l}</button>)}
          </div>
        </>
      )}
      {kind === 'typed' && (
        <div className="qt-acc">
          <span className="muted small">{shape ? 'Students have submitted, so the accepted answers stay as they are.' : 'Accepted answers: the student’s answer must match one of these.'}</span>
          {d.accepted.length > 0 && <div className="qt-chips">{d.accepted.map((a) => <span key={a} className="qt-chip">{a}{!shape && <button type="button" aria-label={`Remove ${a}`} onClick={() => setD({ ...d, accepted: d.accepted.filter((x) => x !== a) })}><Icon name="x" /></button>}</span>)}</div>}
          {!shape && (
            <div className="qt-add">
              <input value={d.acc} maxLength={300} placeholder={d.accepted.length ? 'Another accepted answer' : 'An accepted answer'} aria-label="Accepted answer" onChange={(e) => setD({ ...d, acc: e.target.value })} onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); addAcc(); } }} />
              <button type="button" className="btn btn-sm" disabled={!d.acc.trim()} onClick={addAcc}><Icon name="plus" /> Add</button>
            </div>
          )}
          <label className="qt-case"><span><b>Capital letters must match</b><small>{d.matchCase ? 'On: “o(log n)” would be wrong if “O(log n)” is accepted.' : 'Off: “o(LOG N)” counts as “O(log n)”. Spaces and a final full stop are always ignored, and numbers match by value.'}</small></span>
            <span className="switch"><input type="checkbox" role="switch" checked={d.matchCase} disabled={shape} onChange={(e) => setD({ ...d, matchCase: e.target.checked })} /><span /></span></label>
        </div>
      )}
      <input value={d.explanation} maxLength={1000} placeholder="Explanation (optional, shown in the student's report)" aria-label="Explanation" onChange={(e) => setD({ ...d, explanation: e.target.value })} />
      {err && <p className="qe-err" role="alert"><Icon name="alert" /> {err}</p>}
      <div className="qe-add-foot">
        {initial && <button type="button" className="btn btn-sm" onClick={onCancel}>Cancel</button>}
        <button type="button" className="btn btn-primary btn-sm" disabled={busy} onClick={submit}><Icon name={initial ? 'save' : 'plus'} /> {initial ? 'Save' : 'Add question'}</button>
      </div>
    </div>
  );
}

// the element that scrolls the list: the side panel's body, or the page
function scrollParent(el) {
  for (let p = el.parentElement; p; p = p.parentElement) {
    const o = getComputedStyle(p).overflowY;
    if ((o === 'auto' || o === 'scroll') && p.scrollHeight > p.clientHeight) return p;
  }
  return document.scrollingElement || document.documentElement;
}

export default function QuestionsEditor({ questions, onAdd, onDelete, onEdit, onMove, onFile, busy, locked, tools, types = ['mcq'] }) {
  const { modal } = useUI();
  const file = useRef(null);
  const list = useRef(null);
  const [menu, setMenu] = useState(-1);
  const [up, setUp] = useState(false);
  const [editing, setEditing] = useState(-1);
  const [flash, setFlash] = useState(-1);
  const [focusAt, setFocusAt] = useState(null);
  const n = questions ? questions.length : null;

  // the menu closes on a tap elsewhere or Esc
  useEffect(() => {
    if (menu < 0) return undefined;
    const off = (e) => { if (!e.target.closest('.qe-menu') && !e.target.closest('.qe-more')) setMenu(-1); };
    const esc = (e) => { if (e.key === 'Escape') setMenu(-1); };
    document.addEventListener('pointerdown', off); document.addEventListener('keydown', esc);
    return () => { document.removeEventListener('pointerdown', off); document.removeEventListener('keydown', esc); };
  }, [menu]);
  // after a move: the question flashes in its new place, is scrolled into view, and keeps the keyboard focus on its handle
  useEffect(() => {
    if (flash < 0 || !list.current) return undefined;
    const li = list.current.children[flash];
    if (li) {
      const r = li.getBoundingClientRect();
      if (r.top < 70 || r.bottom > window.innerHeight - 90) li.scrollIntoView({ block: 'center', behavior: 'smooth' });
      if (focusAt !== null) { const g = li.querySelector('.qe-grip'); if (g) g.focus({ preventScroll: true }); setFocusAt(null); }
    }
    const t = setTimeout(() => setFlash(-1), 1500);
    return () => clearTimeout(t);
  }, [flash]); // eslint-disable-line react-hooks/exhaustive-deps

  const move = async (from, to, keyboard) => {
    setMenu(-1);
    if (to < 0 || to >= n || to === from) return;
    setEditing(-1);
    if ((await onMove(from, to)) !== false) { setFlash(to); if (keyboard) setFocusAt(to); }
  };
  const openMenu = (e, i) => {
    if (menu === i) { setMenu(-1); return; }
    const r = e.currentTarget.getBoundingClientRect(), bar = window.matchMedia('(max-width: 760px)').matches ? 90 : 0;
    setUp(r.bottom + 290 > window.innerHeight - bar);
    setMenu(i);
  };
  const moveTo = (i) => {
    setMenu(-1);
    const box = { current: null };
    let close = () => {};
    const go = (to) => { close(); move(i, to); };
    const typed = () => { const v = parseInt(box.current && box.current.value, 10); if (v >= 1 && v <= n) go(v - 1); else if (box.current) { box.current.classList.add('bad'); box.current.focus(); } };
    close = modal({
      title: `Move question ${i + 1}`,
      body: (
        <div className="qe-moveto">
          <p className="muted small">{questions[i].q}</p>
          <div className="qe-quick">
            <button type="button" className="btn" disabled={i === 0} onClick={() => go(0)}><Icon name="toTop" /> To the top</button>
            <button type="button" className="btn" disabled={i === n - 1} onClick={() => go(n - 1)}><Icon name="toBottom" /> To the bottom</button>
          </div>
          <label className="qe-pos"><span>To position</span><input ref={box} type="number" inputMode="numeric" min={1} max={n} defaultValue={i + 1} onKeyDown={(e) => { if (e.key === 'Enter') typed(); }} /><span className="muted small">of {n}</span></label>
          <p className="muted small">The questions in between shift by one place.</p>
        </div>
      ),
      actions: [{ label: 'Cancel', onClick: (c) => c() }, { label: 'Move', cls: 'btn-primary', onClick: () => typed() }],
    });
  };

  // ---- dragging with the handle: the held card follows the finger, the others slide aside, the list scrolls near its edges ----
  const startDrag = (e, i) => {
    if (locked || busy || n < 2 || (e.pointerType === 'mouse' && e.button !== 0)) return;
    e.preventDefault(); setMenu(-1); setEditing(-1);
    const ol = list.current, el = ol.children[i], r = el.getBoundingClientRect(), off = e.clientY - r.top;
    const sc = scrollParent(ol), page = sc === document.scrollingElement || sc === document.documentElement;
    const slot = document.createElement('li'); slot.className = 'qe-slot'; slot.style.height = `${r.height}px`; ol.insertBefore(slot, el);
    el.classList.add('qe-lift'); Object.assign(el.style, { width: `${r.width}px`, left: `${r.left}px`, top: `${r.top}px` });
    const fix = el.getBoundingClientRect(), dx = r.left - fix.left, dy = r.top - fix.top; // a transformed ancestor moves "fixed": correct for it
    el.style.left = `${r.left + dx}px`; el.style.top = `${r.top + dy}px`;
    const badge = document.createElement('span'); badge.className = 'qe-to'; badge.textContent = `→ ${i + 1}`; el.appendChild(badge);
    document.body.classList.add('qe-dragging');
    let y = e.clientY, raf = 0, alive = true, last = performance.now(), held = 0;
    const others = () => [...ol.children].filter((c) => c !== el && c !== slot);
    const slotIndex = () => [...ol.children].filter((c) => c !== el).indexOf(slot);
    // positions come from the layout (offsetTop), which ignores the slide animations, so a fast drag never lags behind
    // offsetTop counts from the nearest positioned ancestor, which may be far above the list: measure from the list's own top
    const topIn = (c) => c.offsetTop - (c.offsetParent === ol ? 0 : ol.offsetTop);
    const place = () => {
      const mid = y - off + r.height / 2 - ol.getBoundingClientRect().top;
      const sib = others(), before = sib.find((c) => topIn(c) + c.offsetHeight / 2 > mid) || null;
      const cur = slot.nextElementSibling === el ? el.nextElementSibling : slot.nextElementSibling;
      if (before === cur) return;
      const first = new Map(sib.map((c) => [c, c.offsetTop]));
      if (before) ol.insertBefore(slot, before); else ol.appendChild(slot);
      if (!window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
        sib.forEach((c) => { const d = first.get(c) - c.offsetTop; if (d && Math.abs(d) < 800) c.animate([{ transform: `translateY(${d}px)` }, { transform: 'none' }], { duration: 180, easing: 'cubic-bezier(.2,.8,.2,1)' }); });
      }
      badge.textContent = `→ ${slotIndex() + 1}`;
    };
    // near an edge the list scrolls: faster the closer to the edge, faster the longer it is held there, and in proportion to the list's length
    const tick = (now) => {
      if (!alive) return;
      const dt = Math.min(0.1, (now - last) / 1000); last = now;
      const box = page ? { top: 0, bottom: window.innerHeight - (window.matchMedia('(max-width: 760px)').matches ? 90 : 0) } : sc.getBoundingClientRect();
      const edge = 80;
      let depth = 0;
      if (y < box.top + edge) depth = -Math.min(1, (box.top + edge - y) / edge); else if (y > box.bottom - edge) depth = Math.min(1, (y - (box.bottom - edge)) / edge);
      held = depth ? held + dt : 0;
      if (depth) { sc.scrollTop += Math.sign(depth) * depth * depth * Math.max(700, sc.scrollHeight / 2.5) * Math.min(3, 1 + held * 1.5) * dt; place(); }
      raf = requestAnimationFrame(tick);
    };
    const target = page ? window : sc;
    const onMoveEv = (ev) => { y = ev.clientY; el.style.top = `${y - off + dy}px`; place(); };
    const end = () => {
      alive = false; cancelAnimationFrame(raf);
      document.removeEventListener('pointermove', onMoveEv); document.removeEventListener('pointerup', end); document.removeEventListener('pointercancel', end);
      target.removeEventListener('scroll', place);
      place();
      const to = slotIndex();
      slot.remove(); badge.remove(); el.classList.remove('qe-lift'); el.removeAttribute('style'); document.body.classList.remove('qe-dragging');
      move(i, to);
    };
    document.addEventListener('pointermove', onMoveEv); document.addEventListener('pointerup', end); document.addEventListener('pointercancel', end);
    target.addEventListener('scroll', place, { passive: true });
    raf = requestAnimationFrame(tick);
  };
  // the handle also works with the keyboard: arrow up / down
  const gripKey = (e, i) => {
    if (locked) return;
    if (e.key === 'ArrowUp') { e.preventDefault(); move(i, i - 1, true); } else if (e.key === 'ArrowDown') { e.preventDefault(); move(i, i + 1, true); }
  };

  return (
    <div className="qe">
      {tools !== false && (
        <div className="qe-ways">
          <button type="button" className="qe-upload" disabled={busy} onClick={() => file.current.click()}>
            <span className="qe-upload-ic"><Icon name="upload" /></span>
            <span><b>Upload Excel / CSV</b><small>{types.length > 1 ? `Columns: Type, Question, ${types.includes('mcq') ? 'Option A–D, ' : ''}Answer, Explanation (optional)` : types[0] === 'tf' ? 'Columns: Question, Answer (True / False), Explanation (optional)' : types[0] === 'typed' ? 'Columns: Question, Accepted answers (separate with |), Explanation (optional)' : 'Columns: Question, Option A–D, Answer (A–D), Explanation (optional)'}</small></span>
          </button>
          <div className="qe-tpl">{tools}</div>
          <input ref={file} type="file" hidden accept=".xlsx,.xls,.csv" onChange={(e) => { const f = e.target.files[0]; e.target.value = ''; if (f) onFile(f); }} />
        </div>
      )}

      <div className="qe-count"><b>{n === null ? 'Loading questions…' : `${n} ${n === 1 ? 'question' : 'questions'}`}</b>{n ? <span className="muted small">1 mark each{n > 1 && !locked ? ' · drag the handle or use ⋮ to change the order' : ''}</span> : null}</div>
      {locked > 0 && <div className="qe-lock"><Icon name="lock" /><span>{locked} {locked === 1 ? 'student has' : 'students have'} submitted this quiz, so the order of the questions, their correct answers and Delete are locked (their reports depend on them). You can still fix the wording with Edit.</span></div>}
      {n === 0 && <div className="qe-empty"><Icon name="clipboard" /><span>No questions yet. Type one below or upload your file.</span></div>}
      {n > 0 && (
        <ol className="qe-list" ref={list}>
          {questions.map((x, i) => (
            <li key={x.id || x.key || `${i}-${x.q}`} className={`qe-item ${i === flash ? 'moved' : ''} ${i === editing ? 'is-editing' : ''}`}>
              {i === editing ? (
                <QuestionForm initial={x} n={i + 1} busy={busy} shape={!!locked} types={types} onCancel={() => setEditing(-1)} onSubmit={async (r) => { const ok = await onEdit(i, r); if (ok) { setEditing(-1); setFlash(i); } return ok; }} />
              ) : (
                <>
                  <span className="qe-no">{i + 1}</span>
                  <div className="qe-body">
                    {(types.length > 1 || (x.kind && x.kind !== 'mcq')) && <span className="qt-tag"><Icon name={(QTYPE[x.kind] || QTYPE.mcq).icon} />{(QTYPE[x.kind] || QTYPE.mcq).label}</span>}
                    <p className="qe-q">{x.q}</p>
                    {x.kind === 'typed'
                      ? <div className="qe-opts"><span className="muted small">Accepted:</span>{(x.accepted || []).map((a) => <span key={a} className="ans">{a}<Icon name="check" /></span>)}{x.matchCase && <span className="muted small">· capital letters must match</span>}</div>
                      : <div className="qe-opts">{x.options.map((o, k) => <span key={k} className={k === x.answer ? 'ans' : ''}>{x.kind !== 'tf' && <b>{LETTERS[k]}</b>} {o}{k === x.answer && <Icon name="check" />}</span>)}</div>}
                    {x.explanation ? <p className="qe-ex"><Icon name="sparkles" /> {x.explanation}</p> : null}
                  </div>
                  <div className="qe-tools">
                    <button type="button" className="qe-grip" disabled={!!locked || n < 2 || busy} aria-label={`Move question ${i + 1}: drag, or press the up and down arrow keys`} title={locked ? 'Locked: students have submitted' : 'Drag to move'} onPointerDown={(e) => startDrag(e, i)} onKeyDown={(e) => gripKey(e, i)}><Icon name="grip" /></button>
                    <button type="button" className="qe-more" aria-haspopup="menu" aria-expanded={menu === i} aria-label={`Actions for question ${i + 1}`} onClick={(e) => openMenu(e, i)}><Icon name="dotsV" /></button>
                  </div>
                  {menu === i && (
                    <div className={`qe-menu ${up ? 'up' : ''}`} role="menu">
                      <button type="button" role="menuitem" onClick={() => { setMenu(-1); setEditing(i); }}><Icon name="pencil" /> Edit</button>
                      <hr />
                      <button type="button" role="menuitem" disabled={!!locked || i === 0} onClick={() => move(i, i - 1)}><Icon name="chevU" /> Move up</button>
                      <button type="button" role="menuitem" disabled={!!locked || i === n - 1} onClick={() => move(i, i + 1)}><Icon name="chevD" /> Move down</button>
                      <button type="button" role="menuitem" disabled={!!locked || n < 2} onClick={() => moveTo(i)}><Icon name="move" /> Move to…</button>
                      <hr />
                      <button type="button" role="menuitem" className="del" disabled={!!locked} onClick={() => { setMenu(-1); onDelete(i); }}><Icon name="trash" /> Delete</button>
                    </div>
                  )}
                </>
              )}
            </li>
          ))}
        </ol>
      )}

      <QuestionForm busy={busy} onSubmit={onAdd} types={types} />
    </div>
  );
}
