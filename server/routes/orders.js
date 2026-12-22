import express from 'express';
import bcrypt from 'bcryptjs';
import crypto from 'crypto';
import { getDb } from '../db/index.js';
import { env } from '../config/env.js';
import {
  USER_COOKIE_NAME,
  attachOptionalUser,
  buildAuthCookieOptions,
  signUserToken,
} from '../middleware/auth.js';
import { geocodeAddress } from '../utils/distance.js';
import { calculateServerOrderQuote } from '../utils/pricing.js';
import {
  isValidEmail,
  isValidPhone,
  normalizePhone,
  sanitizeText,
} from '../utils/validation.js';

const router = express.Router();

function generateOrderCode() {
  const datePart = new Date().toISOString().slice(0, 10).replace(/-/g, '');
  const rand = crypto.randomInt(1000, 9999);
  return `AMK-${datePart}-${rand}`;
}

router.post('/', attachOptionalUser, async (req, res, next) => {
  try {
    const db = await getDb();
    const settings = await db.getSettings();
    const body = req.body || {};

    const customerName = sanitizeText(body.customer_name, 120);
    const customerPhone = normalizePhone(body.customer_phone);
    const customerEmail = sanitizeText(body.customer_email, 160).toLowerCase();
    const deliveryAddress = sanitizeText(body.delivery_address, 450);
    const deliveryLandmark = sanitizeText(body.delivery_landmark, 160);
    const deliveryPincode = sanitizeText(body.delivery_pincode, 12);
    const notes = sanitizeText(body.notes, 400);
    const offerCode = sanitizeText(body.offer_code, 40);
    const paymentMethod = body.payment_method === 'UPI_PLACEHOLDER' ? 'UPI_PLACEHOLDER' : 'COD';
    const items = Array.isArray(body.items) ? body.items : [];

    if (!items.length) {
      return res.status(400).json({ error: 'Your cart is empty. Please add items before placing an order.' });
    }
    if (customerName.length < 2) {
      return res.status(400).json({ error: 'Please enter the recipient name.' });
    }
    if (!isValidPhone(customerPhone)) {
      return res.status(400).json({ error: 'Please enter a valid 10-digit phone number.' });
    }
    if (customerEmail && !isValidEmail(customerEmail)) {
      return res.status(400).json({ error: 'Please enter a valid email address.' });
    }
    if (deliveryAddress.length < 6) {
      return res.status(400).json({ error: 'Please enter your complete delivery address.' });
    }

    // Resolve coordinates (accept user-provided coords or geocode)
    const rawLat = body.latitude;
    const rawLng = body.longitude;
    const hasCoords =
      rawLat !== null && rawLat !== undefined && rawLat !== '' &&
      rawLng !== null && rawLng !== undefined && rawLng !== '' &&
      Number.isFinite(Number(rawLat)) && Number.isFinite(Number(rawLng)) &&
      Math.abs(Number(rawLat)) <= 90 && Math.abs(Number(rawLng)) <= 180;
    let destLat = hasCoords ? Number(rawLat) : NaN;
    let destLng = hasCoords ? Number(rawLng) : NaN;
    if (!Number.isFinite(destLat) || !Number.isFinite(destLng)) {
      const geo = await geocodeAddress({
        address: deliveryAddress,
        pincode: deliveryPincode,
        shopLat: Number(settings.shop_lat ?? 9.94717),
        shopLng: Number(settings.shop_lng ?? 78.12956),
        googleMapsApiKey: env.googleMapsApiKey,
      });
      destLat = geo.lat;
      destLng = geo.lng;
    }

    // Server-authoritative recalculation (never trust client prices/totals)
    const quote = await calculateServerOrderQuote({
      db,
      items,
      offerCode,
      destLat,
      destLng,
      googleMapsApiKey: env.googleMapsApiKey,
    });

    if (!quote.minOrderMet) {
      return res.status(400).json({
        error: `Minimum order value is ₹${quote.minOrderAmount}. Please add ₹${quote.shortfall.toFixed(2)} more to proceed.`,
      });
    }

    // Optional guest-to-account creation
    let userId = req.user ? req.user.sub : null;
    let newlyCreatedUser = null;
    if (!userId && body.create_account) {
      const password = String(body.account_password || '');
      if (password.length < 6) {
        return res.status(400).json({ error: 'To create an account, choose a password with at least 6 characters.' });
      }
      const existing = await db.findUserByPhoneOrEmail(customerPhone);
      if (existing) {
        return res.status(409).json({
          error: 'An account with this phone number already exists. Please log in or place the order as a guest.',
        });
      }
      const passwordHash = await bcrypt.hash(password, 10);
      newlyCreatedUser = await db.createUser({
        name: customerName,
        phone: customerPhone,
        email: customerEmail || null,
        password_hash: passwordHash,
      });
      userId = newlyCreatedUser.id;
      await db.createAddress({
        user_id: userId,
        label: 'Home',
        recipient_name: customerName,
        recipient_phone: customerPhone,
        address_line: deliveryAddress,
        landmark: deliveryLandmark,
        city: 'Madurai',
        pincode: deliveryPincode || '625001',
        latitude: destLat,
        longitude: destLng,
        is_default: 1,
      });
      const token = signUserToken(newlyCreatedUser);
      res.cookie(USER_COOKIE_NAME, token, buildAuthCookieOptions(req));
    }

    // Optionally save new address for already logged-in user
    if (userId && !newlyCreatedUser && body.save_address) {
      await db.createAddress({
        user_id: userId,
        label: sanitizeText(body.address_label || 'Saved', 60),
        recipient_name: customerName,
        recipient_phone: customerPhone,
        address_line: deliveryAddress,
        landmark: deliveryLandmark,
        city: 'Madurai',
        pincode: deliveryPincode || '625001',
        latitude: destLat,
        longitude: destLng,
        is_default: 0,
      });
    }

    const orderCode = generateOrderCode();
    const createdOrder = await db.createOrder({
      order: {
        order_code: orderCode,
        user_id: userId,
        customer_name: customerName,
        customer_phone: customerPhone,
        customer_email: customerEmail || null,
        delivery_address: deliveryAddress,
        delivery_landmark: deliveryLandmark || null,
        delivery_pincode: deliveryPincode || null,
        delivery_lat: destLat,
        delivery_lng: destLng,
        distance_km: quote.distanceKm,
        billed_distance_km: quote.billedDistanceKm,
        subtotal: quote.subtotal,
        offer_id: quote.appliedOffer?.id || null,
        offer_code: quote.appliedOffer?.code || null,
        discount_amount: quote.discountAmount,
        delivery_fee: quote.deliveryFee,
        grand_total: quote.grandTotal,
        payment_method: paymentMethod,
        payment_status: 'pending',
        status: 'Placed',
        notes: notes || null,
      },
      items: quote.items.map((item) => ({
        item_type: item.item_type,
        product_id: item.product_id,
        combo_id: item.combo_id,
        title: item.title,
        unit_price: item.unit_price,
        quantity: item.quantity,
        line_total: item.line_total,
      })),
      initialNote:
        paymentMethod === 'UPI_PLACEHOLDER'
          ? 'Order placed with UPI/Online payment (pending gateway confirmation).'
          : 'Order placed with Cash on Delivery.',
    });

    // Clear saved server cart if user was signed in
    if (userId) {
      await db.saveUserCart(userId, []);
    }

    return res.status(201).json({
      order: createdOrder,
      accountCreated: Boolean(newlyCreatedUser),
    });
  } catch (err) {
    return res.status(400).json({ error: err.message || 'Unable to place order right now.' });
  }
});

