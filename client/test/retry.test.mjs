// A read, and the sign-in, are repeated when the connection is refused or dropped; nothing else is repeated blindly. No browser or server needed:
// fetch is replaced by a script that fails a set number of times, and the client is loaded with its Vite-only setting swapped for a plain value.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const store = {};
globalThis.localStorage = { getItem: (k) => store[k] ?? null, setItem: (k, v) => { store[k] = String(v); }, removeItem: (k) => { delete store[k]; } };
const realSetTimeout = globalThis.setTimeout;
globalThis.setTimeout = (fn) => realSetTimeout(fn, 0); // no waiting between tries in the test

const src = fs.readFileSync(new URL('../src/api/client.js', import.meta.url), 'utf8').replace('import.meta.env.VITE_API_URL', 'undefined');
const file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'lms-client-')), 'client.mjs');
fs.writeFileSync(file, src);
const { api } = await import(pathToFileURL(file).href);

const script = (steps) => { let i = 0; const calls = []; globalThis.fetch = async (url, init) => { calls.push(init.method); const s = steps[Math.min(i++, steps.length - 1)]; if (s === 'refused') throw new TypeError('fetch failed'); return new Response(JSON.stringify(s.body ?? {}), { status: s.status ?? 200, headers: { 'content-type': 'application/json' } }); }; return calls; };

test('a read whose connection is refused twice succeeds on the third try', async () => {
  const calls = script(['refused', 'refused', { body: { ok: 1 } }]);
  assert.deepEqual(await api.get('/courses/catalog'), { ok: 1 });
  assert.equal(calls.length, 3);
});

test('a read gives up after three tries and says the server cannot be reached', async () => {
  const calls = script(['refused']);
  await assert.rejects(() => api.get('/courses'), (e) => e.status === 0 && e.code === 'network');
  assert.equal(calls.length, 3);
});

test('a write is never repeated on a dropped connection', async () => {
  const calls = script(['refused']);
  await assert.rejects(() => api.post('/courses/c1/enrol', {}), (e) => e.status === 0);
  assert.equal(calls.length, 1);
});

test('a refused answer such as "not found" is not repeated', async () => {
  const calls = script([{ status: 404, body: { error: { message: 'Course not found' } } }]);
  await assert.rejects(() => api.get('/courses/x'), (e) => e.status === 404);
  assert.equal(calls.length, 1);
});
