import { apiRequest, escapeHtml, formatINR, showToast } from './api.js';
import { getCart, getSavedOfferCode, clearCart } from './cart-store.js';
import { initSiteChrome } from './header.js';
import { renderMaduraiMapSvg, bindMapClick } from './map-widget.js';

let currentQuote = null;
let shopCoords = { lat: 9.94717, lng: 78.12956 };
let deliveryCoords = { latitude: null, longitude: null, label: '', source: '' };
let userAddresses = [];
let currentUser = null;

function isValidCoordPair(lat, lng) {
  return (
    lat !== null &&
    lng !== null &&
    lat !== '' &&
    lng !== '' &&
    Number.isFinite(Number(lat)) &&
    Number.isFinite(Number(lng)) &&
    Math.abs(Number(lat)) <= 90 &&
    Math.abs(Number(lng)) <= 180
  );
}

function updateMapAndPinUI() {
  const mapMount = document.getElementById('checkout-map-mount');
  const coordsEl = document.getElementById('checkout-map-coords');
  const gmapsLink = document.getElementById('open-gmaps-link');

  const hasPin = isValidCoordPair(deliveryCoords.latitude, deliveryCoords.longitude);

  if (mapMount) {
    mapMount.innerHTML = renderMaduraiMapSvg({
      shopLat: shopCoords.lat,
      shopLng: shopCoords.lng,
      destLat: hasPin ? Number(deliveryCoords.latitude) : null,
      destLng: hasPin ? Number(deliveryCoords.longitude) : null,
      interactive: true,
    });
  }

  if (hasPin) {
    const lat = Number(deliveryCoords.latitude);
    const lng = Number(deliveryCoords.longitude);
    if (coordsEl) {
      const label = deliveryCoords.label ? ` · ${deliveryCoords.label}` : '';
      coordsEl.textContent = `Pin: ${lat.toFixed(5)}, ${lng.toFixed(5)}${label}`;
    }
    if (gmapsLink) {
      gmapsLink.href = `https://www.google.com/maps?q=${encodeURIComponent(`${lat.toFixed(6)},${lng.toFixed(6)}`)}`;
      gmapsLink.hidden = false;
    }
  } else {
    if (coordsEl) coordsEl.textContent = 'Pin not placed yet — tap the map or use GPS';
    if (gmapsLink) gmapsLink.hidden = true;
  }
}

async function applyCoords(lat, lng, { label = '', source = 'pin' } = {}) {
  deliveryCoords = {
    latitude: Number(Number(lat).toFixed(5)),
    longitude: Number(Number(lng).toFixed(5)),
    label,
    source,
  };
  updateMapAndPinUI();
  await refreshCheckoutSummary();

  const statusEl = document.getElementById('distance-quote-status');
  if (statusEl && currentQuote && currentQuote.distanceKm !== undefined) {
    const sourceLabel =
      label ||
      (source === 'gps' ? 'Current GPS location' : source === 'manual' ? 'Manual coordinates' : 'Pinned location');
    statusEl.innerHTML = `<div class="alert alert-info">
      Location set: <strong>${escapeHtml(sourceLabel)}</strong> · Distance <strong>${currentQuote.distanceKm} km</strong> (billed ${currentQuote.billedDistanceKm} km × ${formatINR(currentQuote.deliveryRatePerKm)}/km = <strong>${formatINR(currentQuote.deliveryFee)}</strong>)
    </div>`;
  }
}

