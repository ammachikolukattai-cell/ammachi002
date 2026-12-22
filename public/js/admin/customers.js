import { apiRequest, escapeHtml, formatINR, formatDateOnly, formatDateTime } from '../api.js';
import { initAdminShell, openModal, wireModalDismiss, statusClass } from './common.js';

let customers = [];

async function boot() {
  const [session, data] = await Promise.all([
    initAdminShell('Customers'),
    apiRequest('/api/admin/customers').catch(() => null),
  ]);
  if (!session || !data) return;
  wireModalDismiss('customer-modal');

  customers = data.customers || [];

  const tbody = document.getElementById('customers-tbody');
  tbody.innerHTML = customers.length
    ? customers
        .map(
          (u) => `<tr>
            <td><strong>${escapeHtml(u.name)}</strong></td>
            <td>${escapeHtml(u.phone)}<div style="font-size:0.78rem;color:var(--admin-muted);">${escapeHtml(u.email || 'No email')}</div></td>
            <td>${escapeHtml(formatDateOnly(u.created_at))}</td>
            <td class="num">${u.order_count}</td>
            <td class="num"><strong>${formatINR(u.total_spent)}</strong></td>
            <td><button type="button" class="btn-admin btn-admin-sm" data-view-cust="${u.id}">View history</button></td>
          </tr>`
        )
        .join('')
    : `<tr><td colspan="6" style="padding:18px;color:var(--admin-muted);">No registered customers yet.</td></tr>`;

  tbody.addEventListener('click', async (e) => {
    const btn = e.target.closest('button[data-view-cust]');
    if (!btn) return;
    const details = await apiRequest(`/api/admin/customers/${btn.dataset.viewCust}/orders`);
    document.getElementById('cust-modal-title').textContent = details.customer.name;
    document.getElementById('cust-modal-body').innerHTML = `
      <p style="margin-top:0;color:var(--admin-muted);">${escapeHtml(details.customer.phone)} · ${escapeHtml(details.customer.email || 'No email')}</p>
      <h3 style="font-size:0.95rem;margin:14px 0 8px;">Saved addresses</h3>
      ${(details.addresses || []).length
        ? details.addresses.map((a) => `<div style="font-size:0.85rem;padding:6px 0;border-bottom:1px solid var(--admin-border);"><strong>${escapeHtml(a.label)}:</strong> ${escapeHtml(a.address_line)} (${escapeHtml(a.pincode)})</div>`).join('')
        : '<p style="font-size:0.85rem;color:var(--admin-muted);">None saved.</p>'
      }
      <h3 style="font-size:0.95rem;margin:16px 0 8px;">Orders (${(details.orders || []).length})</h3>
      ${(details.orders || []).length
        ? details.orders
            .map(
              (o) => `<div style="padding:10px 0;border-bottom:1px solid var(--admin-border);display:flex;justify-content:space-between;gap:12px;">
                <div>
                  <strong style="font-family:'IBM Plex Mono',monospace;font-size:0.8rem;">${escapeHtml(o.order_code)}</strong>
                  <div style="font-size:0.78rem;color:var(--admin-muted);">${escapeHtml(formatDateTime(o.created_at))}</div>
                </div>
                <div style="text-align:right;">
                  <span class="status-label ${statusClass(o.status)}">${escapeHtml(o.status)}</span>
                  <div style="font-weight:700;margin-top:2px;">${formatINR(o.grand_total)}</div>
                </div>
              </div>`
            )
            .join('')
        : '<p style="font-size:0.85rem;color:var(--admin-muted);">No orders placed yet.</p>'
      }
    `;
    openModal('customer-modal');
  });
}

boot();
