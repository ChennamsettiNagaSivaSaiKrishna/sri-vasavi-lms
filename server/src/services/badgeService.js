// Badge look, set by the admin under Badges: per badge a style, two colours, a drawn icon (with its weight and the shape it sits in),
// an animation and a rotation. Everything is checked against fixed lists here, so what reaches the browser is only ever a known class name,
// a hex colour or a known icon name.
const db = require('../config/db');
const cache = require('../config/cache');
const { bad } = require('../utils/errors');

const KINDS = ['new', 'updated', 'resume', 'closes', 'live', 'missed', 'certificate', 'unread'];
const STYLES = ['solid', 'soft', 'outline', 'clay', 'clay-bubble', 'sticker', 'sticker-filled', 'stamp', 'jelly', 'button3d', 'neon', 'ribbon', 'glass', 'dot'];
const ANIMS = ['none', 'pulse', 'glow', 'shine', 'bounce', 'wiggle', 'beacon', 'float', 'draw'];
// the drawn icons of client/src/components/badgeIcons.js
const ICONS = ['sparkle', 'star', 'check', 'checkCircle', 'refresh', 'undo', 'play', 'playCircle', 'alarm', 'hourglass', 'timer', 'live', 'dot', 'x', 'xCircle', 'alert',
  'flame', 'zap', 'cap', 'trophy', 'medal', 'bell', 'megaphone', 'mail', 'heart', 'bookmark', 'flag', 'clock', 'eye', 'gift', 'rocket', 'crown'];
const WEIGHTS = ['line', 'bold', 'solid', 'duo'];
const HOLDERS = ['none', 'circle', 'square', 'ring', 'hex', 'glass', 'seal', 'capsule', 'dot'];
const ROTATE = [-20, 20];
const HEX = /^#[0-9a-f]{6}$/i;

const base = { style: 'clay', showIcon: true, weight: 'bold', holder: 'none', anim: 'none', rotate: 0 };
const DEFAULTS = {
  new:         { ...base, color: '#e0662a', color2: '#ff9a5a', icon: 'sparkle' },
  updated:     { ...base, color: '#c98a06', color2: '#f2bc3b', icon: 'refresh' },
  resume:      { ...base, color: '#5b4bd6', color2: '#8a7cf2', icon: 'play' },
  closes:      { ...base, color: '#d9480f', color2: '#f27a3a', icon: 'alarm' },
  live:        { ...base, color: '#d62828', color2: '#f35b5b', icon: 'live', anim: 'pulse' },
  missed:      { ...base, color: '#8f2a3c', color2: '#c04a5e', icon: 'xCircle' },
  certificate: { ...base, color: '#1f9d55', color2: '#4cc785', icon: 'medal' },
  unread:      { ...base, color: '#e0662a', color2: '#ff9a5a', icon: 'bell', showIcon: false },
};

// One field is valid or not; an invalid one never reaches the browser.
const ok = {
  style: (v) => STYLES.includes(v), color: (v) => HEX.test(String(v)), color2: (v) => HEX.test(String(v)), icon: (v) => ICONS.includes(v),
  showIcon: (v) => typeof v === 'boolean', weight: (v) => WEIGHTS.includes(v), holder: (v) => HOLDERS.includes(v), anim: (v) => ANIMS.includes(v),
  rotate: (v) => Number.isInteger(v) && v >= ROTATE[0] && v <= ROTATE[1],
};

// Saved values on top of the defaults, field by field: anything missing or no longer valid (an emoji icon saved before the drawn icons) uses the default.
function merge(saved) {
  const out = {};
  for (const k of KINDS) {
    const s = saved && typeof saved[k] === 'object' && saved[k] ? saved[k] : {};
    out[k] = {};
    for (const f of Object.keys(ok)) out[k][f] = ok[f](s[f]) ? s[f] : DEFAULTS[k][f];
  }
  return out;
}

const MSG = {
  style: 'Unknown style', color: 'Colours must be like #e0662a', color2: 'Colours must be like #e0662a', icon: 'Unknown icon', showIcon: 'Show icon must be on or off',
  weight: 'Unknown icon weight', holder: 'Unknown icon holder', anim: 'Unknown animation', rotate: `Rotation must be a whole number from ${ROTATE[0]} to ${ROTATE[1]}`,
};
function clean(raw) {
  if (!raw || typeof raw !== 'object') throw bad('Send the badge settings', 'validation');
  const out = {};
  for (const k of KINDS) {
    const b = raw[k];
    if (b === undefined) continue;
    if (!b || typeof b !== 'object') throw bad(`Badge "${k}" is not valid`, 'validation');
    const v = { ...b, showIcon: !!b.showIcon, rotate: Number(b.rotate), weight: b.weight ?? DEFAULTS[k].weight, holder: b.holder ?? DEFAULTS[k].holder };
    out[k] = {};
    for (const f of Object.keys(ok)) {
      if (!ok[f](v[f])) throw bad(`${MSG[f]} ("${k}")`, 'validation');
      out[k][f] = typeof v[f] === 'string' && f.startsWith('color') ? v[f].toLowerCase() : v[f];
    }
  }
  return out;
}

const key = (tenantId) => `badges:${tenantId}`;
const get = (tenantId) => cache.wrap(key(tenantId), 60, async () => {
  const r = await db.one('SELECT config FROM badge_theme WHERE tenant_id = ?', [tenantId]);
  let saved = null;
  if (r) { try { saved = typeof r.config === 'string' ? JSON.parse(r.config) : r.config; } catch { saved = null; } }
  return merge(saved);
});

const options = () => ({ kinds: KINDS, styles: STYLES, anims: ANIMS, icons: ICONS, weights: WEIGHTS, holders: HOLDERS, rotate: ROTATE, defaults: DEFAULTS });

async function put(user, raw) {
  const next = { ...(await get(user.tenantId)), ...clean(raw) };
  await db.query('INSERT INTO badge_theme (tenant_id, config) VALUES (?, ?) ON DUPLICATE KEY UPDATE config = VALUES(config)', [user.tenantId, JSON.stringify(next)]);
  await cache.del(key(user.tenantId));
  return { badges: merge(next) };
}
async function reset(user) {
  await db.query('DELETE FROM badge_theme WHERE tenant_id = ?', [user.tenantId]);
  await cache.del(key(user.tenantId));
  return { badges: merge(null) };
}

module.exports = { get, put, reset, options, merge, clean, KINDS, STYLES, ANIMS, ICONS, WEIGHTS, HOLDERS, DEFAULTS };
