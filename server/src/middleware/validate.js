const { bad } = require('../utils/errors');

// Tiny schema validator: { field: (value) => true | 'message' }. Keeps controllers free of ad-hoc checks.
const validate = (rules) => (req, _res, next) => {
  for (const [field, check] of Object.entries(rules)) {
    const r = check(req.body ? req.body[field] : undefined);
    if (r !== true) return next(bad(typeof r === 'string' ? r : `Invalid ${field}`, 'validation'));
  }
  return next();
};

const rx = (re, msg) => (v) => (typeof v === 'string' && re.test(v.trim())) || msg;
const num = (min, max, msg) => (v) => (typeof v === 'number' && Number.isFinite(v) && v >= min && v <= max) || msg;
const bool = (msg) => (v) => typeof v === 'boolean' || msg;
const oneOf = (list, msg) => (v) => list.includes(v) || msg;
const str = (min, max, msg) => (v) => (typeof v === 'string' && v.trim().length >= min && v.length <= max) || msg;

module.exports = { validate, rx, num, bool, oneOf, str };
