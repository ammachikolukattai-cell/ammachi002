import fs from 'fs';
import path from 'path';
import crypto from 'crypto';
import express from 'express';
import { createClient } from '@supabase/supabase-js';
import { env } from '../config/env.js';
import { getDb } from '../db/index.js';
import { requireAdmin, requireAdminRole } from '../middleware/auth.js';
import { ALLOWED_EXT, UPLOAD_DIR, detectImageMime, ensureUploadDir, imageUpload } from '../middleware/upload.js';
import {
  ORDER_STATUSES,
  formatCsvCell,
  isSafeImageDataUrl,
  isSafeUrl,
  sanitizeText,
  slugify,
  toBoolInt,
  toPositiveInt,
  toPositiveNumber,
  validateCoord,
} from '../utils/validation.js';

const router = express.Router();
const SUPABASE_BUCKET = 'uploads';
let storageClient = null;
let bucketReady = false;

function getStorageClient() {
  if (!env.supabaseUrl || !env.supabaseServiceRoleKey) return null;
  if (!storageClient) {
    storageClient = createClient(env.supabaseUrl, env.supabaseServiceRoleKey, {
      auth: { persistSession: false, autoRefreshToken: false },
    });
  }
  return storageClient;
}

async function uploadToSupabaseStorage(buffer, filename, mimeType) {
  const client = getStorageClient();
  if (!client) return null;

  if (!bucketReady) {
    const { data: buckets, error: listErr } = await client.storage.listBuckets();
    if (!listErr) {
      const exists = (buckets || []).some((b) => b.name === SUPABASE_BUCKET);
      if (!exists) {
        const { error: createErr } = await client.storage.createBucket(SUPABASE_BUCKET, {
          public: true,
          fileSizeLimit: 5 * 1024 * 1024,
          allowedMimeTypes: ['image/jpeg', 'image/png', 'image/webp'],
        });
        if (createErr && !String(createErr.message || '').toLowerCase().includes('already exists')) {
          throw createErr;
        }
      }
      bucketReady = true;
    }
  }

  const { error: uploadErr } = await client.storage
    .from(SUPABASE_BUCKET)
    .upload(filename, buffer, {
      contentType: mimeType,
      cacheControl: '31536000',
      upsert: false,
    });
  if (uploadErr) throw uploadErr;

  const { data } = client.storage.from(SUPABASE_BUCKET).getPublicUrl(filename);
  return data?.publicUrl || null;
}

// Protect EVERY admin route and disable browser/CDN caching for fresh live data
router.use(requireAdmin);
router.use((_req, res, next) => {
  res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, proxy-revalidate');
  next();
});

// Image Upload endpoint (Supabase Storage -> safe data URL fallback for logos/Vercel -> local disk fallback)
router.post('/upload', (req, res) => {
  imageUpload.single('image')(req, res, async (err) => {
    if (err) {
      return res.status(400).json({ error: err.message || 'Image upload failed.' });
    }
    if (!req.file || !req.file.buffer) {
      return res.status(400).json({ error: 'Please select an image file to upload.' });
    }

    const detectedMime = detectImageMime(req.file.buffer);
    if (!detectedMime || !ALLOWED_EXT.has(detectedMime)) {
      return res.status(400).json({ error: 'Invalid image file content. Please upload a real JPG, PNG, or WebP.' });
    }

    const ext = ALLOWED_EXT.get(detectedMime);
    const filename = `${crypto.randomUUID()}${ext}`;
    const isLogoUpload = req.query.scope === 'logo' || req.body?.scope === 'logo';

    // 1. Primary: Supabase Storage public CDN URL (permanent across Vercel deploys & cold starts)
    if (getStorageClient()) {
      try {
        const publicUrl = await uploadToSupabaseStorage(req.file.buffer, filename, detectedMime);
        if (publicUrl) {
          return res.status(201).json({ url: publicUrl, filename, storage: 'supabase' });
        }
      } catch (storageErr) {
        console.warn('[Upload] Supabase Storage unavailable, falling back:', storageErr?.message || storageErr);
      }
    }

    // 2. Fallback for logos (or serverless without Storage bucket): safe base64 raster data URL
    if (isLogoUpload || process.env.VERCEL) {
      if (req.file.buffer.length > 1_400_000) {
        return res.status(400).json({
          error: 'Image is too large for inline fallback (max 1.4 MB). Please compress it or enable Supabase Storage.',
        });
      }
      const dataUrl = `data:${detectedMime};base64,${req.file.buffer.toString('base64')}`;
      return res.status(201).json({ url: dataUrl, filename, storage: 'inline' });
    }

    // 3. Local dev fallback without Supabase
    ensureUploadDir();
    const targetPath = path.resolve(UPLOAD_DIR, filename);
    if (!targetPath.startsWith(UPLOAD_DIR + path.sep)) {
      return res.status(400).json({ error: 'Invalid upload target path.' });
    }
    await fs.promises.writeFile(targetPath, req.file.buffer);
    return res.status(201).json({
      url: `/uploads/${filename}`,
      filename,
      storage: 'local',
    });
  });
});

