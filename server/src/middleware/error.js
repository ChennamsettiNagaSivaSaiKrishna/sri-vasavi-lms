const { HttpError } = require('../utils/errors');

function notFound(req, res) {
  res.status(404).json({ error: { message: `No route for ${req.method} ${req.path}`, code: 'not_found' } });
}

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
  console.error(`[${req.method} ${req.originalUrl}]`, err);
  return res.status(500).json({ error: { message: 'Internal server error', code: 'internal' } });
}

module.exports = { notFound, errorHandler };
