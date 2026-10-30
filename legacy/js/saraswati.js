// Procedural clay-style 3D Goddess Saraswathi, rotated by scroll progress.
import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';

const Y = new THREE.Vector3(0, 1, 0);
const v3 = (x, y, z) => new THREE.Vector3(x, y, z);

function materials() {
  const std = (color, o = {}) => new THREE.MeshStandardMaterial({ color, roughness: 0.62, metalness: 0, ...o });
  return {
    skin: std(0xdba07a, { roughness: 0.55 }),
    saree: new THREE.MeshPhysicalMaterial({ color: 0xfbf6ec, roughness: 0.72, sheen: 1, sheenColor: new THREE.Color(0xffe2b8), sheenRoughness: 0.5 }),
    blouse: std(0xe9a23b, { roughness: 0.5 }),
    gold: std(0xe5ad45, { metalness: 0.9, roughness: 0.27 }),
    goldSoft: std(0xf0c46a, { metalness: 0.7, roughness: 0.4 }),
    hair: std(0x1c1420, { roughness: 0.45 }),
    eye: std(0x15101a, { roughness: 0.2 }),
    red: std(0xc7213d, { roughness: 0.35 }),
    emerald: std(0x1f9a6a, { roughness: 0.25, metalness: 0.2 }),
    lotusOuter: std(0xe8638f, { roughness: 0.55 }),
    lotusMid: std(0xf394b6, { roughness: 0.55 }),
    lotusInner: std(0xfccfdf, { roughness: 0.55 }),
    leaf: std(0x3f8f61, { roughness: 0.6 }),
    wood: std(0x8a4524, { roughness: 0.42 }),
    woodDark: std(0x5a2a14, { roughness: 0.45 }),
    leafBook: std(0xc9a46a, { roughness: 0.8 }),
    swan: std(0xfdfbf6, { roughness: 0.6 }),
    beak: std(0xf08a24, { roughness: 0.45 }),
    bead: std(0x8f2b3c, { roughness: 0.3 }),
    string: new THREE.LineBasicMaterial({ color: 0xfff1cf, transparent: true, opacity: 0.8 }),
  };
}

function mesh(geo, mat, pos, opts = {}) {
  const m = new THREE.Mesh(geo, mat);
  if (pos) m.position.copy(pos);
  if (opts.scale) m.scale.set(...opts.scale);
  if (opts.rot) m.rotation.set(...opts.rot);
  m.castShadow = true;
  m.receiveShadow = true;
  return m;
}

// Capsule spanning two points.
function limb(a, b, r, mat) {
  const len = a.distanceTo(b);
  const m = mesh(new THREE.CapsuleGeometry(r, len, 6, 16), mat, a.clone().lerp(b, 0.5));
  m.quaternion.setFromUnitVectors(Y, b.clone().sub(a).normalize());
  return m;
}

function lathe(points, mat, segments = 48) {
  return mesh(new THREE.LatheGeometry(points.map(([x, y]) => new THREE.Vector2(x, y)), segments), mat);
}

function glowTexture(inner = 'rgba(255,214,140,0.95)', outer = 'rgba(255,170,60,0)') {
  const c = document.createElement('canvas'); c.width = c.height = 256;
  const g = c.getContext('2d');
  const grad = g.createRadialGradient(128, 128, 0, 128, 128, 128);
  grad.addColorStop(0, inner); grad.addColorStop(0.45, 'rgba(255,190,90,0.35)'); grad.addColorStop(1, outer);
  g.fillStyle = grad; g.fillRect(0, 0, 256, 256);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t;
}

