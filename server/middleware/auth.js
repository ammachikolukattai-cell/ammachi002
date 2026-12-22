import jwt from 'jsonwebtoken';
import { env } from '../config/env.js';

export const USER_COOKIE_NAME = 'amk_user_token';
export const ADMIN_COOKIE_NAME = 'amk_admin_token';

function isHttpsRequest(req) {
  return req.secure || req.get('x-forwarded-proto') === 'https';
}

export function buildAuthCookieOptions(req, maxAgeMs = 7 * 24 * 60 * 60 * 1000) {
  const secure = isHttpsRequest(req);
  const opts = {
    httpOnly: true,
    sameSite: secure ? 'none' : 'lax',
    secure,
    path: '/',
    maxAge: maxAgeMs,
  };
  if (secure) {
    opts.partitioned = true;
  }
  return opts;
}

export function signUserToken(user) {
  return jwt.sign(
    { sub: user.id, role: 'customer', name: user.name, phone: user.phone },
    env.jwtSecret,
    { expiresIn: '7d' }
  );
}

export function signAdminToken(admin) {
  return jwt.sign(
    { sub: admin.id, role: admin.role || 'super_admin', email: admin.email, name: admin.name, scope: 'admin' },
    env.jwtSecret,
    { expiresIn: '12h' }
  );
}

function readToken(req, cookieName) {
  if (req.cookies && req.cookies[cookieName]) {
    return req.cookies[cookieName];
  }
  const authHeader = req.get('authorization') || '';
  if (authHeader.startsWith('Bearer ')) {
    return authHeader.slice(7).trim();
  }
  return null;
}

export function attachOptionalUser(req, _res, next) {
  const token = readToken(req, USER_COOKIE_NAME);
  if (!token) {
    req.user = null;
    return next();
  }
  try {
    const payload = jwt.verify(token, env.jwtSecret);
    if (payload && payload.role === 'customer') {
      req.user = payload;
    } else {
      req.user = null;
    }
  } catch {
    req.user = null;
  }
  return next();
}

export function requireUser(req, res, next) {
  attachOptionalUser(req, res, () => {
    if (!req.user) {
      return res.status(401).json({ error: 'Please sign in to continue.' });
    }
    return next();
  });
}

export function requireAdmin(req, res, next) {
  const token = readToken(req, ADMIN_COOKIE_NAME);
  if (!token) {
    return res.status(401).json({ error: 'Administrator authentication required.' });
  }
  try {
    const payload = jwt.verify(token, env.jwtSecret);
    if (!payload || payload.scope !== 'admin') {
      return res.status(403).json({ error: 'Forbidden: admin access required.' });
    }
    req.admin = payload;
    return next();
  } catch {
    return res.status(401).json({ error: 'Session expired. Please sign in again.' });
  }
}

export function requireAdminRole(allowedRoles) {
  return (req, res, next) => {
    if (!req.admin || !allowedRoles.includes(req.admin.role)) {
      return res.status(403).json({ error: 'Insufficient role permissions for this action.' });
    }
    return next();
  };
}
