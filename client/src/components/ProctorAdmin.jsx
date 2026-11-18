import { useState } from 'react';
import { MODES, MODE_ORDER, ALLOW_KEY } from '../utils/proctorModes.js';

// Global Parameters → Proctoring: which proctoring choices faculty are offered on a quiz (and the one a new quiz starts with), and the on-device face checks.
export function ProctorModes({ vals, setVals }) {
  const [msg, setMsg] = useState('');
  const on = (m) => !!vals[ALLOW_KEY[m]];
  const offered = MODE_ORDER.filter(on);
  const toggle = (m) => {
    if (on(m) && offered.length === 1) { setMsg('At least one choice must stay on, so faculty always have something to pick.'); return; }
    setMsg('');
    setVals((v) => {
      const next = { ...v, [ALLOW_KEY[m]]: !v[ALLOW_KEY[m]] };
      const left = MODE_ORDER.filter((x) => next[ALLOW_KEY[x]]);
      if (!left.includes(next.proctorDefaultMode)) next.proctorDefaultMode = left.includes('full') ? 'full' : left[0]; // the default must be one of the choices that are on
      return next;
    });
  };
  return (
    <div className="field" style={{ gap: 8 }}>
      <span>Proctoring choices for faculty</span>
      <small className="muted">Switch a choice off and it disappears from the Proctoring list on every quiz form. A quiz that already uses a choice you switch off keeps working until its faculty member changes it.</small>
      {MODE_ORDER.map((m) => (
        <label key={m} className="switch" style={{ alignItems: 'flex-start' }}>
          <input type="checkbox" role="switch" checked={on(m)} onChange={() => toggle(m)} /><span></span>
          <div><b>{MODES[m].label}</b>: {on(m) ? 'offered' : 'hidden'}<br /><small className="muted">{MODES[m].what}</small></div>
        </label>
      ))}
      {msg && <small className="hint warn">{msg}</small>}
      <label className="field"><span>Chosen for a new quiz</span><div className="input-wrap"><select value={vals.proctorDefaultMode} onChange={(e) => setVals((v) => ({ ...v, proctorDefaultMode: e.target.value }))}>{offered.map((m) => <option key={m} value={m}>{MODES[m].label}</option>)}</select></div></label>
    </div>
  );
}

const CHECKS = [
  { key: 'None', name: 'No face in view', desc: 'The camera does not see a face. A short look down or a blink is ignored: it counts only if it lasts the number of seconds below.', secs: [3, 30], tell: 'proctorFaceNoneTell' },
  { key: 'Multi', name: 'More than one face', desc: 'Another person is in the camera view. Someone walking past is ignored: it counts only if they stay in view the number of seconds below.', secs: [2, 30], tell: 'proctorFaceMultiTell' },
  { key: 'Away', name: 'Looking away from the screen', desc: 'The head is turned away (reading elsewhere, talking to someone). Students often glance at a question paper, so keep the angle generous.', secs: [3, 30], deg: [20, 70], tell: 'proctorFaceAwayTell' },
];

export function FaceChecks({ vals, setVals }) {
  const set = (k, v) => setVals((s) => ({ ...s, [k]: v }));
  return (
    <div className="field" style={{ gap: 10 }}>
      <b>Face checks during a quiz</b>
      <small className="muted">The camera is read on the student's own phone or laptop, once a second. No video is sent anywhere: only a flagged moment is kept (with a photo, within the photo limit above), and only on quizzes with Full proctoring. On Warnings only quizzes the student is warned and nothing is kept.</small>
      {CHECKS.map((c) => {
        const on = !!vals[`proctorFace${c.key}`];
        return (
          <div key={c.key} className="pa-check" style={{ display: 'grid', gap: 8, padding: 12, border: '1px solid var(--line)', borderRadius: 16 }}>
            <label className="switch" style={{ alignItems: 'flex-start' }}><input type="checkbox" role="switch" checked={on} onChange={(e) => set(`proctorFace${c.key}`, e.target.checked)} /><span></span><div><b>{c.name}</b>: {on ? 'On' : 'Off'}<br /><small className="muted">{c.desc}</small></div></label>
            {on && <>
              {c.deg && <label className="field"><span>Turn angle that counts: <b>{vals.proctorFaceAwayDeg}°</b></span><input type="range" min={c.deg[0]} max={c.deg[1]} step="1" value={vals.proctorFaceAwayDeg} onChange={(e) => set('proctorFaceAwayDeg', Number(e.target.value))} /><small className="muted">The head turned further than this from facing the screen (allowed {c.deg[0]}–{c.deg[1]}°).</small></label>}
              <label className="field"><span>Counts only if it lasts: <b>{vals[`proctorFace${c.key}Sec`]} s</b></span><input type="range" min={c.secs[0]} max={c.secs[1]} step="1" value={vals[`proctorFace${c.key}Sec`]} onChange={(e) => set(`proctorFace${c.key}Sec`, Number(e.target.value))} /><small className="muted">Lower is stricter and flags more; higher is more forgiving (allowed {c.secs[0]}–{c.secs[1]} s).</small></label>
              <label className="switch"><input type="checkbox" role="switch" checked={!!vals[c.tell]} onChange={(e) => set(c.tell, e.target.checked)} /><span></span> Tell the student on screen (Full proctoring): <b>{vals[c.tell] ? 'Yes' : 'No'}</b></label>
            </>}
          </div>
        );
      })}
      <small className="muted">Warnings only quizzes always show the warning, whatever the "Tell the student" switches say.</small>
    </div>
  );
}