function buildLotus(M) {
  const g = new THREE.Group();
  const petal = new THREE.SphereGeometry(1, 28, 16);
  petal.scale(0.3, 0.08, 0.78); petal.translate(0, 0, 0.78);
  const rings = [
    { n: 16, r: 0.85, tilt: 0.18, y: 0.0, mat: M.lotusOuter, s: 1.18 },
    { n: 14, r: 0.62, tilt: 0.55, y: 0.07, mat: M.lotusMid, s: 1.0 },
    { n: 11, r: 0.38, tilt: 0.95, y: 0.14, mat: M.lotusInner, s: 0.82 },
  ];
  rings.forEach((ring, ri) => {
    for (let i = 0; i < ring.n; i++) {
      const pivot = new THREE.Object3D();
      pivot.rotation.y = (i / ring.n) * Math.PI * 2 + ri * 0.21;
      pivot.position.y = ring.y;
      const p = mesh(petal, ring.mat, v3(0, 0, ring.r * 0.55), { scale: [ring.s, ring.s, ring.s] });
      p.rotation.x = -ring.tilt;
      pivot.add(p); g.add(pivot);
    }
  });
  g.add(mesh(new THREE.CylinderGeometry(0.62, 0.7, 0.18, 40), M.goldSoft, v3(0, 0.12, 0)));
  // lily pad
  const pad = new THREE.CircleGeometry(2.1, 64, 0.25, Math.PI * 2 - 0.5);
  const padMesh = mesh(pad, M.leaf, v3(0, -0.14, 0), { rot: [-Math.PI / 2, 0, 0] });
  padMesh.material = M.leaf.clone(); padMesh.material.side = THREE.DoubleSide;
  g.add(padMesh);
  return g;
}

