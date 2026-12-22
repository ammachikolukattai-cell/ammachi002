import { apiRequest, escapeHtml, formatINR, safeUrl, showToast } from '../api.js';
import { initAdminShell, openModal, closeModal, wireModalDismiss, uploadImageFile } from './common.js';

let combos = [];
let products = [];

function render() {
  const tbody = document.getElementById('combos-tbody');
  tbody.innerHTML = combos
    .map(
      (c) => `<tr>
        <td>${c.image_url ? `<img src="${escapeHtml(safeUrl(c.image_url))}" class="table-thumb" alt="${escapeHtml(c.title)}" />` : '—'}</td>
        <td><strong>${escapeHtml(c.title)}</strong><div style="font-size:0.78rem;color:var(--admin-muted);">${(c.items || []).map((i) => `${i.quantity}× ${escapeHtml(i.title)}`).join(', ')}</div></td>
        <td class="num"><strong>${formatINR(c.combo_price)}</strong></td>
        <td class="num">${formatINR(c.original_price)}</td>
        <td><span class="status-label ${Number(c.is_active) ? 'status-active' : 'status-inactive'}">${Number(c.is_active) ? 'Active' : 'Hidden'}</span></td>
        <td style="white-space:nowrap;">
          <button type="button" class="btn-admin btn-admin-sm" data-edit="${c.id}">Edit</button>
          <button type="button" class="btn-admin btn-admin-danger btn-admin-sm" data-delete="${c.id}">Delete</button>
        </td>
      </tr>`
    )
    .join('');
}

function renderProductPicker(selectedItems = []) {
  const map = new Map(selectedItems.map((i) => [Number(i.product_id), Number(i.quantity)]));
  document.getElementById('combo-products-picker').innerHTML = products
    .map((p) => {
      const checked = map.has(Number(p.id));
      const qty = checked ? map.get(Number(p.id)) : 1;
      return `<div style="display:flex;align-items:center;justify-content:space-between;gap:10px;padding:6px 0;border-bottom:1px solid #f0ebe4;">
        <label style="display:flex;align-items:center;gap:8px;cursor:pointer;">
          <input type="checkbox" data-pick-prod="${p.id}" ${checked ? 'checked' : ''} />
          <span>${escapeHtml(p.title)} (${formatINR(p.price)})</span>
        </label>
        <input type="number" min="1" max="10" value="${qty}" data-pick-qty="${p.id}" class="admin-input" style="width:70px;min-height:34px;" />
      </div>`;
    })
    .join('');
}

function openComboForm(c = null) {
  document.getElementById('combo-modal-title').textContent = c ? 'Edit combo' : 'Create combo';
  document.getElementById('combo-id').value = c ? c.id : '';
  document.getElementById('combo-title').value = c ? c.title : '';
  document.getElementById('combo-price').value = c ? c.combo_price : '';
  document.getElementById('combo-image').value = c ? c.image_url : '';
  document.getElementById('combo-desc').value = c ? c.description : '';
  document.getElementById('combo-featured').checked = c ? Number(c.is_featured) === 1 : true;
  document.getElementById('combo-active').checked = c ? Number(c.is_active) === 1 : true;
  renderProductPicker(c ? c.items : []);
  openModal('combo-modal');
}

async function load() {
  const [cData, pData] = await Promise.all([
    apiRequest('/api/admin/combos'),
    apiRequest('/api/admin/products'),
  ]);
  combos = cData.combos || [];
  products = pData.products || [];
  render();
}

async function boot() {
  const [session, cData, pData] = await Promise.all([
    initAdminShell('Combos'),
    apiRequest('/api/admin/combos').catch(() => null),
    apiRequest('/api/admin/products').catch(() => null),
  ]);
  if (!session) return;
  wireModalDismiss('combo-modal');

  document.getElementById('add-combo-btn').addEventListener('click', () => openComboForm());
  document.getElementById('combo-file').addEventListener('change', (e) =>
    uploadImageFile(e.target, document.getElementById('combo-image'))
  );

  document.getElementById('combos-tbody').addEventListener('click', async (e) => {
    const editBtn = e.target.closest('button[data-edit]');
    if (editBtn) {
      const c = combos.find((x) => Number(x.id) === Number(editBtn.dataset.edit));
      if (c) openComboForm(c);
      return;
    }
    const delBtn = e.target.closest('button[data-delete]');
    if (delBtn) {
      if (!confirm('Delete this combo?')) return;
      try {
        await apiRequest(`/api/admin/combos/${delBtn.dataset.delete}`, { method: 'DELETE' });
        showToast('Combo deleted', 'success');
        await load();
      } catch (err) {
        showToast(err.message, 'error');
      }
    }
  });

  document.getElementById('combo-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const id = document.getElementById('combo-id').value;
    const items = [];
    document.querySelectorAll('#combo-products-picker input[data-pick-prod]:checked').forEach((chk) => {
      const pid = Number(chk.dataset.pickProd);
      const qtyInput = document.querySelector(`#combo-products-picker input[data-pick-qty="${pid}"]`);
      items.push({ product_id: pid, quantity: Number.parseInt(qtyInput?.value, 10) || 1 });
    });

    if (!items.length) {
      showToast('Select at least one product for this combo.', 'error');
      return;
    }

    const payload = {
      title: document.getElementById('combo-title').value.trim(),
      combo_price: Number(document.getElementById('combo-price').value),
      image_url: document.getElementById('combo-image').value.trim(),
      description: document.getElementById('combo-desc').value.trim(),
      is_featured: document.getElementById('combo-featured').checked,
      is_active: document.getElementById('combo-active').checked,
      items,
    };

    try {
      await apiRequest(id ? `/api/admin/combos/${id}` : '/api/admin/combos', {
        method: id ? 'PUT' : 'POST',
        body: payload,
      });
      showToast('Combo saved', 'success');
      closeModal('combo-modal');
      await load();
    } catch (err) {
      showToast(err.message, 'error');
    }
  });

  if (cData && pData) {
    combos = cData.combos || [];
    products = pData.products || [];
    render();
  } else {
    await load();
  }
}

boot();
