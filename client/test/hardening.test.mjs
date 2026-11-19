// Keeps the browser code free of the things that would weaken the site: public script hosts, passwords or access codes written into pages,
// a hard-wired server address, and unreviewed ways to put markup on the screen.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const SRC = path.join(path.dirname(fileURLToPath(import.meta.url)), '../src');
const files = [];
(function walk(d) { for (const e of fs.readdirSync(d, { withFileTypes: true })) { const p = path.join(d, e.name); if (e.isDirectory()) walk(p); else if (/\.(jsx?|mjs|css|html)$/.test(e.name)) files.push(p); } })(SRC);
const rel = (f) => path.relative(SRC, f).split(path.sep).join('/');
const hits = (re, only = () => true) => files.filter((f) => only(rel(f))).flatMap((f) => fs.readFileSync(f, 'utf8').split(/\r?\n/).map((line, i) => (re.test(line) ? `${rel(f)}:${i + 1}` : null)).filter(Boolean));

test('no code is fetched from a public CDN: libraries are bundled with the app', () => {
  assert.deepEqual(hits(/cdn\.jsdelivr|cdnjs\.cloudflare|unpkg\.com|cdn\.sheetjs|esm\.sh|skypack/i, (f) => f !== 'utils/faceEngine.js'), []);
  // the one exception: the camera checks' WebAssembly runtime and models are FETCHED (never added as a script) from a pinned public copy, and every such line carries
  // the SHA-384 hash the browser checks before using it; the JavaScript loader itself always comes from the app
  const engine = fs.readFileSync(path.join(SRC, 'utils/faceEngine.js'), 'utf8').split(/\r?\n/).filter((l) => /https:\/\//.test(l) && !/^\s*\/\//.test(l));
  assert.ok(engine.length >= 3 && engine.every((l) => /sri: 'sha384-[A-Za-z0-9+/]{64}'/.test(l)), engine.join('\n'));
  assert.ok(engine.every((l) => !/\.js['`]/.test(l)), 'no script is fetched from a public host');
  // the YouTube player API is the one remote script, and only utils/youtube.js may add it
  assert.deepEqual(hits(/createElement\(['"]script['"]\)/, (f) => f !== 'utils/youtube.js'), []);
});

test('no password, access code, key or server address is written into the pages', () => {
  assert.deepEqual(hits(/Srivasavi@123|veda@123|jujubi/i), []);
  assert.deepEqual(hits(/localhost|127\.0\.0\.1|VITE_API_URL|api[_-]?key|secret\s*[:=]/i), []);
  assert.match(fs.readFileSync(path.join(SRC, 'api/client.js'), 'utf8'), /const BASE = '\/api'/, 'the API is always this site\'s own /api');
});

test('markup is put on the screen only in the reviewed places', () => {
  // AchBadge.jsx draws the built-in icon paths (the same fixed table Icon.jsx uses, looked up by the badge's icon name; an unknown name draws nothing) inside the glass
  const allowed = new Set(['components/Avatar.jsx', 'components/Icon.jsx', 'components/FlameBadge.jsx', 'components/widgets.jsx', 'components/AchBadge.jsx']);
  const found = hits(/dangerouslySetInnerHTML/).map((h) => h.split(':')[0]).filter((f) => !allowed.has(f));
  assert.deepEqual(found, [], 'a new dangerouslySetInnerHTML must be reviewed and added to this list');
  assert.deepEqual(hits(/\.innerHTML\s*=(?!=)/, (f) => f !== 'components/widgets.jsx'), [], 'only the rich-text editor writes innerHTML');
  assert.deepEqual(hits(/\beval\(|new Function\(|document\.write\(|javascript:/), []);
});

test('links that open another page always carry rel="noopener"', () => {
  const bad = files.filter((f) => f.endsWith('.jsx')).flatMap((f) => fs.readFileSync(f, 'utf8').split(/\r?\n/).map((line, i) => (/target=["']_blank["']/.test(line) && !/rel=["'][^"']*(noopener|noreferrer)/.test(line) ? `${rel(f)}:${i + 1}` : null)).filter(Boolean));
  assert.deepEqual(bad, []);
});