function buildGoddess(M) {
  const g = new THREE.Group();
  // Seated lap (cross-legged) draped in white saree with gold border
  g.add(mesh(new THREE.SphereGeometry(1, 48, 24), M.saree, v3(0, 0.55, 0.05), { scale: [1.2, 0.38, 0.9] }));
  g.add(mesh(new THREE.TorusGeometry(1, 0.035, 10, 80), M.gold, v3(0, 0.55, 0.05), { rot: [Math.PI / 2, 0, 0], scale: [1.2, 0.9, 1] }));
  // front pleats
  for (let i = -2; i <= 2; i++) {
    g.add(mesh(new THREE.CylinderGeometry(0.06, 0.1, 0.55, 12), M.saree, v3(i * 0.11, 0.66, 0.78), { rot: [0.25, 0, 0] }));
  }
  g.add(mesh(new THREE.BoxGeometry(0.66, 0.04, 0.05), M.gold, v3(0, 0.42, 0.86)));
  // feet
  [-1, 1].forEach((s) => g.add(mesh(new THREE.SphereGeometry(0.12, 16, 12), M.skin, v3(s * 0.48, 0.48, 0.82), { scale: [1.5, 0.7, 0.9] })));
  [-1, 1].forEach((s) => g.add(mesh(new THREE.TorusGeometry(0.1, 0.018, 8, 24), M.gold, v3(s * 0.62, 0.5, 0.8), { rot: [0, Math.PI / 2, 0] })));

  // Torso
  const torso = lathe([[0, 0.7], [0.52, 0.72], [0.55, 0.92], [0.47, 1.22], [0.46, 1.42], [0.55, 1.66], [0.6, 1.86], [0.5, 2.03], [0.2, 2.13], [0, 2.15]], M.saree);
  torso.scale.z = 0.72; g.add(torso);
  // blouse band
  const blouse = lathe([[0.47, 1.4], [0.555, 1.66], [0.605, 1.86], [0.505, 2.02], [0.2, 2.12]], M.blouse);
  blouse.scale.z = 0.74; g.add(blouse);
  g.add(mesh(new THREE.TorusGeometry(0.52, 0.035, 10, 60), M.gold, v3(0, 0.88, 0), { rot: [Math.PI / 2, 0, 0], scale: [1, 0.73, 1] }));
  // pallu sash over the left shoulder
  const pallu = new THREE.CatmullRomCurve3([v3(0.5, 2.0, -0.05), v3(0.3, 1.85, 0.38), v3(-0.05, 1.45, 0.42), v3(-0.38, 1.05, 0.4), v3(-0.5, 0.85, 0.3)]);
  g.add(mesh(new THREE.TubeGeometry(pallu, 40, 0.13, 12), M.saree));
  const border = new THREE.CatmullRomCurve3(pallu.points.map((p) => p.clone().add(v3(0.07, 0.07, 0.07))));
  g.add(mesh(new THREE.TubeGeometry(border, 40, 0.025, 8), M.gold));

  // Neck, jewellery
  g.add(mesh(new THREE.CylinderGeometry(0.13, 0.15, 0.3, 20), M.skin, v3(0, 2.22, 0)));
  g.add(mesh(new THREE.TorusGeometry(0.17, 0.03, 10, 40), M.gold, v3(0, 2.15, 0.02), { rot: [Math.PI / 2 - 0.2, 0, 0] }));
  g.add(mesh(new THREE.TorusGeometry(0.3, 0.025, 10, 48, Math.PI), M.gold, v3(0, 2.08, 0.18), { rot: [0.35, 0, Math.PI] }));
  g.add(mesh(new THREE.SphereGeometry(0.055, 16, 12), M.red, v3(0, 1.8, 0.37)));
  g.add(mesh(new THREE.TorusGeometry(0.42, 0.02, 8, 56, Math.PI), M.goldSoft, v3(0, 1.98, 0.22), { rot: [0.45, 0, Math.PI] }));
  g.add(mesh(new THREE.SphereGeometry(0.06, 16, 12), M.emerald, v3(0, 1.57, 0.41)));

  // Head
  const headY = 2.6;
  g.add(mesh(new THREE.SphereGeometry(0.36, 40, 32), M.skin, v3(0, headY, 0), { scale: [0.95, 1.12, 0.95] }));
  g.add(mesh(new THREE.SphereGeometry(0.385, 40, 24, Math.PI, Math.PI), M.hair, v3(0, headY + 0.03, -0.02), { scale: [1, 1.12, 1] }));
  g.add(mesh(new THREE.SphereGeometry(0.378, 40, 16, 0, Math.PI * 2, 0, 0.95), M.hair, v3(0, headY + 0.03, 0), { scale: [0.98, 1.12, 0.98] }));
  g.add(limb(v3(0, headY - 0.1, -0.3), v3(0, 1.25, -0.42), 0.17, M.hair)); // braid
  g.add(mesh(new THREE.SphereGeometry(0.2, 20, 16), M.hair, v3(0, headY + 0.05, -0.36)));
  [-1, 1].forEach((s) => {
    g.add(mesh(new THREE.SphereGeometry(0.05, 16, 10), M.eye, v3(s * 0.12, headY + 0.03, 0.31), { scale: [1.3, 0.55, 0.5], rot: [0, 0, s * -0.15] }));
    g.add(mesh(new THREE.CapsuleGeometry(0.012, 0.11, 4, 8), M.hair, v3(s * 0.125, headY + 0.11, 0.31), { rot: [0, 0, Math.PI / 2 + s * 0.2] }));
    g.add(mesh(new THREE.SphereGeometry(0.045, 14, 12), M.gold, v3(s * 0.34, headY - 0.12, 0.02)));
    g.add(mesh(new THREE.ConeGeometry(0.07, 0.12, 16), M.gold, v3(s * 0.34, headY - 0.22, 0.02)));
  });
  g.add(mesh(new THREE.SphereGeometry(0.045, 16, 12), M.skin, v3(0, headY - 0.04, 0.34), { scale: [0.8, 1.2, 0.9] }));
  g.add(mesh(new THREE.SphereGeometry(0.06, 16, 12), M.red, v3(0, headY - 0.17, 0.31), { scale: [1.2, 0.45, 0.5] }));
  g.add(mesh(new THREE.SphereGeometry(0.022, 12, 10), M.red, v3(0, headY + 0.19, 0.33)));

  // Crown (mukuta)
  const crown = lathe([[0.0, 0], [0.31, 0], [0.3, 0.1], [0.24, 0.3], [0.15, 0.5], [0.07, 0.66], [0.0, 0.78]], M.gold);
  crown.position.y = headY + 0.27; g.add(crown);
  g.add(mesh(new THREE.TorusGeometry(0.33, 0.04, 10, 48), M.gold, v3(0, headY + 0.28, 0), { rot: [Math.PI / 2, 0, 0] }));
  for (let i = 0; i < 7; i++) {
    const a = (i / 7) * Math.PI * 2;
    g.add(mesh(new THREE.SphereGeometry(0.038, 12, 10), i % 2 ? M.emerald : M.red, v3(Math.sin(a) * 0.34, headY + 0.28, Math.cos(a) * 0.34)));
  }
  g.add(mesh(new THREE.SphereGeometry(0.06, 16, 12), M.gold, v3(0, headY + 1.06, 0)));
  g.add(mesh(new THREE.SphereGeometry(0.05, 16, 12), M.red, v3(0, headY + 0.48, 0.17)));

  // Halo (prabhavali)
  const halo = new THREE.Group(); halo.position.set(0, 2.55, -0.55);
  halo.add(mesh(new THREE.TorusGeometry(1.05, 0.05, 12, 96), M.gold));
  halo.add(mesh(new THREE.TorusGeometry(0.82, 0.025, 10, 96), M.goldSoft));
  for (let i = 0; i < 36; i++) {
    const a = (i / 36) * Math.PI * 2;
    const flame = mesh(new THREE.ConeGeometry(0.06, i % 2 ? 0.18 : 0.28, 10), M.gold, v3(Math.cos(a) * 1.15, Math.sin(a) * 1.15, 0));
    flame.rotation.z = a - Math.PI / 2; halo.add(flame);
    const ray = mesh(new THREE.BoxGeometry(0.012, 0.2, 0.012), M.goldSoft, v3(Math.cos(a) * 0.93, Math.sin(a) * 0.93, 0));
    ray.rotation.z = a - Math.PI / 2; halo.add(ray);
  }
  const glow = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTexture(), blending: THREE.AdditiveBlending, depthWrite: false, transparent: true, opacity: 0.9 }));
  glow.scale.set(3.6, 3.6, 1); glow.position.z = -0.1; halo.add(glow);
  g.add(halo);

  // Veena, diagonally across the lap
  const A = v3(-0.88, 0.78, 0.66), B = v3(1.1, 2.28, 0.46);
  const veena = new THREE.Group();
  veena.add(mesh(new THREE.SphereGeometry(0.46, 36, 28), M.wood, A, { scale: [1, 1, 0.92] }));
  veena.add(mesh(new THREE.TorusGeometry(0.4, 0.025, 8, 48), M.gold, A, { rot: [0, Math.PI / 2 + 0.6, 0] }));
  veena.add(limb(A, B, 0.085, M.woodDark));
  const top = A.clone().lerp(B, 0.82).add(v3(0.08, -0.22, -0.22));
  veena.add(mesh(new THREE.SphereGeometry(0.24, 28, 20), M.wood, top));
  veena.add(limb(A.clone().lerp(B, 0.82), top, 0.03, M.gold));
  const dir = B.clone().sub(A).normalize();
  for (let i = 1; i <= 14; i++) {
    const f = mesh(new THREE.BoxGeometry(0.2, 0.018, 0.03), M.gold, A.clone().lerp(B, 0.25 + i * 0.045).add(v3(0, 0, 0.08)));
    f.quaternion.setFromUnitVectors(v3(1, 0, 0), v3(-dir.y, dir.x, 0)); veena.add(f);
  }
  const yali = mesh(new THREE.ConeGeometry(0.1, 0.32, 16), M.gold, B.clone().add(dir.clone().multiplyScalar(0.12)));
  yali.quaternion.setFromUnitVectors(Y, dir); veena.add(yali);
  const pts = [];
  for (let s = -1; s <= 1; s++) {
    const off = v3(-dir.y * s * 0.03, dir.x * s * 0.03, 0.11);
    pts.push(A.clone().add(off).add(dir.clone().multiplyScalar(0.25)), B.clone().add(off));
  }
  veena.add(new THREE.LineSegments(new THREE.BufferGeometry().setFromPoints(pts), M.string));
  g.add(veena);

  // Four arms: [shoulder, elbow, hand]
  const arms = [
    [v3(-0.55, 1.88, 0.05), v3(-0.92, 1.28, 0.38), v3(-0.58, 1.0, 0.86)], // front right: plucking
    [v3(0.55, 1.88, 0.05), v3(0.98, 1.42, 0.32), v3(0.62, 1.82, 0.62)], // front left: on the neck
    [v3(-0.48, 1.86, -0.18), v3(-1.12, 1.95, -0.32), v3(-1.22, 2.55, -0.26)], // back right: mala
    [v3(0.48, 1.86, -0.18), v3(1.12, 1.95, -0.32), v3(1.22, 2.55, -0.26)], // back left: manuscript
  ];
  arms.forEach(([s, e, h]) => {
    g.add(mesh(new THREE.SphereGeometry(0.13, 16, 12), M.skin, s));
    g.add(limb(s, e, 0.1, M.skin));
    g.add(limb(e, h, 0.082, M.skin));
    g.add(mesh(new THREE.SphereGeometry(0.1, 16, 12), M.skin, h, { scale: [0.9, 1.1, 0.8] }));
    const wrist = e.clone().lerp(h, 0.82);
    const bangle = mesh(new THREE.TorusGeometry(0.095, 0.022, 8, 24), M.gold, wrist);
    bangle.quaternion.setFromUnitVectors(v3(0, 0, 1), h.clone().sub(e).normalize()); g.add(bangle);
    const armlet = mesh(new THREE.TorusGeometry(0.11, 0.022, 8, 24), M.gold, s.clone().lerp(e, 0.4));
    armlet.quaternion.setFromUnitVectors(v3(0, 0, 1), e.clone().sub(s).normalize()); g.add(armlet);
  });
  // Japa mala
  const mala = new THREE.Group(); mala.position.copy(arms[2][2]).add(v3(-0.02, -0.28, 0.06));
  for (let i = 0; i < 26; i++) {
    const a = (i / 26) * Math.PI * 2;
    mala.add(mesh(new THREE.SphereGeometry(0.03, 10, 8), M.bead, v3(Math.sin(a) * 0.12, Math.cos(a) * 0.24, 0)));
  }
  g.add(mala);
  // Palm-leaf manuscript
  const book = new THREE.Group(); book.position.copy(arms[3][2]).add(v3(0.04, 0.05, 0.08)); book.rotation.set(0.2, -0.4, 0.15);
  book.add(mesh(new THREE.BoxGeometry(0.5, 0.1, 0.16), M.leafBook));
  [-0.12, 0.12].forEach((x) => book.add(mesh(new THREE.BoxGeometry(0.03, 0.12, 0.18), M.red, v3(x, 0, 0))));
  book.add(mesh(new THREE.BoxGeometry(0.52, 0.025, 0.17), M.wood, v3(0, 0.06, 0)));
  g.add(book);

  return g;
}

