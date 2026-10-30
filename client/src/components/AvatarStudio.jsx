import { useMemo, useState } from 'react';
import Icon from './Icon.jsx';
import ClayAvatarLive from './ClayAvatarLive.jsx';
import { BACKGROUNDS, DEFAULT_3D, GLASSES, HAIR_COLORS, HAIR_STYLES, MOUTHS, OUTFITS, SKINS, decode3d, encode3d, randomCharacter } from '../utils/avatar3d.js';

const GROUPS = [
  ['Skin', 'skin', SKINS.map((c, i) => [i, c]), true],
  ['Hair style', 'hairStyle', HAIR_STYLES],
  ['Hair colour', 'hair', HAIR_COLORS.map((c, i) => [i, c]), true],
  ['Mouth', 'mouth', MOUTHS],
  ['Glasses', 'glasses', GLASSES],
  ['Outfit', 'outfit', OUTFITS.map((c, i) => [i, c]), true],
  ['Background', 'bg', BACKGROUNDS.map((b, i) => [i, b[1]]), true],
];

// Build-your-own 3D clay character. `saved` is the avatar code stored on the profile; onSave receives the new code.
export default function AvatarStudio({ saved, onSave }) {
  const [cfg, setCfg] = useState(() => decode3d(saved) || DEFAULT_3D);
  const [busy, setBusy] = useState(false);
  const code = useMemo(() => encode3d(cfg), [cfg]);
  const set = (k, v) => setCfg((c) => ({ ...c, [k]: v }));
  const save = async () => { setBusy(true); try { await onSave(code); } finally { setBusy(false); } };

  return (
    <div className="studio">
      <ClayAvatarLive config={cfg} />
      <div className="studio-controls">
        {GROUPS.map(([label, key, opts, swatch]) => (
          <div className="studio-row" key={key}>
            <span className="studio-label">{label}</span>
            <div className="studio-opts" role="group" aria-label={label}>
              {opts.map(([v, l]) => (swatch
                ? <button type="button" key={v} className={`sw ${cfg[key] === v ? 'on' : ''}`} style={{ background: l }} aria-pressed={cfg[key] === v} aria-label={`${label} ${v + 1}`} onClick={() => set(key, v)} />
                : <button type="button" key={v} className={cfg[key] === v ? 'on' : ''} aria-pressed={cfg[key] === v} onClick={() => set(key, v)}>{l}</button>))}
            </div>
          </div>
        ))}
        <div className="row gap" style={{ flexWrap: 'wrap', marginTop: 4 }}>
          <button type="button" className="btn btn-sm" onClick={() => setCfg(randomCharacter())}><Icon name="sparkles" /> Randomise</button>
          <button type="button" className="btn btn-primary" disabled={busy || code === saved} onClick={save}><Icon name="save" /> {code === saved ? 'Saved as your avatar' : 'Use this avatar'}</button>
        </div>
      </div>
    </div>
  );
}
