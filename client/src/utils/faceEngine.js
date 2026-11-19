import { yawDegrees } from './faceRules.js';

// The on-device camera checks: MediaPipe's face detector (BlazeFace, 0.2 MB) and object detector (EfficientDet-Lite0 int8, 4.6 MB, used only for "a phone in view").
// Both run on the student's device; no video ever leaves it.
//
// Keeping the Railway bill flat: the big files (the 9 MB WebAssembly runtime, 2 MB compressed, and the models) are fetched FIRST from free public copies, jsDelivr's npm
// mirror and Google's own MediaPipe model bucket, each pinned to an exact version and checked against a SHA-384 hash before it is used (a changed file is refused).
// Only if that fails (blocked network, slow, wrong bytes) does the page fall back to the app's own copies on Railway. Each file is then cached by the browser,
// so a device downloads it once. The small JavaScript loader always comes from the app itself: no public host ever runs code here.
const MP = '0.10.21'; // must match @mediapipe/tasks-vision in package.json (the hash below would refuse anything else, and the app's own copy would be used)
const CDN = {
  wasm: { url: `https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@${MP}/wasm/vision_wasm_internal.wasm`, sri: 'sha384-5CHiizcG3SmHE9yb31ynp58+HxhuoCVp7RUsTP9sjbx28ItTh3QvnzETYPbiCp5U' },
  face: { url: 'https://storage.googleapis.com/mediapipe-models/face_detector/blaze_face_short_range/float16/1/blaze_face_short_range.tflite', sri: 'sha384-DK7LKyczaWlQp0NJO4TTv5wARoWlAWz57/exd62cy3KJJNpayeiX3cT7q3iANQSy' },
  phone: { url: 'https://storage.googleapis.com/mediapipe-models/object_detector/efficientdet_lite0/int8/1/efficientdet_lite0.tflite', sri: 'sha384-QiifnHk/OP0pOpJ7PS9ciyssRNWpOpv7lhjjrc094dvkjUjwTbFS39+SfVZyQABP' },
};
// the app's own copies (only downloaded from Railway when the public copy cannot be used)
const LOCAL = {
  loader: () => import('../../../node_modules/@mediapipe/tasks-vision/wasm/vision_wasm_internal.js?url').then((m) => m.default), // relative: a bare path is pre-bundled by the dev server, which breaks the loader
  wasm: () => import('@mp-wasm/vision_wasm_internal.wasm?url').then((m) => m.default),
  face: () => import('../assets/models/blaze_face_short_range.tflite?url').then((m) => m.default),
  phone: () => import('../assets/models/efficientdet_lite0_int8.tflite?url').then((m) => m.default),
};

const timeout = (ms) => { const c = new AbortController(); setTimeout(() => c.abort(), ms); return c.signal; };
// the public copy, checked against its hash, or else the app's own copy; resolves to a Blob
async function fetchChecked(key) {
  try {
    const r = await fetch(CDN[key].url, { integrity: CDN[key].sri, mode: 'cors', credentials: 'omit', signal: timeout(20000) });
    if (r.ok) return await r.blob();
  } catch { /* blocked, too slow or a wrong file: use the app's own copy */ }
  const r = await fetch(await LOCAL[key]());
  if (!r.ok) throw new Error(`${key} could not be loaded`);
  return r.blob();
}
const bytes = async (key) => new Uint8Array(await (await fetchChecked(key)).arrayBuffer());

let filesetP = null;
function fileset() { // the runtime is shared by both detectors and fetched once
  if (!filesetP) {
    filesetP = (async () => {
      const [loader, wasm] = await Promise.all([LOCAL.loader(), fetchChecked('wasm')]);
      return { wasmLoaderPath: loader, wasmBinaryPath: URL.createObjectURL(wasm.type === 'application/wasm' ? wasm : new Blob([wasm], { type: 'application/wasm' })) };
    })();
    filesetP.catch(() => { filesetP = null; });
  }
  return filesetP;
}

const makeFace = async (delegate) => {
  const [{ FaceDetector }, files, model] = await Promise.all([import('@mediapipe/tasks-vision'), fileset(), bytes('face')]);
  return FaceDetector.createFromOptions(files, { baseOptions: { modelAssetBuffer: model, delegate }, runningMode: 'VIDEO', minDetectionConfidence: 0.5, minSuppressionThreshold: 0.3 });
};
let faceP = null;
export function loadFaceDetector() {
  if (!faceP) {
    faceP = (async () => { try { return await makeFace('GPU'); } catch { return makeFace('CPU'); } })(); // the graphics chip when the device allows it, otherwise the processor
    faceP.catch(() => { faceP = null; }); // a failed load can be tried again
  }
  return faceP;
}
// the same detector on the processor only: for a device whose graphics chip loads the detector but then fails on every picture
let faceCpuP = null;
export function loadFaceDetectorCpu() {
  if (!faceCpuP) { faceCpuP = makeFace('CPU'); faceCpuP.catch(() => { faceCpuP = null; }); }
  return faceCpuP;
}

// The phone detector. The int8 model is small and fast on the processor (on the graphics chip it finds nothing), so it always runs there.
// minScore: how sure it must be (0.25 to 0.8, the admin's "sensitivity"). Only the "cell phone" class is asked for, which keeps it quick.
const phoneP = new Map();
export function loadPhoneDetector(minScore = 0.45) {
  if (!phoneP.has(minScore)) {
    const p = (async () => {
      const [{ ObjectDetector }, files, model] = await Promise.all([import('@mediapipe/tasks-vision'), fileset(), bytes('phone')]);
      return ObjectDetector.createFromOptions(files, { baseOptions: { modelAssetBuffer: model, delegate: 'CPU' }, runningMode: 'VIDEO', scoreThreshold: minScore, maxResults: 3, categoryAllowlist: ['cell phone'] });
    })();
    p.catch(() => phoneP.delete(minScore));
    phoneP.set(minScore, p);
  }
  return phoneP.get(minScore);
}

// Gives up after `ms` (a slow connection must not leave the exam waiting): the exam then uses the simple presence check.
const within = (p, ms) => Promise.race([p, new Promise((_, rej) => setTimeout(() => rej(new Error('timed out')), ms))]);
export const loadFaceDetectorWithin = (ms = 25000) => within(loadFaceDetector(), ms);
export const loadPhoneDetectorWithin = (minScore, ms = 40000) => within(loadPhoneDetector(minScore), ms);

// One look for faces: how many, how far the head is turned (when there is exactly one), and where the face is
export function readFaces(detector, video, t = performance.now()) {
  const r = detector.detectForVideo(video, t), list = (r && r.detections) || [];
  const w = video.videoWidth || 1, h = video.videoHeight || 1;
  const first = list[0], bb = first && first.boundingBox;
  return {
    faces: list.length,
    yaw: list.length === 1 ? yawDegrees((first.keypoints || []).map((k) => ({ x: k.x, y: k.y }))) : null, // the key points come back as 0..1 of the picture
    box: bb ? { x: bb.originX / w, y: bb.originY / h, w: bb.width / w, h: bb.height / h } : null,
  };
}
// One look for a phone: is one in view (above the sureness the detector was made with), how sure the detector is (0..1, for an immediate warning when
// it is very sure), and how long the look took (to slow down on a slow device)
export function readPhone(detector, video, t = performance.now()) {
  const t0 = performance.now();
  const r = detector.detectForVideo(video, t), list = (r && r.detections) || [];
  const score = list.reduce((m, d) => Math.max(m, ...((d.categories || []).map((c) => c.score || 0)), 0), 0);
  return { phone: list.length > 0, score, ms: performance.now() - t0 };
}
