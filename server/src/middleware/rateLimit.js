const rateLimit = require('express-rate-limit');

// Keyed by authenticated student when available (shared campus NAT would otherwise throttle everyone behind one IP).
const keyOf = (req) => (req.user ? `u${req.user.id}` : req.ip);

// A shed sign-in (503) is the server's doing, not a wrong password: it must not use up the visitor's failed-attempt allowance.
const notFailure = (_req, res) => res.statusCode < 400 || res.statusCode === 503;

const make = (windowMs, max, message) => rateLimit({
  windowMs, max, keyGenerator: keyOf, standardHeaders: true, legacyHeaders: false,
  message: { error: { message, code: 'rate_limited' } },
});

module.exports = {
  api: make(60_000, Number(process.env.API_RATE_LIMIT) || 900, 'Too many requests - slow down'),
  // Only FAILED sign-ins count. A shared campus address can sign thousands of students in per minute, while guessing a
  // password is capped per account+address (10 / 5 min) and per address overall (300 failures / min).
  login: [
    rateLimit({ windowMs: 60_000, max: Number(process.env.LOGIN_IP_FAILS) || 300, skipSuccessfulRequests: true, requestWasSuccessful: notFailure, standardHeaders: true, legacyHeaders: false, message: { error: { message: 'Too many failed sign-ins from this network - try again in a minute', code: 'rate_limited' } } }),
    rateLimit({
      windowMs: 5 * 60_000, max: Number(process.env.LOGIN_ACCOUNT_FAILS) || 10, skipSuccessfulRequests: true, requestWasSuccessful: notFailure, standardHeaders: true, legacyHeaders: false,
      keyGenerator: (req) => `${String((req.body && req.body.regId) || '').trim().toUpperCase().slice(0, 32)}|${req.ip}`,
      message: { error: { message: 'Too many failed attempts for this account - try again in a few minutes', code: 'rate_limited' } },
    }),
  ],
  // the database health check is public and costs a query each time
  health: make(60_000, 60, 'Too many requests'),
  password: make(60_000, 10, 'Too many password attempts - slow down'),
  // the access code of the hidden tools: five WRONG tries a minute per account (a right one does not count, but once the limit is reached even it waits)
  unlock: rateLimit({ windowMs: 60_000, max: 5, keyGenerator: keyOf, skipSuccessfulRequests: true, requestWasSuccessful: (_req, res) => !res.locals.unlockFailed, standardHeaders: true, legacyHeaders: false, message: { error: { message: 'Too many tries - wait a minute', code: 'rate_limited' } } }),
  // video sync fires every ~10 s per watcher; allow bursts (pause/seek) but stop scripted floods
  progress: make(60_000, 40, 'Progress sync rate exceeded'),
  submit: make(60_000, 20, 'Too many submissions - slow down'),
  presence: make(60_000, 10, 'Presence ping rate exceeded'),
  autosave: make(60_000, 120, 'Autosave rate exceeded'),
};
