import { useEffect, useRef, useState } from 'react';
import { backgroundCss } from '../utils/avatar3d.js';

// The editor's live 3D preview: the head turns towards the pointer. Holds exactly one WebGL context and releases it when closed.
export default function ClayAvatarLive({ config }) {
  const host = useRef(null), ctl = useRef(null), latest = useRef(config);
  const [state, setState] = useState('loading'); // loading | ok | nogl
  latest.current = config;

  useEffect(() => {
    let dead = false;
    import('../three/clayAvatar.js').then((m) => {
      if (dead) return;
      const c = m.mountLive(host.current, latest.current);
      if (c) { ctl.current = c; setState('ok'); } else setState('nogl');
    }).catch(() => { if (!dead) setState('nogl'); });
    return () => { dead = true; ctl.current?.destroy(); ctl.current = null; };
  }, []);
  useEffect(() => { ctl.current?.setConfig(config); }, [config]);

  return (
    <div className="clay-live" style={{ background: backgroundCss(config.bg) }} role="img" aria-label="Live 3D preview of your avatar">
      <div ref={host} className="clay-live-host" />
      {state === 'loading' && <span className="clay-live-note">Loading 3D…</span>}
      {state === 'nogl' && <span className="clay-live-note">3D preview needs WebGL, which this browser does not offer. You can still pick one of the preset avatars.</span>}
    </div>
  );
}
