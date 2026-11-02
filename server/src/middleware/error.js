const { HttpError } = require('../utils/errors');

function notFound(req, res) {
  res.status(404).json({ error: { message: `No route for ${req.method} ${req.path}`, code: 'not_found' } });
}

const DB_DOWN = new Set(['ETIMEDOUT', 'ENOTFOUND', 'EAI_AGAIN', 'ECONNRESET', 'EHOSTUNREACH', 'ENETUNREACH', 'ER_ACCESS_DENIED_ERROR', 'ER_DBACCESS_DENIED_ERROR', 'ER_BAD_DB_ERROR', 'ER_CON_COUNT_ERROR', 'ER_SERVER_SHUTDOWN', 'CR_SERVER_LOST', 'HANDSHAKE_SSL_ERROR']);
const isDbDown = (err) => !!err && (DB_DOWN.has(err.code) || /ssl|tls|certificate/i.test(String(err.message || '')));

// eslint-disable-next-line no-unused-vars
function errorHandler(err, req, res, _next) {
  if (err instanceof HttpError) { if (err.status === 503) res.set('Retry-After', '3'); return res.status(err.status).json({ error: { message: err.message, code: err.code } }); }
  if (err && err.type === 'entity.too.large') return res.status(413).json({ error: { message: 'Payload too large', code: 'too_large' } });
  if (err && err.type === 'entity.parse.failed') return res.status(400).json({ error: { message: 'Malformed JSON body', code: 'bad_json' } });
  // Pool exhaustion / connection loss: tell clients to back off rather than hanging.
  // mysql2 raises a plain Error('Queue limit reached.') (no code) when the bounded pool queue is full.
  if (err && (err.code === 'POOL_ENQUEUELIMIT' || err.code === 'ECONNREFUSED' || err.code === 'PROTOCOL_CONNECTION_LOST' || err.message === 'Queue limit reached.')) {
    res.set('Retry-After', '2');
    return res.status(503).json({ error: { message: 'Service busy - retry shortly', code: 'unavailable' } });
  }
  // Database unreachable, asleep (free-tier hosts power idle databases off), refusing the credentials, or failing TLS: a clear 503 instead of a bare 500.
  // The first line of the log names the cause so it is visible in the host's log view.
  if (isDbDown(err)) {
    console.error(`[${req.method} ${req.originalUrl}] database unavailable: ${err.code || err.name}: ${err.message}`);
    res.set('Retry-After', '10');
    return res.status(503).json({ error: { message: 'The database is not reachable right now. Please try again in a minute.', code: 'db_unavailable' } });
  }
  console.error(`[${req.method} ${req.originalUrl}]`, err);
  return res.status(500).json({ error: { message: 'Internal server error', code: 'internal' } });
}

module.exports = { notFound, errorHandler, isDbDown };