// Dashboard KPIs & charts
router.get('/dashboard', async (_req, res, next) => {
  try {
    const db = await getDb();
    const [orders, products, totalCustomers] = await Promise.all([
      db.listOrders({ includeHistory: false }),
      db.listProducts({ includeInactive: true }),
      db.countUsers ? db.countUsers() : db.listUsersWithStats().then((u) => u.length),
    ]);

    const today = new Date().toISOString().slice(0, 10);
    const todayOrders = orders.filter((o) => String(o.created_at).slice(0, 10) === today);
    const validOrders = orders.filter((o) => o.status !== 'Cancelled');
    const todayRevenue = todayOrders
      .filter((o) => o.status !== 'Cancelled')
      .reduce((s, o) => s + Number(o.grand_total), 0);
    const totalRevenue = validOrders.reduce((s, o) => s + Number(o.grand_total), 0);
    const pendingOrders = orders.filter((o) => ['Placed', 'Preparing', 'Out for Delivery'].includes(o.status));
    const lowStockProducts = products.filter(
      (p) => Number(p.daily_stock) <= Number(p.low_stock_threshold)
    );

    // 7-day revenue & order trend
    const dailyTrend = [];
    for (let i = 6; i >= 0; i -= 1) {
      const d = new Date();
      d.setDate(d.getDate() - i);
      const iso = d.toISOString().slice(0, 10);
      const label = d.toLocaleDateString('en-IN', { weekday: 'short' });
      const dayOrders = orders.filter(
        (o) => String(o.created_at).slice(0, 10) === iso && o.status !== 'Cancelled'
      );
      dailyTrend.push({
        date: iso,
        label,
        orders: dayOrders.length,
        revenue: Math.round(dayOrders.reduce((s, o) => s + Number(o.grand_total), 0) * 100) / 100,
      });
    }

    // Status breakdown
    const statusCounts = ORDER_STATUSES.map((status) => ({
      status,
      count: orders.filter((o) => o.status === status).length,
    }));

    // Top products by quantity sold
    const productSales = new Map();
    for (const order of validOrders) {
      for (const item of order.items || []) {
        const key = item.title;
        const curr = productSales.get(key) || { title: key, quantity: 0, revenue: 0 };
        curr.quantity += Number(item.quantity);
        curr.revenue += Number(item.line_total);
        productSales.set(key, curr);
      }
    }
    const topProducts = [...productSales.values()]
      .sort((a, b) => b.revenue - a.revenue)
      .slice(0, 5);

    res.json({
      kpis: {
        todayOrders: todayOrders.length,
        todayRevenue: Math.round(todayRevenue * 100) / 100,
        pendingOrders: pendingOrders.length,
        lowStockCount: lowStockProducts.length,
        totalOrders: orders.length,
        totalRevenue: Math.round(totalRevenue * 100) / 100,
        totalCustomers,
      },
      lowStockProducts: lowStockProducts.slice(0, 8),
      recentOrders: orders.slice(0, 6),
      dailyTrend,
      statusCounts,
      topProducts,
      dbEngine: db.engine,
    });
  } catch (err) {
    next(err);
  }
});

