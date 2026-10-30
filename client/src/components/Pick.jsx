// A labelled dropdown in the app's neumorphic input style. Options are passed as children, so it works for plain lists and grouped ones.
// `hint` explains what to do when the list is empty or locked; `warn` tints it.
export default function Pick({ label, value, onChange, children, disabled, required, hint, warn, className = '' }) {
  return (
    <label className={`field ${className}`}>
      <span>{label}</span>
      <div className="input-wrap"><select value={value} onChange={(e) => onChange(e.target.value)} disabled={disabled} required={required}>{children}</select></div>
      {hint && <small className={`hint ${warn ? 'warn' : ''}`}>{hint}</small>}
    </label>
  );
}
