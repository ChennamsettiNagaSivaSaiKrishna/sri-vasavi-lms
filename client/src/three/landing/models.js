// Procedural claymorphic engineering models for the Sri Vasavi LMS landing page. Each builder returns
// { group, update(t, dt) } so the scene can animate them. Everything is built from primitives (no asset downloads).
import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';

export const clay = (color, o = {}) => new THREE.MeshPhysicalMaterial({ color, roughness: 0.55, clearcoat: 0.3, clearcoatRoughness: 0.5, ...o });
const glow = (color, intensity = 1.2) => new THREE.MeshStandardMaterial({ color: 0x0a0a12, emissive: color, emissiveIntensity: intensity, roughness: 0.4 });

const shadowed = (m) => { m.castShadow = true; m.receiveShadow = true; return m; };
const box = (w, h, d, mat, r = 0.06, seg = 3) => shadowed(new THREE.Mesh(new RoundedBoxGeometry(w, h, d, seg, r), mat));
const Y = new THREE.Vector3(0, 1, 0);

function rod(a, b, r, mat) {
  const len = a.distanceTo(b);
  const m = shadowed(new THREE.Mesh(new THREE.CylinderGeometry(r, r, len, 12), mat));
  m.position.copy(a).lerp(b, 0.5);
  m.quaternion.setFromUnitVectors(Y, b.clone().sub(a).normalize());
  return m;
}

// ---------- MECH: interlocking gears ----------
function gearGeometry(teeth, rOut, rIn, hole, depth) {
  const s = new THREE.Shape(), step = (Math.PI * 2) / teeth;
  for (let i = 0; i < teeth; i++) {
    const a = i * step;
    const pts = [[a, rIn], [a + step * 0.18, rOut], [a + step * 0.48, rOut], [a + step * 0.66, rIn]];
    pts.forEach(([ang, r], k) => { const x = Math.cos(ang) * r, y = Math.sin(ang) * r; if (i === 0 && k === 0) s.moveTo(x, y); else s.lineTo(x, y); });
  }
  const h = new THREE.Path(); h.absarc(0, 0, hole, 0, Math.PI * 2, true); s.holes.push(h);
  const g = new THREE.ExtrudeGeometry(s, { depth, bevelEnabled: true, bevelThickness: 0.07, bevelSize: 0.07, bevelSegments: 3, curveSegments: 20 });
  g.translate(0, 0, -depth / 2);
  return g;
}

export function buildGears() {
  const group = new THREE.Group();
  const defs = [
    { teeth: 14, rOut: 1.55, rIn: 1.25, hole: 0.38, pos: [-1.5, 0.3, 0], color: 0xf08a3c, speed: 0.5 },
    { teeth: 10, rOut: 1.12, rIn: 0.84, hole: 0.3, pos: [1.35, -0.25, 0], color: 0x4f7cff, speed: -0.7 },
    { teeth: 8, rOut: 0.86, rIn: 0.6, hole: 0.22, pos: [-0.35, 2.05, 0], color: 0xffc83d, speed: -0.875 },
  ];
  const gears = defs.map((d, i) => {
    const m = shadowed(new THREE.Mesh(gearGeometry(d.teeth, d.rOut, d.rIn, d.hole, 0.55), clay(d.color)));
    m.position.set(...d.pos); m.rotation.z = i * (Math.PI / d.teeth);
    const hub = shadowed(new THREE.Mesh(new THREE.CylinderGeometry(d.hole * 1.6, d.hole * 1.6, 0.75, 24), clay(0xfff3dc)));
    hub.rotation.x = Math.PI / 2; m.add(hub);
    group.add(m);
    return { m, speed: d.speed };
  });
  // axle pins and base plate
  const base = box(6.2, 0.18, 1.6, clay(0xe9e2f7), 0.08); base.position.set(0, -1.9, 0); group.add(base);
  return { group, update: (t) => gears.forEach((g) => { g.m.rotation.z += g.speed * 0.012; }) };
}

