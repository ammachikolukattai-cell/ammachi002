/* ==========================================================================
   Shared Dynamic Header, Mobile Drawer, User Menu & Footer Loader
   Pulls logo, navigation links & business settings from /api/settings
   ========================================================================== */

import { apiRequest, escapeHtml, safeUrl } from './api.js';
import { initializeCartAuthSync, updateCartBadges, clearCart } from './cart-store.js';

const ICON_HOME = `<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 9.5L12 3l9 6.5V20a1 1 0 0 1-1 1h-5.5v-6.5h-5V21H4a1 1 0 0 1-1-1z"/></svg>`;
const ICON_UTENSILS = `<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 2v7c0 1.1.9 2 2 2h4a2 2 0 0 0 2-2V2"/><path d="M7 2v20"/><path d="M21 15V2a5 5 0 0 0-5 5v6c0 1.1.9 2 2 2h3Zm0 0v7"/></svg>`;
const ICON_CART = `<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="9" cy="21" r="1"/><circle cx="20" cy="21" r="1"/><path d="M1 1h4l2.68 13.39a2 2 0 0 0 2 1.61h9.72a2 2 0 0 0 2-1.61L23 6H6"/></svg>`;
const ICON_USER = `<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2"/><circle cx="12" cy="7" r="4"/></svg>`;
const ICON_MENU = `<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" aria-hidden="true"><line x1="3" y1="6" x2="21" y2="6"/><line x1="3" y1="12" x2="21" y2="12"/><line x1="3" y1="18" x2="21" y2="18"/></svg>`;
const ICON_CLOSE = `<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg>`;

function isActivePage(href) {
  const path = window.location.pathname;
  const cleanHref = href.split('?')[0];
  if (cleanHref === '/index.html' && (path === '/' || path === '/index.html')) return true;
  return path === cleanHref;
}

