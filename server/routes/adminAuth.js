import express from 'express';
import bcrypt from 'bcryptjs';
import { getDb } from '../db/index.js';
import { env } from '../config/env.js';
import {
  ADMIN_COOKIE_NAME,
  buildAuthCookieOptions,
  requireAdmin,
  signAdminToken,
} from '../middleware/auth.js';
import { isValidEmail, sanitizeText } from '../utils/validation.js';

const router = express.Router();

router.get('/status', async (req, res, next) => {
  try {
    res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, proxy-revalidate');
    const db = await getDb();
    const adminCount = await db.countAdmins();
    const needsSetup = adminCount === 0 && !env.adminPassword;
    res.json({
      needsSetup,
      envPasswordConfigured: Boolean(env.adminPassword),
      defaultEmail: needsSetup ? env.adminInitialEmail : undefined,
      dbEngine: db.engine,
    });
  } catch (err) {
    next(err);
  }
});

// One-time atomic first-run admin claim endpoint (locks itself once claimed or when ADMIN_PASSWORD is set)
router.post('/setup', async (req, res, next) => {
  try {
    const db = await getDb();
    if (env.adminPassword) {
      return res.status(403).json({
        error: 'Admin setup is disabled because ADMIN_PASSWORD is configured on the server.',
      });
    }
    const existingCount = await db.countAdmins();
    if (existingCount > 0) {
      return res.status(403).json({
        error: 'Administrator account has already been set up. Please sign in.',
      });
    }

    const name = sanitizeText(req.body?.name || 'Store Administrator', 120);
    const email = sanitizeText(req.body?.email || env.adminInitialEmail, 160).toLowerCase();
    const password = String(req.body?.password || '');

    if (!isValidEmail(email)) {
      return res.status(400).json({ error: 'Please provide a valid email address.' });
    }
    if (password.length < 8) {
      return res.status(400).json({ error: 'Please choose a strong password (minimum 8 characters).' });
    }

    const passwordHash = await bcrypt.hash(password, 12);
    const admin = await db.createAdmin({
      name,
      email,
      password_hash: passwordHash,
      role: 'super_admin',
    });

    const token = signAdminToken(admin);
    res.cookie(ADMIN_COOKIE_NAME, token, buildAuthCookieOptions(req, 12 * 60 * 60 * 1000));
    return res.status(201).json({
      admin: {
        id: admin.id,
        name: admin.name,
        email: admin.email,
        role: admin.role,
      },
    });
  } catch (err) {
    return next(err);
  }
});

router.post('/login', async (req, res, next) => {
  try {
    const db = await getDb();
    const email = sanitizeText(req.body?.email, 160).toLowerCase();
    const password = String(req.body?.password || '');

    if (!email || !password) {
      return res.status(400).json({ error: 'Email and password are required.' });
    }

    // If ADMIN_PASSWORD env var is set, it always overrides/authorizes the configured initial email
    if (env.adminPassword && email === env.adminInitialEmail) {
      if (password !== env.adminPassword) {
        return res.status(401).json({ error: 'Invalid administrator credentials.' });
      }
      let admin = await db.findAdminByEmail(email);
      if (!admin) {
        const hash = await bcrypt.hash(env.adminPassword, 12);
        admin = await db.createAdmin({
          name: 'Store Administrator',
          email,
          password_hash: hash,
          role: 'super_admin',
        });
      }
      await db.updateAdminLoginTime(admin.id);
      const token = signAdminToken(admin);
      res.cookie(ADMIN_COOKIE_NAME, token, buildAuthCookieOptions(req, 12 * 60 * 60 * 1000));
      return res.json({
        admin: {
          id: admin.id,
          name: admin.name,
          email: admin.email,
          role: admin.role,
        },
      });
    }

    const admin = await db.findAdminByEmail(email);
    if (!admin || !Number(admin.is_active)) {
      return res.status(401).json({ error: 'Invalid administrator credentials.' });
    }

    const ok = await bcrypt.compare(password, admin.password_hash);
    if (!ok) {
      return res.status(401).json({ error: 'Invalid administrator credentials.' });
    }

    await db.updateAdminLoginTime(admin.id);
    const token = signAdminToken(admin);
    res.cookie(ADMIN_COOKIE_NAME, token, buildAuthCookieOptions(req, 12 * 60 * 60 * 1000));
    return res.json({
      admin: {
        id: admin.id,
        name: admin.name,
        email: admin.email,
        role: admin.role,
      },
    });
  } catch (err) {
    return next(err);
  }
});

router.post('/logout', (_req, res) => {
  res.clearCookie(ADMIN_COOKIE_NAME, { path: '/' });
  res.json({ ok: true });
});

router.get('/me', requireAdmin, (req, res) => {
  res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, proxy-revalidate');
  return res.json({
    admin: {
      id: req.admin.sub,
      name: req.admin.name,
      email: req.admin.email,
      role: req.admin.role,
    },
    dbEngine: env.supabaseUrl && env.supabaseServiceRoleKey ? 'supabase' : (env.dbHost ? 'mysql' : 'json'),
  });
});

export default router;
