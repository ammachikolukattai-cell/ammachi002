import express from 'express';
import { getDb } from '../db/index.js';
import { env } from '../config/env.js';
import { issueCsrfToken } from '../middleware/csrf.js';
import { calculateDeliveryDistance, geocodeAddress } from '../utils/distance.js';
import { calculateServerOrderQuote, isOfferCurrentlyValid } from '../utils/pricing.js';

const router = express.Router();

router.get('/csrf-token', (req, res) => {
  const token = issueCsrfToken(req, res);
  res.json({ csrfToken: token });
});

router.get('/settings', async (_req, res, next) => {
  try {
    res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, proxy-revalidate');
    const db = await getDb();
    const [settings, navLinks] = await Promise.all([
      db.getSettings(),
      db.listNavLinks({ includeInactive: false }),
    ]);
    res.json({ settings, navLinks });
  } catch (err) {
    next(err);
  }
});

router.get('/home', async (_req, res, next) => {
  try {
    res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, proxy-revalidate');
    const db = await getDb();
    const [settings, navLinks, categories, products, offers, combos] = await Promise.all([
      db.getSettings(),
      db.listNavLinks({ includeInactive: false }),
      db.listCategories({ includeInactive: false }),
      db.listProducts({ includeInactive: false }),
      db.listOffers({ includeInactive: false }),
      db.listCombos({ includeInactive: false }),
    ]);
    const featuredProducts = products.filter((p) => Number(p.is_featured) === 1 && Number(p.is_available) === 1);
    const activeOffers = offers.filter(isOfferCurrentlyValid);
    res.json({
      settings,
      navLinks,
      categories,
      featuredProducts: featuredProducts.length ? featuredProducts : products.slice(0, 6),
      offers: activeOffers,
      combos: combos.filter((c) => Number(c.is_featured) === 1).length
        ? combos.filter((c) => Number(c.is_featured) === 1)
        : combos,
    });
  } catch (err) {
    next(err);
  }
});

router.get('/categories', async (_req, res, next) => {
  try {
    const db = await getDb();
    const categories = await db.listCategories({ includeInactive: false });
    res.json({ categories });
  } catch (err) {
    next(err);
  }
});

router.get('/products', async (req, res, next) => {
  try {
    const db = await getDb();
    const categorySlug = String(req.query.category || '').trim();
    const search = String(req.query.search || '').trim();
    const featuredOnly = req.query.featured === '1';
    const sort = String(req.query.sort || 'default');

    let products = await db.listProducts({
      includeInactive: false,
      categorySlug,
      search,
      featuredOnly,
    });

    if (sort === 'price_asc') {
      products = [...products].sort((a, b) => Number(a.price) - Number(b.price));
    } else if (sort === 'price_desc') {
      products = [...products].sort((a, b) => Number(b.price) - Number(a.price));
    } else if (sort === 'name_asc') {
      products = [...products].sort((a, b) => a.title.localeCompare(b.title));
    }

    res.json({ products });
  } catch (err) {
    next(err);
  }
});

router.get('/offers', async (_req, res, next) => {
  try {
    const db = await getDb();
    const offers = (await db.listOffers({ includeInactive: false })).filter(isOfferCurrentlyValid);
    const combos = await db.listCombos({ includeInactive: false });
    res.json({ offers, combos });
  } catch (err) {
    next(err);
  }
});

router.post('/delivery/quote', async (req, res, next) => {
  try {
    const db = await getDb();
    const settings = await db.getSettings();
    const shopLat = Number(settings.shop_lat ?? 9.94717);
    const shopLng = Number(settings.shop_lng ?? 78.12956);
    const rate = Number(settings.delivery_rate_per_km ?? 12);

    let destLat = Number(req.body?.latitude);
    let destLng = Number(req.body?.longitude);
    let geocodedLabel = '';
    let geocodeMethod = 'coordinates';

    if (!Number.isFinite(destLat) || !Number.isFinite(destLng)) {
      const geo = await geocodeAddress({
        address: req.body?.address || '',
        pincode: req.body?.pincode || '',
        shopLat,
        shopLng,
        googleMapsApiKey: env.googleMapsApiKey,
      });
      destLat = geo.lat;
      destLng = geo.lng;
      geocodedLabel = geo.label;
      geocodeMethod = geo.method;
    }

    const distance = await calculateDeliveryDistance({
      shopLat,
      shopLng,
      destLat,
      destLng,
      googleMapsApiKey: env.googleMapsApiKey,
    });
    const fee = Math.round(distance.billedKm * rate * 100) / 100;

    res.json({
      latitude: destLat,
      longitude: destLng,
      locationLabel: geocodedLabel || `${destLat.toFixed(5)}, ${destLng.toFixed(5)}`,
      geocodeMethod,
      distanceKm: distance.rawKm,
      billedDistanceKm: distance.billedKm,
      distanceMethod: distance.method,
      deliveryRatePerKm: rate,
      deliveryFee: fee,
    });
  } catch (err) {
    res.status(400).json({ error: err.message || 'Could not calculate delivery distance.' });
  }
});

router.post('/cart/preview', async (req, res, next) => {
  try {
    const db = await getDb();
    const items = Array.isArray(req.body?.items) ? req.body.items : [];
    const quote = await calculateServerOrderQuote({
      db,
      items,
      offerCode: req.body?.offerCode || '',
      destLat: req.body?.latitude,
      destLng: req.body?.longitude,
      googleMapsApiKey: env.googleMapsApiKey,
    });
    res.json(quote);
  } catch (err) {
    res.status(400).json({ error: err.message || 'Could not price cart items.' });
  }
});

export default router;
