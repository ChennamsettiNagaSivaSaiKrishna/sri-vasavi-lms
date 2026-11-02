// Test media. A real (tiny) WebM is recorded inside the browser so no external file or network is needed, and a minimal valid PDF.
const PDF = Buffer.from('%PDF-1.4\n1 0 obj<</Type/Catalog/Pages 2 0 R>>endobj\n2 0 obj<</Type/Pages/Kids[3 0 R]/Count 1>>endobj\n3 0 obj<</Type/Page/Parent 2 0 R/MediaBox[0 0 200 200]>>endobj\ntrailer<</Root 1 0 R>>\n%%EOF');

async function recordWebm(page, seconds = 6) {
  const b64 = await page.evaluate(async (secs) => {
    const c = document.createElement('canvas'); c.width = 320; c.height = 180; const x = c.getContext('2d');
    const stream = c.captureStream(15); const rec = new MediaRecorder(stream, { mimeType: 'video/webm' }); const chunks = [];
    rec.ondataavailable = (e) => chunks.push(e.data);
    let n = 0; const t = setInterval(() => { x.fillStyle = `hsl(${(n * 12) % 360} 70% 50%)`; x.fillRect(0, 0, 320, 180); x.fillStyle = '#fff'; x.font = '28px sans-serif'; x.fillText(`QA clip ${n++}`, 20, 100); }, 66);
    rec.start(); await new Promise((r) => setTimeout(r, secs * 1000)); clearInterval(t); const done = new Promise((r) => { rec.onstop = r; }); rec.stop(); await done;
    const buf = new Uint8Array(await new Blob(chunks, { type: 'video/webm' }).arrayBuffer()); let s = ''; for (let i = 0; i < buf.length; i += 0x8000) s += String.fromCharCode(...buf.subarray(i, i + 0x8000)); return btoa(s);
  }, seconds);
  return Buffer.from(b64, 'base64');
}

// Serve the clip (with Range support, as a real host would) for any https://qa-media.test/* request
async function serveClip(context, clip, host = 'qa-media.test') {
  await context.route(`https://${host}/**`, (route) => {
    const range = route.request().headers().range; const total = clip.length;
    if (range) { const m = /bytes=(\d+)-(\d*)/.exec(range); const s = Number(m[1]), e = m[2] ? Number(m[2]) : total - 1; return route.fulfill({ status: 206, headers: { 'content-type': 'video/webm', 'accept-ranges': 'bytes', 'content-range': `bytes ${s}-${e}/${total}`, 'content-length': String(e - s + 1) }, body: clip.subarray(s, e + 1) }); }
    return route.fulfill({ status: 200, headers: { 'content-type': 'video/webm', 'accept-ranges': 'bytes', 'content-length': String(total) }, body: clip });
  });
}
module.exports = { PDF, recordWebm, serveClip };
