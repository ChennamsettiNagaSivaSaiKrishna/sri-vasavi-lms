import { useState } from 'react';
import { MODES, MODE_ORDER, ALLOW_KEY } from '../utils/proctorModes.js';
import { ChoiceRow, SliderRow, SwitchRow } from './SettingRows.jsx';

// Global Parameters → Exams & proctoring, part 1: which proctoring choices faculty are offered on a quiz (and the one a new quiz starts with).
export function ProctorModes({ p }) {
  const { vals, setVals } = p;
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
    <>
      <div className="gp-modes">
        {MODE_ORDER.map((m) => (
          <div key={m} className={`gp-mode ${on(m) ? 'on' : ''}`}>
            <div><b>{MODES[m].label}</b><label className="switch"><input type="checkbox" role="switch" aria-label={`Offer ${MODES[m].label}`} checked={on(m)} onChange={() => toggle(m)} /><span></span></label></div>
            <small className="muted">{MODES[m].what}</small>
          </div>
        ))}
      </div>
      <small className="muted">A quiz that already uses a choice you switch off keeps working until its faculty member changes it.</small>
      {msg && <small className="hint warn" style={{ display: 'block' }}>{msg}</small>}
      <ChoiceRow p={p} k="proctorDefaultMode" label="Chosen for a new quiz" help="Faculty can change it on each quiz." options={offered.map((m) => [m, MODES[m].label])} />
    </>
  );
}

const CHECKS = [
  { key: 'None', ico: '🙈', name: 'No face in view', short: 'Leaving the seat or moving out of the picture', lasts: 'A short look down or a blink is ignored: it counts only if it lasts this long.', secs: [3, 30] },
  { key: 'Multi', ico: '👥', name: 'More than one face', short: 'Someone else in the picture', lasts: 'Someone walking past is ignored: it counts only if they stay in view this long.', secs: [2, 30] },
  { key: 'Away', ico: '↪', name: 'Looking away from the screen', short: 'Head turned away (reading elsewhere, talking to someone)', lasts: 'How long the head must stay turned before it counts.', secs: [3, 30], deg: [20, 70] },
  { key: 'Phone', ico: '📱', name: 'Phone in view', short: 'A phone held up or in a hand. Adds a one-time 4.6 MB download per device (from a free public copy, not your server)', lasts: 'It counts only if the phone stays in view this long. A phone under the desk cannot be seen.', secs: [1, 30], conf: [25, 80] },
];

// part 4: the on-device camera checks, each opened to tune it
export function FaceChecks({ p }) {
  const { vals, setVals } = p;
  return (
    <div style={{ display: 'grid', gap: 10 }}>
      {CHECKS.map((c) => {
        const on = !!vals[`proctorFace${c.key}`];
        const dirty = Object.keys(vals).some((k) => k.startsWith(`proctorFace${c.key}`) && vals[k] !== p.saved[k]);
        return (
          <details key={c.key} className="gp-check">
            <summary>
              <span><span aria-hidden="true">{c.ico}</span> <b>{c.name}</b> {dirty && <span className="gp-dot" style={{ display: 'inline-block' }} title="Changed" />}<br /><small className="muted">{c.short}</small></span>
              <span style={{ display: 'flex', gap: 8, alignItems: 'center' }}><span className={`chip ${on ? 'chip-green' : ''}`}>{on ? 'On' : 'Off'}</span>
                <label className="switch" onClick={(e) => e.stopPropagation()}><input type="checkbox" role="switch" aria-label={c.name} checked={on} onChange={(e) => setVals((s) => ({ ...s, [`proctorFace${c.key}`]: e.target.checked }))} /><span></span></label></span>
            </summary>
            <div className="gp-body">
              {!on ? <p className="muted small" style={{ padding: '4px 0 10px' }}>Switched off: this check does not run.</p> : <>
                {c.deg && <SliderRow p={p} k="proctorFaceAwayDeg" lk="proctor_face_away_deg" label="Turn angle that counts" help="The head turned further than this from facing the screen. Students glance at question papers: keep it generous." unit="°" />}
                {c.conf && <SliderRow p={p} k="proctorFacePhoneConf" lk="proctor_face_phone_conf" label="Sensitivity: how sure the detector must be" help="Lower finds more phones but may mistake a calculator or remote; higher is stricter and may miss small ones." />}
                <SliderRow p={p} k={`proctorFace${c.key}Sec`} lk={`proctor_face_${c.key.toLowerCase()}_sec`} label="Counts only if it lasts" help={c.lasts} unit=" s" />
                <SwitchRow p={p} k={`proctorFace${c.key}Tell`} label="Tell the student on screen (Full proctoring)" help="Warnings only quizzes always show the warning." onText="Yes" offText="No" />
              </>}
            </div>
          </details>
        );
      })}
    </div>
  );
}
