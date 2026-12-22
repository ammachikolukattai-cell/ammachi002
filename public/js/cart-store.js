/* ==========================================================================
   Cart Store — localStorage for guests + server sync for signed-in users
   Includes fly-to-cart compositor animation & live badge update
   ========================================================================== */

import { apiRequest, showToast } from './api.js';

const STORAGE_KEY = 'amk_cart_v1';
const OFFER_KEY = 'amk_offer_code_v1';

let isLoggedIn = false;
const listeners = new Set();

function readLocalCart() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    const parsed = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function writeLocalCart(items) {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(items));
  } catch {
    // ignore storage quota errors
  }
}

export function getCart() {
  return readLocalCart();
}

export function getCartCount() {
  return getCart().reduce((sum, item) => sum + Number(item.quantity || 0), 0);
}

export function getSavedOfferCode() {
  try {
    return localStorage.getItem(OFFER_KEY) || '';
  } catch {
    return '';
  }
}

export function setSavedOfferCode(code) {
  try {
    if (code) localStorage.setItem(OFFER_KEY, String(code).trim().toUpperCase());
    else localStorage.removeItem(OFFER_KEY);
  } catch {
    // ignore
  }
}

function notify() {
  updateCartBadges();
  const snapshot = getCart();
  listeners.forEach((fn) => fn(snapshot));
}

export function onCartChange(fn) {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

export function updateCartBadges(animate = false) {
  const count = getCartCount();
  document.querySelectorAll('[data-cart-badge]').forEach((el) => {
    el.textContent = String(count);
    el.hidden = count === 0;
    if (animate && count > 0) {
      el.classList.remove('bump');
      void el.offsetWidth;
      el.classList.add('bump');
      setTimeout(() => el.classList.remove('bump'), 220);
    }
  });
}

async function syncToServer(items) {
  if (!isLoggedIn) return;
  try {
    await apiRequest('/api/user/cart', {
      method: 'PUT',
      body: { items },
    });
  } catch {
    // silent retry on next mutation
  }
}

export async function initializeCartAuthSync(user) {
  isLoggedIn = Boolean(user);
  if (!isLoggedIn) {
    updateCartBadges();
    return;
  }
  try {
    const localItems = readLocalCart();
    const { items: serverItems } = await apiRequest('/api/user/cart');
    // Merge guest local cart into server cart on sign-in
    const mergedMap = new Map();
    for (const sItem of serverItems || []) {
      const key = `${sItem.item_type}:${sItem.id}`;
      mergedMap.set(key, { ...sItem });
    }
    for (const lItem of localItems) {
      const key = `${lItem.item_type || 'product'}:${lItem.id}`;
      if (mergedMap.has(key)) {
        mergedMap.get(key).quantity = Math.max(
          Number(mergedMap.get(key).quantity),
          Number(lItem.quantity)
        );
      } else {
        mergedMap.set(key, { ...lItem, item_type: lItem.item_type || 'product' });
      }
    }
    const merged = [...mergedMap.values()];
    writeLocalCart(merged);
    await syncToServer(merged);
    notify();
  } catch {
    updateCartBadges();
  }
}

export function getItemQty(itemType, id) {
  const match = getCart().find(
    (x) => (x.item_type || 'product') === itemType && Number(x.id) === Number(id)
  );
  return match ? Number(match.quantity) : 0;
}

export function setItemQty(item, qty, sourceEl = null) {
  const itemType = item.item_type || 'product';
  const id = Number(item.id);
  const nextQty = Math.max(0, Math.min(50, Number.parseInt(qty, 10) || 0));
  const cart = getCart();
  const idx = cart.findIndex((x) => (x.item_type || 'product') === itemType && Number(x.id) === id);
  const prevQty = idx >= 0 ? Number(cart[idx].quantity) : 0;

  if (nextQty === 0) {
    if (idx >= 0) cart.splice(idx, 1);
  } else if (idx >= 0) {
    cart[idx].quantity = nextQty;
  } else {
    cart.push({
      item_type: itemType,
      id,
      product_id: itemType === 'product' ? id : null,
      combo_id: itemType === 'combo' ? id : null,
      title: item.title,
      price: Number(item.price),
      image_url: item.image_url || '',
      unit_label: item.unit_label || '',
      quantity: nextQty,
    });
  }

  writeLocalCart(cart);
  syncToServer(cart);
  notify();
  updateCartBadges(nextQty > prevQty);

  if (nextQty > prevQty && sourceEl) {
    flyToCartAnimation(sourceEl);
  }
  if (prevQty === 0 && nextQty > 0) {
    showToast(`Added ${item.title} to cart`, 'success');
  }
}

export function addItemToCart(item, sourceEl = null) {
  const itemType = item.item_type || 'product';
  const current = getItemQty(itemType, item.id);
  setItemQty(item, current + 1, sourceEl);
}

export function clearCart() {
  writeLocalCart([]);
  setSavedOfferCode('');
  syncToServer([]);
  notify();
}

export function flyToCartAnimation(sourceEl) {
  if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  const target = document.querySelector('[data-cart-link]');
  if (!sourceEl || !target) return;

  const sRect = sourceEl.getBoundingClientRect();
  const tRect = target.getBoundingClientRect();
  if (!sRect.width || !tRect.width) return;

  const chip = document.createElement('div');
  chip.className = 'fly-chip';
  chip.textContent = '+1';
  chip.style.left = `${sRect.left + sRect.width / 2 - 22}px`;
  chip.style.top = `${sRect.top + sRect.height / 2 - 22}px`;
  chip.style.opacity = '1';
  document.body.appendChild(chip);

  const dx = tRect.left + tRect.width / 2 - (sRect.left + sRect.width / 2);
  const dy = tRect.top + tRect.height / 2 - (sRect.top + sRect.height / 2);

  requestAnimationFrame(() => {
    chip.style.transform = `translate(${dx}px, ${dy}px) scale(0.35)`;
    chip.style.opacity = '0.2';
  });

  setTimeout(() => chip.remove(), 660);
}