function buildSwan(M) {
  const s = new THREE.Group();
  s.add(mesh(new THREE.SphereGeometry(1, 32, 20), M.swan, v3(0, 0, 0), { scale: [0.55, 0.3, 0.32] }));
  [-1, 1].forEach((k) => s.add(mesh(new THREE.SphereGeometry(1, 24, 16), M.swan, v3(-0.05, 0.08, k * 0.22), { scale: [0.42, 0.18, 0.1], rot: [k * 0.3, 0, 0.25] })));
  s.add(mesh(new THREE.ConeGeometry(0.14, 0.32, 16), M.swan, v3(-0.55, 0.17, 0), { rot: [0, 0, 1.1] }));
  const neck = new THREE.CatmullRomCurve3([v3(0.38, 0.1, 0), v3(0.56, 0.42, 0), v3(0.42, 0.72, 0), v3(0.5, 0.86, 0)]);
  s.add(mesh(new THREE.TubeGeometry(neck, 24, 0.06, 12), M.swan));
  s.add(mesh(new THREE.SphereGeometry(0.1, 20, 16), M.swan, v3(0.52, 0.88, 0)));
  s.add(mesh(new THREE.ConeGeometry(0.045, 0.18, 12), M.beak, v3(0.67, 0.85, 0), { rot: [0, 0, -Math.PI / 2 - 0.2] }));
  [-1, 1].forEach((k) => s.add(mesh(new THREE.SphereGeometry(0.018, 8, 8), M.eye, v3(0.58, 0.91, k * 0.07))));
  return s;
}

