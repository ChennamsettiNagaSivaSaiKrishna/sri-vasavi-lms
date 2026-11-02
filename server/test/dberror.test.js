// A database that is asleep, refuses the credentials or fails TLS must surface as a clear 503, never a bare 500.
const test = require('node:test');
const assert = require('node:assert/strict');
const { errorHandler, isDbDown } = require('../src/middleware/error');

const run = (err) => {
  const out = { headers: {} };
  const res = { set: (k, v) => { out.headers[k] = v; return res; }, status: (c) => { out.status = c; return res; }, json: (b) => { out.body = b; return res; } };
  const log = console.error; console.error = () => {};
  try { errorHandler(err, { method: 'POST', originalUrl: '/api/auth/login' }, res, () => {}); } finally { console.error = log; }
  return out;
};
const coded = (code, message = 'x') => Object.assign(new Error(message), { code });

test('connection failures and refused credentials become 503 db_unavailable', () => {
  for (const c of ['ECONNREFUSED', 'ETIMEDOUT', 'ENOTFOUND', 'ECONNRESET', 'ER_ACCESS_DENIED_ERROR', 'ER_BAD_DB_ERROR', 'PROTOCOL_CONNECTION_LOST']) {
    const r = run(coded(c));
    assert.equal(r.status, 503, c);
  }
  const r = run(coded('ETIMEDOUT'));
  assert.equal(r.body.error.code, 'db_unavailable');
  assert.ok(r.headers['Retry-After']);
});
test('a TLS / certificate failure to the database is also a 503', () => {
  assert.equal(run(new Error('self-signed certificate in certificate chain')).status, 503);
  assert.equal(isDbDown(new Error('unable to verify the first certificate')), true);
});
test('an ordinary bug is still a 500 and leaks nothing', () => {
  const r = run(new TypeError("Cannot read properties of undefined (reading 'x')"));
  assert.equal(r.status, 500);
  assert.equal(r.body.error.message, 'Internal server error');
});
