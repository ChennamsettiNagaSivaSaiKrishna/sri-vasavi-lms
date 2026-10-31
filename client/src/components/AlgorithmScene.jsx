import { useEffect } from 'react';

// Computer-science drawing board behind the sign-in card: a binary tree whose nodes light up in traversal order, a flowchart, a graph,
// logic gates, a clock signal, array cells and notation, on a dotted sheet. Every piece sits at its own depth (--d) and slides against the
// pointer through the custom properties --mx / --my that useSceneParallax keeps on the wrapper, so the scene itself never re-renders.

const lit = (i, step = 0.8) => ({ animationDelay: `${((i * step) % 7).toFixed(1)}s`, fill: 'var(--bg)' });

const TREE = [[110, 20, 8], [55, 66, 3], [165, 66, 10], [28, 114, 1], [82, 114, 6], [138, 114, 9], [192, 114, 14]];
const TREE_EDGES = [[0, 1], [0, 2], [1, 3], [1, 4], [2, 5], [2, 6]];
const GRAPH = [[40, 30], [120, 20], [190, 60], [90, 100], [160, 130], [30, 124]];
const GRAPH_EDGES = [[0, 1], [1, 2], [0, 3], [1, 3], [3, 4], [2, 4], [3, 5], [0, 5]];

let wave = 'M0 40'; { let x = 0, hi = false; for (const l of [26, 40, 18, 52, 30, 22, 44, 28]) { wave += `V${hi ? 40 : 10}H${x + l}`; x += l; hi = !hi; } }

const SHAPES = {
  tree: ['0 0 220 140', <>{TREE_EDGES.map(([a, b]) => <path key={`${a}${b}`} d={`M${TREE[a][0]} ${TREE[a][1]}L${TREE[b][0]} ${TREE[b][1]}`} />)}{TREE.map(([x, y, v], i) => <g key={i}><circle className="al-lit" cx={x} cy={y} r="14" style={lit(i)} /><text x={x} y={y + 4} textAnchor="middle">{v}</text></g>)}</>],
  flow: ['0 0 170 218', <><rect x="30" y="4" width="100" height="30" rx="15" /><text x="80" y="23" textAnchor="middle">start</text><path d="M80 34V52" /><rect x="30" y="52" width="100" height="32" rx="4" /><text x="80" y="72" textAnchor="middle">i = 0</text><path d="M80 84V102" /><path d="M80 102 130 132 80 162 30 132z" /><text x="80" y="136" textAnchor="middle">i &lt; n ?</text><path d="M130 132H156V68H130" /><text x="144" y="126" style={{ fontSize: 9 }}>yes</text><path d="M80 162V184" /><text x="90" y="178" style={{ fontSize: 9 }}>no</text><rect x="30" y="184" width="100" height="30" rx="15" /><text x="80" y="203" textAnchor="middle">end</text></>],
  graph: ['0 0 220 150', <>{GRAPH_EDGES.map(([a, b]) => <path key={`${a}${b}`} d={`M${GRAPH[a][0]} ${GRAPH[a][1]}L${GRAPH[b][0]} ${GRAPH[b][1]}`} />)}{GRAPH.map(([x, y], i) => <g key={i}><circle cx={x} cy={y} r="11" style={{ fill: 'var(--bg)' }} /><text x={x} y={y + 4} textAnchor="middle">{'ABCDEF'[i]}</text></g>)}</>],
  and: ['0 0 100 68', <><path d="M26 10H54a24 24 0 0 1 0 48H26z" /><path d="M4 24H26M4 44H26M78 34H98" /><text x="46" y="38" textAnchor="middle">&amp;</text></>],
  or: ['0 0 100 68', <><path d="M20 10Q46 34 20 58 64 58 80 34 64 10 20 10z" /><path d="M4 24H25M4 44H25M80 34H98" /><text x="52" y="38" textAnchor="middle">≥1</text></>],
  not: ['0 0 100 68', <><path d="M26 10V58L70 34z" /><circle cx="75" cy="34" r="5" /><path d="M4 34H26M80 34H98" /></>],
  clock: ['0 0 280 50', <path d={wave} />],
};

const CELLS = [3, 1, 4, 1, 5, 9];

