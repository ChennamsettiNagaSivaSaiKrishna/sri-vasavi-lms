import '../styles/loader.css';

// The college bus loader. variant: 'screen' (whole viewport, used while the app starts), 'page' (a screen or route that is loading),
// or inline / variant="inline" (a small strip for a list or card). It fades in after a beat so quick loads never flash it.
const HILLS = [50, 72, 40, 64, 56, 44];

export default function Loader({ label = 'Loading…', variant = 'page', inline = false }) {
  const v = inline ? 'inline' : variant;
  return (
    <div className={`ld ld-${v}`} role="status" aria-live="polite">
      <div className="ld-scene" aria-hidden="true">
        {v !== 'inline' && (
          <>
            <span className="ld-sun" />
            <div className="ld-far">{[...HILLS, ...HILLS].map((h, i) => <i key={i} style={{ '--h': `${h}px` }} />)}</div>
            <div className="ld-near">{Array.from({ length: 8 }, (_, i) => <i key={i} />)}</div>
          </>
        )}
        <div className="ld-road" />
        <span className="ld-speed" style={{ '--b': '34px', '--w': '26px' }} />
        <span className="ld-speed" style={{ '--b': '22px', '--w': '18px', animationDelay: '.2s' }} />
        <span className="ld-speed" style={{ '--b': '46px', '--w': '14px', animationDelay: '.4s' }} />
        <svg className="ld-bus" viewBox="0 0 180 90">
          <path d="M8 18c0-8 6-12 14-12h126c10 0 16 6 20 16l8 26v22c0 4-3 6-6 6H12c-3 0-4-2-4-6Z" fill="#f4c430" />
          <path d="M8 56h168v14c0 4-3 6-6 6H12c-3 0-4-2-4-6Z" fill="#d9a441" />
          <g fill="#bfe6ff" stroke="#2b2266" strokeWidth="2">
            <rect x="18" y="16" width="24" height="22" rx="3" /><rect x="48" y="16" width="24" height="22" rx="3" /><rect x="78" y="16" width="24" height="22" rx="3" /><rect x="108" y="16" width="24" height="22" rx="3" />
            <path d="M140 16h12c5 0 9 3 11 8l5 14h-28Z" />
          </g>
          <g fill="#2a2140"><circle cx="30" cy="30" r="5" /><circle cx="60" cy="30" r="5" /><circle cx="120" cy="30" r="5" /></g>
          <g fill="#2b2266"><path d="M25 28h10l-5-3Z" /><path d="M55 28h10l-5-3Z" /><path d="M115 28h10l-5-3Z" /></g>
          <text x="58" y="52" fontFamily="Plus Jakarta Sans, sans-serif" fontWeight="800" fontSize="10" fill="#2b2266" letterSpacing="1">SRI VASAVI</text>
          <rect x="166" y="46" width="8" height="6" rx="2" fill="#fff8d0" /><rect x="8" y="46" width="6" height="6" rx="2" fill="#e5484d" />
          <g className="ld-wheel"><circle cx="42" cy="76" r="12" fill="#2a2140" /><circle cx="42" cy="76" r="5" fill="#c9c3db" /><path d="M42 66v20M32 76h20" stroke="#c9c3db" strokeWidth="2" /></g>
          <g className="ld-wheel"><circle cx="140" cy="76" r="12" fill="#2a2140" /><circle cx="140" cy="76" r="5" fill="#c9c3db" /><path d="M140 66v20M130 76h20" stroke="#c9c3db" strokeWidth="2" /></g>
        </svg>
      </div>
      <p className="ld-label">{label}</p>
    </div>
  );
}
