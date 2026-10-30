// The 3D clay avatar: one builder shared by the live editor preview (a canvas that follows the pointer) and the still-image renderer
// that produces the small avatars in the sidebar, leaderboard and profile header. Loaded on demand (see components/Avatar.jsx).
import * as THREE from 'three';
import { SKINS, HAIR_COLORS, OUTFITS } from '../utils/avatar3d.js';

const mix = (hex, to, t) => { const a = parseInt(hex.slice(1), 16), b = parseInt(to.slice(1), 16); const c = (s) => Math.round(((a >> s) & 255) * (1 - t) + ((b >> s) & 255) * t); return `#${[16, 8, 0].map((s) => c(s).toString(16).padStart(2, '0')).join('')}`; };
const darken = (h, t) => mix(h, '#000000', t);

const clay = (color, rough = 0.55) => new THREE.MeshPhysicalMaterial({ color, roughness: rough, clearcoat: 0.12, clearcoatRoughness: 0.6 });
const mesh = (geo, mat, pos = [0, 0, 0], scale = [1, 1, 1], rot = [0, 0, 0]) => { const m = new THREE.Mesh(geo, mat); m.position.set(...pos); m.scale.set(...scale); m.rotation.set(...rot); return m; };
const sph = (r) => new THREE.SphereGeometry(r, 40, 28);

function dispose(obj) { obj.traverse((o) => { o.geometry?.dispose(); o.material?.dispose(); }); }

// Scene, lights, camera and a build(config) that replaces the character.
function createStage() {
  const scene = new THREE.Scene();
  const cam = new THREE.PerspectiveCamera(30, 1, 0.1, 50);
  cam.position.set(0, 0, 8.6);
  scene.add(new THREE.HemisphereLight(0xffffff, 0xd6c8ff, 1.15));
  const key = new THREE.DirectionalLight(0xfff0dc, 2.4); key.position.set(3, 4, 5); scene.add(key);
  const rim = new THREE.DirectionalLight(0x9a86ff, 1.2); rim.position.set(-4, 2, -3); scene.add(rim);
  const root = new THREE.Group(); scene.add(root);
  let avatar = null;

  function build(c) {
    if (avatar) { root.remove(avatar); dispose(avatar); }
    const skin = SKINS[c.skin], hair = HAIR_COLORS[c.hair], out = OUTFITS[c.outfit];
    const g = new THREE.Group(); avatar = g; root.add(g);
    const skinM = clay(skin), hairM = clay(hair, 0.7), outM = clay(out, 0.6), dark = clay('#2a2140', 0.3), white = clay('#ffffff', 0.35);
    const head = new THREE.Group(); head.position.y = 0.25; g.add(head); g.userData.head = head;
    head.add(mesh(sph(1), skinM, [0, 0, 0], [1, 1.1, 1]));
    for (const x of [-1, 1]) head.add(mesh(sph(0.17), skinM, [x * 1.0, 0, 0], [0.55, 1, 0.8]));
    head.add(mesh(sph(0.12), clay(darken(skin, 0.08)), [0, -0.1, 0.99], [1, 0.9, 0.8]));
    for (const x of [-1, 1]) {
      head.add(mesh(sph(0.15), white, [x * 0.36, 0.1, 0.9], [1, 1.15, 0.5]));
      head.add(mesh(sph(0.085), dark, [x * 0.36, 0.08, 0.96], [1, 1, 0.5]));
      head.add(mesh(sph(0.026), white, [x * 0.34, 0.13, 1.0], [1, 1, 0.5]));
      head.add(mesh(new THREE.CapsuleGeometry(0.03, 0.2, 6, 12), clay(darken(hair, 0.1), 0.7), [x * 0.36, 0.42, 0.9], [1, 1, 0.8], [0, 0, Math.PI / 2 + x * 0.08]));
      head.add(mesh(sph(0.1), new THREE.MeshBasicMaterial({ color: '#ff7a7a', transparent: true, opacity: 0.28 }), [x * 0.62, -0.2, 0.74], [1, 0.7, 0.3], [0, x * 0.7, 0]));
    }
    // mouth: an arc of a torus, centred below the nose
    const [r, a, tube, mc] = { smile: [0.2, Math.PI, 0.032, '#8a3b3b'], grin: [0.22, Math.PI, 0.075, '#8a3b3b'], calm: [0.6, 0.55, 0.03, '#8a3b3b'] }[c.mouth];
    head.add(mesh(new THREE.TorusGeometry(r, tube, 10, 32, a), clay(mc, 0.4), [0, -0.46 + r, 0.93], [1, 1, 0.8], [0, 0, -Math.PI / 2 - a / 2]));
    if (c.glasses !== 'none') {
      const sq = c.glasses === 'square', gm = clay('#2a2140', 0.3);
      for (const x of [-1, 1]) head.add(mesh(new THREE.TorusGeometry(0.27, 0.028, 8, sq ? 4 : 40), gm, [x * 0.36, 0.1, 0.99], sq ? [1.05, 0.85, 1] : [1, 1, 1], [0, 0, sq ? Math.PI / 4 : 0]));
      head.add(mesh(new THREE.BoxGeometry(0.16, 0.035, 0.035), gm, [0, 0.14, 1.0]));
    }
    // hair
    const cap = (rad, th, rot = [-0.3, 0, 0], pos = [0, 0, 0]) => mesh(new THREE.SphereGeometry(rad, 40, 28, 0, Math.PI * 2, 0, th), hairM, pos, [1, 1.1, 1.04], rot);
    const st = c.hairStyle;
    if (st === 'short' || st === 'bun' || st === 'long') head.add(cap(1.06, Math.PI * 0.46));
    if (st === 'side') { head.add(cap(1.07, Math.PI * 0.47, [-0.32, 0, 0.2], [0.05, 0, 0])); head.add(mesh(sph(0.3), hairM, [-0.62, 0.78, 0.55], [1.5, 0.7, 0.8], [0, 0, 0.5])); }
    if (st === 'buzz') head.add(cap(1.025, Math.PI * 0.4, [-0.2, 0, 0]));
    if (st === 'bun') head.add(mesh(sph(0.36), hairM, [0, 1.3, -0.1]));
    if (st === 'long') head.add(mesh(sph(1), hairM, [0, -0.25, -0.42], [1.08, 1.4, 0.72]));
    if (st === 'curly') [[-0.85, 0.7, 0.1], [-0.45, 1.05, 0.15], [0, 1.15, 0.15], [0.45, 1.05, 0.15], [0.85, 0.7, 0.1], [-1.0, 0.1, -0.1], [1.0, 0.1, -0.1], [-0.5, 0.9, -0.55], [0.5, 0.9, -0.55], [0, 0.8, -0.75], [-0.25, 0.85, 0.65], [0.25, 0.85, 0.65]].forEach((p) => head.add(mesh(sph(0.34), hairM, p)));
    // neck and shoulders
    g.add(mesh(new THREE.CylinderGeometry(0.3, 0.34, 0.9, 24), clay(darken(skin, 0.14)), [0, -0.85, 0]));
    g.add(mesh(sph(1), outM, [0, -1.62, -0.05], [1.4, 0.8, 0.8]));
    g.position.y = 0.25;
  }

  // look = { x, y } in -1..1 (where the head should turn), t = time in ms for the gentle float
  function pose(look, t) {
    if (!avatar) return;
    avatar.userData.head.rotation.y = look.x * 0.55; avatar.userData.head.rotation.x = look.y * 0.35;
    avatar.position.y = 0.25 + Math.sin(t / 700) * 0.035;
  }
  return { scene, cam, build, pose, dispose: () => { if (avatar) dispose(avatar); } };
}