// ---------- CSE / IT: laptop with holographic code ----------
function codeTexture() {
  const c = document.createElement('canvas'); c.width = 512; c.height = 320;
  const g = c.getContext('2d');
  g.fillStyle = 'rgba(8,14,40,0.0)'; g.fillRect(0, 0, 512, 320);
  const lines = ['const lms = new College("Sri Vasavi");', 'for (const s of students) {', '  s.learn(course.units);', '  if (s.progress >= 0.9) unlock();', '}', 'await exam.proctor({ ai: true });', 'export default lms.certify();'];
  g.font = '600 22px "JetBrains Mono", monospace';
  lines.forEach((l, i) => { g.fillStyle = ['#7dffcf', '#8ab4ff', '#ffd27a', '#ff9bd0'][i % 4]; g.fillText(l, 18, 40 + i * 38); });
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t;
}

export function buildLaptop() {
  const group = new THREE.Group();
  const body = clay(0xc9d3ff), dark = clay(0x20243f);
  const base = box(3.6, 0.16, 2.4, body, 0.08); group.add(base);
  const keys = new THREE.Mesh(new THREE.PlaneGeometry(3.1, 1.3), new THREE.MeshStandardMaterial({ color: 0x20243f, roughness: 0.6 }));
  keys.rotation.x = -Math.PI / 2; keys.position.set(0, 0.09, 0.2); group.add(keys);
  for (let r = 0; r < 5; r++) for (let c = 0; c < 12; c++) {
    const k = box(0.2, 0.05, 0.18, clay(0x3b4170, { clearcoat: 0 }), 0.02, 2); k.position.set(-1.45 + c * 0.264, 0.12, -0.35 + r * 0.24); group.add(k);
  }
  const pad = box(0.9, 0.03, 0.55, clay(0xe8ecff), 0.03, 2); pad.position.set(0, 0.1, 0.95); group.add(pad);
  const lid = new THREE.Group(); lid.position.set(0, 0.08, -1.18); lid.rotation.x = -0.3; group.add(lid);
  const shell = box(3.6, 2.4, 0.12, body, 0.08); shell.position.y = 1.2; lid.add(shell);
  const screen = new THREE.Mesh(new THREE.PlaneGeometry(3.3, 2.1), new THREE.MeshStandardMaterial({ color: 0x0b1030, emissive: 0x1b2f7a, emissiveIntensity: 0.9, roughness: 0.3 }));
  screen.position.set(0, 1.2, 0.07); lid.add(screen);
  const tex = codeTexture();
  const code = new THREE.Mesh(new THREE.PlaneGeometry(3.1, 1.95), new THREE.MeshBasicMaterial({ map: tex, transparent: true }));
  code.position.set(0, 1.2, 0.08); lid.add(code);
  // hologram: stacked translucent code panes + light cone
  const holo = new THREE.Group(); holo.position.set(0, 1.7, 0.4); group.add(holo);
  const panes = [0, 1, 2].map((i) => {
    const p = new THREE.Mesh(new THREE.PlaneGeometry(2.2, 1.35), new THREE.MeshBasicMaterial({ map: tex, transparent: true, opacity: 0.55 - i * 0.12, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide }));
    p.position.set(0, i * 0.5, i * -0.25); p.rotation.y = i * 0.18; holo.add(p); return p;
  });
  const cone = new THREE.Mesh(new THREE.ConeGeometry(1.1, 1.8, 32, 1, true), new THREE.MeshBasicMaterial({ color: 0x5ee7ff, transparent: true, opacity: 0.12, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide }));
  cone.position.set(0, 0.9, 0.4); cone.rotation.x = Math.PI; group.add(cone);
  group.position.y = -1.2; group.rotation.x = 0.1;
  return { group, update: (t) => { holo.position.y = 1.7 + Math.sin(t * 1.4) * 0.12; panes.forEach((p, i) => { p.rotation.y = i * 0.18 + Math.sin(t * 0.8 + i) * 0.12; p.material.opacity = 0.5 - i * 0.12 + Math.sin(t * 3 + i) * 0.05; }); } };
}