async function refreshCheckoutSummary() {
  const cart = getCart();
  const mount = document.getElementById('checkout-summary');
  const submitBtn = document.getElementById('place-order-btn');
  const minAlert = document.getElementById('checkout-min-alert');

  if (!cart.length) {
    mount.innerHTML = `<div class="empty-state"><h3>Your cart is empty</h3><a href="/menu.html" class="btn btn-primary">Add dishes</a></div>`;
    if (submitBtn) submitBtn.disabled = true;
    return;
  }

  const hasPin = isValidCoordPair(deliveryCoords.latitude, deliveryCoords.longitude);

  try {
    const offerCode = getSavedOfferCode();
    currentQuote = await apiRequest('/api/cart/preview', {
      method: 'POST',
      body: {
        items: cart,
        offerCode,
        latitude: hasPin ? deliveryCoords.latitude : null,
        longitude: hasPin ? deliveryCoords.longitude : null,
      },
    });

    if (minAlert) {
      if (!currentQuote.minOrderMet) {
        minAlert.innerHTML = `<div class="alert alert-warning">Minimum order is <strong>${formatINR(currentQuote.minOrderAmount)}</strong>. Add <strong>${formatINR(currentQuote.shortfall)}</strong> more on the <a href="/menu.html" style="text-decoration:underline;font-weight:600;">menu page</a> before placing your order.</div>`;
      } else {
        minAlert.innerHTML = '';
      }
    }

    const itemsHtml = currentQuote.items
      .map(
        (i) => `<div class="summary-row">
          <span>${escapeHtml(i.quantity)}× ${escapeHtml(i.title)}</span>
          <strong>${formatINR(i.line_total)}</strong>
        </div>`
      )
      .join('');

    const feeDisplay = hasPin
      ? `<strong>${formatINR(currentQuote.deliveryFee)}</strong>`
      : `<span style="color:var(--ink-soft);">Pin location</span>`;

    const distNote = hasPin
      ? `<div style="font-size:0.8rem;color:var(--ink-muted);background:var(--surface-alt);padding:10px 12px;border-radius:6px;">
           Distance: <strong>${currentQuote.distanceKm} km</strong> → rounded up to <strong>${currentQuote.billedDistanceKm} km</strong> × ${formatINR(currentQuote.deliveryRatePerKm)}/km
         </div>`
      : '';

    mount.innerHTML = `
      <div class="summary-list">
        ${itemsHtml}
        <hr style="border:0;border-top:1px solid var(--border);margin:4px 0;" />
        <div class="summary-row"><span>Subtotal</span><strong>${formatINR(currentQuote.subtotal)}</strong></div>
        ${
          currentQuote.appliedOffer
            ? `<div class="summary-row" style="color:var(--success);"><span>Offer (${escapeHtml(currentQuote.appliedOffer.code)})</span><strong>−${formatINR(currentQuote.discountAmount)}</strong></div>`
            : ''
        }
        <div class="summary-row"><span>Delivery fee</span>${feeDisplay}</div>
        ${distNote}
        <div class="summary-row total"><span>Grand total</span><span>${formatINR(currentQuote.grandTotal)}</span></div>
      </div>
    `;

    if (submitBtn) {
      submitBtn.disabled = !currentQuote.minOrderMet || !hasPin;
      if (!hasPin) {
        submitBtn.textContent = 'Set delivery location to continue';
      } else if (!currentQuote.minOrderMet) {
        submitBtn.textContent = `Add ${formatINR(currentQuote.shortfall)} more`;
      } else {
        submitBtn.textContent = `Place order · ${formatINR(currentQuote.grandTotal)}`;
      }
    }
  } catch (err) {
    mount.innerHTML = `<div class="alert alert-error">${escapeHtml(err.message)}</div>`;
    if (submitBtn) submitBtn.disabled = true;
  }
}

async function calculateFeeFromForm() {
  const address = document.getElementById('delivery_address').value.trim();
  const pincode = document.getElementById('delivery_pincode').value.trim();
  const statusEl = document.getElementById('distance-quote-status');

  if (address.length < 4 && pincode.length < 6) {
    showToast('Enter your delivery area or 6-digit pincode first.', 'error');
    return;
  }

  try {
    const res = await apiRequest('/api/delivery/quote', {
      method: 'POST',
      body: { address, pincode },
    });
    await applyCoords(res.latitude, res.longitude, {
      label: res.locationLabel,
      source: 'geocode',
    });
    statusEl.innerHTML = `<div class="alert alert-info">
      Matched location: <strong>${escapeHtml(res.locationLabel)}</strong> · Distance <strong>${res.distanceKm} km</strong> (billed ${res.billedDistanceKm} km × ${formatINR(res.deliveryRatePerKm)}/km = <strong>${formatINR(res.deliveryFee)}</strong>)
    </div>`;
  } catch (err) {
    statusEl.innerHTML = `<div class="alert alert-error">${escapeHtml(err.message)}</div>`;
  }
}

