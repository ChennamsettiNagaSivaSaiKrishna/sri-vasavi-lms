import { yawDegrees } from './faceRules.js';

// The on-device face detector (MediaPipe BlazeFace). The code, the WebAssembly runtime and the 0.2 MB model all ship with the app and are loaded only when an exam page
// asks for them, then cached by the browser; nothing is fetched from a third-party site and no video ever leaves the device.
let loading = null;
export function loadFaceDetector() {
  if (!loading) {
    loading = (async () => {
      const [{ FaceDetector }, loader, wasm, model] = await Promise.all([
        import('@mediapipe/tasks-vision'),
        import('@mp-wasm/vision_wasm_internal.js?url').then((m) => m.default),
        import('@mp-wasm/vision_wasm_internal.wasm?url').then((m) => m.default),
        import('../assets/models/blaze_face_short_range.tflite?url').then((m) => m.default),
      ]);
      const files = { wasmLoaderPath: loader, wasmBinaryPath: wasm };
      const make = (delegate) => FaceDetector.createFromOptions(files, { baseOptions: { modelAssetPath: model, delegate }, runningMode: 'VIDEO', minDetectionConfidence: 0.5, minSuppressionThreshold: 0.3 });
      try { return await make('GPU'); } catch { return make('CPU'); } // the graphics chip when the phone allows it, otherwise the processor
    })();
    loading.catch(() => { loading = null; }); // a failed load can be tried again
  }
  return loading;
}

// Loads the detector, but gives up after `ms` (a slow connection must not leave the exam waiting): the exam then uses the simple presence check.
export const loadFaceDetectorWithin = (ms = 25000) => Promise.race([loadFaceDetector(), new Promise((_, rej) => setTimeout(() => rej(new Error('face model timed out')), ms))]);

// One look at the camera: how many faces, how far the head is turned (when there is exactly one), and where the face is (for the box in the camera card)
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