const newRenderer = (opts) => {
  const r = new THREE.WebGLRenderer({ antialias: true, alpha: true, ...opts });
  r.setClearColor(0x000000, 0);
  return r;
};

export const webglAvailable = () => { try { const c = document.createElement('canvas'); return !!(c.getContext('webgl2') || c.getContext('webgl')); } catch { return false; } };

// ---- live preview: a canvas inside `container`; the head follows the pointer and floats a little ----------------------------
export function mountLive(container, config) {
  if (!webglAvailable()) return null;
  let renderer;
  try { renderer = newRenderer({}); } catch { return null; }
  renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
  const el = renderer.domElement; el.style.width = '100%'; el.style.height = '100%'; el.style.display = 'block'; el.setAttribute('aria-hidden', 'true');
  container.appendChild(el);
  const stage = createStage();
  stage.build(config);
  const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const target = { x: 0, y: 0 }, look = { x: 0, y: 0 };
  let raf = 0, visible = true, dead = false;

  const fit = () => { const w = container.clientWidth, h = container.clientHeight; if (w && h) renderer.setSize(w, h, false); };
  const ro = new ResizeObserver(fit); ro.observe(container); fit();
  const io = new IntersectionObserver(([e]) => { visible = e.isIntersecting; }); io.observe(container);
  const onMove = (e) => {
    if (reduce) return;
    const r = container.getBoundingClientRect();
    target.x = Math.max(-1, Math.min(1, (e.clientX - (r.left + r.width / 2)) / (innerWidth / 2)));
    target.y = Math.max(-1, Math.min(1, (e.clientY - (r.top + r.height / 2)) / (innerHeight / 2)));
  };
  addEventListener('pointermove', onMove, { passive: true });
  const draw = (t) => { look.x += (target.x - look.x) * 0.08; look.y += (target.y - look.y) * 0.08; stage.pose(look, reduce ? 0 : t); renderer.render(stage.scene, stage.cam); };
  const loop = (t) => { raf = requestAnimationFrame(loop); if (visible && !document.hidden) draw(t); };
  loop(0); draw(0);

  return {
    setConfig(c) { stage.build(c); draw(performance.now()); },
    destroy() { if (dead) return; dead = true; cancelAnimationFrame(raf); ro.disconnect(); io.disconnect(); removeEventListener('pointermove', onMove); stage.dispose(); renderer.dispose(); renderer.forceContextLoss(); el.remove(); },
  };
}

// ---- stills: one shared offscreen renderer draws each distinct character once; results are cached by code -------------------
let still = null, queue = Promise.resolve();
const cache = new Map();

function stillStage() {
  if (still !== null) return still || null;
  if (!webglAvailable()) { still = false; return null; }
  try {
    const renderer = newRenderer({ preserveDrawingBuffer: true });
    renderer.setPixelRatio(1); renderer.setSize(256, 256, false);
    still = { renderer, stage: createStage() };
  } catch { still = false; }
  return still || null;
}

// Resolves to a PNG data URL (transparent background; the caller paints the gradient), or null when WebGL is unavailable.
export function renderStill(code, config) {
  if (cache.has(code)) return Promise.resolve(cache.get(code));
  const job = queue.then(() => {
    if (cache.has(code)) return cache.get(code);
    const s = stillStage();
    if (!s) return null;
    s.stage.build(config); s.stage.pose({ x: 0, y: 0 }, 0);
    s.renderer.render(s.stage.scene, s.stage.cam);
    const url = s.renderer.domElement.toDataURL('image/png');
    cache.set(code, url);
    return url;
  }).catch(() => null);
  queue = job;
  return job;
}
