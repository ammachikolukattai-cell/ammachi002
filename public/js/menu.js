import { apiRequest, escapeHtml, formatINR, renderImageHtml, observeReveals } from './api.js';
import { addItemToCart, getItemQty, setItemQty, onCartChange } from './cart-store.js';
import { initSiteChrome } from './header.js';

let allProducts = [];
let activeCategory = 'all';
let searchTerm = '';
let sortMode = 'default';

function renderAction(p) {
  if (!Number(p.is_available) || Number(p.daily_stock ?? 1) <= 0) {
    return `<span class="unavailable-label">Sold out today</span>`;
  }
  const qty = getItemQty('product', p.id);
  if (qty > 0) {
    return `<div class="qty-stepper">
      <button type="button" data-action="dec" data-id="${p.id}" aria-label="Decrease quantity of ${escapeHtml(p.title)}">−</button>
      <span>${qty}</span>
      <button type="button" data-action="inc" data-id="${p.id}" aria-label="Increase quantity of ${escapeHtml(p.title)}">+</button>
    </div>`;
  }
  return `<button type="button" class="btn btn-primary btn-sm" data-action="add" data-id="${p.id}">Add to cart</button>`;
}

function renderProducts() {
  const grid = document.getElementById('menu-grid');
  const countEl = document.getElementById('menu-count');
  if (!grid) return;

  if (!allProducts.length) {
    if (countEl) countEl.textContent = '0 dishes found';
    grid.innerHTML = `
      <div class="empty-state" style="grid-column:1 / -1;">
        <h3>No dishes match your filter</h3>
        <p>Try clearing your search or choosing another category to explore our fresh kitchen menu.</p>
        <button type="button" class="btn btn-secondary" id="clear-filters-btn">Show all dishes</button>
      </div>`;
    document.getElementById('clear-filters-btn')?.addEventListener('click', () => {
      activeCategory = 'all';
      searchTerm = '';
      const searchInput = document.getElementById('menu-search');
      if (searchInput) searchInput.value = '';
      syncTabs();
      loadProducts();
    });
    return;
  }

  if (countEl) countEl.textContent = `Showing ${allProducts.length} ${allProducts.length === 1 ? 'dish' : 'dishes'}`;

  grid.innerHTML = allProducts
    .map(
      (p) => `
      <article class="product-card reveal">
        ${renderImageHtml(p.image_url, p.title)}
        <div class="product-card-body">
          <div class="meta-line">
            <span>${escapeHtml(p.category_title)}</span>
            <span class="meta-sep" aria-hidden="true">·</span>
            <span>${escapeHtml(p.unit_label)}</span>
          </div>
          <h2 class="product-card-title">${escapeHtml(p.title)}</h2>
          <p class="product-card-desc">${escapeHtml(p.description)}</p>
          <div class="product-card-foot">
            <div class="product-price">
              ${formatINR(p.price)}
              <span class="product-unit">${Number(p.daily_stock) <= Number(p.low_stock_threshold) && Number(p.daily_stock) > 0 ? `Only ${p.daily_stock} left` : 'Pure vegetarian'}</span>
            </div>
            <div data-action-slot="${p.id}">${renderAction(p)}</div>
          </div>
        </div>
      </article>`
    )
    .join('');
  observeReveals();
}

function syncTabs() {
  document.querySelectorAll('#category-tabs button').forEach((btn) => {
    const active = btn.dataset.slug === activeCategory;
    btn.classList.toggle('active', active);
    btn.setAttribute('aria-pressed', String(active));
  });
}

async function loadProducts() {
  const grid = document.getElementById('menu-grid');
  if (grid) {
    grid.innerHTML = Array.from({ length: 6 })
      .map(
        () => `<div class="product-card">
          <div class="skeleton" style="aspect-ratio:4/3;border-radius:0;"></div>
          <div class="product-card-body">
            <div class="skeleton" style="height:14px;width:45%;"></div>
            <div class="skeleton" style="height:22px;width:80%;"></div>
            <div class="skeleton" style="height:40px;width:100%;"></div>
          </div>
        </div>`
      )
      .join('');
  }

  try {
    const params = new URLSearchParams();
    if (activeCategory && activeCategory !== 'all') params.set('category', activeCategory);
    if (searchTerm.trim()) params.set('search', searchTerm.trim());
    if (sortMode !== 'default') params.set('sort', sortMode);

    const data = await apiRequest(`/api/products?${params.toString()}`);
    allProducts = data.products || [];
    renderProducts();
  } catch {
    if (grid) {
      grid.innerHTML = `<div class="alert alert-error" style="grid-column:1 / -1;">Could not load menu items. Please try again.</div>`;
    }
  }
}

async function boot() {
  await initSiteChrome();

  const urlParams = new URLSearchParams(window.location.search);
  activeCategory = urlParams.get('category') || 'all';

  try {
    const { categories } = await apiRequest('/api/categories');
    const tabsMount = document.getElementById('category-tabs');
    if (tabsMount) {
      tabsMount.innerHTML = [
        `<button type="button" class="filter-tab" data-slug="all" aria-pressed="false">All Dishes</button>`,
        ...categories.map(
          (c) =>
            `<button type="button" class="filter-tab" data-slug="${escapeHtml(c.slug)}" aria-pressed="false">${escapeHtml(c.title)}</button>`
        ),
      ].join('');
      syncTabs();

      tabsMount.addEventListener('click', (e) => {
        const btn = e.target.closest('button[data-slug]');
        if (!btn) return;
        activeCategory = btn.dataset.slug;
        const nextUrl = activeCategory === 'all' ? '/menu.html' : `/menu.html?category=${encodeURIComponent(activeCategory)}`;
        window.history.replaceState({}, '', nextUrl);
        syncTabs();
        loadProducts();
      });
    }
  } catch {
    // ignore
  }

  let debounce;
  document.getElementById('menu-search')?.addEventListener('input', (e) => {
    clearTimeout(debounce);
    debounce = setTimeout(() => {
      searchTerm = e.target.value || '';
      loadProducts();
    }, 220);
  });

  document.getElementById('menu-sort')?.addEventListener('change', (e) => {
    sortMode = e.target.value;
    loadProducts();
  });

  const grid = document.getElementById('menu-grid');
  grid?.addEventListener('click', (e) => {
    const btn = e.target.closest('button[data-action]');
    if (!btn) return;
    const id = Number(btn.dataset.id);
    const prod = allProducts.find((p) => Number(p.id) === id);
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
    allProducts.forEach((p) => {
      const slot = grid?.querySelector(`[data-action-slot="${p.id}"]`);
      if (slot) slot.innerHTML = renderAction(p);
    });
  });

  await loadProducts();
}

boot();