// Orders
router.get('/orders', async (req, res, next) => {
  try {
    const db = await getDb();
    const orders = await db.listOrders({
      status: String(req.query.status || ''),
      from: String(req.query.from || ''),
      to: String(req.query.to || ''),
    });
    res.json({ orders });
  } catch (err) {
    next(err);
  }
});

// Lightweight poll snapshot for instant live order alerts & auto-refresh
router.get('/orders/poll', async (_req, res, next) => {
  try {
    const db = await getDb();
    if (db.getOrdersPollSnapshot) {
      const snapshot = await db.getOrdersPollSnapshot();
      return res.json(snapshot);
    }
    const orders = await db.listOrders();
    const placedOrders = orders
      .filter((o) => o.status === 'Placed')
      .slice(0, 50)
      .map((o) => ({
        id: o.id,
        order_code: o.order_code,
        customer_name: o.customer_name,
        grand_total: o.grand_total,
        status: o.status,
        created_at: o.created_at,
        updated_at: o.updated_at,
      }));
    return res.json({
      totalCount: orders.length,
      latestOrderId: orders[0] ? Number(orders[0].id) : 0,
      latestUpdatedAt: String(orders[0]?.updated_at || orders[0]?.created_at || ''),
      placedOrders,
    });
  } catch (err) {
    return next(err);
  }
});

router.get('/orders/:id', async (req, res, next) => {
  try {
    const db = await getDb();
    const order = await db.getOrderById(Number.parseInt(req.params.id, 10));
    if (!order) return res.status(404).json({ error: 'Order not found.' });
    res.json({ order });
  } catch (err) {
    next(err);
  }
});

router.patch('/orders/:id/status', async (req, res, next) => {
  try {
    const db = await getDb();
    const status = sanitizeText(req.body?.status, 40);
    const note = sanitizeText(req.body?.note, 300);
    if (!ORDER_STATUSES.includes(status)) {
      return res.status(400).json({ error: 'Invalid order status.' });
    }
    const updated = await db.updateOrderStatus(Number.parseInt(req.params.id, 10), {
      status,
      note,
      changedBy: req.admin.name || req.admin.email,
    });
    if (!updated) return res.status(404).json({ error: 'Order not found.' });
    res.json({ order: updated });
  } catch (err) {
    next(err);
  }
});

router.patch('/orders/:id/tracking', async (req, res, next) => {
  try {
    const db = await getDb();
    const id = Number.parseInt(req.params.id, 10);
    const riderLat = req.body?.rider_lat === '' || req.body?.rider_lat === undefined ? null : validateCoord(req.body.rider_lat, -90, 90, null);
    const riderLng = req.body?.rider_lng === '' || req.body?.rider_lng === undefined ? null : validateCoord(req.body.rider_lng, -180, 180, null);
    const estimated = req.body?.estimated_minutes === '' || req.body?.estimated_minutes === undefined
      ? null
      : Math.max(1, Math.min(240, Number.parseInt(req.body.estimated_minutes, 10) || 20));
    const updated = await db.updateOrderTracking(id, {
      driver_name: sanitizeText(req.body?.driver_name, 120),
      driver_phone: sanitizeText(req.body?.driver_phone, 20),
      rider_lat: riderLat,
      rider_lng: riderLng,
      estimated_minutes: estimated,
    });
    if (!updated) return res.status(404).json({ error: 'Order not found.' });
    res.json({ order: updated });
  } catch (err) {
    next(err);
  }
});

// Inventory
router.get('/inventory', async (_req, res, next) => {
  try {
    const db = await getDb();
    const products = await db.listProducts({ includeInactive: true });
    res.json({ products });
  } catch (err) {
    next(err);
  }
});