// x / y in % of the screen, w in vmin-ish units, d = depth (bigger slides more), nm = hidden on phones, far = small and soft.
const BACK = [
  { s: 'tree', x: 14, y: 22, w: 24, d: 0.7 }, { s: 'flow', x: 90, y: 40, w: 15, d: 0.8, nm: 1 }, { s: 'and', x: 90, y: 86, w: 11, d: 0.9 }, { s: 'or', x: 76, y: 92, w: 10, d: 0.6, nm: 1 }, { s: 'not', x: 10, y: 84, w: 9, d: 0.8, nm: 1 },
  { s: 'clock', x: 30, y: 92, w: 20, d: 0.5, far: 1, nm: 1 }, { s: 'graph', x: 84, y: 12, w: 15, d: 0.9, nm: 1 }, { cells: 1, x: 22, y: 62, d: 1.0, nm: 1 },
  { mono: '01101001 01010110', x: 50, y: 7, d: 0.6, nm: 1 }, { tag: 'O(n log n)', x: 66, y: 10, d: 0.9, nm: 1 }, { tag: 'while (true) { learn(); }', x: 8, y: 48, d: 1.1, nm: 1 }, { mono: '{ }', x: 94, y: 66, d: 0.7, nm: 1 },
];
const FRONT = [{ s: 'and', x: 4, y: 94, w: 14, d: 1.5 }, { s: 'not', x: 97, y: 6, w: 9, d: 1.4, nm: 1 }];

function Item({ o, i }) {
  const style = { '--x': `${o.x}%`, '--y': `${o.y}%`, '--d': o.d, '--bt': `${5.5 + ((i * 1.7) % 4)}s`, '--bd': `-${(i * 1.3) % 6}s` };
  let body;
  if (o.s) { const [vb, shapes] = SHAPES[o.s]; style['--w'] = o.w; body = <svg viewBox={vb}>{shapes}</svg>; }
  else if (o.tag) body = <span className="al-tag">{o.tag}</span>;
  else if (o.mono) body = <span className="al-mono">{o.mono}</span>;
  else body = <div className="al-arr">{CELLS.map((v, k) => <span key={k} data-i={k}>{v}</span>)}</div>;
  return <div className={`al-it${o.far ? ' far' : ''}${o.nm ? ' nm' : ''}${o.s ? ' sv' : ''}`} style={style}><span className="al-bob">{body}</span></div>;
}

export function AlgorithmBack() {
  return (
    <div className="al-scene" aria-hidden="true">
      <div className="al-layer" style={{ '--d': 0.12 }}><div className="al-dots" /></div>
      {BACK.map((o, i) => <Item key={i} o={o} i={i} />)}
    </div>
  );
}

export function AlgorithmFront() {
  return <div className="al-scene front" aria-hidden="true">{FRONT.map((o, i) => <Item key={i} o={o} i={i + 20} />)}</div>;
}

// Eases the pointer position into --mx / --my (-1..1) on the wrapper. With no pointer (touch, or idle for a moment) the scene drifts on its own.
export function useSceneParallax(ref) {
  useEffect(() => {
    const el = ref.current;
    if (!el || matchMedia('(prefers-reduced-motion: reduce)').matches) return undefined;
    let tx = 0, ty = 0, mx = 0, my = 0, lastMove = -1e9, raf = 0;
    const onMove = (e) => { if (e.pointerType === 'touch') return; tx = (e.clientX / innerWidth) * 2 - 1; ty = (e.clientY / innerHeight) * 2 - 1; lastMove = performance.now(); };
    const tick = (t) => {
      if (t - lastMove > 2500) { tx = Math.sin(t / 4200) * 0.7; ty = Math.cos(t / 5300) * 0.5; }
      mx += (tx - mx) * 0.07; my += (ty - my) * 0.07;
      el.style.setProperty('--mx', mx.toFixed(3)); el.style.setProperty('--my', my.toFixed(3));
      raf = requestAnimationFrame(tick);
    };
    addEventListener('pointermove', onMove);
    raf = requestAnimationFrame(tick);
    return () => { removeEventListener('pointermove', onMove); cancelAnimationFrame(raf); };
  }, [ref]);
}
