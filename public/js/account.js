import { apiRequest, escapeHtml, formatINR, formatDateTime, showToast } from './api.js';
import { initSiteChrome } from './header.js';

let addresses = [];

function renderAddresses() {
  const mount = document.getElementById('addresses-list');
  if (!addresses.length) {
    mount.innerHTML = `<p style="color:var(--ink-muted);font-size:0.9rem;">No saved addresses yet. Add one below for faster checkout.</p>`;
    return;
  }
  mount.innerHTML = addresses
    .map((a) => {
      const hasCoords = Number.isFinite(Number(a.latitude)) && Number.isFinite(Number(a.longitude));
      const coordsLine = hasCoords
        ? `<div class="mono" style="font-size:0.75rem;color:var(--ink-soft);margin-top:2px;">Pin: ${Number(a.latitude).toFixed(5)}, ${Number(a.longitude).toFixed(5)}</div>`
        : '';
      return `
      <div style="padding:14px 0;border-bottom:1px solid var(--border);display:flex;justify-content:space-between;gap:14px;flex-wrap:wrap;">
        <div>
          <strong>${escapeHtml(a.label)}</strong> ${Number(a.is_default) ? '<span style="font-size:0.78rem;color:var(--maroon);font-weight:600;">· Default</span>' : ''}
          <div style="font-size:0.9rem;color:var(--ink-muted);margin-top:2px;">${escapeHtml(a.address_line)}${a.landmark ? `, ${escapeHtml(a.landmark)}` : ''}</div>
          <div style="font-size:0.8rem;color:var(--ink-soft);">${escapeHtml(a.city)} ${escapeHtml(a.pincode)}</div>
          ${coordsLine}
        </div>
        <button type="button" class="btn btn-ghost btn-sm" style="color:var(--danger);" data-del-addr="${a.id}">Delete</button>
      </div>`;
    })
    .join('');
}

function renderOrders(orders) {
  const mount = document.getElementById('orders-list');
  if (!orders.length) {
    mount.innerHTML = `<div class="empty-state">
      <h3>No orders yet</h3>
      <p>Place your first order from our Madurai kitchen to track it here.</p>
      <a href="/menu.html" class="btn btn-primary">Explore menu</a>
    </div>`;
    return;
  }
  mount.innerHTML = orders
    .map(
      (o) => `
      <article style="padding:18px 0;border-bottom:1px solid var(--border);">
        <div style="display:flex;justify-content:space-between;gap:12px;flex-wrap:wrap;align-items:baseline;">
          <div>
            <strong class="mono" style="color:var(--maroon);">${escapeHtml(o.order_code)}</strong>
            <div class="meta-line" style="margin-top:2px;">
              <span>${escapeHtml(formatDateTime(o.created_at))}</span>
              <span class="meta-sep" aria-hidden="true">·</span>
              <span>Status: <strong>${escapeHtml(o.status)}</strong></span>
            </div>
          </div>
          <strong class="tabular-nums" style="font-size:1.05rem;">${formatINR(o.grand_total)}</strong>
        </div>
        <p style="font-size:0.875rem;color:var(--ink-muted);margin-top:8px;">
          ${(o.items || []).map((i) => `${escapeHtml(i.quantity)}× ${escapeHtml(i.title)}`).join(', ')}
        </p>
        <div style="margin-top:10px;display:flex;gap:8px;flex-wrap:wrap;">
          <a href="/track.html?order=${encodeURIComponent(o.order_code)}" class="btn btn-primary btn-sm">Track live</a>
          <a href="/order-success.html?order=${encodeURIComponent(o.order_code)}" class="btn btn-secondary btn-sm">View receipt</a>
        </div>
      </article>`
    )
    .join('');
}

async function loadAccount() {
  const data = await apiRequest('/api/user/profile');
  document.getElementById('prof-name').value = data.user.name || '';
  document.getElementById('prof-phone').value = data.user.phone || '';
  document.getElementById('prof-email').value = data.user.email || '';
  addresses = data.addresses || [];
  renderAddresses();
  renderOrders(data.orders || []);
}

async function boot() {
  const { user } = await initSiteChrome();
  if (!user) {
    window.location.replace('/login.html?next=/account.html');
    return;
  }

  await loadAccount();

  document.getElementById('profile-form')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    try {
      await apiRequest('/api/user/profile', {
        method: 'PUT',
        body: {
          name: document.getElementById('prof-name').value.trim(),
          phone: document.getElementById('prof-phone').value.trim(),
          email: document.getElementById('prof-email').value.trim(),
        },
      });
      showToast('Profile saved', 'success');
    } catch (err) {
      showToast(err.message, 'error');
    }
  });

  document.getElementById('addr-gps-btn')?.addEventListener('click', () => {
    const btn = document.getElementById('addr-gps-btn');
    const status = document.getElementById('addr-gps-status');
    if (!navigator.geolocation) {
      showToast('Geolocation is not supported by your browser.', 'error');
      return;
    }
    btn.disabled = true;
    btn.textContent = 'Locating...';
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        const lat = Number(pos.coords.latitude.toFixed(5));
        const lng = Number(pos.coords.longitude.toFixed(5));
        document.getElementById('addr-lat').value = lat;
        document.getElementById('addr-lng').value = lng;
        if (status) status.textContent = `GPS captured: ${lat}, ${lng}`;
        showToast('Location captured.', 'success');
        btn.disabled = false;
        btn.textContent = 'Use my current location';
      },
      () => {
        if (status) status.textContent = 'Could not read GPS. You can leave coordinates blank or enter them manually.';
        showToast('Location permission denied or unavailable.', 'error');
        btn.disabled = false;
        btn.textContent = 'Use my current location';
      },
      { enableHighAccuracy: true, timeout: 10000 }
    );
  });

  document.getElementById('address-form')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    const rawLat = document.getElementById('addr-lat').value.trim();
    const rawLng = document.getElementById('addr-lng').value.trim();
    const payload = {
      label: document.getElementById('addr-label').value.trim() || 'Home',
      address_line: document.getElementById('addr-line').value.trim(),
      landmark: document.getElementById('addr-landmark').value.trim(),
      pincode: document.getElementById('addr-pincode').value.trim(),
      is_default: document.getElementById('addr-default').checked,
    };
    if (rawLat !== '' && rawLng !== '' && Number.isFinite(Number(rawLat)) && Number.isFinite(Number(rawLng))) {
      payload.latitude = Number(rawLat);
      payload.longitude = Number(rawLng);
    }

    try {
      await apiRequest('/api/user/addresses', { method: 'POST', body: payload });
      e.target.reset();
      const status = document.getElementById('addr-gps-status');
      if (status) status.textContent = 'Optional: pin exact GPS coordinates for faster delivery fee calculation.';
      showToast('Address saved', 'success');
      await loadAccount();
    } catch (err) {
      showToast(err.message, 'error');
    }
  });

  document.getElementById('addresses-list')?.addEventListener('click', async (e) => {
    const btn = e.target.closest('button[data-del-addr]');
    if (!btn) return;
    try {
      await apiRequest(`/api/user/addresses/${btn.dataset.delAddr}`, { method: 'DELETE' });
      showToast('Address removed', 'success');
      await loadAccount();
    } catch (err) {
      showToast(err.message, 'error');
    }
  });
}

boot();
