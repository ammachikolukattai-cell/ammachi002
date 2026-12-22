import express from 'express';
import { getDb } from '../db/index.js';
import { env } from '../config/env.js';
import { requireUser } from '../middleware/auth.js';
import { geocodeAddress } from '../utils/distance.js';
import {
  isValidEmail,
  isValidPhone,
  normalizePhone,
  sanitizeText,
  toBoolInt,
} from '../utils/validation.js';

const router = express.Router();

router.use(requireUser);

router.get('/profile', async (req, res, next) => {
  try {
    const db = await getDb();
    const user = await db.findUserById(req.user.sub);
    if (!user) return res.status(404).json({ error: 'User not found.' });
    const [addresses, orders] = await Promise.all([
      db.listAddressesByUser(user.id),
      db.listOrdersByUser(user.id),
    ]);
    res.json({
      user: {
        id: user.id,
        name: user.name,
        phone: user.phone,
        email: user.email || '',
        created_at: user.created_at,
      },
      addresses,
      orders,
    });
  } catch (err) {
    next(err);
  }
});

router.put('/profile', async (req, res, next) => {
  try {
    const db = await getDb();
    const name = sanitizeText(req.body?.name, 120);
    const phone = normalizePhone(req.body?.phone);
    const email = sanitizeText(req.body?.email, 160).toLowerCase();

    if (name.length < 2) return res.status(400).json({ error: 'Name is required.' });
    if (!isValidPhone(phone)) return res.status(400).json({ error: 'Valid phone number is required.' });
    if (email && !isValidEmail(email)) return res.status(400).json({ error: 'Invalid email address.' });

    const updated = await db.updateUser(req.user.sub, { name, phone, email: email || null });
    res.json({
      user: {
        id: updated.id,
        name: updated.name,
        phone: updated.phone,
        email: updated.email || '',
      },
    });
  } catch (err) {
    next(err);
  }
});

router.get('/addresses', async (req, res, next) => {
  try {
    const db = await getDb();
    const addresses = await db.listAddressesByUser(req.user.sub);
    res.json({ addresses });
  } catch (err) {
    next(err);
  }
});

router.post('/addresses', async (req, res, next) => {
  try {
    const db = await getDb();
    const settings = await db.getSettings();
    const addressLine = sanitizeText(req.body?.address_line, 400);
    const pincode = sanitizeText(req.body?.pincode, 12);
    if (addressLine.length < 5) {
      return res.status(400).json({ error: 'Please enter a complete delivery address.' });
    }

    const rawLat = req.body?.latitude;
    const rawLng = req.body?.longitude;
    const hasCoords =
      rawLat !== null && rawLat !== undefined && rawLat !== '' &&
      rawLng !== null && rawLng !== undefined && rawLng !== '' &&
      Number.isFinite(Number(rawLat)) && Number.isFinite(Number(rawLng)) &&
      Math.abs(Number(rawLat)) <= 90 && Math.abs(Number(rawLng)) <= 180;
    let lat = hasCoords ? Number(rawLat) : NaN;
    let lng = hasCoords ? Number(rawLng) : NaN;
    if (!Number.isFinite(lat) || !Number.isFinite(lng)) {
      const geo = await geocodeAddress({
        address: addressLine,
        pincode,
        shopLat: Number(settings.shop_lat ?? 9.94717),
        shopLng: Number(settings.shop_lng ?? 78.12956),
        googleMapsApiKey: env.googleMapsApiKey,
      });
      lat = geo.lat;
      lng = geo.lng;
    }

    const address = await db.createAddress({
      user_id: req.user.sub,
      label: sanitizeText(req.body?.label || 'Home', 60),
      recipient_name: sanitizeText(req.body?.recipient_name, 120),
      recipient_phone: normalizePhone(req.body?.recipient_phone),
      address_line: addressLine,
      landmark: sanitizeText(req.body?.landmark, 160),
      city: sanitizeText(req.body?.city || 'Madurai', 80),
      pincode: pincode || '625001',
      latitude: lat,
      longitude: lng,
      is_default: toBoolInt(req.body?.is_default),
    });
    res.status(201).json({ address });
  } catch (err) {
    next(err);
  }
});

router.put('/addresses/:id', async (req, res, next) => {
  try {
    const db = await getDb();
    const id = Number.parseInt(req.params.id, 10);
    const addressLine = sanitizeText(req.body?.address_line, 400);
    const pincode = sanitizeText(req.body?.pincode, 12);
    const settings = await db.getSettings();

    const rawLat = req.body?.latitude;
    const rawLng = req.body?.longitude;
    const hasCoords =
      rawLat !== null && rawLat !== undefined && rawLat !== '' &&
      rawLng !== null && rawLng !== undefined && rawLng !== '' &&
      Number.isFinite(Number(rawLat)) && Number.isFinite(Number(rawLng)) &&
      Math.abs(Number(rawLat)) <= 90 && Math.abs(Number(rawLng)) <= 180;
    let lat = hasCoords ? Number(rawLat) : NaN;
    let lng = hasCoords ? Number(rawLng) : NaN;
    if (!Number.isFinite(lat) || !Number.isFinite(lng)) {
      const geo = await geocodeAddress({
        address: addressLine,
        pincode,
        shopLat: Number(settings.shop_lat ?? 9.94717),
        shopLng: Number(settings.shop_lng ?? 78.12956),
        googleMapsApiKey: env.googleMapsApiKey,
      });
      lat = geo.lat;
      lng = geo.lng;
    }

    const updated = await db.updateAddress(id, req.user.sub, {
      label: sanitizeText(req.body?.label || 'Home', 60),
      recipient_name: sanitizeText(req.body?.recipient_name, 120),
      recipient_phone: normalizePhone(req.body?.recipient_phone),
      address_line: addressLine,
      landmark: sanitizeText(req.body?.landmark, 160),
      city: sanitizeText(req.body?.city || 'Madurai', 80),
      pincode: pincode || '625001',
      latitude: lat,
      longitude: lng,
      is_default: toBoolInt(req.body?.is_default),
    });
    if (!updated) return res.status(404).json({ error: 'Address not found.' });
    res.json({ address: updated });
  } catch (err) {
    next(err);
  }
});

router.delete('/addresses/:id', async (req, res, next) => {
  try {
    const db = await getDb();
    const ok = await db.deleteAddress(Number.parseInt(req.params.id, 10), req.user.sub);
    if (!ok) return res.status(404).json({ error: 'Address not found.' });
    res.json({ ok: true });
  } catch (err) {
    next(err);
  }
});

router.get('/cart', async (req, res, next) => {
  try {
    const db = await getDb();
    const items = await db.getUserCart(req.user.sub);
    res.json({ items });
  } catch (err) {
    next(err);
  }
});

router.put('/cart', async (req, res, next) => {
  try {
    const db = await getDb();
    const items = Array.isArray(req.body?.items) ? req.body.items : [];
    const saved = await db.saveUserCart(req.user.sub, items);
    res.json({ items: saved });
  } catch (err) {
    next(err);
  }
});

router.get('/orders', async (req, res, next) => {
  try {
    const db = await getDb();
    const orders = await db.listOrdersByUser(req.user.sub);
    res.json({ orders });
  } catch (err) {
    next(err);
  }
});

export default router;
