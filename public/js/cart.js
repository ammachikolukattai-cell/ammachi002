import { apiRequest, escapeHtml, formatINR, renderImageHtml } from './api.js';
import {
  getCart,
  setItemQty,
  getSavedOfferCode,
  onCartChange,
} from './cart-store.js';
import { initSiteChrome } from './header.js';

let minOrderAmount = 200;
let deliveryRatePerKm = 12;

async function renderCartView() {
  const itemsMount = document.getElementById('cart-items-mount');
  const summaryMount = document.getElementById('cart-summary-mount');
  const minAlertMount = document.getElementById('min-order-alert');
  const checkoutBtn = document.getElementById('proceed-checkout-btn');

  const cart = getCart();
  if (!cart.length) {
    itemsMount.innerHTML = `
      <div class="empty-state">
        <h3>Your cart is empty</h3>
        <p>Explore freshly steamed kolukattai, traditional sweets, and savoury evening snacks to begin your order.</p>
        <a href="/menu.html" class="btn btn-primary">Browse menu</a>
      </div>`;
    summaryMount.innerHTML = `<p style="color:var(--ink-muted);font-size:0.9rem;">Add items to view your subtotal.</p>`;
    if (minAlertMount) minAlertMount.innerHTML = '';
    if (checkoutBtn) {
      checkoutBtn.setAttribute('aria-disabled', 'true');
      checkoutBtn.style.pointerEvents = 'none';
      checkoutBtn.style.opacity = '0.5';
    }
    return;
  }

  itemsMount.innerHTML = `<div class="cart-list">${cart
    .map(
      (item) => `
      <div class="cart-row" data-key="${escapeHtml(item.item_type)}:${item.id}">
        <div class="cart-thumb">${renderImageHtml(item.image_url, item.title)}</div>
        <div class="cart-row-details">
          <div class="cart-row-top">
            <div>
              <h3 style="font-size:1.15rem;">${escapeHtml(item.title)}</h3>
              <div class="meta-line">
                <span>${item.item_type === 'combo' ? 'Combo box' : escapeHtml(item.unit_label || 'Dish')}</span>
                <span class="meta-sep" aria-hidden="true">·</span>
                <span class="tabular-nums">${formatINR(item.price)} each</span>
              </div>
            </div>
            <strong class="tabular-nums">${formatINR(Number(item.price) * Number(item.quantity))}</strong>
          </div>
          <div class="cart-row-controls">
            <div class="qty-stepper">
              <button type="button" data-action="dec" data-type="${escapeHtml(item.item_type)}" data-id="${item.id}" aria-label="Decrease quantity of ${escapeHtml(item.title)}">−</button>
              <span>${item.quantity}</span>
              <button type="button" data-action="inc" data-type="${escapeHtml(item.item_type)}" data-id="${item.id}" aria-label="Increase quantity of ${escapeHtml(item.title)}">+</button>
            </div>
            <button type="button" class="btn btn-ghost btn-sm" style="color:var(--danger);" data-action="remove" data-type="${escapeHtml(item.item_type)}" data-id="${item.id}">Remove</button>
          </div>
        </div>
      </div>`
    )
    .join('')}</div>`;

  const offerCode = getSavedOfferCode();
  let quote;
  try {
    quote = await apiRequest('/api/cart/preview', {
      method: 'POST',
      body: { items: cart, offerCode },
    });
  } catch (err) {
    summaryMount.innerHTML = `<div class="alert alert-error">${escapeHtml(err.message)}</div>`;
    return;
  }

  minOrderAmount = quote.minOrderAmount;
  deliveryRatePerKm = quote.deliveryRatePerKm;

  if (minAlertMount) {
    if (!quote.minOrderMet) {
      minAlertMount.innerHTML = `<div class="alert alert-warning" role="status">
        Minimum order value is <strong>${formatINR(quote.minOrderAmount)}</strong>. Add <strong>${formatINR(quote.shortfall)}</strong> more to proceed to checkout.
      </div>`;
    } else {
      minAlertMount.innerHTML = `<div class="alert alert-success" role="status">
        Minimum order of ${formatINR(quote.minOrderAmount)} reached. Ready for checkout.
      </div>`;
    }
  }

  if (checkoutBtn) {
    const blocked = !quote.minOrderMet;
    checkoutBtn.setAttribute('aria-disabled', String(blocked));
    checkoutBtn.style.pointerEvents = blocked ? 'none' : 'auto';
    checkoutBtn.style.opacity = blocked ? '0.5' : '1';
  }

  summaryMount.innerHTML = `
    <div class="summary-list">
      <div class="summary-row"><span>Subtotal</span><strong>${formatINR(quote.subtotal)}</strong></div>
      ${
        quote.appliedOffer
          ? `<div class="summary-row" style="color:var(--success);">
               <span>Offer (${escapeHtml(quote.appliedOffer.code)})</span>
               <strong>−${formatINR(quote.discountAmount)}</strong>
             </div>`
          : ''
      }
    </div>
  `;
}

async function boot() {
  const { settings } = await initSiteChrome();
  minOrderAmount = Number(settings.min_order_amount ?? 200);
  deliveryRatePerKm = Number(settings.delivery_rate_per_km ?? 12);

  document.getElementById('cart-items-mount')?.addEventListener('click', (e) => {
    const btn = e.target.closest('button[data-action]');
    if (!btn) return;
    const itemType = btn.dataset.type || 'product';
    const id = Number(btn.dataset.id);
    const item = getCart().find((x) => (x.item_type || 'product') === itemType && Number(x.id) === id);
    if (!item) return;
    if (btn.dataset.action === 'inc') setItemQty(item, Number(item.quantity) + 1);
    else if (btn.dataset.action === 'dec') setItemQty(item, Number(item.quantity) - 1);
    else if (btn.dataset.action === 'remove') setItemQty(item, 0);
  });

  onCartChange(() => renderCartView());
  await renderCartView();
}

boot();
