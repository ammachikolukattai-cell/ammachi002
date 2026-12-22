import { calculateDeliveryDistance } from './distance.js';

export function isOfferCurrentlyValid(offer) {
  if (!offer || !Number(offer.is_active)) return false;
  const today = new Date().toISOString().slice(0, 10);
  const from = String(offer.valid_from || '').slice(0, 10);
  const until = String(offer.valid_until || '').slice(0, 10);
  if (from && today < from) return false;
  if (until && today > until) return false;
  return true;
}

export function computeOfferDiscount(offer, subtotal) {
  if (!offer || !isOfferCurrentlyValid(offer)) return 0;
  const minOrder = Number(offer.min_order_amount || 0);
  if (subtotal < minOrder) return 0;

  let discount = 0;
  if (offer.discount_type === 'percentage') {
    discount = (subtotal * Number(offer.discount_value || 0)) / 100;
    if (offer.max_discount_amount !== null && offer.max_discount_amount !== undefined) {
      const cap = Number(offer.max_discount_amount);
      if (Number.isFinite(cap) && cap > 0) {
        discount = Math.min(discount, cap);
      }
    }
  } else {
    discount = Number(offer.discount_value || 0);
  }
  return Math.round(Math.min(discount, subtotal) * 100) / 100;
}

export async function calculateServerOrderQuote({
  db,
  items,
  offerCode,
  destLat,
  destLng,
  googleMapsApiKey,
}) {
  const settings = await db.getSettings();
  const minOrderAmount = Number(settings.min_order_amount ?? 200);
  const deliveryRatePerKm = Number(settings.delivery_rate_per_km ?? 12);
  const shopLat = Number(settings.shop_lat ?? 9.94717);
  const shopLng = Number(settings.shop_lng ?? 78.12956);

  const products = await db.listProducts({ includeInactive: true });
  const combos = await db.listCombos({ includeInactive: true });
  const productMap = new Map(products.map((p) => [Number(p.id), p]));
  const comboMap = new Map(combos.map((c) => [Number(c.id), c]));

  const resolvedItems = [];
  let subtotal = 0;

  for (const raw of items || []) {
    const qty = Math.max(1, Math.min(50, Number.parseInt(raw.quantity, 10) || 1));
    const itemType = raw.item_type === 'combo' ? 'combo' : 'product';

    if (itemType === 'combo') {
      const combo = comboMap.get(Number(raw.combo_id || raw.id));
      if (!combo || !Number(combo.is_active)) {
        throw new Error('One or more combo packs in your cart are currently unavailable.');
      }
      const unitPrice = Number(combo.combo_price);
      const lineTotal = Math.round(unitPrice * qty * 100) / 100;
      subtotal += lineTotal;
      resolvedItems.push({
        item_type: 'combo',
        product_id: null,
        combo_id: Number(combo.id),
        title: combo.title,
        image_url: combo.image_url,
        unit_price: unitPrice,
        quantity: qty,
        line_total: lineTotal,
      });
    } else {
      const product = productMap.get(Number(raw.product_id || raw.id));
      if (!product || !Number(product.is_active) || !Number(product.is_available)) {
        throw new Error(`${product ? product.title : 'An item'} is currently unavailable.`);
      }
      if (Number(product.daily_stock ?? 0) < qty) {
        throw new Error(`Only ${Number(product.daily_stock ?? 0)} left in stock for ${product.title}.`);
      }
      const unitPrice = Number(product.price);
      const lineTotal = Math.round(unitPrice * qty * 100) / 100;
      subtotal += lineTotal;
      resolvedItems.push({
        item_type: 'product',
        product_id: Number(product.id),
        combo_id: null,
        title: product.title,
        image_url: product.image_url,
        unit_price: unitPrice,
        quantity: qty,
        line_total: lineTotal,
      });
    }
  }

  subtotal = Math.round(subtotal * 100) / 100;

  let appliedOffer = null;
  let discountAmount = 0;
  if (offerCode && String(offerCode).trim()) {
    const cleanCode = String(offerCode).trim().toUpperCase();
    const offers = await db.listOffers({ includeInactive: false });
    const match = offers.find((o) => String(o.code).toUpperCase() === cleanCode);
    if (match && isOfferCurrentlyValid(match) && subtotal >= Number(match.min_order_amount || 0)) {
      appliedOffer = match;
      discountAmount = computeOfferDiscount(match, subtotal);
    }
  }

  let distanceInfo = { rawKm: 0, billedKm: 0, method: 'none' };
  let deliveryFee = 0;
  const hasDestCoords =
    destLat !== null &&
    destLat !== undefined &&
    destLat !== '' &&
    destLng !== null &&
    destLng !== undefined &&
    destLng !== '' &&
    Number.isFinite(Number(destLat)) &&
    Number.isFinite(Number(destLng)) &&
    Math.abs(Number(destLat)) <= 90 &&
    Math.abs(Number(destLng)) <= 180;
  if (hasDestCoords) {
    distanceInfo = await calculateDeliveryDistance({
      shopLat,
      shopLng,
      destLat: Number(destLat),
      destLng: Number(destLng),
      googleMapsApiKey,
    });
    deliveryFee = Math.round(distanceInfo.billedKm * deliveryRatePerKm * 100) / 100;
  }

  const minOrderMet = subtotal >= minOrderAmount;
  const shortfall = Math.max(0, Math.round((minOrderAmount - subtotal) * 100) / 100);
  const grandTotal = Math.round(Math.max(0, subtotal - discountAmount + deliveryFee) * 100) / 100;

  return {
    items: resolvedItems,
    subtotal,
    appliedOffer: appliedOffer
      ? {
          id: appliedOffer.id,
          code: appliedOffer.code,
          title: appliedOffer.title,
          discount_type: appliedOffer.discount_type,
          discount_value: Number(appliedOffer.discount_value),
        }
      : null,
    discountAmount,
    distanceKm: distanceInfo.rawKm,
    billedDistanceKm: distanceInfo.billedKm,
    distanceMethod: distanceInfo.method,
    deliveryRatePerKm,
    deliveryFee,
    minOrderAmount,
    minOrderMet,
    shortfall,
    grandTotal,
  };
}
