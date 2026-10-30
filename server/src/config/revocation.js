const db = require('./db');

// Tokens are stateless JWTs, so ending a session early (account deactivated, password reset or changed) needs a
// side list. It holds only users whose sessions were ever cut, so it stays tiny and is re-read every few seconds
// instead of looking the user up on every request. A token is refused when the user is blocked or when it was
// issued before the user's revocation time.
const REFRESH_MS = 5000;
const map = new Map(); // userId -> { at: epoch seconds, blocked }
let timer;

async function refresh() {
  try {
    const rows = await db.query('SELECT user_id, revoked_at, blocked FROM user_revocations');
    map.clear();
    for (const r of rows) map.set(Number(r.user_id), { at: Number(r.revoked_at), blocked: !!r.blocked });
  } catch { /* table missing or DB briefly down: keep the last known list */ }
}

function start() {
  if (timer) return;
  refresh();
  timer = setInterval(refresh, REFRESH_MS);
  timer.unref();
}

const isRevoked = (userId, issuedAt) => {
  const r = map.get(Number(userId));
  return !!r && (r.blocked || Number(issuedAt) < r.at);
};

// Cuts every token issued before now (to the second). block=true also refuses tokens issued later (deactivated account),
// block=false lifts that, and leaving it out keeps the account's current state (password reset on a deactivated account).
async function revoke(userId, { block } = {}) {
  const at = Math.floor(Date.now() / 1000);
  await db.query(
    'INSERT INTO user_revocations (user_id, revoked_at, blocked) VALUES (?,?,?) ON DUPLICATE KEY UPDATE revoked_at = VALUES(revoked_at), blocked = IF(? IS NULL, blocked, VALUES(blocked))',
    [userId, at, block ? 1 : 0, block === undefined ? null : 1],
  );
  const blocked = block === undefined ? !!(await db.one('SELECT blocked FROM user_revocations WHERE user_id = ?', [userId])).blocked : block;
  map.set(Number(userId), { at, blocked });
}

module.exports = { start, refresh, isRevoked, revoke };
