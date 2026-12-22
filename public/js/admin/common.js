import { apiRequest, escapeHtml, formatINR, showToast } from '../api.js';

const ADMIN_NAV = [
  { href: '/admin/dashboard.html', label: 'Dashboard' },
  { href: '/admin/orders.html', label: 'Orders' },
  { href: '/admin/inventory.html', label: 'Inventory / Stock' },
  { href: '/admin/categories.html', label: 'Categories' },
  { href: '/admin/products.html', label: 'Products' },
  { href: '/admin/offers.html', label: 'Offers' },
  { href: '/admin/combos.html', label: 'Combos' },
  { href: '/admin/customers.html', label: 'Customers' },
  { href: '/admin/reports.html', label: 'Reports & CSV' },
  { href: '/admin/settings.html', label: 'Settings & Nav' },
];

const SOUND_PREF_KEY = 'amk_admin_sound_enabled';
const SEEN_ORDERS_KEY = 'amk_admin_seen_order_ids';
const UNREAD_COUNT_KEY = 'amk_admin_unread_orders';
const POLL_INTERVAL_MS = 5000;

let audioCtx = null;
let orderPollTimer = null;
let isPollingOrders = false;
let lastPollSignature = null;

export function statusClass(status) {
  switch (status) {
    case 'Placed': return 'status-placed';
    case 'Preparing': return 'status-preparing';
    case 'Out for Delivery': return 'status-out';
    case 'Delivered': return 'status-delivered';
    case 'Cancelled': return 'status-cancelled';
    default: return 'status-placed';
  }
}

function isSoundEnabled() {
  try {
    return localStorage.getItem(SOUND_PREF_KEY) !== '0';
  } catch {
    return true;
  }
}

function setSoundEnabled(enabled) {
  try {
    localStorage.setItem(SOUND_PREF_KEY, enabled ? '1' : '0');
  } catch {
    // ignore storage errors
  }
}

function getAudioContext() {
  const Ctx = window.AudioContext || window.webkitAudioContext;
  if (!Ctx) return null;
  if (!audioCtx) audioCtx = new Ctx();
  if (audioCtx.state === 'suspended') {
    audioCtx.resume().catch(() => {});
  }
  return audioCtx;
}

export function playNewOrderChime({ single = false } = {}) {
  if (!isSoundEnabled()) return;
  try {
    const ctx = getAudioContext();
    if (!ctx) return;

    const now = ctx.currentTime;
    const notes = single
      ? [{ freq: 784, t: 0, dur: 0.25 }]
      : [
          { freq: 659.25, t: 0.0, dur: 0.22 },
          { freq: 880.0, t: 0.14, dur: 0.24 },
          { freq: 1046.5, t: 0.28, dur: 0.36 },
          { freq: 659.25, t: 0.72, dur: 0.22 },
          { freq: 880.0, t: 0.86, dur: 0.24 },
          { freq: 1046.5, t: 1.0, dur: 0.42 },
        ];

    for (const n of notes) {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(n.freq, now + n.t);
      gain.gain.setValueAtTime(0.001, now + n.t);
      gain.gain.exponentialRampToValueAtTime(0.22, now + n.t + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.001, now + n.t + n.dur);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now + n.t);
      osc.stop(now + n.t + n.dur + 0.02);
    }
  } catch {
    // Ignore audio errors if browser blocks playback before gesture
  }
}

