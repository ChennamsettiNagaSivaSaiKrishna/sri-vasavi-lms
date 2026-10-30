const authService = require('../services/authService');
const { wrap, bad, notFound } = require('../utils/errors');

exports.login = wrap(async (req, res) => {
  const { regId, password, tenant } = req.body || {};
  if (typeof regId !== 'string' || typeof password !== 'string' || !regId || !password) throw bad('Registration ID and password are required', 'validation');
  res.json(await authService.login(tenant, regId, password));
});

exports.me = wrap(async (req, res) => {
  const user = await authService.present(req.user.id, req.user.role, req.user.tools);
  if (!user) throw notFound('Account not found');
  res.json({ user });
});

exports.changePassword = wrap(async (req, res) => {
  const { currentPassword, newPassword } = req.body || {};
  res.json(await authService.changePassword(req.user, currentPassword, newPassword));
});

exports.unlockTools = wrap(async (req, res) => {
  const r = await authService.unlockTools(req.user, req.body && req.body.phrase);
  res.locals.unlockFailed = !r.unlocked; // the rate limiter counts only wrong codes
  res.json(r);
});
exports.lockTools = wrap(async (req, res) => res.json(await authService.lockTools(req.user)));

exports.switchRole = wrap(async (req, res) => {
  const role = req.body && req.body.role;
  if (typeof role !== 'string') throw bad('role is required', 'validation');
  res.json(await authService.switchRole(req.user, role));
});