// ---------- ECE / EEE: glowing PCB microchip ----------
export function buildChip() {
  const group = new THREE.Group();
  const board = box(4.8, 0.22, 3.6, clay(0x1fa37a), 0.1); group.add(board);
  const chip = box(1.7, 0.34, 1.7, clay(0x23233a, { clearcoat: 0.8 }), 0.08); chip.position.y = 0.28; group.add(chip);
  const label = new THREE.Mesh(new THREE.PlaneGeometry(1.2, 1.2), new THREE.MeshBasicMaterial({ map: (() => { const c = document.createElement('canvas'); c.width = c.height = 256; const g = c.getContext('2d'); g.fillStyle = '#10101e'; g.fillRect(0, 0, 256, 256); g.fillStyle = '#5ee7ff'; g.font = '800 120px sans-serif'; g.textAlign = 'center'; g.fillText('SV', 128, 160); g.strokeStyle = '#5ee7ff'; g.lineWidth = 6; g.strokeRect(14, 14, 228, 228); const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t; })() }));
  label.rotation.x = -Math.PI / 2; label.position.y = 0.46; group.add(label);
  const gold = clay(0xf3c14e, { metalness: 0.7, roughness: 0.3 });
  for (let i = 0; i < 10; i++) {
    const o = -0.76 + i * 0.17;
    [[o, 0.28, 0.98, 0.1, 0.07, 0.3], [o, 0.28, -0.98, 0.1, 0.07, 0.3], [0.98, 0.28, o, 0.3, 0.07, 0.1], [-0.98, 0.28, o, 0.3, 0.07, 0.1]].forEach(([x, y, z, w, h, d]) => { const p = box(w, h, d, gold, 0.02, 2); p.position.set(x, y, z); group.add(p); });
  }
  // glowing traces + travelling pulses
  const traceMat = glow(0x38e1ff, 1.6);
  const paths = [];
  const mk = (pts) => {
    const v = pts.map(([x, z]) => new THREE.Vector3(x, 0.14, z));
    for (let i = 0; i < v.length - 1; i++) {
      const a = v[i], b = v[i + 1], len = a.distanceTo(b);
      const s = new THREE.Mesh(new THREE.BoxGeometry(Math.abs(b.x - a.x) || 0.06, 0.03, Math.abs(b.z - a.z) || 0.06), traceMat);
      s.position.copy(a).lerp(b, 0.5); s.scale.setScalar(1); group.add(s); void len;
    }
    paths.push(new THREE.CatmullRomCurve3(v, false, 'catmullrom', 0));
  };
  mk([[-1.2, -0.76], [-1.2, -1.4], [-2.1, -1.4]]); mk([[-1.2, 0.2], [-2.0, 0.2], [-2.0, 1.1], [-2.2, 1.1]]); mk([[1.2, -0.3], [1.2, -1.4], [2.1, -1.4]]);
  mk([[1.2, 0.5], [2.0, 0.5], [2.0, 1.2]]); mk([[0.2, 1.2], [0.2, 1.5], [-0.8, 1.5]]); mk([[-0.3, -1.2], [-0.3, -1.6], [0.9, -1.6]]);
  const pulses = paths.map((p, i) => { const m = new THREE.Mesh(new THREE.SphereGeometry(0.09, 12, 10), new THREE.MeshBasicMaterial({ color: 0xffffff })); group.add(m); return { m, p, o: i * 0.17 }; });
  [[-1.9, -1.1], [1.8, 1.2], [-1.7, 1.0], [2.0, -0.8]].forEach(([x, z], i) => { const cap = shadowed(new THREE.Mesh(new THREE.CylinderGeometry(0.2, 0.2, 0.4, 18), clay(i % 2 ? 0xff8a3d : 0x4f7cff))); cap.position.set(x, 0.3, z); group.add(cap); });
  const light = new THREE.PointLight(0x38e1ff, 6, 8); light.position.set(0, 1.2, 0); group.add(light);
  group.position.y = -1.3; group.rotation.x = 0.25;
  return { group, update: (t) => {
    pulses.forEach(({ m, p, o }) => m.position.copy(p.getPoint(((t * 0.35 + o) % 1))));
    traceMat.emissiveIntensity = 1.3 + Math.sin(t * 3) * 0.4; light.intensity = 5 + Math.sin(t * 3) * 1.5;
  } };
}