function buildBud(M, pos, scale = 1) {
  const b = new THREE.Group(); b.position.copy(pos); b.scale.setScalar(scale);
  b.add(limb(v3(0, -0.6, 0), v3(0, 0, 0), 0.025, M.leaf));
  b.add(mesh(new THREE.SphereGeometry(0.13, 20, 16), M.lotusMid, v3(0, 0.12, 0), { scale: [1, 1.6, 1] }));
  b.add(mesh(new THREE.ConeGeometry(0.09, 0.18, 16), M.lotusOuter, v3(0, 0.36, 0)));
  return b;
}

export function createSaraswati() {
  let renderer, scene, camera, root, idol, motes, raf = 0, host = null, ro, io, visible = false, built = false;
  const st = { target: 0, current: 0, mx: 0, my: 0, tmx: 0, tmy: 0, progress: 0 };
  const clock = new THREE.Clock();
  const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;

  function build() {
    renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true, powerPreference: 'high-performance' });
    renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.05;
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;

    scene = new THREE.Scene();
    const pmrem = new THREE.PMREMGenerator(renderer);
    scene.environment = pmrem.fromScene(new RoomEnvironment(renderer), 0.04).texture;

    camera = new THREE.PerspectiveCamera(32, 1, 0.1, 100);

    scene.add(new THREE.HemisphereLight(0xb9a8ff, 0x8a5a2b, 0.55));
    const key = new THREE.DirectionalLight(0xffe2b8, 2.2);
    key.position.set(3, 6, 5); key.castShadow = true;
    key.shadow.mapSize.set(1024, 1024); key.shadow.camera.near = 1; key.shadow.camera.far = 20;
    Object.assign(key.shadow.camera, { left: -4, right: 4, top: 5, bottom: -2 });
    key.shadow.bias = -0.0008; key.shadow.radius = 4;
    scene.add(key);
    const rim = new THREE.DirectionalLight(0x9f7bff, 1.6); rim.position.set(-4, 3, -5); scene.add(rim);
    const fill = new THREE.PointLight(0xff9a4a, 6, 10); fill.position.set(0, 1.2, 3); scene.add(fill);

    const M = materials();
    root = new THREE.Group(); scene.add(root);
    idol = new THREE.Group();
    const lotus = buildLotus(M);
    const goddess = buildGoddess(M); goddess.position.y = 0.05;
    const swan = buildSwan(M); swan.position.set(1.75, 0.15, 1.05); swan.rotation.y = 2.5; swan.scale.setScalar(0.85);
    idol.add(lotus, goddess, swan);
    idol.add(buildBud(M, v3(-1.7, 0.35, 0.6), 1), buildBud(M, v3(-1.3, 0.2, -1.2), 0.8), buildBud(M, v3(1.4, 0.25, -1.0), 0.9));
    idol.position.y = -1.35;
    root.add(idol);

    // Water
    const fade = document.createElement('canvas'); fade.width = fade.height = 256;
    const fg = fade.getContext('2d'), fgr = fg.createRadialGradient(128, 128, 0, 128, 128, 128);
    fgr.addColorStop(0, '#fff'); fgr.addColorStop(0.55, '#bbb'); fgr.addColorStop(1, '#000');
    fg.fillStyle = fgr; fg.fillRect(0, 0, 256, 256);
    const water = mesh(new THREE.CircleGeometry(7, 96), new THREE.MeshStandardMaterial({ color: 0x2a1d62, roughness: 0.18, metalness: 0.4, transparent: true, alphaMap: new THREE.CanvasTexture(fade), depthWrite: false }), v3(0, -1.52, 0), { rot: [-Math.PI / 2, 0, 0] });
    water.castShadow = false; scene.add(water);
    const ripple = new THREE.Mesh(new THREE.RingGeometry(2.3, 2.34, 96), new THREE.MeshBasicMaterial({ color: 0xffd38a, transparent: true, opacity: 0.25 }));
    ripple.rotation.x = -Math.PI / 2; ripple.position.y = -1.5; ripple.name = 'ripple'; scene.add(ripple);

    // Floating golden motes
    const N = 420, pos = new Float32Array(N * 3), seed = new Float32Array(N);
    for (let i = 0; i < N; i++) {
      const r = 2 + Math.random() * 5, a = Math.random() * Math.PI * 2;
      pos.set([Math.cos(a) * r, -1.5 + Math.random() * 6, Math.sin(a) * r - 1], i * 3); seed[i] = Math.random();
    }
    const pg = new THREE.BufferGeometry(); pg.setAttribute('position', new THREE.BufferAttribute(pos, 3)); pg.userData.seed = seed;
    motes = new THREE.Points(pg, new THREE.PointsMaterial({ size: 0.05, map: glowTexture('rgba(255,236,190,1)'), color: 0xffd28a, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, sizeAttenuation: true }));
    scene.add(motes);

    built = true;
  }

  function resize() {
    if (!host) return;
    const w = host.clientWidth, h = host.clientHeight;
    if (!w || !h) return;
    renderer.setSize(w, h, false);
    camera.aspect = w / h;
    // Pull back on narrow (portrait) viewports so the whole idol stays framed.
    camera.userData.baseZ = camera.aspect < 0.8 ? 15 : 12;
    // On wide screens shift the idol right of centre, leaving room for the copy on the left.
    if (camera.aspect > 1.1) camera.setViewOffset(w, h, -w * 0.2, 0, w, h); else camera.clearViewOffset();
    camera.updateProjectionMatrix();
  }

  function frame() {
    raf = requestAnimationFrame(frame);
    if (!visible) return;
    const t = clock.getElapsedTime();
    const k = reduce ? 1 : 0.075;
    st.current += (st.target - st.current) * k;
    st.mx += (st.tmx - st.mx) * 0.05; st.my += (st.tmy - st.my) * 0.05;

    root.rotation.y = st.current + st.mx * 0.25;
    root.rotation.x = st.my * 0.06;
    idol.position.y = -1.35 + (reduce ? 0 : Math.sin(t * 1.1) * 0.05);

    const p = st.progress;
    const baseZ = camera.userData.baseZ || 8.2;
    camera.position.set(st.mx * 0.4, 1.2 + p * 0.5 - st.my * 0.2, baseZ - p * 2);
    camera.lookAt(0, 0.75 + p * 0.2, 0);

    const arr = motes.geometry.attributes.position.array, seed = motes.geometry.userData.seed;
    for (let i = 0; i < seed.length; i++) {
      arr[i * 3 + 1] += 0.003 + seed[i] * 0.004;
      if (arr[i * 3 + 1] > 4.6) arr[i * 3 + 1] = -1.5;
    }
    motes.geometry.attributes.position.needsUpdate = true;
    motes.rotation.y = -st.current * 0.35;

    const ripple = scene.getObjectByName('ripple');
    const rs = 1 + ((t * 0.25) % 1) * 1.4; ripple.scale.set(rs, rs, rs); ripple.material.opacity = 0.3 * (1 - ((t * 0.25) % 1));

    renderer.render(scene, camera);
  }

  function onMove(e) {
    const r = host.getBoundingClientRect();
    st.tmx = ((e.clientX - r.left) / r.width - 0.5) * 2;
    st.tmy = ((e.clientY - r.top) / r.height - 0.5) * 2;
  }

  return {
    mount(el) {
      host = el;
      if (!built) build();
      host.appendChild(renderer.domElement);
      ro = new ResizeObserver(resize); ro.observe(host); resize();
      io = new IntersectionObserver(([e]) => { visible = e.isIntersecting; }, { threshold: 0 }); io.observe(host);
      window.addEventListener('pointermove', onMove);
      if (!raf) frame();
    },
    unmount() {
      cancelAnimationFrame(raf); raf = 0; visible = false;
      ro?.disconnect(); io?.disconnect();
      window.removeEventListener('pointermove', onMove);
      renderer?.domElement.remove(); host = null;
    },
    // p in [0,1]: one full turn across the hero's scroll range; reverses when scrolling up.
    setProgress(p) { st.progress = p; st.target = p * Math.PI * 2; },
  };
}
