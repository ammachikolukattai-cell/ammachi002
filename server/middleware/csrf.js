import crypto from 'crypto';

export const CSRF_COOKIE_NAME = 'amk_csrf';

function isHttpsRequest(req) {
  return req.secure || req.get('x-forwarded-proto') === 'https';
}

export function issueCsrfToken(req, res) {
  const token = req.cookies?.[CSRF_COOKIE_NAME] || crypto.randomBytes(24).toString('hex');
  const secure = isHttpsRequest(req);
  const opts = {
    httpOnly: true,
    sameSite: secure ? 'none' : 'lax',
    secure,
    path: '/',
    maxAge: 24 * 60 * 60 * 1000,
  };
  if (secure) opts.partitioned = true;
  res.cookie(CSRF_COOKIE_NAME, token, opts);
  return token;
}

export function verifyCsrf(req, res, next) {
  const method = req.method.toUpperCase();
  if (method === 'GET' || method === 'HEAD' || method === 'OPTIONS') {
    return next();
  }

  // Validate origin matches host when Origin header is present
  const origin = req.get('origin');
  const host = req.get('x-forwarded-host') || req.get('host');
  if (origin && host) {
    try {
      const originHost = new URL(origin).host;
      if (originHost !== host) {
        return res.status(403).json({ error: 'Invalid request origin.' });
      }
    } catch {
      return res.status(403).json({ error: 'Malformed Origin header.' });
    }
  }

  const cookieToken = req.cookies?.[CSRF_COOKIE_NAME];
  const headerToken = req.get('x-csrf-token');
  if (cookieToken && headerToken) {
    const a = Buffer.from(cookieToken);
    const b = Buffer.from(headerToken);
    if (a.length === b.length && crypto.timingSafeEqual(a, b)) {
      return next();
    }
    return res.status(403).json({ error: 'Invalid CSRF token. Please refresh the page.' });
  }

  // Require custom X-Requested-With header if CSRF cookie wasn't attached yet (e.g. iframe edge case)
  if (req.get('x-requested-with') === 'XMLHttpRequest') {
    return next();
  }

  return res.status(403).json({ error: 'Missing CSRF verification token.' });
}