// ---------- CIVIL: architectural truss bridge ----------
export function buildTruss() {
  const group = new THREE.Group();
  const orange = clay(0xf08a3c), blue = clay(0x8f9bd6), grey = clay(0xe9e2f7);
  const N = 7, W = 6, H = 1.4;
  [-0.6, 0.6].forEach((z) => {
    const bot = [], top = [];
    for (let i = 0; i < N; i++) { const x = -W / 2 + (i * W) / (N - 1); bot.push(new THREE.Vector3(x, 0, z)); top.push(new THREE.Vector3(x, H, z)); }
    for (let i = 0; i < N - 1; i++) {
      group.add(rod(bot[i], bot[i + 1], 0.09, orange), rod(top[i], top[i + 1], 0.09, orange));
      group.add(i % 2 ? rod(top[i], bot[i + 1], 0.06, blue) : rod(bot[i], top[i + 1], 0.06, blue));
    }
    for (let i = 0; i < N; i++) { group.add(rod(bot[i], top[i], 0.07, orange)); const j = shadowed(new THREE.Mesh(new THREE.SphereGeometry(0.14, 14, 12), clay(0xffd27a))); j.position.copy(bot[i]); group.add(j); const j2 = j.clone(); j2.position.copy(top[i]); group.add(j2); }
  });
  for (let i = 0; i < N; i += 2) group.add(rod(new THREE.Vector3(-W / 2 + (i * W) / (N - 1), H, -0.6), new THREE.Vector3(-W / 2 + (i * W) / (N - 1), H, 0.6), 0.05, blue));
  const deck = box(W + 0.5, 0.16, 1.7, blue, 0.06); deck.position.y = -0.1; group.add(deck);
  const stripe = new THREE.Mesh(new THREE.PlaneGeometry(W, 0.08), new THREE.MeshBasicMaterial({ color: 0xfff3dc })); stripe.rotation.x = -Math.PI / 2; stripe.position.y = -0.01; group.add(stripe);
  [-W / 2 - 0.1, W / 2 + 0.1].forEach((x) => { const p = shadowed(new THREE.Mesh(new THREE.CylinderGeometry(0.4, 0.55, 1.8, 20), grey)); p.position.set(x, -1.05, 0); group.add(p); });
  const cars = [0xff6b8b, 0x38c9a0].map((c, i) => { const car = box(0.6, 0.22, 0.34, clay(c), 0.08); car.position.set(0, 0.1, i ? 0.3 : -0.3); group.add(car); return car; });
  group.position.y = -0.2; group.rotation.y = -0.5;
  return { group, update: (t) => cars.forEach((c, i) => { c.position.x = ((t * (0.5 + i * 0.15) + i * 2) % 6) - 3; }) };
}

