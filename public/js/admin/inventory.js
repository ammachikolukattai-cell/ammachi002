import { apiRequest, escapeHtml, showToast } from '../api.js';
import { initAdminShell } from './common.js';

let products = [];

function render() {
  const tbody = document.getElementById('inventory-tbody');
  tbody.innerHTML = products
    .map((p) => {
      const low = Number(p.daily_stock) <= Number(p.low_stock_threshold);
      return `<tr data-prod-id="${p.id}">
        <td><strong>${escapeHtml(p.title)}</strong><div style="font-size:0.78rem;color:var(--admin-muted);">${escapeHtml(p.category_title)}</div></td>
        <td><input type="number" min="0" class="admin-input" style="max-width:100px;" data-field="daily_stock" value="${p.daily_stock}" /></td>
        <td><input type="number" min="0" class="admin-input" style="max-width:100px;" data-field="low_stock_threshold" value="${p.low_stock_threshold}" /></td>
        <td>${low ? '<span class="status-label status-low">Low stock</span>' : '<span class="status-label status-active">Healthy</span>'}</td>
        <td>
          <label style="display:inline-flex;align-items:center;gap:6px;cursor:pointer;">
            <input type="checkbox" data-field="is_available" ${Number(p.is_available) ? 'checked' : ''} />
            <span>${Number(p.is_available) ? 'Available' : 'Paused'}</span>
          </label>
        </td>
        <td><button type="button" class="btn-admin btn-admin-primary btn-admin-sm" data-save-inv="${p.id}">Save</button></td>
      </tr>`;
    })
    .join('');
}

async function load() {
  const data = await apiRequest('/api/admin/inventory');
  products = data.products || [];
  render();
}

async function boot() {
  const [session, initialData] = await Promise.all([
    initAdminShell('Inventory / Daily Stock'),
    apiRequest('/api/admin/inventory').catch(() => null),
  ]);
  if (!session) return;

  document.getElementById('inventory-tbody').addEventListener('click', async (e) => {
    const btn = e.target.closest('button[data-save-inv]');
    if (!btn) return;
    const tr = btn.closest('tr');
    const id = Number(btn.dataset.saveInv);
    const payload = {
      daily_stock: Number.parseInt(tr.querySelector('[data-field="daily_stock"]').value, 10) || 0,
      low_stock_threshold: Number.parseInt(tr.querySelector('[data-field="low_stock_threshold"]').value, 10) || 0,
      is_available: tr.querySelector('[data-field="is_available"]').checked,
    };
    try {
      await apiRequest(`/api/admin/inventory/${id}`, { method: 'PATCH', body: payload });
      showToast('Stock updated', 'success');
      await load();
    } catch (err) {
      showToast(err.message, 'error');
    }
  });

  if (initialData) {
    products = initialData.products || [];
    render();
  } else {
    await load();
  }
}

boot();
