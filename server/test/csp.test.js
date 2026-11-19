// In production the API also serves the app, so its security headers decide whether embedded lessons can play.
// Regression for "Video failed to load" on the hosted app: the CSP blocked the YouTube IFrame API script and iframe,
// and helmet's default `Referrer-Policy: no-referrer` makes YouTube refuse every embed.
// Starts a throw-away production server on its own port (needs the dev database settings, like the other tests).
const test = require('node:test');
const assert = require('node:assert/strict');
const { spawn } = require('node:child_process');
const path = require('node:path');

const PORT = 4190 + Math.floor(Math.random() * 9);
let child;
let headers;

test.before(async () => {
  child = spawn(process.execPath, [path.join(__dirname, '../src/server.js')], {
    env: { ...process.env, NODE_ENV: 'production', PORT: String(PORT), JWT_SECRET: 'csp-test-secret-not-the-default-value', CLIENT_ORIGIN: `http://localhost:${PORT}` },
    stdio: process.env.TEST_VERBOSE ? 'inherit' : 'ignore',
  });
  for (let i = 0; i < 160; i++) {
    try { const r = await fetch(`http://127.0.0.1:${PORT}/api/health`); headers = r.headers; if (r.ok) return; } catch { /* not up yet */ }
    await new Promise((r) => setTimeout(r, 250));
  }
  throw new Error('production server did not start');
});
test.after(() => { child?.kill(); });

const directive = (name) => (headers.get('content-security-policy') || '').split(';').map((s) => s.trim()).find((s) => s.startsWith(`${name} `)) || '';

test('CSP lets the YouTube IFrame API script load', () => {
  assert.match(directive('script-src'), /https:\/\/www\.youtube\.com/);
  assert.match(directive('script-src'), /'self'/);
});

test('CSP lets the YouTube player iframe load, and nothing else may be framed', () => {
  assert.match(directive('frame-src'), /https:\/\/www\.youtube-nocookie\.com/);
  assert.doesNotMatch(directive('frame-src'), /\*|http:/);
});

test('CSP still allows https video files and blocks inline scripts', () => {
  assert.match(directive('media-src'), /https:/);
  assert.doesNotMatch(directive('script-src'), /'unsafe-inline'|'unsafe-eval'/);
  // the on-device face model is WebAssembly that ships with the app: it may compile, but text still cannot be run as code
  assert.match(directive('script-src'), /'wasm-unsafe-eval'/);
});

test('the referrer policy sends the origin to YouTube (it refuses embeds without one)', () => {
  assert.equal(headers.get('referrer-policy'), 'strict-origin-when-cross-origin');
});

test('CSP trusts no public script host (the spreadsheet and PDF libraries ship inside the app) and locks plugins, base URL, forms and framing', () => {
  assert.doesNotMatch(directive('script-src'), /jsdelivr|cdnjs|unpkg|googleapis/i);
  assert.match(directive('object-src'), /'none'/);
  assert.match(directive('base-uri'), /'self'/);
  assert.match(directive('form-action'), /'self'/);
  assert.match(directive('frame-ancestors'), /'self'/);
  // the camera checks may FETCH (not run) their pinned, hash-checked runtime and models from these two free hosts; nothing else
  assert.match(directive('connect-src'), /^connect-src 'self' blob: https:\/\/cdn\.jsdelivr\.net https:\/\/storage\.googleapis\.com$/);
});

test('the other security headers are on: HSTS for a year, nosniff, no framing, camera only, nothing cached, no server banner', () => {
  assert.match(headers.get('strict-transport-security') || '', /max-age=31536000/);
  assert.match(headers.get('x-content-type-options') || '', /nosniff/);
  assert.match(headers.get('x-frame-options') || '', /SAMEORIGIN|DENY/i);
  assert.match(headers.get('permissions-policy') || '', /camera=\(self\)/);
  assert.match(headers.get('permissions-policy') || '', /microphone=\(\)/);
  assert.match(headers.get('permissions-policy') || '', /geolocation=\(\)/);
  assert.match(headers.get('cache-control') || '', /no-store/);
  assert.equal(headers.get('x-powered-by'), null);
});