// ---------- Graduation: cap + clay people ----------
export function buildCap() {
  const group = new THREE.Group();
  const cap = new THREE.Group(); cap.position.y = 1.5; group.add(cap);
  const navy = clay(0x2c2f6b);
  const board = box(3.2, 0.14, 3.2, navy, 0.05); board.rotation.y = Math.PI / 4; cap.add(board);
  const crown = shadowed(new THREE.Mesh(new THREE.CylinderGeometry(0.95, 0.8, 0.8, 32), navy)); crown.position.y = -0.45; cap.add(crown);
  const button = shadowed(new THREE.Mesh(new THREE.SphereGeometry(0.14, 16, 12), clay(0xf3c14e, { metalness: 0.6 }))); button.position.y = 0.14; cap.add(button);
  const cord = new THREE.CatmullRomCurve3([new THREE.Vector3(0, 0.14, 0), new THREE.Vector3(1.2, 0.2, 0.2), new THREE.Vector3(2.0, 0.05, 0.5), new THREE.Vector3(2.1, -0.5, 0.6)]);
  cap.add(shadowed(new THREE.Mesh(new THREE.TubeGeometry(cord, 24, 0.035, 8), clay(0xf3c14e))));
  const tassel = shadowed(new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.12, 0.5, 12), clay(0xf3c14e))); tassel.position.set(2.1, -0.75, 0.6); cap.add(tassel);
  const disc = shadowed(new THREE.Mesh(new THREE.CylinderGeometry(2.6, 2.8, 0.3, 48), clay(0xe9e2f7))); disc.position.y = -1.9; group.add(disc);
  const colors = [0xff6b8b, 0x4f7cff, 0x38c9a0, 0xffc83d, 0xa875ff];
  const people = colors.map((c, i) => {
    const p = new THREE.Group(), a = (i / colors.length) * Math.PI * 2;
    p.position.set(Math.cos(a) * 1.7, -1.75, Math.sin(a) * 1.7); p.rotation.y = -a + Math.PI / 2;
    const body = shadowed(new THREE.Mesh(new THREE.CapsuleGeometry(0.28, 0.5, 6, 14), clay(c))); body.position.y = 0.55; p.add(body);
    const head = shadowed(new THREE.Mesh(new THREE.SphereGeometry(0.26, 20, 16), clay([0xf2c5a0, 0xd9a07a, 0xb97c55][i % 3]))); head.position.y = 1.22; p.add(head);
    const hat = shadowed(new THREE.Mesh(new THREE.CylinderGeometry(0.2, 0.2, 0.05, 4), navy)); hat.position.y = 1.5; hat.rotation.y = Math.PI / 4; p.add(hat);
    const arms = [-1, 1].map((s) => { const arm = shadowed(new THREE.Mesh(new THREE.CapsuleGeometry(0.075, 0.38, 4, 10), clay(c))); arm.position.set(s * 0.38, 0.8, 0); arm.rotation.z = s * -0.5; p.add(arm); return arm; });
    group.add(p); return { p, arms, o: i };
  });
  group.position.y = 0;
  return { group, update: (t) => {
    cap.rotation.y = t * 0.5; cap.position.y = 1.5 + Math.sin(t * 1.3) * 0.15;
    people.forEach(({ p, arms, o }) => { p.position.y = -1.75 + Math.abs(Math.sin(t * 2 + o)) * 0.12; arms.forEach((a, k) => { a.rotation.z = (k ? 1 : -1) * (-0.5 - 0.9 * (0.5 + 0.5 * Math.sin(t * 2.4 + o))); }); });
  } };
}

// ---------- floating clay props (3D parallax depth) ----------
export function buildProps(count, span) {
  const group = new THREE.Group();
  const geos = [new THREE.SphereGeometry(0.4, 20, 16), new THREE.TorusGeometry(0.4, 0.16, 14, 28), new THREE.IcosahedronGeometry(0.42, 0), new THREE.OctahedronGeometry(0.46), new THREE.BoxGeometry(0.55, 0.55, 0.55), new THREE.ConeGeometry(0.38, 0.7, 20)];
  const palette = [0xff8fb4, 0xffc86b, 0x8fb2ff, 0x9ae6c3, 0xc9a8ff, 0xffa37a];
  const items = [];
  let seed = 11; const rnd = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
  for (let i = 0; i < count; i++) {
    const m = shadowed(new THREE.Mesh(geos[i % geos.length], clay(palette[i % palette.length], { transparent: true, opacity: 0.95 })));
    const depth = -2 - rnd() * 9;
    m.position.set(-8 + rnd() * span, -3.2 + rnd() * 7.5, depth); m.scale.setScalar(0.5 + rnd() * 1.1);
    m.rotation.set(rnd() * 3, rnd() * 3, rnd() * 3);
    group.add(m); items.push({ m, y: m.position.y, f: 0.4 + rnd(), o: rnd() * 6 });
  }
  return { group, update: (t) => items.forEach(({ m, y, f, o }) => { m.position.y = y + Math.sin(t * f + o) * 0.35; m.rotation.x += 0.003 * f; m.rotation.y += 0.004 * f; }) };
}