router.patch('/inventory/:productId', async (req, res, next) => {
  try {
    const db = await getDb();
    const productId = Number.parseInt(req.params.productId, 10);
    const payload = {};
    if (req.body?.daily_stock !== undefined) {
      payload.daily_stock = Math.max(0, Number.parseInt(req.body.daily_stock, 10) || 0);
    }
    if (req.body?.low_stock_threshold !== undefined) {
      payload.low_stock_threshold = Math.max(0, Number.parseInt(req.body.low_stock_threshold, 10) || 0);
    }
    if (req.body?.is_available !== undefined) {
      payload.is_available = toBoolInt(req.body.is_available);
    }
    const updated = await db.updateInventory(productId, payload);
    if (!updated) return res.status(404).json({ error: 'Product not found.' });
    res.json({ product: updated });
  } catch (err) {
    next(err);
  }
});

// Categories CRUD
router.get('/categories', async (_req, res, next) => {
  try {
    const db = await getDb();
    res.json({ categories: await db.listCategories({ includeInactive: true }) });
  } catch (err) {
    next(err);
  }
});

router.post('/categories', async (req, res, next) => {
  try {
    const db = await getDb();
    const title = sanitizeText(req.body?.title, 100);
    const imageUrl = sanitizeText(req.body?.image_url, 500);
    if (title.length < 2) return res.status(400).json({ error: 'Category title is required.' });
    if (!isSafeUrl(imageUrl)) return res.status(400).json({ error: 'Invalid image URL.' });
    const created = await db.createCategory({
      slug: sanitizeText(req.body?.slug, 80) || slugify(title),
      title,
      description: sanitizeText(req.body?.description, 400),
      image_url: imageUrl,
      sort_order: Number.parseInt(req.body?.sort_order, 10) || 10,
      is_active: toBoolInt(req.body?.is_active ?? 1),
    });
    res.status(201).json({ category: created });
  } catch (err) {
    next(err);
  }
});

router.put('/categories/:id', async (req, res, next) => {
  try {
    const db = await getDb();
    const title = sanitizeText(req.body?.title, 100);
    const imageUrl = sanitizeText(req.body?.image_url, 500);
    if (title.length < 2) return res.status(400).json({ error: 'Category title is required.' });
    if (!isSafeUrl(imageUrl)) return res.status(400).json({ error: 'Invalid image URL.' });
    const updated = await db.updateCategory(Number.parseInt(req.params.id, 10), {
      slug: sanitizeText(req.body?.slug, 80) || slugify(title),
      title,
      description: sanitizeText(req.body?.description, 400),
      image_url: imageUrl,
      sort_order: Number.parseInt(req.body?.sort_order, 10) || 0,
      is_active: toBoolInt(req.body?.is_active),
    });
    if (!updated) return res.status(404).json({ error: 'Category not found.' });
    res.json({ category: updated });
  } catch (err) {
    next(err);
  }
});

router.delete('/categories/:id', requireAdminRole(['super_admin', 'manager']), async (req, res, next) => {
  try {
    const db = await getDb();
    const ok = await db.deleteCategory(Number.parseInt(req.params.id, 10));
    if (!ok) return res.status(404).json({ error: 'Category not found.' });
    res.json({ ok: true });
  } catch (err) {
    if (err.status) return res.status(err.status).json({ error: err.message });
    next(err);
  }
});

// Products CRUD
router.get('/products', async (_req, res, next) => {
  try {
    const db = await getDb();
    res.json({ products: await db.listProducts({ includeInactive: true }) });
  } catch (err) {
    next(err);
  }
});

router.post('/products', async (req, res, next) => {
  try {
    const db = await getDb();
    const title = sanitizeText(req.body?.title, 140);
    const imageUrl = sanitizeText(req.body?.image_url, 500);
    const price = toPositiveNumber(req.body?.price, 0);
    if (title.length < 2) return res.status(400).json({ error: 'Product title is required.' });
    if (price <= 0) return res.status(400).json({ error: 'Price must be greater than zero.' });
    if (!isSafeUrl(imageUrl)) return res.status(400).json({ error: 'Invalid image URL.' });

    const created = await db.createProduct({
      category_id: toPositiveInt(req.body?.category_id, 1, 99999),
      slug: sanitizeText(req.body?.slug, 120) || `${slugify(title)}-${Date.now().toString().slice(-4)}`,
      title,
      description: sanitizeText(req.body?.description, 1000),
      image_url: imageUrl,
      price,
      unit_label: sanitizeText(req.body?.unit_label || 'Pack of 5', 60),
      is_veg: toBoolInt(req.body?.is_veg ?? 1),
      is_featured: toBoolInt(req.body?.is_featured ?? 0),
      is_available: toBoolInt(req.body?.is_available ?? 1),
      is_active: toBoolInt(req.body?.is_active ?? 1),
      daily_stock: Math.max(0, Number.parseInt(req.body?.daily_stock, 10) || 20),
      low_stock_threshold: Math.max(0, Number.parseInt(req.body?.low_stock_threshold, 10) || 10),
      sort_order: Number.parseInt(req.body?.sort_order, 10) || 10,
    });
    res.status(201).json({ product: created });
  } catch (err) {
    next(err);
  }
});

