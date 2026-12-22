import { apiRequest, escapeHtml, formatINR, renderImageHtml, observeReveals } from './api.js';
import { addItemToCart, getItemQty, setItemQty, onCartChange, setSavedOfferCode } from './cart-store.js';
import { initSiteChrome } from './header.js';
import { showToast } from './api.js';

function renderProductAction(p) {
  if (!Number(p.is_available) || Number(p.daily_stock ?? 1) <= 0) {
    return `<span class="unavailable-label">Sold out today</span>`;
  }
  const qty = getItemQty('product', p.id);
  if (qty > 0) {
    return `<div class="qty-stepper" data-stepper-id="${p.id}">
      <button type="button" data-action="dec" data-id="${p.id}" aria-label="Decrease quantity of ${escapeHtml(p.title)}">−</button>
      <span>${qty}</span>
      <button type="button" data-action="inc" data-id="${p.id}" aria-label="Increase quantity of ${escapeHtml(p.title)}">+</button>
    </div>`;
  }
  return `<button type="button" class="btn btn-primary btn-sm" data-action="add" data-id="${p.id}">Add</button>`;
}

function wireCarousel(trackId, prevId, nextId) {
  const track = document.getElementById(trackId);
  const prevBtn = document.getElementById(prevId);
  const nextBtn = document.getElementById(nextId);
  if (!track) return;

  const getStep = () => {
    const first = track.firstElementChild;
    return first ? first.getBoundingClientRect().width + 20 : 320;
  };

  prevBtn?.addEventListener('click', () => {
    track.scrollBy({ left: -getStep(), behavior: 'smooth' });
  });
  nextBtn?.addEventListener('click', () => {
    const atEnd = track.scrollLeft + track.clientWidth >= track.scrollWidth - 8;
    if (atEnd) {
      track.scrollTo({ left: 0, behavior: 'smooth' });
    } else {
      track.scrollBy({ left: getStep(), behavior: 'smooth' });
    }
  });

  // Gentle auto-advance (paused on hover, touch, or prefers-reduced-motion)
  if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  let paused = false;
  track.addEventListener('mouseenter', () => { paused = true; });
  track.addEventListener('mouseleave', () => { paused = false; });
  track.addEventListener('touchstart', () => { paused = true; }, { passive: true });
  track.addEventListener('touchend', () => { setTimeout(() => { paused = false; }, 4000); }, { passive: true });

  setInterval(() => {
    if (paused || document.hidden || track.scrollWidth <= track.clientWidth + 10) return;
    const atEnd = track.scrollLeft + track.clientWidth >= track.scrollWidth - 12;
    if (atEnd) track.scrollTo({ left: 0, behavior: 'smooth' });
    else track.scrollBy({ left: getStep(), behavior: 'smooth' });
  }, 5200);
}

