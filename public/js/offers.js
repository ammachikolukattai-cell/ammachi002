import { apiRequest, escapeHtml, formatINR, formatDateOnly, renderImageHtml, showToast, observeReveals } from './api.js';
import { addItemToCart, getItemQty, setItemQty, setSavedOfferCode, onCartChange } from './cart-store.js';
import { initSiteChrome } from './header.js';

let combosList = [];

function renderComboAction(c) {
  const qty = getItemQty('combo', c.id);
  if (qty > 0) {
    return `<div class="qty-stepper">
      <button type="button" data-action="dec" data-id="${c.id}" aria-label="Decrease quantity of ${escapeHtml(c.title)}">−</button>
      <span>${qty}</span>
      <button type="button" data-action="inc" data-id="${c.id}" aria-label="Increase quantity of ${escapeHtml(c.title)}">+</button>
    </div>`;
  }
  return `<button type="button" class="btn btn-primary btn-sm" data-action="add" data-id="${c.id}">Add combo</button>`;
}

async function boot() {
  await initSiteChrome();

  const offersMount = document.getElementById('offers-grid');
  const combosMount = document.getElementById('combos-grid');

  try {
    const { offers = [], combos = [] } = await apiRequest('/api/offers');
    combosList = combos;

    if (offersMount) {
      if (!offers.length) {
        offersMount.innerHTML = `<div class="empty-state" style="grid-column:1/-1;"><h3>No active offers right now</h3><p>Check back soon for festive specials and morning bundle savings.</p></div>`;
      } else {
        offersMount.innerHTML = offers
          .map((o) => {
            const label =
              o.discount_type === 'percentage'
                ? `${Number(o.discount_value)}% off`
                : `${formatINR(o.discount_value)} flat off`;
            return `
            <article class="offer-card reveal">
              ${renderImageHtml(o.image_url, o.title)}
              <div class="offer-card-body">
                <div class="meta-line">
                  <span>${escapeHtml(label)}</span>
                  <span class="meta-sep" aria-hidden="true">·</span>
                  <span>Min order ${formatINR(o.min_order_amount)}</span>
                </div>
                <h3>${escapeHtml(o.title)}</h3>
                <p style="font-size:0.9rem;color:var(--ink-muted);flex:1;">${escapeHtml(o.description)}</p>
                <div style="font-size:0.8rem;color:var(--ink-soft);">Valid until ${escapeHtml(formatDateOnly(o.valid_until))}</div>
                <div class="offer-code-row">
                  <span class="offer-code">${escapeHtml(o.code)}</span>
                  <button type="button" class="btn btn-secondary btn-sm" data-apply-offer="${escapeHtml(o.code)}">Apply code</button>
                </div>
              </div>
            </article>`;
          })
          .join('');
      }
      offersMount.addEventListener('click', (e) => {
        const btn = e.target.closest('button[data-apply-offer]');
        if (!btn) return;
        const code = btn.dataset.applyOffer;
        setSavedOfferCode(code);
        navigator.clipboard?.writeText(code).catch(() => {});
        showToast(`Offer code ${code} applied for checkout`, 'success');
      });
    }

    if (combosMount) {
      if (!combos.length) {
        combosMount.innerHTML = `<div class="empty-state" style="grid-column:1/-1;"><h3>No combo boxes available yet</h3><p>Explore our full menu to create your own meal.</p></div>`;
      } else {
        combosMount.innerHTML = combos
          .map(
            (c) => `
            <article class="product-card reveal">
              ${renderImageHtml(c.image_url, c.title)}
              <div class="product-card-body">
                <div class="meta-line">
                  <span>Combo bundle</span>
                  ${c.savings > 0 ? `<span class="meta-sep" aria-hidden="true">·</span><span style="color:var(--success);font-weight:600;">Save ${formatINR(c.savings)}</span>` : ''}
                </div>
                <h3 class="product-card-title">${escapeHtml(c.title)}</h3>
                <p class="product-card-desc">${escapeHtml(c.description)}</p>
                <ul style="margin:6px 0 8px;padding-left:18px;font-size:0.85rem;color:var(--ink-muted);">
                  ${(c.items || [])
                    .map((i) => `<li>${escapeHtml(i.quantity)}× ${escapeHtml(i.title)}</li>`)
                    .join('')}
                </ul>
                <div class="product-card-foot">
                  <div class="product-price">
                    ${formatINR(c.combo_price)}
                    ${c.original_price > c.combo_price ? `<span class="product-unit" style="text-decoration:line-through;">Worth ${formatINR(c.original_price)}</span>` : ''}
                  </div>
                  <div data-combo-slot="${c.id}">${renderComboAction(c)}</div>
                </div>
              </div>
            </article>`
          )
          .join('');
      }

      combosMount.addEventListener('click', (e) => {
        const btn = e.target.closest('button[data-action]');
        if (!btn) return;
        const id = Number(btn.dataset.id);
        const combo = combosList.find((c) => Number(c.id) === id);
        if (!combo) return;
        const item = {
          item_type: 'combo',
          id: combo.id,
          title: combo.title,
          price: Number(combo.combo_price),
          image_url: combo.image_url,
          unit_label: 'Combo Box',
        };
        const action = btn.dataset.action;
        if (action === 'add') addItemToCart(item, btn);
        else if (action === 'inc') setItemQty(item, getItemQty('combo', id) + 1, btn);
        else if (action === 'dec') setItemQty(item, getItemQty('combo', id) - 1);
      });

      onCartChange(() => {
        combosList.forEach((c) => {
          const slot = combosMount.querySelector(`[data-combo-slot="${c.id}"]`);
          if (slot) slot.innerHTML = renderComboAction(c);
        });
      });
    }

    observeReveals();
  } catch {
    if (offersMount) offersMount.innerHTML = `<div class="alert alert-error">Failed to load offers.</div>`;
  }
}

boot();