router.put('/products/:id', async (req, res, next) => {
  try {
    const db = await getDb();
    const title = sanitizeText(req.body?.title, 140);
    const imageUrl = sanitizeText(req.body?.image_url, 500);
    const price = toPositiveNumber(req.body?.price, 0);
    if (title.length < 2) return res.status(400).json({ error: 'Product title is required.' });
    if (price <= 0) return res.status(400).json({ error: 'Price must be greater than zero.' });
    if (!isSafeUrl(imageUrl)) return res.status(400).json({ error: 'Invalid image URL.' });

    const updated = await db.updateProduct(Number.parseInt(req.params.id, 10), {
      category_id: toPositiveInt(req.body?.category_id, 1, 99999),
      title,
      description: sanitizeText(req.body?.description, 1000),
      image_url: imageUrl,
      price,
      unit_label: sanitizeText(req.body?.unit_label || 'Pack of 5', 60),
      is_veg: toBoolInt(req.body?.is_veg ?? 1),
      is_featured: toBoolInt(req.body?.is_featured ?? 0),
      is_available: toBoolInt(req.body?.is_available ?? 1),
      is_active: toBoolInt(req.body?.is_active ?? 1),
      daily_stock: Math.max(0, Number.parseInt(req.body?.daily_stock, 10) || 0),
      low_stock_threshold: Math.max(0, Number.parseInt(req.body?.low_stock_threshold, 10) || 10),
      sort_order: Number.parseInt(req.body?.sort_order, 10) || 10,
    });
    if (!updated) return res.status(404).json({ error: 'Product not found.' });
    res.json({ product: updated });
  } catch (err) {
    next(err);
  }
});

router.delete('/products/:id', requireAdminRole(['super_admin', 'manager']), async (req, res, next) => {
  try {
    const db = await getDb();
    const ok = await db.deleteProduct(Number.parseInt(req.params.id, 10));
    if (!ok) return res.status(404).json({ error: 'Product not found.' });
    res.json({ ok: true });
  } catch (err) {
    next(err);
  }
});

// Offers CRUD
router.get('/offers', async (_req, res, next) => {
  try {
    const db = await getDb();
    res.json({ offers: await db.listOffers({ includeInactive: true }) });
  } catch (err) {
    next(err);
  }
});

router.post('/offers', async (req, res, next) => {
  try {
    const db = await getDb();
    const code = sanitizeText(req.body?.code, 40).toUpperCase().replace(/[^A-Z0-9_-]/g, '');
    const title = sanitizeText(req.body?.title, 140);
    const imageUrl = sanitizeText(req.body?.image_url, 500);
    if (code.length < 3 || title.length < 2) {
      return res.status(400).json({ error: 'Offer code and title are required.' });
    }
    if (!isSafeUrl(imageUrl)) return res.status(400).json({ error: 'Invalid image URL.' });

    const created = await db.createOffer({
      code,
      title,
      description: sanitizeText(req.body?.description, 400),
      image_url: imageUrl,
      discount_type: req.body?.discount_type === 'flat' ? 'flat' : 'percentage',
      discount_value: toPositiveNumber(req.body?.discount_value, 10),
      min_order_amount: toPositiveNumber(req.body?.min_order_amount, 200),
      max_discount_amount: req.body?.max_discount_amount ? toPositiveNumber(req.body.max_discount_amount, 0) : null,
      valid_from: sanitizeText(req.body?.valid_from, 10) || new Date().toISOString().slice(0, 10),
      valid_until: sanitizeText(req.body?.valid_until, 10) || '2027-12-31',
      is_active: toBoolInt(req.body?.is_active ?? 1),
    });
    res.status(201).json({ offer: created });
  } catch (err) {
    next(err);
  }
});

