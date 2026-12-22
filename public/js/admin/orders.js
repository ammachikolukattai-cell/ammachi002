import { apiRequest, escapeHtml, formatINR, formatDateTime, showToast } from '../api.js';
import { initAdminShell, statusClass, openModal, closeModal, wireModalDismiss } from './common.js';

let orders = [];
let activeOrderId = null;

function renderTable() {
  const tbody = document.getElementById('orders-tbody');
  if (!orders.length) {
    tbody.innerHTML = `<tr><td colspan="7" style="padding:20px;color:var(--admin-muted);">No orders match the selected filter.</td></tr>`;
    return;
  }
  tbody.innerHTML = orders
    .map(
      (o) => `<tr>
        <td style="font-family:'IBM Plex Mono',monospace;font-size:0.8rem;">${escapeHtml(o.order_code)}</td>
        <td><strong>${escapeHtml(o.customer_name)}</strong><div style="font-size:0.78rem;color:var(--admin-muted);">${escapeHtml(o.customer_phone)}</div></td>
        <td>${escapeHtml(formatDateTime(o.created_at))}</td>
        <td>${o.billed_distance_km} km (${formatINR(o.delivery_fee)})</td>
        <td><span class="status-label ${statusClass(o.status)}">${escapeHtml(o.status)}</span></td>
        <td class="num"><strong>${formatINR(o.grand_total)}</strong></td>
        <td><button type="button" class="btn-admin btn-admin-sm" data-view-order="${o.id}">Manage</button></td>
      </tr>`
    )
    .join('');
}

let isLoadingOrders = false;
let reloadQueued = false;

async function loadOrders(prefetchedData = null) {
  if (isLoadingOrders) {
    reloadQueued = true;
    return;
  }
  isLoadingOrders = true;
  try {
    const status = document.getElementById('order-status-filter')?.value || 'all';
    const qs = status && status !== 'all' ? `?status=${encodeURIComponent(status)}` : '';
    const data = prefetchedData || (await apiRequest(`/api/admin/orders${qs}`, { cache: 'no-store' }));
    orders = data.orders || [];
    renderTable();
  } catch (err) {
    if (err?.status !== 401) {
      showToast(err.message || 'Could not refresh orders.', 'error');
    }
  } finally {
    isLoadingOrders = false;
    if (reloadQueued) {
      reloadQueued = false;
      loadOrders();
    }
  }
}

function showOrderModal(order) {
  activeOrderId = order.id;
  document.getElementById('modal-order-title').textContent = `Order ${order.order_code}`;
  document.getElementById('modal-order-status').value = order.status;
  document.getElementById('modal-order-note').value = '';
  document.getElementById('track-driver-name').value = order.driver_name || '';
  document.getElementById('track-driver-phone').value = order.driver_phone || '';
  document.getElementById('track-rider-lat').value = order.rider_lat ?? '';
  document.getElementById('track-rider-lng').value = order.rider_lng ?? '';
  document.getElementById('track-eta').value = order.estimated_minutes ?? '';

  const itemsHtml = (order.items || [])
    .map(
      (i) => `<div style="display:flex;justify-content:space-between;padding:6px 0;border-bottom:1px solid var(--admin-border);">
        <span>${i.quantity}× ${escapeHtml(i.title)}</span>
        <strong>${formatINR(i.line_total)}</strong>
      </div>`
    )
    .join('');

  const historyHtml = (order.history || [])
    .map(
      (h) => `<li style="margin-bottom:6px;font-size:0.83rem;">
        <strong>${escapeHtml(h.status)}</strong> — ${escapeHtml(h.note || '')}
        <span style="color:var(--admin-muted);">(${escapeHtml(formatDateTime(h.created_at))}, ${escapeHtml(h.changed_by)})</span>
      </li>`
    )
    .join('');

  document.getElementById('modal-order-details').innerHTML = `
    <div style="margin-bottom:14px;">
      <strong>${escapeHtml(order.customer_name)}</strong> · ${escapeHtml(order.customer_phone)} ${order.customer_email ? `· ${escapeHtml(order.customer_email)}` : ''}<br/>
      <span style="color:var(--admin-muted);">${escapeHtml(order.delivery_address)}${order.delivery_landmark ? `, ${escapeHtml(order.delivery_landmark)}` : ''} ${escapeHtml(order.delivery_pincode || '')}</span>
      <div style="font-size:0.78rem;color:var(--admin-muted);margin-top:4px;">Delivery pin: ${Number(order.delivery_lat).toFixed(5)}, ${Number(order.delivery_lng).toFixed(5)}</div>
      ${order.notes ? `<div style="margin-top:6px;font-size:0.85rem;">Note: <em>${escapeHtml(order.notes)}</em></div>` : ''}
    </div>
    <div style="margin-bottom:14px;">${itemsHtml}
      <div style="display:flex;justify-content:space-between;padding-top:8px;font-size:0.9rem;"><span>Subtotal</span><span>${formatINR(order.subtotal)}</span></div>
      ${Number(order.discount_amount) > 0 ? `<div style="display:flex;justify-content:space-between;color:var(--admin-success);font-size:0.9rem;"><span>Discount (${escapeHtml(order.offer_code || '')})</span><span>−${formatINR(order.discount_amount)}</span></div>` : ''}
      <div style="display:flex;justify-content:space-between;font-size:0.9rem;"><span>Delivery (${order.distance_km} km → ${order.billed_distance_km} km)</span><span>${formatINR(order.delivery_fee)}</span></div>
      <div style="display:flex;justify-content:space-between;padding-top:6px;font-weight:700;font-size:1rem;"><span>Grand Total (${escapeHtml(order.payment_method)})</span><span>${formatINR(order.grand_total)}</span></div>
    </div>
    <div><strong>Status history</strong><ul style="padding-left:18px;margin:6px 0 0;">${historyHtml}</ul></div>
  `;
  openModal('order-modal');
}

