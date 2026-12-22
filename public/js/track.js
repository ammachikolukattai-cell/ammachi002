import { apiRequest, escapeHtml, formatINR, formatDateTime, showToast } from './api.js';
import { initSiteChrome } from './header.js';
import { renderMaduraiMapSvg } from './map-widget.js';

const STAGES = ['Placed', 'Preparing', 'Out for Delivery', 'Delivered'];
const STATUS_POLL_INTERVALS = {
  Placed: 20000,
  Preparing: 12000,
  'Out for Delivery': 5000,
};

let pollTimer = null;
let currentQuery = { orderCode: '', phone: '' };
let lastKnownStatus = null;
let isFetching = false;

function getPollIntervalForStatus(status) {
  return STATUS_POLL_INTERVALS[status] || 0;
}

function stopPolling() {
  if (pollTimer) {
    clearTimeout(pollTimer);
    pollTimer = null;
  }
}

function updatePollNote(text) {
  const note = document.getElementById('track-poll-note');
  if (note) note.textContent = text;
}

function renderProgressBar(status) {
  if (status === 'Cancelled') {
    return `<div class="alert alert-error" style="margin-block:16px;">
      <strong>Order cancelled.</strong> If you need help or want to place a fresh order, please call our kitchen or visit the menu.
    </div>`;
  }
  const activeIdx = Math.max(0, STAGES.indexOf(status));
  return `
    <div class="track-progress" role="list" aria-label="Order progress">
      ${STAGES.map((stage, idx) => {
        const cls = idx < activeIdx ? 'completed' : idx === activeIdx ? 'active' : '';
        const marker = idx < activeIdx ? '✓' : String(idx + 1);
        return `
          <div class="track-stage ${cls}" role="listitem"${idx === activeIdx ? ' aria-current="step"' : ''}>
            <div class="track-node" aria-hidden="true">${marker}</div>
            <span class="track-stage-label">${escapeHtml(stage)}</span>
          </div>`;
      }).join('')}
    </div>`;
}