async function boot() {
  await initSiteChrome();

  let homeData;
  try {
    homeData = await apiRequest('/api/home');
  } catch {
    document.getElementById('home-categories').innerHTML =
      `<div class="alert alert-error">Unable to load the menu right now. Please refresh shortly.</div>`;
    return;
  }

  const { categories = [], featuredProducts = [], offers = [], combos = [] } = homeData;
  const productMap = new Map(featuredProducts.map((p) => [Number(p.id), p]));

  // Categories Strip
  const catMount = document.getElementById('home-categories');
  if (catMount) {
    catMount.innerHTML = categories
      .map(
        (c) => `
        <a href="/menu.html?category=${encodeURIComponent(c.slug)}" class="category-card reveal">
          ${renderImageHtml(c.image_url, c.title)}
          <div class="category-card-body">
            <span class="category-card-title">${escapeHtml(c.title)}</span>
            <span class="category-card-meta">${escapeHtml(c.product_count ?? '')} ${Number(c.product_count) === 1 ? 'dish' : 'dishes'}</span>
          </div>
        </a>`
      )
      .join('');
  }

  // Featured Products Carousel
  const featMount = document.getElementById('home-featured-track');
  const renderFeatured = () => {
    if (!featMount) return;
    featMount.innerHTML = featuredProducts
      .map(
        (p) => `
        <article class="product-card" data-product-id="${p.id}">
          ${renderImageHtml(p.image_url, p.title)}
          <div class="product-card-body">
            <div class="meta-line">
              <span>${escapeHtml(p.category_title)}</span>
              <span class="meta-sep" aria-hidden="true">·</span>
              <span>${escapeHtml(p.unit_label)}</span>
            </div>
            <h3 class="product-card-title">${escapeHtml(p.title)}</h3>
            <p class="product-card-desc">${escapeHtml(p.description)}</p>
            <div class="product-card-foot">
              <div class="product-price">
                ${formatINR(p.price)}
                <span class="product-unit">${escapeHtml(p.unit_label)}</span>
              </div>
              <div data-action-slot="${p.id}">${renderProductAction(p)}</div>
            </div>
          </div>
        </article>`
      )
      .join('');
  };
  renderFeatured();

  featMount?.addEventListener('click', (e) => {
    const btn = e.target.closest('button[data-action]');
    if (!btn) return;
    const id = Number(btn.dataset.id);
    const prod = productMap.get(id);
    if (!prod) return;
    const item = {
      item_type: 'product',
      id: prod.id,
      title: prod.title,
      price: Number(prod.price),
      image_url: prod.image_url,
      unit_label: prod.unit_label,
    };
    const action = btn.dataset.action;
    if (action === 'add') addItemToCart(item, btn);
    else if (action === 'inc') setItemQty(item, getItemQty('product', id) + 1, btn);
    else if (action === 'dec') setItemQty(item, getItemQty('product', id) - 1);
  });

  onCartChange(() => {
    featuredProducts.forEach((p) => {
      const slot = featMount?.querySelector(`[data-action-slot="${p.id}"]`);
      if (slot) slot.innerHTML = renderProductAction(p);
    });
  });

  // Offers & Combos Slider
  const offersMount = document.getElementById('home-offers-track');
  if (offersMount) {
    const offerSlides = offers.map(
      (o) => `
      <article class="offer-card">
        ${renderImageHtml(o.image_url, o.title)}
        <div class="offer-card-body">
          <div class="meta-line">
            <span>Offer</span>
            <span class="meta-sep" aria-hidden="true">·</span>
            <span>Min order ${formatINR(o.min_order_amount)}</span>
          </div>
          <h3>${escapeHtml(o.title)}</h3>
          <p style="font-size:0.9rem;color:var(--ink-muted);flex:1;">${escapeHtml(o.description)}</p>
          <div class="offer-code-row">
            <span class="offer-code">${escapeHtml(o.code)}</span>
            <button type="button" class="btn btn-secondary btn-sm" data-apply-offer="${escapeHtml(o.code)}">Apply code</button>
          </div>
        </div>
      </article>`
    );

    const comboSlides = combos.slice(0, 2).map(
      (c) => `
      <article class="offer-card">
        ${renderImageHtml(c.image_url, c.title)}
        <div class="offer-card-body">
          <div class="meta-line">
            <span>Combo box</span>
            <span class="meta-sep" aria-hidden="true">·</span>
            <span>${c.items?.length || 0} dishes</span>
          </div>
          <h3>${escapeHtml(c.title)}</h3>
          <p style="font-size:0.9rem;color:var(--ink-muted);flex:1;">${escapeHtml(c.description)}</p>
          <div class="offer-code-row">
            <span class="product-price">${formatINR(c.combo_price)}</span>
            <a href="/offers.html#combos" class="btn btn-secondary btn-sm">View combo</a>
          </div>
        </div>
      </article>`
    );

    offersMount.innerHTML = [...offerSlides, ...comboSlides].join('');
    offersMount.addEventListener('click', (e) => {
      const btn = e.target.closest('button[data-apply-offer]');
      if (!btn) return;
      setSavedOfferCode(btn.dataset.applyOffer);
      showToast(`Code ${btn.dataset.applyOffer} saved for checkout`, 'success');
    });
  }

  wireCarousel('home-featured-track', 'featured-prev', 'featured-next');
  wireCarousel('home-offers-track', 'offers-prev', 'offers-next');
  observeReveals();
}

boot();
