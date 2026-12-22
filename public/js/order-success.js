import { apiRequest, escapeHtml, formatINR, formatDateTime } from './api.js';
import { initSiteChrome } from './header.js';

async function boot() {
  await initSiteChrome();

  const params = new URLSearchParams(window.location.search);
  const orderCode = params.get('order');
  const phone = params.get('phone') || '';
  const mount = document.getElementById('order-receipt-mount');

  if (!orderCode) {
    mount.innerHTML = `<div class="empty-state">
      <h1>Order lookup</h1>
      <p>No order code was provided. Check your order history inside your account or return to the menu.</p>
      <a href="/menu.html" class="btn btn-primary">Back to menu</a>
    </div>`;
    return;
  }

  try {
    const query = phone ? `?phone=${encodeURIComponent(phone)}` : '';
    const { order } = await apiRequest(`/api/orders/${encodeURIComponent(orderCode)}${query}`);

    const itemsHtml = (order.items || [])
      .map(
        (i) => `<div class="summary-row">
          <span>${escapeHtml(i.quantity)}× ${escapeHtml(i.title)}</span>
          <strong>${formatINR(i.line_total)}</strong>
        </div>`
      )
      .join('');

    const historyHtml = (order.history || [])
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
      .join('');

    mount.innerHTML = `
      <div class="panel" style="max-width:760px;margin:0 auto;">
        <div class="panel-head" style="text-align:center;">
          <p class="kicker">Order confirmed</p>
          <h1 style="font-size:clamp(1.9rem,3.2vw,2.6rem);">Thank you, ${escapeHtml(order.customer_name)}</h1>
          <p style="margin-top:8px;color:var(--ink-muted);">Your order ID is <strong class="mono" style="color:var(--maroon);">${escapeHtml(order.order_code)}</strong></p>
        </div>

        <div class="split-layout" style="grid-template-columns:1fr;gap:24px;">
          <div class="summary-list">
            <h2 style="font-size:1.35rem;margin-bottom:6px;">Receipt summary</h2>
            ${itemsHtml}
            <hr style="border:0;border-top:1px solid var(--border);margin:6px 0;" />
            <div class="summary-row"><span>Subtotal</span><strong>${formatINR(order.subtotal)}</strong></div>
            ${Number(order.discount_amount) > 0 ? `<div class="summary-row" style="color:var(--success);"><span>Discount (${escapeHtml(order.offer_code || 'Offer')})</span><strong>−${formatINR(order.discount_amount)}</strong></div>` : ''}
            <div class="summary-row"><span>Delivery (${escapeHtml(order.billed_distance_km)} km)</span><strong>${formatINR(order.delivery_fee)}</strong></div>
            <div class="summary-row total"><span>Total (${order.payment_method === 'UPI_PLACEHOLDER' ? 'UPI / Online' : 'Cash on Delivery'})</span><span>${formatINR(order.grand_total)}</span></div>
          </div>

          <div style="padding-top:16px;border-top:1px solid var(--border);">
            <h2 style="font-size:1.35rem;margin-bottom:14px;">Status history</h2>
            <div class="status-timeline">${historyHtml}</div>
          </div>

          <div style="padding-top:12px;border-top:1px solid var(--border);font-size:0.9rem;color:var(--ink-muted);">
            <strong>Delivery address:</strong> ${escapeHtml(order.delivery_address)}
          </div>

          <div class="hero-actions" style="justify-content:center;padding-top:8px;">
            <a href="/track.html?order=${encodeURIComponent(order.order_code)}${phone ? `&phone=${encodeURIComponent(phone)}` : ''}" class="btn btn-primary">Track live delivery</a>
            <a href="/menu.html" class="btn btn-secondary">Order again</a>
            <a href="/account.html" class="btn btn-ghost">View order history</a>
          </div>
        </div>
      </div>`;
  } catch (err) {
    mount.innerHTML = `<div class="alert alert-error">${escapeHtml(err.message)}</div>`;
  }
}

boot();