router.get('/:orderCode', attachOptionalUser, async (req, res, next) => {
  try {
    const db = await getDb();
    const settings = await db.getSettings();
    const orderCode = sanitizeText(req.params.orderCode, 40).toUpperCase();
    const order = await db.getOrderByCode(orderCode);
    if (!order) {
      return res.status(404).json({ error: 'Order not found. Please double-check your Order ID.' });
    }
    const shopLat = Number(settings.shop_lat ?? 9.94717);
    const shopLng = Number(settings.shop_lng ?? 78.12956);
    const phoneParam = normalizePhone(req.query.phone || '').replace(/\D/g, '');
    const orderPhone = String(order.customer_phone || '').replace(/\D/g, '');
    const isOwner = req.user && order.user_id && Number(order.user_id) === Number(req.user.sub);
    const phoneMatches = phoneParam.length >= 6 && orderPhone.endsWith(phoneParam.slice(-6));

    const trackingPayload = {
      shop_lat: shopLat,
      shop_lng: shopLng,
      shop_address: settings.shop_address || 'Ammachi Kolukattai Kitchen, Madurai',
      delivery_lat: Number(order.delivery_lat ?? shopLat),
      delivery_lng: Number(order.delivery_lng ?? shopLng),
      rider_lat: order.rider_lat !== null && order.rider_lat !== undefined ? Number(order.rider_lat) : null,
      rider_lng: order.rider_lng !== null && order.rider_lng !== undefined ? Number(order.rider_lng) : null,
      driver_name: order.driver_name || null,
      driver_phone: (isOwner || phoneMatches) ? (order.driver_phone || null) : null,
      estimated_minutes: order.estimated_minutes || null,
      location_updated_at: order.location_updated_at || null,
    };

    // Protect PII on public lookup: mask address/phone if caller didn't supply matching phone or session
    if (!isOwner && !phoneMatches) {
      return res.json({
        order: {
          order_code: order.order_code,
          status: order.status,
          subtotal: order.subtotal,
          discount_amount: order.discount_amount,
          delivery_fee: order.delivery_fee,
          billed_distance_km: order.billed_distance_km,
          distance_km: order.distance_km,
          grand_total: order.grand_total,
          payment_method: order.payment_method,
          payment_status: order.payment_status,
          offer_code: order.offer_code,
          created_at: order.created_at,
          items: order.items,
          history: order.history,
          delivery_address: 'Enter your phone number to view full delivery address',
          customer_name: order.customer_name,
          verifiedPii: false,
          ...trackingPayload,
        },
      });
    }
    return res.json({ order: { ...order, verifiedPii: true, ...trackingPayload } });
  } catch (err) {
    return next(err);
  }
});

export default router;
