import { useEffect, useRef } from 'react';
import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { buildGears, buildLaptop, buildChip, buildTruss, buildCap } from '../three/landing/models.js';

const BUILD = { gears: buildGears, laptop: buildLaptop, chip: buildChip, truss: buildTruss, cap: buildCap };

// Small self-contained 3D viewer for dashboard widgets (re-uses the landing page clay models).
export default function Model3D({ model, caption }) {
  const host = useRef(null);
  useEffect(() => {
    const el = host.current;
    let raf = 0, visible = true;
    let renderer;
    try { renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true }); } catch { el.textContent = '3D unavailable'; return undefined; }
    renderer.setPixelRatio(Math.min(devicePixelRatio, 1.5));
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    const scene = new THREE.Scene();
    scene.environment = new THREE.PMREMGenerator(renderer).fromScene(new RoomEnvironment(renderer), 0.04).texture;
    scene.add(new THREE.HemisphereLight(0xdfe6ff, 0x9a7a60, 0.8));
    const key = new THREE.DirectionalLight(0xfff0dc, 2.2); key.position.set(4, 8, 6); scene.add(key);
    const camera = new THREE.PerspectiveCamera(35, 1, 0.1, 100); camera.position.set(0, 1.2, 13); camera.lookAt(0, 0.2, 0);
    const m = (BUILD[model] || buildGears)();
    const pivot = new THREE.Group(); pivot.add(m.group); scene.add(pivot);
    el.appendChild(renderer.domElement);
    const size = () => { const w = el.clientWidth, h = el.clientHeight; if (w && h) { renderer.setSize(w, h, false); camera.aspect = w / h; camera.updateProjectionMatrix(); } };
    const ro = new ResizeObserver(size); ro.observe(el); size();
    const io = new IntersectionObserver(([e]) => { visible = e.isIntersecting; }); io.observe(el);
    const clock = new THREE.Clock();
    const frame = () => { raf = requestAnimationFrame(frame); if (!visible || document.hidden) return; const t = clock.getElapsedTime(); pivot.rotation.y = Math.sin(t * 0.5) * 0.6; m.update(t, 0.016); renderer.render(scene, camera); };
    frame();
    return () => { cancelAnimationFrame(raf); ro.disconnect(); io.disconnect(); renderer.dispose(); renderer.domElement.remove(); };
  }, [model]);
  return <div><div ref={host} style={{ width: '100%', height: 240 }} aria-label={caption || `${model} 3D model`} role="img" />{caption && <p className="muted small" style={{ textAlign: 'center', margin: '4px 0 0' }}>{caption}</p>}</div>;
}