function readSeenIds() {
  try {
    const raw = sessionStorage.getItem(SEEN_ORDERS_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? new Set(parsed.map(Number)) : null;
  } catch {
    return null;
  }
}

function writeSeenIds(set) {
  try {
    // Keep last 500 IDs bounded
    const list = [...set].slice(-500);
    sessionStorage.setItem(SEEN_ORDERS_KEY, JSON.stringify(list));
  } catch {
    // ignore
  }
}

function getUnreadCount() {
  try {
    return Number.parseInt(sessionStorage.getItem(UNREAD_COUNT_KEY) || '0', 10) || 0;
  } catch {
    return 0;
  }
}

function setUnreadCount(count) {
  try {
    sessionStorage.setItem(UNREAD_COUNT_KEY, String(Math.max(0, count)));
  } catch {
    // ignore
  }
  updateNavBadge();
}

function updateNavBadge() {
  const badge = document.getElementById('admin-orders-badge');
  if (!badge) return;
  const count = getUnreadCount();
  badge.textContent = String(count);
  badge.hidden = count <= 0;
}

function updateSoundButtonUI() {
  const btn = document.getElementById('admin-sound-toggle');
  if (!btn) return;
  const enabled = isSoundEnabled();
  btn.textContent = enabled ? 'Sound: On' : 'Muted';
  btn.setAttribute('aria-pressed', String(enabled));
  btn.classList.toggle('muted', !enabled);
}

function showNewOrderBanner(freshOrders) {
  const slot = document.getElementById('admin-alert-slot');
  if (!slot || !freshOrders.length) return;

  const latest = freshOrders[0];
  const headline =
    freshOrders.length === 1
      ? `New order received: ${latest.order_code} · ${latest.customer_name} · ${formatINR(latest.grand_total)}`
      : `${freshOrders.length} new orders received (latest: ${latest.order_code} · ${formatINR(latest.grand_total)})`;

  slot.innerHTML = `
    <div class="admin-new-order-banner" role="alert" aria-live="assertive">
      <div>
        <strong>${escapeHtml(headline)}</strong>
      </div>
      <div class="admin-banner-actions">
        ${
          window.location.pathname === '/admin/orders.html'
            ? ''
            : `<a href="/admin/orders.html" class="btn-admin btn-admin-sm btn-admin-primary">Open Orders</a>`
        }
        <button type="button" class="btn-admin btn-admin-sm" id="dismiss-new-order-banner">Dismiss</button>
      </div>
    </div>`;

  document.getElementById('dismiss-new-order-banner')?.addEventListener('click', () => {
    slot.innerHTML = '';
    setUnreadCount(0);
  });
}

async function checkForNewOrders() {
  if (isPollingOrders || document.hidden) return;
  isPollingOrders = true;
  try {
    const data = await apiRequest('/api/admin/orders/poll', { cache: 'no-store' });
    const placedOrders = data.placedOrders || [];
    const placedIdsSig = placedOrders.map((o) => o.id).join(',');
    const nextSignature = `${data.totalCount || 0}|${data.latestOrderId || 0}|${data.latestUpdatedAt || ''}|${placedIdsSig}`;
    const orderDataChanged = lastPollSignature !== null && nextSignature !== lastPollSignature;
    lastPollSignature = nextSignature;

    let seen = readSeenIds();
    if (seen === null) {
      // First load in this browser session: record existing orders silently
      seen = new Set(placedOrders.map((o) => Number(o.id)));
      writeSeenIds(seen);
      if (orderDataChanged) {
        window.dispatchEvent(new CustomEvent('amk:orders-changed', { detail: data }));
      }
      return;
    }

    const freshOrders = placedOrders.filter((o) => !seen.has(Number(o.id)));
    if (freshOrders.length > 0) {
      for (const o of freshOrders) seen.add(Number(o.id));
      writeSeenIds(seen);

      if (window.location.pathname !== '/admin/orders.html') {
        setUnreadCount(getUnreadCount() + freshOrders.length);
      }

      playNewOrderChime();
      showNewOrderBanner(freshOrders);
      showToast(
        freshOrders.length === 1
          ? `New order ${freshOrders[0].order_code} (${formatINR(freshOrders[0].grand_total)})`
          : `${freshOrders.length} new orders placed`,
        'success'
      );

      window.dispatchEvent(new CustomEvent('amk:new-orders', { detail: { orders: freshOrders } }));
      return;
    }

    if (orderDataChanged) {
      window.dispatchEvent(new CustomEvent('amk:orders-changed', { detail: data }));
    }
  } catch {
    // Ignore transient polling failures
  } finally {
    isPollingOrders = false;
  }
}

const SESSION_CACHE_KEY = 'amk_admin_me';

function readCachedSession() {
  try {
    const raw = sessionStorage.getItem(SESSION_CACHE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    return parsed && parsed.admin ? parsed : null;
  } catch {
    return null;
  }
}

export function cacheAdminSession(me) {
  try {
    if (me && me.admin) {
      sessionStorage.setItem(SESSION_CACHE_KEY, JSON.stringify(me));
    } else {
      sessionStorage.removeItem(SESSION_CACHE_KEY);
    }
  } catch {
    // ignore storage errors
  }
}

function startOrderNotifications() {
  if (orderPollTimer) return;

  // Unlock AudioContext on first interaction so browsers permit alert chimes
  const unlockAudio = () => {
    if (isSoundEnabled()) getAudioContext();
  };
  document.addEventListener('pointerdown', unlockAudio, { once: true, passive: true });
  document.addEventListener('keydown', unlockAudio, { once: true, passive: true });

  const path = window.location.pathname;
  if (path === '/admin/orders.html') {
    setUnreadCount(0);
  }
  updateNavBadge();

  // Defer immediate poll on orders/dashboard so it doesn't compete with initial page load
  if (path !== '/admin/orders.html' && path !== '/admin/dashboard.html') {
    checkForNewOrders();
  }
  orderPollTimer = setInterval(checkForNewOrders, POLL_INTERVAL_MS);

  document.addEventListener('visibilitychange', () => {
    if (!document.hidden) checkForNewOrders();
  });
  window.addEventListener('focus', () => {
    if (!document.hidden) checkForNewOrders();
  });
  window.addEventListener('beforeunload', () => {
    if (orderPollTimer) {
      clearInterval(orderPollTimer);
      orderPollTimer = null;
    }
  });
}

export async function initAdminShell(pageTitle) {
  let me = readCachedSession();
  const verifyPromise = apiRequest('/api/admin/auth/me')
    .then((fresh) => {
      cacheAdminSession(fresh);
      return fresh;
    })
    .catch(() => {
      cacheAdminSession(null);
      window.location.replace('/admin/login.html');
      return null;
    });

  if (!me) {
    me = await verifyPromise;
    if (!me) return null;
  }

  const mount = document.getElementById('admin-shell-mount');
  if (!mount) return me;

  const pageBody = document.getElementById('admin-page-content');
  const currentPath = window.location.pathname;

  mount.innerHTML = `
    <div class="admin-shell">
      <div class="admin-backdrop" id="admin-backdrop"></div>
      <aside class="admin-sidebar" id="admin-sidebar" aria-label="Admin navigation">
        <div class="admin-sidebar-brand">
          <a href="/admin/dashboard.html">Ammachi Kolukattai</a>
          <span>${escapeHtml(me.admin.name)} · ${escapeHtml(me.admin.role)}</span>
        </div>
        <nav class="admin-nav">
          ${ADMIN_NAV.map((n) => {
            const badge =
              n.href === '/admin/orders.html'
                ? `<span class="admin-nav-badge" id="admin-orders-badge" hidden>0</span>`
                : '';
            return `<a href="${n.href}" class="${currentPath === n.href ? 'active' : ''}"><span>${escapeHtml(n.label)}</span>${badge}</a>`;
          }).join('')}
        </nav>
        <div class="admin-sidebar-foot">
          <a href="/index.html" target="_blank" rel="noopener">View storefront</a>
          <button type="button" id="admin-logout-btn">Logout</button>
        </div>
      </aside>
      <div class="admin-main">
        <header class="admin-topbar">
          <div class="admin-topbar-left">
            <button type="button" class="admin-menu-btn" id="admin-menu-open" aria-label="Open menu">☰</button>
            <div class="admin-breadcrumb">${escapeHtml(pageTitle)}</div>
          </div>
          <div class="admin-topbar-right">
            <button type="button" class="btn-admin btn-admin-sm admin-sound-btn" id="admin-sound-toggle" aria-pressed="true" title="Toggle new order alert sound">Sound: On</button>
            <span class="admin-user-email">${escapeHtml(me.admin.email)}</span>
          </div>
        </header>
        <main class="admin-content" id="admin-main-slot">
          <div id="admin-alert-slot"></div>
        </main>
      </div>
    </div>
  `;

  if (pageBody) {
    document.getElementById('admin-main-slot').appendChild(pageBody);
    pageBody.hidden = false;
  }

  updateSoundButtonUI();
  document.getElementById('admin-sound-toggle')?.addEventListener('click', () => {
    const next = !isSoundEnabled();
    setSoundEnabled(next);
    updateSoundButtonUI();
    if (next) {
      playNewOrderChime({ single: true });
      showToast('Order alert sound enabled', 'success');
    } else {
      showToast('Order alert sound muted');
    }
  });

  const sidebar = document.getElementById('admin-sidebar');
  const backdrop = document.getElementById('admin-backdrop');
  const setOpen = (open) => {
    sidebar.classList.toggle('open', open);
    backdrop.classList.toggle('open', open);
  };
  document.getElementById('admin-menu-open')?.addEventListener('click', () => setOpen(true));
  backdrop?.addEventListener('click', () => setOpen(false));

  document.getElementById('admin-logout-btn')?.addEventListener('click', async () => {
    cacheAdminSession(null);
    await apiRequest('/api/admin/auth/logout', { method: 'POST' }).catch(() => {});
    window.location.href = '/admin/login.html';
  });

  startOrderNotifications();

  return me;
}

export function openModal(id) {
  const el = document.getElementById(id);
  if (el) el.classList.add('open');
}

export function closeModal(id) {
  const el = document.getElementById(id);
  if (el) el.classList.remove('open');
}

export async function uploadImageFile(fileInput, targetUrlInput, { scope = '' } = {}) {
  const file = fileInput?.files?.[0];
  if (!file) return null;
  const formData = new FormData();
  formData.append('image', file);
  if (scope) formData.append('scope', scope);
  const uploadUrl = scope ? `/api/admin/upload?scope=${encodeURIComponent(scope)}` : '/api/admin/upload';
  try {
    fileInput.disabled = true;
    showToast('Uploading image...');
    const res = await apiRequest(uploadUrl, { method: 'POST', body: formData });
    targetUrlInput.value = res.url;
    targetUrlInput.dispatchEvent(new Event('input', { bubbles: true }));
    showToast('Image uploaded', 'success');
    return res;
  } catch (err) {
    showToast(err.message, 'error');
    return null;
  } finally {
    fileInput.disabled = false;
  }
}

export function wireModalDismiss(id) {
  const el = document.getElementById(id);
  if (!el) return;
  el.addEventListener('click', (e) => {
    if (e.target === el) closeModal(id);
  });
  el.querySelectorAll('[data-close-modal]').forEach((btn) => {
    btn.addEventListener('click', () => closeModal(id));
  });
}