function renderOrderView(order) {
  const mount = document.getElementById('track-result-mount');
  if (!mount) return;

  const hasRiderCoords =
    order.rider_lat !== null &&
    order.rider_lat !== undefined &&
    order.rider_lng !== null &&
    order.rider_lng !== undefined &&
    Number.isFinite(Number(order.rider_lat)) &&
    Number.isFinite(Number(order.rider_lng));

  const mapHtml = renderMaduraiMapSvg({
    shopLat: Number(order.shop_lat ?? 9.94717),
    shopLng: Number(order.shop_lng ?? 78.12956),
    destLat: Number.isFinite(Number(order.delivery_lat)) ? Number(order.delivery_lat) : null,
    destLng: Number.isFinite(Number(order.delivery_lng)) ? Number(order.delivery_lng) : null,
    riderLat: hasRiderCoords ? Number(order.rider_lat) : null,
    riderLng: hasRiderCoords ? Number(order.rider_lng) : null,
    interactive: false,
  }).replace('class="map-picker-svg"', 'class="map-picker-svg readonly"');

  const gmapsRouteUrl =
    Number.isFinite(Number(order.shop_lat)) &&
    Number.isFinite(Number(order.shop_lng)) &&
    Number.isFinite(Number(order.delivery_lat)) &&
    Number.isFinite(Number(order.delivery_lng))
      ? `https://www.google.com/maps/dir/?api=1&origin=${encodeURIComponent(`${order.shop_lat},${order.shop_lng}`)}&destination=${encodeURIComponent(`${order.delivery_lat},${order.delivery_lng}`)}`
      : '';

  const riderCardHtml = (() => {
    const parts = [];
    if (order.driver_name) {
      parts.push(`<div><span style="font-size:0.8rem;color:var(--ink-soft);">Delivery partner</span><div><strong>${escapeHtml(order.driver_name)}</strong></div></div>`);
    }
    if (order.driver_phone) {
      parts.push(`<div><span style="font-size:0.8rem;color:var(--ink-soft);">Partner phone</span><div><a href="tel:${escapeHtml(order.driver_phone)}" style="color:var(--maroon);font-weight:600;text-decoration:underline;">${escapeHtml(order.driver_phone)}</a></div></div>`);
    }
    if (order.estimated_minutes) {
      parts.push(`<div><span style="font-size:0.8rem;color:var(--ink-soft);">Estimated arrival</span><div><strong>${escapeHtml(order.estimated_minutes)} min</strong></div></div>`);
    }
    if (order.location_updated_at) {
      parts.push(`<div><span style="font-size:0.8rem;color:var(--ink-soft);">Last updated</span><div style="font-size:0.875rem;">${escapeHtml(formatDateTime(order.location_updated_at))}</div></div>`);
    }
    if (!parts.length) {
      return `<p style="font-size:0.875rem;color:var(--ink-muted);">Rider details and live ETA will appear here once your order is dispatched from the kitchen.</p>`;
    }
    return `<div class="form-grid form-grid-2" style="gap:12px;">${parts.join('')}</div>`;
  })();

  const verifyHint = !order.verifiedPii
    ? `<div class="alert alert-info" style="margin-top:12px;font-size:0.85rem;">
         Showing limited summary for privacy. Enter the phone number used at checkout above to view the full delivery address and rider contact.
       </div>`
    : '';

  const itemsHtml = (order.items || [])
    .map(
      (i) => `<div class="summary-row">
        <span>${escapeHtml(i.quantity)}× ${escapeHtml(i.title)}</span>
        <strong>${formatINR(i.line_total)}</strong>
      </div>`
    )
    .join('');

  const historyHtml = (order.history || []).length
    ? [...order.history]
        .reverse()
        .map(
          (h) => `<div class="timeline-step done">
            <div class="timeline-marker" aria-hidden="true">✓</div>
            <div>
              <strong>${escapeHtml(h.status)}</strong>
              <div style="font-size:0.875rem;color:var(--ink-muted);">${escapeHtml(h.note || '')}</div>
              <div style="font-size:0.75rem;color:var(--ink-soft);margin-top:2px;">${escapeHtml(formatDateTime(h.created_at))}</div>
            </div>
          </div>`
        )
        .join('')
    : `<p style="font-size:0.875rem;color:var(--ink-muted);">No status events recorded yet.</p>`;

  const coordSummary = hasRiderCoords
    ? `Rider pin: ${Number(order.rider_lat).toFixed(5)}, ${Number(order.rider_lng).toFixed(5)}`
    : `Distance: ${escapeHtml(order.distance_km ?? order.billed_distance_km ?? '—')} km · Kitchen to Delivery route`;

  mount.innerHTML = `
    <div class="split-layout">
      <div style="display:flex;flex-direction:column;gap:20px;">
        <section class="panel">
          <div style="display:flex;justify-content:space-between;gap:12px;flex-wrap:wrap;align-items:baseline;">
            <div>
              <p class="kicker" style="margin-bottom:4px;">Order status</p>
              <h2 style="font-size:1.75rem;">${escapeHtml(order.status)}</h2>
            </div>
            <div style="text-align:right;">
              <div class="mono" style="color:var(--maroon);font-weight:600;font-size:1rem;">${escapeHtml(order.order_code)}</div>
              <div style="font-size:0.8rem;color:var(--ink-soft);">Placed ${escapeHtml(formatDateTime(order.created_at))}</div>
            </div>
          </div>
          ${renderProgressBar(order.status)}
          ${verifyHint}
        </section>

        <section class="panel">
          <div class="panel-head"><h2>Delivery route & live map</h2></div>
          <div class="map-picker-box">
            ${mapHtml}
            <div class="map-picker-bar">
              <span>${escapeHtml(coordSummary)}</span>
              ${
                gmapsRouteUrl
                  ? `<a href="${escapeHtml(gmapsRouteUrl)}" target="_blank" rel="noopener noreferrer" style="color:var(--maroon);font-weight:600;text-decoration:underline;">Open route in Google Maps</a>`
                  : ''
              }
            </div>
          </div>
          <div style="margin-top:16px;padding-top:14px;border-top:1px solid var(--border);">
            <h3 style="font-size:1.15rem;margin-bottom:10px;">Delivery partner & ETA</h3>
            ${riderCardHtml}
          </div>
          <div style="margin-top:14px;padding-top:14px;border-top:1px solid var(--border);font-size:0.9rem;color:var(--ink-muted);">
            <strong>Delivery address:</strong> ${escapeHtml(order.delivery_address)}
          </div>
        </section>

        <section class="panel">
          <div class="panel-head"><h2>Status history</h2></div>
          <div class="status-timeline">${historyHtml}</div>
        </section>
      </div>

      <aside class="panel split-sticky">
        <div class="panel-head"><h2>Order receipt</h2></div>
        <div class="summary-list">
          ${itemsHtml}
          <hr style="border:0;border-top:1px solid var(--border);margin:4px 0;" />
          <div class="summary-row"><span>Subtotal</span><strong>${formatINR(order.subtotal)}</strong></div>
          ${
            Number(order.discount_amount) > 0
              ? `<div class="summary-row" style="color:var(--success);"><span>Discount (${escapeHtml(order.offer_code || 'Offer')})</span><strong>−${formatINR(order.discount_amount)}</strong></div>`
              : ''
          }
          <div class="summary-row"><span>Delivery (${escapeHtml(order.billed_distance_km)} km)</span><strong>${formatINR(order.delivery_fee)}</strong></div>
          <div class="summary-row total"><span>Total (${order.payment_method === 'UPI_PLACEHOLDER' ? 'UPI / Online' : 'Cash on Delivery'})</span><span>${formatINR(order.grand_total)}</span></div>
        </div>
        <div style="margin-top:18px;display:flex;flex-direction:column;gap:8px;">
          <a href="/menu.html" class="btn btn-secondary btn-full">Order more dishes</a>
          <a href="/account.html" class="btn btn-ghost btn-full">View account orders</a>
        </div>
      </aside>
    </div>
  `;
}

