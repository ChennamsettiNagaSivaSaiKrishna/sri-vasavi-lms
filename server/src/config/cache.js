// Read-through cache. Uses Redis when REDIS_URL is set (shared by every cluster worker), otherwise a bounded
// in-process TTL map. Only tenant-wide or slow-changing data is cached; per-student writes always hit MySQL.
const env = require('./env');

let redis = null;
if (env.redisUrl) {
  const Redis = require('ioredis');
  redis = new Redis(env.redisUrl, { maxRetriesPerRequest: 1, enableOfflineQueue: false, lazyConnect: false });
  redis.on('error', () => { /* degrade to memory cache */ });
}

const MAX_ENTRIES = 5000;
const mem = new Map();
const inflight = new Map();

function memGet(key) {
  const hit = mem.get(key);
  if (!hit) return undefined;
  if (hit.exp < Date.now()) { mem.delete(key); return undefined; }
  return hit.v;
}
function memSet(key, v, ttlMs) {
  if (mem.size >= MAX_ENTRIES) mem.delete(mem.keys().next().value);
  mem.set(key, { v, exp: Date.now() + ttlMs });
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
  keys.forEach((k) => mem.delete(k));
  if (redis && redis.status === 'ready') { try { await redis.del(...keys); } catch { /* ignore */ } }
}

// Cache-aside with single-flight: concurrent misses for one key share a single loader call (prevents stampedes).
async function wrap(key, ttlSec, loader) {
  const hit = await get(key);
  if (hit !== undefined) return hit;
  if (inflight.has(key)) return inflight.get(key);
  const p = (async () => {
    try { const v = await loader(); await set(key, v, ttlSec); return v; } finally { inflight.delete(key); }
  })();
  inflight.set(key, p);
  return p;
}

module.exports = { get, set, del, wrap, redis };
