import { useEffect, useState } from 'react';
import { backgroundCss, decode3d } from '../utils/avatar3d.js';

// Clay-style avatars drawn in SVG (radial gradients + soft highlights).
const AV = {
  scholar: { bg: ['#ffd9a8', '#f29a3a'], shirt: '#5b4bc4', acc: `<path d="M22 30 50 18l28 12-28 12z" fill="#2a2140"/><path d="M34 36v9c0 4 7 7 16 7s16-3 16-7v-9" fill="#3b2f7a"/><path d="M76 31v14" stroke="#f2c14e" stroke-width="2.5"/><circle cx="76" cy="47" r="3" fill="#f2c14e"/>` },
  engineer: { bg: ['#c9f0e4', '#3fae8c'], shirt: '#f08a24', acc: `<path d="M27 40a23 21 0 0 1 46 0z" fill="#f6c343"/><rect x="23" y="38" width="54" height="6" rx="3" fill="#e0a92f"/><rect x="46" y="22" width="8" height="16" rx="3" fill="#f9d977"/>` },
  scientist: { bg: ['#dcd5ff', '#7b68ee'], shirt: '#f5f3ff', acc: `<path d="M30 40c2-14 38-14 40 0" fill="#3a2a2a"/><rect x="33" y="48" width="14" height="9" rx="4" fill="#bfe9ff" stroke="#2a2140" stroke-width="2"/><rect x="53" y="48" width="14" height="9" rx="4" fill="#bfe9ff" stroke="#2a2140" stroke-width="2"/><path d="M47 52h6" stroke="#2a2140" stroke-width="2"/>` },
  coder: { bg: ['#ffd3e2', '#e8638f'], shirt: '#2a2140', acc: `<path d="M30 41c1-15 39-15 40 0" fill="#2d1b14"/><path d="M27 55a23 23 0 0 1 46 0" fill="none" stroke="#2a2140" stroke-width="4"/><rect x="22" y="50" width="9" height="14" rx="4" fill="#5b4bc4"/><rect x="69" y="50" width="9" height="14" rx="4" fill="#5b4bc4"/>` },
};
export const AVATARS = ['scholar', 'engineer', 'scientist', 'coder'];

function Preset({ kind }) {
  const key = AV[kind] ? kind : 'scholar';
  const a = AV[key];
  const id = `av-${key}`;
  const inner = `<defs>
    <radialGradient id="${id}-bg" cx="35%" cy="28%" r="80%"><stop offset="0" stop-color="${a.bg[0]}"/><stop offset="1" stop-color="${a.bg[1]}"/></radialGradient>
    <radialGradient id="${id}-sk" cx="38%" cy="30%" r="75%"><stop offset="0" stop-color="#f6c9a3"/><stop offset="1" stop-color="#c98a5f"/></radialGradient>
    <radialGradient id="av-hl" cx="50%" cy="50%" r="50%"><stop offset="0" stop-color="#fff" stop-opacity=".7"/><stop offset="1" stop-color="#fff" stop-opacity="0"/></radialGradient></defs>
    <circle cx="50" cy="50" r="48" fill="url(#${id}-bg)"/>
    <path d="M20 96c2-18 14-26 30-26s28 8 30 26" fill="${a.shirt}"/>
    <rect x="43" y="62" width="14" height="12" rx="6" fill="url(#${id}-sk)"/>
    <ellipse cx="50" cy="50" rx="20" ry="22" fill="url(#${id}-sk)"/>
    <ellipse cx="42" cy="51" rx="2.2" ry="2.8" fill="#2a2140"/><ellipse cx="58" cy="51" rx="2.2" ry="2.8" fill="#2a2140"/>
    <path d="M44 61q6 4 12 0" stroke="#8a3b2a" stroke-width="2" fill="none" stroke-linecap="round"/>
    <ellipse cx="37" cy="58" rx="3.5" ry="2" fill="#f08a8a" opacity=".45"/><ellipse cx="63" cy="58" rx="3.5" ry="2" fill="#f08a8a" opacity=".45"/>
    ${a.acc}
    <ellipse cx="38" cy="30" rx="16" ry="10" fill="url(#av-hl)"/>`;
  return <svg className="avatar-svg" viewBox="0 0 100 100" aria-hidden="true" dangerouslySetInnerHTML={{ __html: inner }} />;
}

// A saved 3D character shown as a still picture. The picture is drawn once per distinct character by a shared offscreen renderer
// (the three.js chunk is fetched on first use), so a screen with several avatars never runs more than one WebGL context.
// The gradient circle appears at once; devices without WebGL get the preset drawing instead.
function Still({ code, cfg }) {
  const [url, setUrl] = useState(null);
  useEffect(() => {
    let live = true;
    setUrl(null);
    import('../three/clayAvatar.js').then((m) => m.renderStill(code, cfg)).then((u) => { if (live) setUrl(u || 'none'); }).catch(() => { if (live) setUrl('none'); });
    return () => { live = false; };
  }, [code]); // eslint-disable-line react-hooks/exhaustive-deps
  if (url === 'none') return <Preset kind="scholar" />;
  return <span className="avatar-3d" style={{ background: backgroundCss(cfg.bg) }} aria-hidden="true">{url && <img src={url} alt="" draggable="false" />}</span>;
}

// kind: a preset name or a 3D clay code (see utils/avatar3d.js)
export default function Avatar({ kind = 'scholar' }) {
  const cfg = decode3d(kind);
  return cfg ? <Still code={kind} cfg={cfg} /> : <Preset kind={kind} />;
}