router.put('/offers/:id', async (req, res, next) => {
  try {
    const db = await getDb();
    const code = sanitizeText(req.body?.code, 40).toUpperCase().replace(/[^A-Z0-9_-]/g, '');
    const title = sanitizeText(req.body?.title, 140);
    const imageUrl = sanitizeText(req.body?.image_url, 500);
    if (!isSafeUrl(imageUrl)) return res.status(400).json({ error: 'Invalid image URL.' });
    const updated = await db.updateOffer(Number.parseInt(req.params.id, 10), {
      code,
      title,
      description: sanitizeText(req.body?.description, 400),
      image_url: imageUrl,
      discount_type: req.body?.discount_type === 'flat' ? 'flat' : 'percentage',
      discount_value: toPositiveNumber(req.body?.discount_value, 10),
      min_order_amount: toPositiveNumber(req.body?.min_order_amount, 200),
      max_discount_amount: req.body?.max_discount_amount ? toPositiveNumber(req.body.max_discount_amount, 0) : null,
      valid_from: sanitizeText(req.body?.valid_from, 10),
      valid_until: sanitizeText(req.body?.valid_until, 10),
      is_active: toBoolInt(req.body?.is_active),
    });
    if (!updated) return res.status(404).json({ error: 'Offer not found.' });
    res.json({ offer: updated });
  } catch (err) {
    next(err);
  }
});

router.delete('/offers/:id', requireAdminRole(['super_admin', 'manager']), async (req, res, next) => {
  try {
    const db = await getDb();
    const ok = await db.deleteOffer(Number.parseInt(req.params.id, 10));
    if (!ok) return res.status(404).json({ error: 'Offer not found.' });
    res.json({ ok: true });
  } catch (err) {
    next(err);
  }
});

// Combos CRUD
router.get('/combos', async (_req, res, next) => {
  try {
    const db = await getDb();
    res.json({ combos: await db.listCombos({ includeInactive: true }) });
  } catch (err) {
    next(err);
  }
});

router.post('/combos', async (req, res, next) => {
  try {
    const db = await getDb();
    const title = sanitizeText(req.body?.title, 140);
    const imageUrl = sanitizeText(req.body?.image_url, 500);
    const comboPrice = toPositiveNumber(req.body?.combo_price, 0);
    const items = Array.isArray(req.body?.items) ? req.body.items : [];
    if (title.length < 2 || comboPrice <= 0) {
      return res.status(400).json({ error: 'Combo title and price are required.' });
    }
    if (!items.length) {
      return res.status(400).json({ error: 'Include at least one product in the combo.' });
    }
    if (!isSafeUrl(imageUrl)) return res.status(400).json({ error: 'Invalid image URL.' });

    const created = await db.createCombo({
      slug: sanitizeText(req.body?.slug, 120) || `${slugify(title)}-${Date.now().toString().slice(-4)}`,
      title,
      description: sanitizeText(req.body?.description, 1000),
      image_url: imageUrl,
      combo_price: comboPrice,
      is_featured: toBoolInt(req.body?.is_featured ?? 0),
      is_active: toBoolInt(req.body?.is_active ?? 1),
      items: items.map((i) => ({
        product_id: toPositiveInt(i.product_id, 1, 99999),
        quantity: toPositiveInt(i.quantity, 1, 20),
      })),
    });
    res.status(201).json({ combo: created });
  } catch (err) {
    next(err);
  }
});

