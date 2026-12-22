/* ==========================================================================
   Shared API client, CSRF management, XSS-safe helpers & toast notifications
   ========================================================================== */

let cachedCsrfToken = null;

export function escapeHtml(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

const SAFE_IMAGE_DATA_URL_RE = /^data:image\/(png|jpeg|webp);base64,[A-Za-z0-9+/=]+$/i;

export function safeUrl(url, fallback = '') {
  if (!url) return fallback;
  const trimmed = String(url).trim();
  if (trimmed.length <= 2_000_000 && SAFE_IMAGE_DATA_URL_RE.test(trimmed)) return trimmed;
  if (trimmed.startsWith('/') && !trimmed.startsWith('//')) return trimmed;
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol === 'https:' || parsed.protocol === 'http:') {
      return parsed.href;
    }
  } catch {
    return fallback;
  }
  return fallback;
}

export function formatINR(amount) {
  const num = Number(amount || 0);
  return `₹${num.toLocaleString('en-IN', {
    minimumFractionDigits: num % 1 === 0 ? 0 : 2,
    maximumFractionDigits: 2,
  })}`;
}

export function formatDateTime(iso) {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return String(iso);
  return d.toLocaleString('en-IN', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

export function formatDateOnly(iso) {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return String(iso).slice(0, 10);
  return d.toLocaleDateString('en-IN', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  });
}

export async function getCsrfToken(forceRefresh = false) {
  if (cachedCsrfToken && !forceRefresh) return cachedCsrfToken;
  const res = await fetch('/api/csrf-token', { credentials: 'include' });
  const data = await res.json();
  cachedCsrfToken = data.csrfToken;
  return cachedCsrfToken;
}

export async function apiRequest(url, options = {}) {
  const method = (options.method || 'GET').toUpperCase();
  const headers = {
    'X-Requested-With': 'XMLHttpRequest',
    ...(options.headers || {}),
  };

  if (options.body && !(options.body instanceof FormData) && !headers['Content-Type']) {
    headers['Content-Type'] = 'application/json';
  }

  if (method !== 'GET' && method !== 'HEAD') {
    const token = await getCsrfToken();
    if (token) headers['X-CSRF-Token'] = token;
  }

  const isDynamicGet =
    method === 'GET' &&
    (url.startsWith('/api/admin/') ||
      url.startsWith('/api/orders/') ||
      url.startsWith('/api/settings') ||
      url.startsWith('/api/home'));

  const res = await fetch(url, {
    ...options,
    method,
    headers,
    cache: options.cache || (isDynamicGet ? 'no-store' : undefined),
    credentials: 'include',
    body:
      options.body && !(options.body instanceof FormData) && typeof options.body !== 'string'
        ? JSON.stringify(options.body)
        : options.body,
  });

  // Auto-refresh CSRF once if rejected
  if (res.status === 403 && method !== 'GET' && !options._retriedCsrf) {
    const textClone = await res.clone().text();
    if (textClone.toLowerCase().includes('csrf')) {
      await getCsrfToken(true);
      return apiRequest(url, { ...options, _retriedCsrf: true });
    }
  }

  const contentType = res.headers.get('content-type') || '';
  const data = contentType.includes('application/json') ? await res.json() : await res.text();

  if (!res.ok) {
    const message = (data && typeof data === 'object' && data.error) || 'Request failed. Please try again.';
    const error = new Error(message);
    error.status = res.status;
    error.data = data;
    throw error;
  }

  return data;
}

export function showToast(message, type = 'info') {
  let container = document.getElementById('toast-container');
  if (!container) {
    container = document.createElement('div');
    container.id = 'toast-container';
    container.className = 'toast-container';
    container.setAttribute('aria-live', 'polite');
    document.body.appendChild(container);
  }
  const el = document.createElement('div');
  el.className = `toast ${type}`;
  el.textContent = message;
  container.appendChild(el);
  setTimeout(() => {
    el.style.opacity = '0';
    el.style.transition = 'opacity 180ms ease';
    setTimeout(() => el.remove(), 200);
  }, 3200);
}

export function renderImageHtml(url, alt, className = '', eager = false) {
  const safe = safeUrl(url, '');
  const safeAlt = escapeHtml(alt || 'Ammachi Kolukattai dish');
  if (!safe) {
    return `<div class="img-frame img-fallback ${escapeHtml(className)}">${safeAlt}</div>`;
  }
  const loading = eager ? 'eager' : 'lazy';
  return `<div class="img-frame ${escapeHtml(className)}"><img src="${escapeHtml(safe)}" alt="${safeAlt}" loading="${loading}" decoding="async" referrerpolicy="no-referrer" width="400" height="300" onerror="this.parentElement.classList.add('img-fallback');this.remove();" /></div>`;
}

export function observeReveals() {
  const els = document.querySelectorAll('.reveal');
  if (!els.length) return;
  if (window.matchMedia('(prefers-reduced-motion: reduce)').matches || !('IntersectionObserver' in window)) {
    els.forEach((el) => el.classList.add('visible'));
    return;
  }
  const io = new IntersectionObserver(
    (entries) => {
      entries.forEach((entry) => {
        if (entry.isIntersecting) {
          entry.target.classList.add('visible');
          io.unobserve(entry.target);
        }
      });
    },
    { threshold: 0.08, rootMargin: '0px 0px -30px 0px' }
  );
  els.forEach((el) => io.observe(el));
}
