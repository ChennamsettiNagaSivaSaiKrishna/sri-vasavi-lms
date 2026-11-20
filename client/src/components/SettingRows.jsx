// The rows of Global Parameters. Each one shows the saved value's change (a tinted row), the built-in default, and a reset link.
// `p` = { vals, setVals, saved, defs, limits }; `lk` is the name of the setting in `limits` (the database name).
const isChanged = (p, k) => p.vals[k] !== p.saved[k];
const set = (p, k, v) => p.setVals((s) => ({ ...s, [k]: v }));

export function Reset({ p, k, fmt = (x) => x }) {
  return <span>default {fmt(p.defs[k])}{p.vals[k] !== p.defs[k] && <> · <button type="button" className="gp-link" onClick={() => set(p, k, p.defs[k])}>reset</button></>}</span>;
}

export function SliderRow({ p, k, lk, label, help, unit = '%' }) {
  const [lo, hi] = p.limits[lk];
  return (
    <div className={`gp-row ${isChanged(p, k) ? 'changed' : ''}`}>
      <label className="gp-lab" htmlFor={`gp-${k}`}><b>{label}</b><small>{help} (allowed {lo}–{hi}{unit})</small></label>
      <div className="gp-ctl">
        <div className="gp-val"><b>{p.vals[k]}{unit}</b><Reset p={p} k={k} fmt={(x) => `${x}${unit}`} /></div>
        <input id={`gp-${k}`} type="range" min={lo} max={hi} step="1" value={p.vals[k]} onChange={(e) => set(p, k, Number(e.target.value))} />
      </div>
    </div>
  );
}

export function SwitchRow({ p, k, label, help, onText = 'On', offText = 'Off', disabled = false }) {
  return (
    <div className={`gp-row ${isChanged(p, k) ? 'changed' : ''}`}>
      <div className="gp-lab"><b>{label}</b>{help && <small>{help}</small>}</div>
      <div className="gp-ctl">
        <label className="switch" style={{ justifySelf: 'end' }}><input type="checkbox" role="switch" checked={!!p.vals[k]} disabled={disabled} onChange={(e) => set(p, k, e.target.checked)} /><span></span><div>{p.vals[k] ? onText : offText}</div></label>
        {p.vals[k] !== p.defs[k] && <div className="gp-val" style={{ justifyContent: 'flex-end' }}><Reset p={p} k={k} fmt={(x) => (x ? onText : offText)} /></div>}
      </div>
    </div>
  );
}

export function ChoiceRow({ p, k, label, help, options }) {
  const text = (v) => (options.find(([o]) => o === v) || [])[1];
  return (
    <div className={`gp-row ${isChanged(p, k) ? 'changed' : ''}`}>
      <label className="gp-lab" htmlFor={`gp-${k}`}><b>{label}</b>{help && <small>{help}</small>}</label>
      <div className="gp-ctl">
        <div className="input-wrap"><select id={`gp-${k}`} value={p.vals[k]} onChange={(e) => set(p, k, typeof p.defs[k] === 'number' ? Number(e.target.value) : e.target.value)}>{options.map(([v, t]) => <option key={v} value={v}>{t}</option>)}</select></div>
        {p.vals[k] !== p.defs[k] && <div className="gp-val"><Reset p={p} k={k} fmt={(x) => String(text(x) || x).split(':')[0]} /></div>}
      </div>
    </div>
  );
}

export function Card({ title, sub, children, id }) {
  return <section className="clay gp-card" id={id}><h3>{title}</h3>{sub && <p className="muted small" style={{ margin: 0 }}>{sub}</p>}<div>{children}</div></section>;
}