router.put('/combos/:id', async (req, res, next) => {
  try {
    const db = await getDb();
    const title = sanitizeText(req.body?.title, 140);
    const imageUrl = sanitizeText(req.body?.image_url, 500);
    const comboPrice = toPositiveNumber(req.body?.combo_price, 0);
    if (!isSafeUrl(imageUrl)) return res.status(400).json({ error: 'Invalid image URL.' });
    const items = Array.isArray(req.body?.items)
      ? req.body.items.map((i) => ({
          product_id: toPositiveInt(i.product_id, 1, 99999),
          quantity: toPositiveInt(i.quantity, 1, 20),
        }))
      : undefined;

    const updated = await db.updateCombo(Number.parseInt(req.params.id, 10), {
      title,
      description: sanitizeText(req.body?.description, 1000),
      image_url: imageUrl,
      combo_price: comboPrice,
      is_featured: toBoolInt(req.body?.is_featured),
      is_active: toBoolInt(req.body?.is_active),
      items,
    });
    if (!updated) return res.status(404).json({ error: 'Combo not found.' });
    res.json({ combo: updated });
  } catch (err) {
    next(err);
  }
});

router.delete('/combos/:id', requireAdminRole(['super_admin', 'manager']), async (req, res, next) => {
  try {
    const db = await getDb();
    const ok = await db.deleteCombo(Number.parseInt(req.params.id, 10));
    if (!ok) return res.status(404).json({ error: 'Combo not found.' });
    res.json({ ok: true });
  } catch (err) {
    next(err);
  }
});

// Customers
router.get('/customers', async (_req, res, next) => {
  try {
    const db = await getDb();
    const customers = await db.listUsersWithStats();
    res.json({ customers });
  } catch (err) {
    next(err);
  }
});

router.get('/customers/:id/orders', async (req, res, next) => {
  try {
    const db = await getDb();
    const userId = Number.parseInt(req.params.id, 10);
    const [user, orders, addresses] = await Promise.all([
      db.findUserById(userId),
      db.listOrdersByUser(userId),
      db.listAddressesByUser(userId),
    ]);
    if (!user) return res.status(404).json({ error: 'Customer not found.' });
    res.json({
      customer: { id: user.id, name: user.name, phone: user.phone, email: user.email, created_at: user.created_at },
      addresses,
      orders,
    });
  } catch (err) {
    next(err);
  }
});

// Reports & CSV Export
router.get('/reports', async (req, res, next) => {
  try {
    const db = await getDb();
    const from = sanitizeText(req.query.from, 10);
    const to = sanitizeText(req.query.to, 10);
    const orders = await db.listOrders({ from, to, includeHistory: false });
    const nonCancelled = orders.filter((o) => o.status !== 'Cancelled');

    const grossRevenue = nonCancelled.reduce((s, o) => s + Number(o.grand_total), 0);
    const totalDiscounts = nonCancelled.reduce((s, o) => s + Number(o.discount_amount), 0);
    const totalDeliveryFees = nonCancelled.reduce((s, o) => s + Number(o.delivery_fee), 0);
    const avgOrderValue = nonCancelled.length ? grossRevenue / nonCancelled.length : 0;

    const productSalesMap = new Map();
    for (const order of nonCancelled) {
      for (const item of order.items || []) {
        const key = `${item.item_type}:${item.title}`;
        const row = productSalesMap.get(key) || {
          title: item.title,
          item_type: item.item_type,
          units_sold: 0,
          revenue: 0,
        };
        row.units_sold += Number(item.quantity);
        row.revenue += Number(item.line_total);
        productSalesMap.set(key, row);
      }
    }

    const productSales = [...productSalesMap.values()].sort((a, b) => b.revenue - a.revenue);

    res.json({
      summary: {
        totalOrders: orders.length,
        completedOrActiveOrders: nonCancelled.length,
        cancelledOrders: orders.length - nonCancelled.length,
        grossRevenue: Math.round(grossRevenue * 100) / 100,
        totalDiscounts: Math.round(totalDiscounts * 100) / 100,
        totalDeliveryFees: Math.round(totalDeliveryFees * 100) / 100,
        avgOrderValue: Math.round(avgOrderValue * 100) / 100,
      },
      orders,
      productSales,
    });
  } catch (err) {
    next(err);
  }
});