function handleUseGps() {
  const btn = document.getElementById('use-gps-btn');
  const statusEl = document.getElementById('distance-quote-status');
  if (!navigator.geolocation) {
    showToast('Geolocation is not supported by your browser. Tap the map to place your pin.', 'error');
    return;
  }
  btn.disabled = true;
  btn.textContent = 'Locating...';
  navigator.geolocation.getCurrentPosition(
    async (pos) => {
      const lat = pos.coords.latitude;
      const lng = pos.coords.longitude;
      await applyCoords(lat, lng, { label: 'Your current GPS location', source: 'gps' });
      showToast('Delivery pin updated to your current location.', 'success');
      btn.disabled = false;
      btn.textContent = 'Use my current location';
    },
    (err) => {
      const msg =
        err.code === 1
          ? 'Location permission denied. Please tap the map or enter coordinates manually.'
          : 'Unable to fetch GPS location. Tap the map or click Calculate from address.';
      if (statusEl) statusEl.innerHTML = `<div class="alert alert-warning">${escapeHtml(msg)}</div>`;
      showToast(msg, 'error');
      btn.disabled = false;
      btn.textContent = 'Use my current location';
    },
    { enableHighAccuracy: true, timeout: 10000, maximumAge: 60000 }
  );
}

async function boot() {
  const { user, settings } = await initSiteChrome();
  currentUser = user;
  if (settings) {
    const sLat = Number(settings.shop_lat);
    const sLng = Number(settings.shop_lng);
    if (Number.isFinite(sLat) && Number.isFinite(sLng)) {
      shopCoords = { lat: sLat, lng: sLng };
    }
  }

  const cart = getCart();
  if (!cart.length) {
    window.location.replace('/cart.html');
    return;
  }

  const mapMount = document.getElementById('checkout-map-mount');
  if (mapMount) {
    updateMapAndPinUI();
    bindMapClick(mapMount, async ({ lat, lng }) => {
      await applyCoords(lat, lng, { label: 'Dropped map pin', source: 'pin' });
    });
  }

  const guestBox = document.getElementById('guest-account-section');
  const savedAddrBox = document.getElementById('saved-addresses-section');
  const saveAddrRow = document.getElementById('save-address-row');

  if (currentUser) {
    if (guestBox) guestBox.style.display = 'none';
    if (saveAddrRow) saveAddrRow.style.display = 'flex';
    document.getElementById('customer_name').value = currentUser.name || '';
    document.getElementById('customer_phone').value = currentUser.phone || '';
    document.getElementById('customer_email').value = currentUser.email || '';

    try {
      const { addresses = [] } = await apiRequest('/api/user/addresses');
      userAddresses = addresses;
      if (addresses.length && savedAddrBox) {
        savedAddrBox.hidden = false;
        const sel = document.getElementById('saved-address-select');
        sel.innerHTML = [
          `<option value="">— Select a saved address —</option>`,
          ...addresses.map(
            (a) =>
              `<option value="${a.id}">${escapeHtml(a.label)}: ${escapeHtml(a.address_line)}, ${escapeHtml(a.pincode)}</option>`
          ),
        ].join('');
        sel.addEventListener('change', async () => {
          const picked = userAddresses.find((a) => String(a.id) === sel.value);
          if (!picked) return;
          document.getElementById('delivery_address').value = picked.address_line;
          document.getElementById('delivery_landmark').value = picked.landmark || '';
          document.getElementById('delivery_pincode').value = picked.pincode || '';
          if (picked.recipient_name) document.getElementById('customer_name').value = picked.recipient_name;
          if (picked.recipient_phone) document.getElementById('customer_phone').value = picked.recipient_phone;
          if (isValidCoordPair(picked.latitude, picked.longitude)) {
            await applyCoords(picked.latitude, picked.longitude, { label: picked.label, source: 'saved' });
          } else {
            deliveryCoords = { latitude: null, longitude: null, label: '', source: '' };
            updateMapAndPinUI();
            await refreshCheckoutSummary();
          }
        });
        const def = addresses.find((a) => Number(a.is_default) === 1) || addresses[0];
        if (def) {
          sel.value = String(def.id);
          sel.dispatchEvent(new Event('change'));
        }
      }
    } catch {
      // ignore
    }
  } else {
    const createToggle = document.getElementById('create_account');
    const pwWrap = document.getElementById('guest-password-wrap');
    createToggle?.addEventListener('change', () => {
      pwWrap.hidden = !createToggle.checked;
    });
  }

  document.getElementById('use-gps-btn')?.addEventListener('click', handleUseGps);

  // Payment method note toggle
  document.querySelectorAll('input[name="payment_method"]').forEach((radio) => {
    radio.addEventListener('change', () => {
      document.getElementById('upi-note').hidden = radio.value !== 'UPI_PLACEHOLDER' || !radio.checked;
    });
  });

  // Only invalidate geocoded coords when editing street text (preserve GPS / manual / dropped pin)
  document.getElementById('delivery_address')?.addEventListener('input', () => {
    if (deliveryCoords.source === 'geocode') {
      deliveryCoords = { latitude: null, longitude: null, label: '', source: '' };
      updateMapAndPinUI();
      refreshCheckoutSummary();
    }
  });

  document.getElementById('checkout-form')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    const errBox = document.getElementById('checkout-error');
    errBox.innerHTML = '';
    const submitBtn = document.getElementById('place-order-btn');

    if (!isValidCoordPair(deliveryCoords.latitude, deliveryCoords.longitude)) {
      await calculateFeeFromForm();
      if (!isValidCoordPair(deliveryCoords.latitude, deliveryCoords.longitude)) return;
    }

    const paymentMethod = document.querySelector('input[name="payment_method"]:checked')?.value || 'COD';
    const createAccount = Boolean(document.getElementById('create_account')?.checked);

    const payload = {
      items: getCart(),
      offer_code: getSavedOfferCode(),
      customer_name: document.getElementById('customer_name').value.trim(),
      customer_phone: document.getElementById('customer_phone').value.trim(),
      customer_email: document.getElementById('customer_email').value.trim(),
      delivery_address: document.getElementById('delivery_address').value.trim(),
      delivery_landmark: document.getElementById('delivery_landmark').value.trim(),
      delivery_pincode: document.getElementById('delivery_pincode').value.trim(),
      latitude: deliveryCoords.latitude,
      longitude: deliveryCoords.longitude,
      payment_method: paymentMethod,
      notes: document.getElementById('order_notes').value.trim(),
      create_account: createAccount,
      account_password: createAccount ? document.getElementById('account_password').value : undefined,
      save_address: Boolean(document.getElementById('save_address')?.checked),
    };

    submitBtn.disabled = true;
    submitBtn.textContent = 'Placing your order...';
    try {
      const res = await apiRequest('/api/orders', { method: 'POST', body: payload });
      clearCart();
      const orderCode = encodeURIComponent(res.order.order_code);
      const phone = encodeURIComponent(res.order.customer_phone || '');
      window.location.href = `/order-success.html?order=${orderCode}&phone=${phone}`;
    } catch (err) {
      errBox.innerHTML = `<div class="alert alert-error">${escapeHtml(err.message)}</div>`;
      submitBtn.disabled = false;
      refreshCheckoutSummary();
    }
  });

  await refreshCheckoutSummary();
}

boot();
