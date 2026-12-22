import { apiRequest, escapeHtml, formatINR, formatDateTime } from '../api.js';
import { initAdminShell, statusClass } from './common.js';

async function loadReports() {
  const from = document.getElementById('rep-from').value;
  const to = document.getElementById('rep-to').value;
  const params = new URLSearchParams();
  if (from) params.set('from', from);
  if (to) params.set('to', to);

  const csvLink = document.getElementById('export-csv-btn');
  csvLink.href = `/api/admin/reports/export.csv?${params.toString()}`;

  const data = await apiRequest(`/api/admin/reports?${params.toString()}`);
  const s = data.summary;

  document.getElementById('rep-orders').textContent = String(s.totalOrders);
  document.getElementById('rep-revenue').textContent = formatINR(s.grossRevenue);
  document.getElementById('rep-aov').textContent = formatINR(s.avgOrderValue);
  document.getElementById('rep-delivery').textContent = formatINR(s.totalDeliveryFees);

  document.getElementById('product-sales-body').innerHTML = (data.productSales || []).length
    ? data.productSales
        .map(
          (p) => `<tr>
            <td><strong>${escapeHtml(p.title)}</strong></td>
            <td>${escapeHtml(p.item_type)}</td>
            <td class="num">${p.units_sold}</td>
            <td class="num"><strong>${formatINR(p.revenue)}</strong></td>
          </tr>`
        )
        .join('')
    : `<tr><td colspan="4" style="padding:18px;color:var(--admin-muted);">No product sales in selected range.</td></tr>`;

  document.getElementById('report-orders-body').innerHTML = (data.orders || []).length
    ? data.orders
        .map(
          (o) => `<tr>
            <td style="font-family:'IBM Plex Mono',monospace;font-size:0.8rem;">${escapeHtml(o.order_code)}</td>
            <td>${escapeHtml(formatDateTime(o.created_at))}</td>
            <td>${escapeHtml(o.customer_name)}</td>
            <td><span class="status-label ${statusClass(o.status)}">${escapeHtml(o.status)}</span></td>
            <td class="num">${formatINR(o.delivery_fee)}</td>
            <td class="num"><strong>${formatINR(o.grand_total)}</strong></td>
          </tr>`
        )
        .join('')
    : `<tr><td colspan="6" style="padding:18px;color:var(--admin-muted);">No orders found for this date range.</td></tr>`;
}

async function boot() {
  const today = new Date().toISOString().slice(0, 10);
  const thirtyAgo = new Date();
  thirtyAgo.setDate(thirtyAgo.getDate() - 30);
  const fromStr = thirtyAgo.toISOString().slice(0, 10);
  document.getElementById('rep-from').value = fromStr;
  document.getElementById('rep-to').value = today;

  const initParams = new URLSearchParams({ from: fromStr, to: today });
  const csvLink = document.getElementById('export-csv-btn');
  if (csvLink) csvLink.href = `/api/admin/reports/export.csv?${initParams.toString()}`;

  const [session, initialData] = await Promise.all([
    initAdminShell('Reports & CSV Export'),
    apiRequest(`/api/admin/reports?${initParams.toString()}`).catch(() => null),
  ]);
  if (!session) return;

  document.getElementById('report-filter-form').addEventListener('submit', (e) => {
    e.preventDefault();
    loadReports();
  });

  if (initialData) {
    const s = initialData.summary;
    document.getElementById('rep-orders').textContent = String(s.totalOrders);
    document.getElementById('rep-revenue').textContent = formatINR(s.grossRevenue);
    document.getElementById('rep-aov').textContent = formatINR(s.avgOrderValue);
    document.getElementById('rep-delivery').textContent = formatINR(s.totalDeliveryFees);
    document.getElementById('product-sales-body').innerHTML = (initialData.productSales || []).length
      ? initialData.productSales
          .map(
            (p) => `<tr>
              <td><strong>${escapeHtml(p.title)}</strong></td>
              <td>${escapeHtml(p.item_type)}</td>
              <td class="num">${p.units_sold}</td>
              <td class="num"><strong>${formatINR(p.revenue)}</strong></td>
            </tr>`
          )
          .join('')
      : `<tr><td colspan="4" style="padding:18px;color:var(--admin-muted);">No product sales in selected range.</td></tr>`;
    document.getElementById('report-orders-body').innerHTML = (initialData.orders || []).length
      ? initialData.orders
          .map(
            (o) => `<tr>
              <td style="font-family:'IBM Plex Mono',monospace;font-size:0.8rem;">${escapeHtml(o.order_code)}</td>
              <td>${escapeHtml(formatDateTime(o.created_at))}</td>
              <td>${escapeHtml(o.customer_name)}</td>
              <td><span class="status-label ${statusClass(o.status)}">${escapeHtml(o.status)}</span></td>
              <td class="num">${formatINR(o.delivery_fee)}</td>
              <td class="num"><strong>${formatINR(o.grand_total)}</strong></td>
            </tr>`
          )
          .join('')
      : `<tr><td colspan="6" style="padding:18px;color:var(--admin-muted);">No orders found for this date range.</td></tr>`;
  } else {
    await loadReports();
  }
}

boot();