router.get('/reports/export.csv', async (req, res, next) => {
  try {
    const db = await getDb();
    const from = sanitizeText(req.query.from, 10);
    const to = sanitizeText(req.query.to, 10);
    const orders = await db.listOrders({ from, to, includeHistory: false });

    const header = [
      'Order ID',
      'Date',
      'Customer',
      'Phone',
      'Status',
      'Payment',
      'Distance (km)',
      'Billed km',
      'Subtotal (INR)',
      'Discount (INR)',
      'Delivery Fee (INR)',
      'Grand Total (INR)',
      'Offer Code',
    ];
    const rows = orders.map((o) =>
      [
        o.order_code,
        String(o.created_at).slice(0, 19).replace('T', ' '),
        o.customer_name,
        o.customer_phone,
        o.status,
        o.payment_method,
        o.distance_km,
        o.billed_distance_km,
        o.subtotal,
        o.discount_amount,
        o.delivery_fee,
        o.grand_total,
        o.offer_code || '',
      ]
        .map(formatCsvCell)
        .join(',')
    );

    const csv = [header.map(formatCsvCell).join(','), ...rows].join('\r\n');
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="ammachi-orders-${from || 'all'}-to-${to || 'today'}.csv"`);
    res.send(csv);
  } catch (err) {
    next(err);
  }
});

// Settings & Header Nav Links
router.get('/settings', async (_req, res, next) => {
  try {
    const db = await getDb();
    const [settings, navLinks] = await Promise.all([
      db.getSettings(),
      db.listNavLinks({ includeInactive: true }),
    ]);
    res.json({ settings, navLinks });
  } catch (err) {
    next(err);
  }
});

router.put('/settings', requireAdminRole(['super_admin', 'manager']), async (req, res, next) => {
  try {
    const db = await getDb();
    const b = req.body || {};
    const rawLogo = String(b.logo_url ?? '').trim();
    const logoUrl = isSafeImageDataUrl(rawLogo) ? rawLogo : sanitizeText(rawLogo, 500);
    if (!isSafeUrl(logoUrl)) {
      return res.status(400).json({ error: 'Invalid logo URL.' });
    }
    const updates = {
      business_name: sanitizeText(b.business_name || 'Ammachi Kolukattai', 120),
      tagline: sanitizeText(b.tagline, 300),
      logo_url: logoUrl,
      min_order_amount: String(toPositiveNumber(b.min_order_amount, 200)),
      delivery_rate_per_km: String(toPositiveNumber(b.delivery_rate_per_km, 12)),
      shop_lat: String(validateCoord(b.shop_lat, -90, 90, 9.94717)),
      shop_lng: String(validateCoord(b.shop_lng, -180, 180, 78.12956)),
      shop_coordinates_label: sanitizeText(b.shop_coordinates_label || '9°56\'49.8"N 78°07\'46.4"E', 80),
      shop_address: sanitizeText(b.shop_address, 300),
      contact_phone: sanitizeText(b.contact_phone, 30),
      contact_email: sanitizeText(b.contact_email, 160),
      opening_hours: sanitizeText(b.opening_hours, 160),
      announcement_text: sanitizeText(b.announcement_text, 240),
    };
    const settings = await db.updateSettings(updates);
    res.json({ settings });
  } catch (err) {
    next(err);
  }
});

router.put('/nav-links', requireAdminRole(['super_admin', 'manager']), async (req, res, next) => {
  try {
    const db = await getDb();
    const raw = Array.isArray(req.body?.navLinks) ? req.body.navLinks : [];
    const cleaned = raw
      .map((l, idx) => ({
        id: l.id,
        label: sanitizeText(l.label, 60),
        href: sanitizeText(l.href, 255),
        sort_order: Number.parseInt(l.sort_order, 10) || idx + 1,
        is_active: toBoolInt(l.is_active),
      }))
      .filter((l) => l.label && isSafeUrl(l.href));

    if (!cleaned.length) {
      return res.status(400).json({ error: 'Keep at least one valid navigation link.' });
    }
    const navLinks = await db.replaceNavLinks(cleaned);
    res.json({ navLinks });
  } catch (err) {
    next(err);
  }
});

export default router;