async function fetchTracking({ silent = false } = {}) {
  const errBox = document.getElementById('track-error');
  const submitBtn = document.getElementById('track-submit-btn');
  const refreshBtn = document.getElementById('track-refresh-btn');

  if (!currentQuery.orderCode || isFetching) return;
  isFetching = true;

  if (!silent) {
    errBox.innerHTML = '';
    submitBtn.disabled = true;
    submitBtn.textContent = 'Checking...';
  } else if (refreshBtn) {
    refreshBtn.disabled = true;
  }

  try {
    const qs = currentQuery.phone ? `?phone=${encodeURIComponent(currentQuery.phone)}` : '';
    const { order } = await apiRequest(`/api/orders/${encodeURIComponent(currentQuery.orderCode)}${qs}`);
    errBox.innerHTML = '';

    if (silent && lastKnownStatus && lastKnownStatus !== order.status) {
      showToast(`Order status updated: ${order.status}`, 'success');
    }
    lastKnownStatus = order.status;

    renderOrderView(order);
    if (refreshBtn) refreshBtn.hidden = false;

    const intervalMs = getPollIntervalForStatus(order.status);
    if (!intervalMs) {
      stopPolling();
      updatePollNote(`Order ${order.status.toLowerCase()}. Auto-refresh stopped.`);
    } else {
      scheduleNextPoll(intervalMs);
      const checkedAt = new Date().toLocaleTimeString('en-IN', {
        hour: '2-digit',
        minute: '2-digit',
        second: '2-digit',
      });
      const secs = Math.round(intervalMs / 1000);
      updatePollNote(`Auto-refreshing every ${secs}s (${order.status}) · Updated ${checkedAt}`);
    }
  } catch (err) {
    stopPolling();
    updatePollNote('');
    if (!silent) {
      lastKnownStatus = null;
      document.getElementById('track-result-mount').innerHTML = '';
      if (refreshBtn) refreshBtn.hidden = true;
    }
    errBox.innerHTML = `<div class="alert alert-error">${escapeHtml(err.message)}</div>`;
  } finally {
    isFetching = false;
    if (!silent) {
      submitBtn.disabled = false;
      submitBtn.textContent = 'Track order';
    } else if (refreshBtn) {
      refreshBtn.disabled = false;
    }
  }
}

function scheduleNextPoll(intervalMs) {
  stopPolling();
  if (!intervalMs || !currentQuery.orderCode) return;
  pollTimer = setTimeout(() => {
    pollTimer = null;
    if (document.hidden) {
      return;
    }
    if (currentQuery.orderCode) {
      fetchTracking({ silent: true });
    }
  }, intervalMs);
}

async function boot() {
  await initSiteChrome();

  const params = new URLSearchParams(window.location.search);
  const initialOrder = (params.get('order') || '').trim().toUpperCase();
  const initialPhone = (params.get('phone') || '').trim();

  const orderInput = document.getElementById('track-order-code');
  const phoneInput = document.getElementById('track-phone');

  document.getElementById('track-form')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    const orderCode = orderInput.value.trim().toUpperCase();
    const phone = phoneInput.value.trim();
    if (!orderCode) {
      showToast('Please enter your Order ID.', 'error');
      return;
    }
    stopPolling();
    lastKnownStatus = null;
    currentQuery = { orderCode, phone };
    const nextUrl = new URL(window.location.href);
    nextUrl.searchParams.set('order', orderCode);
    if (phone) nextUrl.searchParams.set('phone', phone);
    else nextUrl.searchParams.delete('phone');
    window.history.replaceState({}, '', nextUrl.toString());
    await fetchTracking();
  });

  document.getElementById('track-refresh-btn')?.addEventListener('click', () => {
    fetchTracking({ silent: true });
  });

  document.addEventListener('visibilitychange', () => {
    if (!document.hidden && currentQuery.orderCode && getPollIntervalForStatus(lastKnownStatus)) {
      fetchTracking({ silent: true });
    }
  });

  window.addEventListener('beforeunload', stopPolling);

  if (initialOrder) {
    orderInput.value = initialOrder;
    phoneInput.value = initialPhone;
    currentQuery = { orderCode: initialOrder, phone: initialPhone };
    await fetchTracking();
  }
}

boot();
