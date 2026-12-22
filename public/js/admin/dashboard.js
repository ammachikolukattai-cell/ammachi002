import { apiRequest, escapeHtml, formatINR, formatDateTime } from '../api.js';
import { initAdminShell, statusClass } from './common.js';

function renderRevenueSvgChart(trend) {
  const maxVal = Math.max(100, ...trend.map((d) => Number(d.revenue)));
  const barW = 44;
  const gap = 22;
  const width = trend.length * (barW + gap) + 20;
  const height = 190;
  const chartH = 140;

  const bars = trend
    .map((d, i) => {
      const h = Math.max(4, Math.round((Number(d.revenue) / maxVal) * chartH));
      const x = 10 + i * (barW + gap);
      const y = chartH - h + 16;
      return `
        <g>
          <rect x="${x}" y="${y}" width="${barW}" height="${h}" rx="4" fill="#4a141d" opacity="0.9"></rect>
          <text x="${x + barW / 2}" y="${y - 5}" text-anchor="middle" font-size="10" fill="#5c534c">${d.revenue > 0 ? '₹' + Math.round(d.revenue) : ''}</text>
          <text x="${x + barW / 2}" y="${height - 14}" text-anchor="middle" font-size="11" fill="#5c534c">${escapeHtml(d.label)}</text>
        </g>`;
    })
    .join('');

  return `<svg viewBox="0 0 ${width} ${height}" width="100%" height="${height}" role="img" aria-label="7-day revenue bar chart">${bars}</svg>`;
}

let isLoadingDashboard = false;
let dashboardReloadQueued = false;

async function loadDashboard(prefetchedData = null) {
  if (isLoadingDashboard) {
    dashboardReloadQueued = true;
    return;
  }
  isLoadingDashboard = true;
  try {
    const data = prefetchedData || (await apiRequest('/api/admin/dashboard', { cache: 'no-store' }));
    const k = data.kpis;

  document.getElementById('kpi-today-orders').textContent = String(k.todayOrders);
  document.getElementById('kpi-today-revenue').textContent = formatINR(k.todayRevenue);
  document.getElementById('kpi-pending').textContent = String(k.pendingOrders);
  document.getElementById('kpi-low-stock').textContent = String(k.lowStockCount);
  document.getElementById('kpi-total-revenue').textContent = `Total ${formatINR(k.totalRevenue)} · ${k.totalOrders} orders`;

  document.getElementById('revenue-chart').innerHTML = renderRevenueSvgChart(data.dailyTrend || []);

  const totalStatus = Math.max(1, (data.statusCounts || []).reduce((s, r) => s + r.count, 0));
  document.getElementById('status-breakdown').innerHTML = (data.statusCounts || [])
    .map((r) => {
      const pct = Math.round((r.count / totalStatus) * 100);
      return `<div style="margin-bottom:12px;">
        <div style="display:flex;justify-content:space-between;font-size:0.85rem;margin-bottom:4px;">
          <span>${escapeHtml(r.status)}</span>
          <strong style="font-variant-numeric:tabular-nums;">${r.count} (${pct}%)</strong>
        </div>
        <div style="height:8px;background:#efeae2;border-radius:4px;overflow:hidden;">
          <div style="height:100%;width:${pct}%;background:#4a141d;"></div>
        </div>
      </div>`;
    })
    .join('');

  document.getElementById('low-stock-body').innerHTML = (data.lowStockProducts || []).length
    ? data.lowStockProducts
        .map(
          (p) => `<tr>
            <td><strong>${escapeHtml(p.title)}</strong></td>
            <td>${escapeHtml(p.category_title)}</td>
            <td class="num"><span class="status-label status-low">${p.daily_stock} left</span></td>
            <td class="num">${p.low_stock_threshold}</td>
            <td><a href="/admin/inventory.html" class="btn-admin btn-admin-sm">Restock</a></td>
          </tr>`
        )
        .join('')
    : `<tr><td colspan="5" style="color:var(--admin-muted);padding:18px;">All products are above their low-stock threshold.</td></tr>`;

  document.getElementById('recent-orders-body').innerHTML = (data.recentOrders || [])
    .map(
      (o) => `<tr>
        <td style="font-family:'IBM Plex Mono',monospace;font-size:0.8rem;">${escapeHtml(o.order_code)}</td>
        <td>${escapeHtml(o.customer_name)}</td>
        <td>${escapeHtml(formatDateTime(o.created_at))}</td>
        <td><span class="status-label ${statusClass(o.status)}">${escapeHtml(o.status)}</span></td>
        <td class="num"><strong>${formatINR(o.grand_total)}</strong></td>
      </tr>`
    )
    .join('');
  } catch {
    // ignore transient refresh failure
  } finally {
    isLoadingDashboard = false;
    if (dashboardReloadQueued) {
      dashboardReloadQueued = false;
      loadDashboard();
    }
  }
}

async function boot() {
  const [session, initialData] = await Promise.all([
    initAdminShell('Dashboard'),
    apiRequest('/api/admin/dashboard', { cache: 'no-store' }).catch(() => null),
  ]);
  if (!session) return;

  window.addEventListener('amk:new-orders', () => {
    loadDashboard();
  });
  window.addEventListener('amk:orders-changed', () => {
    loadDashboard();
  });

  if (initialData) {
    await loadDashboard(initialData);
  } else {
    await loadDashboard();
  }
}

boot();
