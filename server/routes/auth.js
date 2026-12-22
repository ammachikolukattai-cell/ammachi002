import express from 'express';
import bcrypt from 'bcryptjs';
import crypto from 'crypto';
import { getDb } from '../db/index.js';
import {
  USER_COOKIE_NAME,
  attachOptionalUser,
  buildAuthCookieOptions,
  signUserToken,
} from '../middleware/auth.js';
import {
  isValidEmail,
  isValidPhone,
  normalizePhone,
  sanitizeText,
} from '../utils/validation.js';

const router = express.Router();

function publicUser(u) {
  return {
    id: u.id,
    name: u.name,
    phone: u.phone,
    email: u.email || '',
    created_at: u.created_at,
  };
}

router.get('/me', attachOptionalUser, async (req, res, next) => {
  try {
    if (!req.user) {
      return res.json({ user: null });
    }
    const db = await getDb();
    const user = await db.findUserById(req.user.sub);
    if (!user || !Number(user.is_active)) {
      res.clearCookie(USER_COOKIE_NAME, { path: '/' });
      return res.json({ user: null });
    }
    return res.json({ user: publicUser(user) });
  } catch (err) {
    return next(err);
  }
});

router.post('/signup', async (req, res, next) => {
  try {
    const db = await getDb();
    const name = sanitizeText(req.body?.name, 120);
    const phone = normalizePhone(req.body?.phone);
    const email = sanitizeText(req.body?.email, 160).toLowerCase();
    const password = String(req.body?.password || '');

    if (name.length < 2) {
      return res.status(400).json({ error: 'Please enter your full name.' });
    }
    if (!isValidPhone(phone)) {
      return res.status(400).json({ error: 'Please enter a valid 10-digit phone number.' });
    }
    if (email && !isValidEmail(email)) {
      return res.status(400).json({ error: 'Please enter a valid email address.' });
    }
    if (password.length < 6) {
      return res.status(400).json({ error: 'Password must be at least 6 characters.' });
    }

    const existingPhone = await db.findUserByPhoneOrEmail(phone);
    if (existingPhone) {
      return res.status(409).json({ error: 'An account with this phone number already exists.' });
    }
    if (email) {
      const existingEmail = await db.findUserByPhoneOrEmail(email);
      if (existingEmail) {
        return res.status(409).json({ error: 'An account with this email already exists.' });
      }
    }

    const passwordHash = await bcrypt.hash(password, 10);
    const user = await db.createUser({ name, phone, email: email || null, password_hash: passwordHash });

    const token = signUserToken(user);
    res.cookie(USER_COOKIE_NAME, token, buildAuthCookieOptions(req));
    return res.status(201).json({ user: publicUser(user) });
  } catch (err) {
    return next(err);
  }
});

router.post('/login', async (req, res, next) => {
  try {
    const db = await getDb();
    const identifier = sanitizeText(req.body?.identifier || req.body?.phone || req.body?.email, 160);
    const password = String(req.body?.password || '');

    if (!identifier || !password) {
      return res.status(400).json({ error: 'Please enter your phone/email and password.' });
    }

    const user = await db.findUserByPhoneOrEmail(identifier);
    if (!user || !user.password_hash) {
      return res.status(401).json({ error: 'Invalid credentials. Please check your phone/email and password.' });
    }
    if (!Number(user.is_active)) {
      return res.status(403).json({ error: 'This account is inactive. Please contact support.' });
    }

    const ok = await bcrypt.compare(password, user.password_hash);
    if (!ok) {
      return res.status(401).json({ error: 'Invalid credentials. Please check your phone/email and password.' });
    }

    const token = signUserToken(user);
    res.cookie(USER_COOKIE_NAME, token, buildAuthCookieOptions(req));
    return res.json({ user: publicUser(user) });
  } catch (err) {
    return next(err);
  }
});

router.post('/logout', (_req, res) => {
  res.clearCookie(USER_COOKIE_NAME, { path: '/' });
  res.json({ ok: true });
});

router.post('/forgot-password', async (req, res, next) => {
  try {
    const db = await getDb();
    const identifier = sanitizeText(req.body?.identifier, 160);
    if (!identifier) {
      return res.status(400).json({ error: 'Enter your registered phone number or email.' });
    }
    const user = await db.findUserByPhoneOrEmail(identifier);
    // Always return a neutral message to prevent account enumeration
    let resetCode = null;
    if (user) {
      resetCode = String(crypto.randomInt(100000, 999999));
      const hash = await bcrypt.hash(resetCode, 8);
      const expires = new Date(Date.now() + 15 * 60 * 1000).toISOString();
      await db.updateUser(user.id, {
        reset_token_hash: hash,
        reset_token_expires_at: expires,
      });
    }
    return res.json({
      message: 'If an account matches those details, a 6-digit reset code has been generated (valid for 15 minutes).',
      // In production email/SMS gateway sends this code; exposed only in non-production preview mode
      previewResetCode: process.env.NODE_ENV === 'production' ? undefined : resetCode,
    });
  } catch (err) {
    return next(err);
  }
});

router.post('/reset-password', async (req, res, next) => {
  try {
    const db = await getDb();
    const identifier = sanitizeText(req.body?.identifier, 160);
    const code = sanitizeText(req.body?.code, 16);
    const newPassword = String(req.body?.newPassword || '');

    if (!identifier || !code || newPassword.length < 6) {
      return res.status(400).json({ error: 'Provide your account phone/email, reset code, and a password of at least 6 characters.' });
    }

    const user = await db.findUserByPhoneOrEmail(identifier);
    if (!user || !user.reset_token_hash || !user.reset_token_expires_at) {
      return res.status(400).json({ error: 'Invalid or expired reset code.' });
    }
    if (new Date(user.reset_token_expires_at) < new Date()) {
      return res.status(400).json({ error: 'Reset code has expired. Please request a new one.' });
    }

    const match = await bcrypt.compare(code, user.reset_token_hash);
    if (!match) {
      return res.status(400).json({ error: 'Incorrect reset code.' });
    }

    const passwordHash = await bcrypt.hash(newPassword, 10);
    await db.updateUser(user.id, {
      password_hash: passwordHash,
      reset_token_hash: null,
      reset_token_expires_at: null,
    });
    return res.json({ message: 'Password updated successfully. You can now sign in.' });
  } catch (err) {
    return next(err);
  }
});

export default router;
