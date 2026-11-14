// The limits that keep a metered host's bill small: the in-process cache has a memory ceiling and uploads stop at the storage ceiling.
// No API or database needed.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

test('the cache stays under MEM_CACHE_MB however much is put into it', async () => {
  process.env.MEM_CACHE_MB = '2';
  delete require.cache[require.resolve('../src/config/cache')];
  const cache = require('../src/config/cache');
  for (let i = 0; i < 400; i++) await cache.set(`big${i}`, { pad: 'x'.repeat(20000) }, 60); // 400 x ~40 KB written, 2 MB allowed
  let kept = 0;
  for (let i = 0; i < 400; i++) if ((await cache.get(`big${i}`)) !== undefined) kept++;
  assert.ok(kept > 0 && kept <= 60, `kept ${kept} of 400 (about 40 KB each, 2 MB ceiling)`);
  assert.ok((await cache.get('big399')) !== undefined, 'the newest entry is kept');
  assert.equal(await cache.get('big0'), undefined, 'the oldest entry made room');
});

test('one answer larger than a quarter of the cache is not stored at all', async () => {
  process.env.MEM_CACHE_MB = '1';
  delete require.cache[require.resolve('../src/config/cache')];
  const cache = require('../src/config/cache');
  await cache.set('huge', { pad: 'x'.repeat(600000) }, 60);
  assert.equal(await cache.get('huge'), undefined);
  await cache.set('small', { n: 1 }, 60);
  assert.deepEqual(await cache.get('small'), { n: 1 });
});

test('uploads are refused once STORAGE_MAX_MB is reached, and 0 turns the limit off', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'lms-storage-'));
  fs.writeFileSync(path.join(dir, 'a.bin'), Buffer.alloc(600 * 1024));
  process.env.STORAGE_DIR = dir;
  process.env.STORAGE_MAX_MB = '1';
  for (const m of ['../src/config/env', '../src/services/storageGuard']) delete require.cache[require.resolve(m)];
  const guard = require('../src/services/storageGuard');
  await guard.assertRoom(100 * 1024); // 600 KB + 100 KB fits in 1 MB
  await assert.rejects(() => guard.assertRoom(600 * 1024), (e) => e.status === 507 && e.code === 'storage_full');
  process.env.STORAGE_MAX_MB = '0';
  await guard.assertRoom(50 * 1024 * 1024);
  fs.rmSync(dir, { recursive: true, force: true });
});

test('without WEB_CONCURRENCY the cluster starts at most three workers', () => {
  const src = fs.readFileSync(path.join(__dirname, '../src/cluster.js'), 'utf8');
  assert.match(src, /DEFAULT_WORKERS = 3/);
  assert.match(src, /Math\.min\(os\.availableParallelism\(\), DEFAULT_WORKERS\)/);
});
