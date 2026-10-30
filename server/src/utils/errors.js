class HttpError extends Error {
  constructor(status, message, code) { super(message); this.status = status; this.code = code; }
}
const bad = (m, code) => new HttpError(400, m, code);
const unauthorized = (m = 'Authentication required') => new HttpError(401, m, 'unauthorized');
const forbidden = (m = 'Forbidden', code = 'forbidden') => new HttpError(403, m, code);
const notFound = (m = 'Not found') => new HttpError(404, m, 'not_found');
const busy = (m = 'Service busy - retry shortly') => new HttpError(503, m, 'unavailable');
const conflict = (m, code = 'conflict') => new HttpError(409, m, code);

// Wraps async route handlers so rejections reach the error middleware.
const wrap = (fn) => (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next);

module.exports = { HttpError, bad, unauthorized, forbidden, notFound, conflict, busy, wrap };