async function boot() {
  const [session, initialData] = await Promise.all([
    initAdminShell('Orders'),
    apiRequest('/api/admin/orders', { cache: 'no-store' }).catch(() => null),
  ]);
  if (!session) return;
  wireModalDismiss('order-modal');

  document.getElementById('order-status-filter').addEventListener('change', () => loadOrders());
  document.getElementById('refresh-orders-btn')?.addEventListener('click', () => loadOrders());
  document.getElementById('orders-tbody').addEventListener('click', (e) => {
    const btn = e.target.closest('button[data-view-order]');
    if (!btn) return;
    const order = orders.find((o) => Number(o.id) === Number(btn.dataset.viewOrder));
    if (order) showOrderModal(order);
  });

  document.getElementById('preset-rider-mid').addEventListener('click', () => {
    const order = orders.find((o) => Number(o.id) === Number(activeOrderId));
    if (!order) return;
    const midLat = ((9.94717 + Number(order.delivery_lat)) / 2).toFixed(5);
    const midLng = ((78.12956 + Number(order.delivery_lng)) / 2).toFixed(5);
    document.getElementById('track-rider-lat').value = midLat;
    document.getElementById('track-rider-lng').value = midLng;
    if (!document.getElementById('track-eta').value) document.getElementById('track-eta').value = 12;
  });

  document.getElementById('preset-rider-dest').addEventListener('click', () => {
    const order = orders.find((o) => Number(o.id) === Number(activeOrderId));
    if (!order) return;
    document.getElementById('track-rider-lat').value = Number(order.delivery_lat).toFixed(5);
    document.getElementById('track-rider-lng').value = Number(order.delivery_lng).toFixed(5);
    document.getElementById('track-eta').value = 2;
  });

  document.getElementById('update-order-status-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    if (!activeOrderId) return;
    try {
      await apiRequest(`/api/admin/orders/${activeOrderId}/status`, {
        method: 'PATCH',
        body: {
          status: document.getElementById('modal-order-status').value,
          note: document.getElementById('modal-order-note').value.trim(),
        },
      });
      showToast('Order status updated', 'success');
      closeModal('order-modal');
      await loadOrders();
    } catch (err) {
      showToast(err.message, 'error');
    }
  });

  document.getElementById('update-order-tracking-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    if (!activeOrderId) return;
    try {
      await apiRequest(`/api/admin/orders/${activeOrderId}/tracking`, {
        method: 'PATCH',
        body: {
          driver_name: document.getElementById('track-driver-name').value.trim(),
          driver_phone: document.getElementById('track-driver-phone').value.trim(),
          rider_lat: document.getElementById('track-rider-lat').value.trim(),
          rider_lng: document.getElementById('track-rider-lng').value.trim(),
          estimated_minutes: document.getElementById('track-eta').value.trim(),
        },
      });
      showToast('Live tracking details saved', 'success');
      closeModal('order-modal');
      await loadOrders();
    } catch (err) {
      showToast(err.message, 'error');
    }
  });

  window.addEventListener('amk:new-orders', () => {
    loadOrders();
  });
  window.addEventListener('amk:orders-changed', () => {
    loadOrders();
  });

  if (initialData) {
    await loadOrders(initialData);
  } else {
    await loadOrders();
  }
}

boot();
