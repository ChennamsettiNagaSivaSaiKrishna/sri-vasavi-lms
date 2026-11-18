// Read-through cache. Uses Redis when REDIS_URL is set (shared by every cluster worker), otherwise a bounded
// in-process TTL map. Only tenant-wide or slow-changing data is cached; per-student writes always hit MySQL.
const env = require('./env');

let redis = null;
if (env.redisUrl) {
  const Redis = require('ioredis');
  redis = new Redis(env.redisUrl, { maxRetriesPerRequest: 1, enableOfflineQueue: false, lazyConnect: false });
  redis.on('error', () => { /* degrade to memory cache */ });
}

// The in-process cache is bounded by size as well as by count: on a host that bills for memory an unbounded cache is a bill that grows
// with traffic. Course outlines can be tens of KB each, so a count limit alone is not enough. MEM_CACHE_MB sets the ceiling per worker (default 24).
const MAX_ENTRIES = 3000;
const MAX_BYTES = (Number(process.env.MEM_CACHE_MB) || 24) * 1024 * 1024;
const mem = new Map();
let memBytes = 0;
const inflight = new Map();

const memDrop = (key) => { const old = mem.get(key); if (old) { memBytes -= old.size; mem.delete(key); } };
function memGet(key) {
  const hit = mem.get(key);
  if (!hit) return undefined;
  if (hit.exp < Date.now()) { memDrop(key); return undefined; }
  return hit.v;
}
function memSet(key, v, ttlMs) {
  let size = 0;
  try { size = JSON.stringify(v).length * 2; } catch { size = 0; } // UTF-16 in memory: about two bytes a character
  if (size > MAX_BYTES / 4) return; // one huge answer must not push everything else out
  memDrop(key);
  while ((mem.size >= MAX_ENTRIES || memBytes + size > MAX_BYTES) && mem.size) memDrop(mem.keys().next().value); // oldest first
  mem.set(key, { v, exp: Date.now() + ttlMs, size });
  memBytes += size;
}

async function get(key) {
  if (redis && redis.status === 'ready') {
    try { const s = await redis.get(key); return s == null ? undefined : JSON.parse(s); } catch { /* fall through */ }
  }
  return memGet(key);
}
async function set(key, value, ttlSec) {
  memSet(key, value, ttlSec * 1000);
  if (redis && redis.status === 'ready') { try { await redis.set(key, JSON.stringify(value), 'EX', ttlSec); } catch { /* ignore */ } }
}
async function del(...keys) {
  keys.forEach(memDrop);
  if (redis && redis.status === 'ready') { try { await redis.del(...keys); } catch { /* ignore */ } }
}

// Cache-aside with single-flight: concurrent misses for one key share a single loader call (prevents stampedes).
// An answer of "nothing" (null / undefined) is never remembered, so one moment of "not found" cannot stay on screen for minutes; `keep(value)` can also
// refuse an answer that looks incomplete (it is still returned to the caller that asked, just not stored for the next one).
async function wrap(key, ttlSec, loader, keep) {
  const hit = await get(key);
  if (hit !== undefined) return hit;
  if (inflight.has(key)) return inflight.get(key);
  const p = (async () => {
    try { const v = await loader(); if (v != null && (!keep || keep(v))) await set(key, v, ttlSec); return v; } finally { inflight.delete(key); }
  })();
  inflight.set(key, p);
  return p;
}

module.exports = { get, set, del, wrap, redis };