export async function initSiteChrome() {
  const headerMount = document.getElementById('site-header-mount');
  const footerMount = document.getElementById('site-footer-mount');

  let settings = {
    business_name: 'Ammachi Kolukattai',
    logo_url: '',
    tagline: 'Heirloom steamed kolukattai, jaggery sweets, and savoury tiffin handcrafted fresh in Madurai.',
    min_order_amount: '200',
    delivery_rate_per_km: '12',
    shop_address: '42 West Masi Street, Madurai, Tamil Nadu 625001',
    shop_coordinates_label: '9°56\'49.8"N 78°07\'46.4"E',
    contact_phone: '+91 98421 44510',
    contact_email: 'hello@ammachikolukattai.in',
    opening_hours: 'Daily, 7:00 AM – 8:30 PM',
    announcement_text: '',
  };
  let navLinks = [
    { label: 'Home', href: '/index.html' },
    { label: 'Menu', href: '/menu.html' },
    { label: 'Offers & Combos', href: '/offers.html' },
    { label: 'Track Order', href: '/track.html' },
    { label: 'About Us', href: '/about.html' },
  ];
  let user = null;

  try {
    const [settingsRes, meRes] = await Promise.all([
      apiRequest('/api/settings'),
      apiRequest('/api/auth/me').catch(() => ({ user: null })),
    ]);
    if (settingsRes?.settings) settings = { ...settings, ...settingsRes.settings };
    if (Array.isArray(settingsRes?.navLinks) && settingsRes.navLinks.length) {
      navLinks = settingsRes.navLinks;
    }
    user = meRes?.user || null;
  } catch {
    // Graceful fallback to defaults above
  }

  window.__AMMACHI_SETTINGS__ = settings;
  window.__AMMACHI_USER__ = user;

  await initializeCartAuthSync(user);

  if (headerMount) {
    const logoSafe = safeUrl(settings.logo_url, '');
    const brandContent = logoSafe
      ? `<img src="${escapeHtml(logoSafe)}" alt="${escapeHtml(settings.business_name)}" width="140" height="36" onerror="this.remove();" /><span>${escapeHtml(settings.business_name)}</span>`
      : escapeHtml(settings.business_name);

    const navHtml = navLinks
      .map((l) => {
        const href = safeUrl(l.href, '/index.html');
        const active = isActivePage(href) ? ' aria-current="page"' : '';
        return `<a href="${escapeHtml(href)}"${active}>${escapeHtml(l.label)}</a>`;
      })
      .join('');

    const userDropdownHtml = user
      ? `<div class="user-dropdown-head">
           <strong>${escapeHtml(user.name)}</strong>
           <span>${escapeHtml(user.phone)}</span>
         </div>
         <a href="/account.html">My Account</a>
         <a href="/account.html#orders">Order History</a>
         <button type="button" id="header-logout-btn">Logout</button>`
      : `<a href="/login.html">Login</a>
         <a href="/signup.html">Sign Up</a>`;

    const mobileAuthHtml = user
      ? `<a href="/account.html">My Account (${escapeHtml(user.name)})</a>
         <button type="button" id="mobile-logout-btn">Logout</button>`
      : `<a href="/login.html">Login</a>
         <a href="/signup.html">Sign Up</a>`;

    headerMount.innerHTML = `
      <header class="site-header" id="site-header">
        <div class="container header-inner">
          <a href="/index.html" class="brand-link">${brandContent}</a>

          <nav class="desktop-nav" aria-label="Primary navigation">
            ${navHtml}
          </nav>

          <div class="header-actions">
            <a href="/cart.html" class="icon-btn" aria-label="View shopping cart" data-cart-link>
              ${ICON_CART}
              <span class="cart-badge" data-cart-badge hidden>0</span>
            </a>

            <div class="user-menu-wrap">
              <button type="button" class="icon-btn" id="user-menu-btn" aria-label="Account menu" aria-expanded="false" aria-haspopup="menu">
                ${ICON_USER}
              </button>
              <div class="user-dropdown" id="user-dropdown" role="menu">
                ${userDropdownHtml}
              </div>
            </div>

            <button type="button" class="icon-btn mobile-menu-btn" id="mobile-menu-open" aria-label="Open navigation menu" aria-expanded="false">
              ${ICON_MENU}
            </button>
          </div>
        </div>
      </header>

      <div class="mobile-drawer-backdrop" id="mobile-drawer-backdrop"></div>
      <aside class="mobile-drawer" id="mobile-drawer" aria-label="Mobile menu" aria-hidden="true">
        <div class="mobile-drawer-head">
          <span class="brand-link">${brandContent}</span>
          <button type="button" class="icon-btn" id="mobile-menu-close" aria-label="Close navigation menu">${ICON_CLOSE}</button>
        </div>
        <nav>
          ${navHtml}
          <a href="/cart.html">Cart</a>
          ${mobileAuthHtml}
        </nav>
      </aside>

      <nav class="mobile-bottom-nav" aria-label="App quick navigation">
        <a href="/index.html" class="bottom-nav-item${isActivePage('/index.html') ? ' active' : ''}"${isActivePage('/index.html') ? ' aria-current="page"' : ''}>
          <span class="bottom-nav-icon">${ICON_HOME}</span>
          <span class="bottom-nav-label">Home</span>
        </a>
        <a href="/menu.html" class="bottom-nav-item${isActivePage('/menu.html') ? ' active' : ''}"${isActivePage('/menu.html') ? ' aria-current="page"' : ''}>
          <span class="bottom-nav-icon">${ICON_UTENSILS}</span>
          <span class="bottom-nav-label">Menu</span>
        </a>
        <a href="/cart.html" class="bottom-nav-item${isActivePage('/cart.html') || isActivePage('/checkout.html') ? ' active' : ''}"${isActivePage('/cart.html') ? ' aria-current="page"' : ''}>
          <span class="bottom-nav-icon">${ICON_CART}<span class="cart-badge bottom-nav-badge" data-cart-badge hidden>0</span></span>
          <span class="bottom-nav-label">Cart</span>
        </a>
        <a href="${user ? '/account.html' : '/login.html'}" class="bottom-nav-item${isActivePage('/account.html') || isActivePage('/login.html') || isActivePage('/signup.html') ? ' active' : ''}"${isActivePage('/account.html') || isActivePage('/login.html') ? ' aria-current="page"' : ''}>
          <span class="bottom-nav-icon">${ICON_USER}</span>
          <span class="bottom-nav-label">Profile</span>
        </a>
      </nav>
    `;

    updateCartBadges();

    // Scroll shadow
    const siteHeader = document.getElementById('site-header');
    window.addEventListener(
      'scroll',
      () => {
        siteHeader?.classList.toggle('scrolled', window.scrollY > 12);
      },
      { passive: true }
    );

    // User dropdown toggle
    const userBtn = document.getElementById('user-menu-btn');
    const userDrop = document.getElementById('user-dropdown');
    userBtn?.addEventListener('click', (e) => {
      e.stopPropagation();
      const open = userDrop.classList.toggle('open');
      userBtn.setAttribute('aria-expanded', String(open));
    });
    document.addEventListener('click', () => {
      userDrop?.classList.remove('open');
      userBtn?.setAttribute('aria-expanded', 'false');
    });
    userDrop?.addEventListener('click', (e) => e.stopPropagation());

    // Mobile drawer
    const openBtn = document.getElementById('mobile-menu-open');
    const closeBtn = document.getElementById('mobile-menu-close');
    const drawer = document.getElementById('mobile-drawer');
    const backdrop = document.getElementById('mobile-drawer-backdrop');

    const setDrawerOpen = (open) => {
      drawer?.classList.toggle('open', open);
      backdrop?.classList.toggle('open', open);
      drawer?.setAttribute('aria-hidden', String(!open));
      openBtn?.setAttribute('aria-expanded', String(open));
      document.body.style.overflow = open ? 'hidden' : '';
    };
    openBtn?.addEventListener('click', () => setDrawerOpen(true));
    closeBtn?.addEventListener('click', () => setDrawerOpen(false));
    backdrop?.addEventListener('click', () => setDrawerOpen(false));

    // Logout handlers
    const handleLogout = async () => {
      try {
        await apiRequest('/api/auth/logout', { method: 'POST' });
        clearCart();
        window.location.href = '/index.html';
      } catch {
        window.location.href = '/index.html';
      }
    };
    document.getElementById('header-logout-btn')?.addEventListener('click', handleLogout);
    document.getElementById('mobile-logout-btn')?.addEventListener('click', handleLogout);
  }

  if (footerMount) {
    const year = new Date().getFullYear();
    footerMount.innerHTML = `
      <footer class="site-footer">
        <div class="container">
          <div class="footer-grid">
            <div>
              <h3>${escapeHtml(settings.business_name)}</h3>
              <p>${escapeHtml(settings.tagline)}</p>
            </div>
            <div>
              <h3>Explore</h3>
              <ul class="footer-links">
                ${navLinks
                  .map((l) => `<li><a href="${escapeHtml(safeUrl(l.href, '/index.html'))}">${escapeHtml(l.label)}</a></li>`)
                  .join('')}
                ${navLinks.some((l) => l.href === '/track.html') ? '' : '<li><a href="/track.html">Track Order</a></li>'}
                <li><a href="/cart.html">Cart & Checkout</a></li>
              </ul>
            </div>
            <div>
              <h3>Account</h3>
              <ul class="footer-links">
                <li><a href="/login.html">Login</a></li>
                <li><a href="/signup.html">Create Account</a></li>
                <li><a href="/account.html">Order History</a></li>
                <li><a href="/admin/login.html">Admin Portal</a></li>
              </ul>
            </div>
            <div>
              <h3>Kitchen & Contact</h3>
              <p>${escapeHtml(settings.shop_address)}</p>
              <p style="margin-top:8px;">${escapeHtml(settings.opening_hours)}</p>
              <p style="margin-top:6px;">${escapeHtml(settings.contact_phone)} · ${escapeHtml(settings.contact_email)}</p>
              <p style="margin-top:6px;font-size:0.8rem;color:#9c9288;">Coordinates: ${escapeHtml(settings.shop_coordinates_label)}</p>
            </div>
          </div>
          <div class="footer-bottom">
            <span>© ${year} ${escapeHtml(settings.business_name)}. All rights reserved.</span>
            <span>Minimum order ₹${escapeHtml(settings.min_order_amount)} · Delivery ₹${escapeHtml(settings.delivery_rate_per_km)}/km</span>
          </div>
        </div>
      </footer>
    `;
  }

  return { settings, navLinks, user };
}
