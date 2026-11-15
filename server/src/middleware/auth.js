const jwt = require('jsonwebtoken');
const env = require('../config/env');
const { unauthorized, forbidden } = require('../utils/errors');
const revocation = require('../config/revocation');

// Stateless auth: the signed token carries the user, tenant, every role they hold and the ACTIVE role,
// so authenticated requests need no session lookup. Switching role issues a fresh token.
function requireAuth(req, _res, next) {
  const header = req.headers.authorization || '';
  const token = header.startsWith('Bearer ') ? header.slice(7) : null;
  if (!token) return next(unauthorized());
  try {
    const p = jwt.verify(token, env.jwtSecret, { algorithms: ['HS256'] });
    if (revocation.isRevoked(p.sub, p.iat)) return next(unauthorized('Session ended - please sign in again'));
    req.user = { id: p.sub, tenantId: p.tid, role: p.role, roles: p.roles || [p.role], mustChange: !!p.mcp, tools: !!p.tools };
    return next();
  } catch {
    return next(unauthorized('Session expired - please sign in again'));
  }
}

// Allows the request only while the ACTIVE role is one of the listed roles.
const requireRole = (...allowed) => (req, _res, next) => (req.user && allowed.includes(req.user.role) ? next() : next(forbidden('Your current role cannot do this')));

// mustChange: the account still has the default password; the token then only opens the change-password call (see mustChangeGuard).
// tools: the Admin typed the access code, so this sign-in may open the UI Builder and the Certificate Template (it ends with the token).
const sign = (user, roles, active, mustChange = false, tools = false) => jwt.sign({ sub: user.id, tid: user.tenant_id ?? user.tenantId, roles, role: active, ...(mustChange ? { mcp: 1 } : {}), ...(tools ? { tools: 1 } : {}) }, env.jwtSecret, { algorithm: 'HS256', expiresIn: env.jwtTtl });

// The two hidden tools: refused for every request that was not signed with the access code, whatever the role.
const requireTools = (req, _res, next) => (req.user && req.user.tools ? next() : next(forbidden('This tool is locked', 'tools_locked')));

const mustChangeGuard = (req, _res, next) => (req.user && req.user.mustChange ? next(forbidden('Set a new password before you continue', 'password_change_required')) : next());

module.exports = { requireAuth, requireRole, requireTools, sign, mustChangeGuard };
