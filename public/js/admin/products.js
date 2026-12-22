import { apiRequest, escapeHtml, formatINR, safeUrl, showToast } from '../api.js';
import { initAdminShell, openModal, closeModal, wireModalDismiss, uploadImageFile } from './common.js';

let products = [];
let categories = [];

function render() {
  const tbody = document.getElementById('products-tbody');
  tbody.innerHTML = products
    .map(
      (p) => `<tr>
        <td>${p.image_url ? `<img src="${escapeHtml(safeUrl(p.image_url))}" class="table-thumb" alt="${escapeHtml(p.title)}" />` : '—'}</td>
        <td><strong>${escapeHtml(p.title)}</strong><div style="font-size:0.78rem;color:var(--admin-muted);">${escapeHtml(p.unit_label)} ${Number(p.is_featured) ? '· Featured' : ''}</div></td>
        <td>${escapeHtml(p.category_title)}</td>
        <td class="num"><strong>${formatINR(p.price)}</strong></td>
        <td class="num">${p.daily_stock}</td>
        <td><span class="status-label ${Number(p.is_active) && Number(p.is_available) ? 'status-active' : 'status-inactive'}">${Number(p.is_active) ? (Number(p.is_available) ? 'Active' : 'Sold out') : 'Hidden'}</span></td>
        <td style="white-space:nowrap;">
          <button type="button" class="btn-admin btn-admin-sm" data-edit="${p.id}">Edit</button>
          <button type="button" class="btn-admin btn-admin-danger btn-admin-sm" data-delete="${p.id}">Delete</button>
        </td>
      </tr>`
    )
    .join('');
}

function populateCategorySelect() {
  document.getElementById('prod-category').innerHTML = categories
    .map((c) => `<option value="${c.id}">${escapeHtml(c.title)}</option>`)
    .join('');
}

function openProductForm(p = null) {
  document.getElementById('prod-modal-title').textContent = p ? 'Edit product' : 'Add product';
  document.getElementById('prod-id').value = p ? p.id : '';
  document.getElementById('prod-title').value = p ? p.title : '';
  document.getElementById('prod-category').value = p ? p.category_id : (categories[0]?.id || 1);
  document.getElementById('prod-price').value = p ? p.price : '';
  document.getElementById('prod-unit').value = p ? p.unit_label : 'Pack of 5';
  document.getElementById('prod-stock').value = p ? p.daily_stock : 25;
  document.getElementById('prod-threshold').value = p ? p.low_stock_threshold : 10;
  document.getElementById('prod-image').value = p ? p.image_url : '';
  document.getElementById('prod-desc').value = p ? p.description : '';
  document.getElementById('prod-featured').checked = p ? Number(p.is_featured) === 1 : false;
  document.getElementById('prod-available').checked = p ? Number(p.is_available) === 1 : true;
  document.getElementById('prod-active').checked = p ? Number(p.is_active) === 1 : true;
  openModal('product-modal');
}

async function load() {
  const [pData, cData] = await Promise.all([
    apiRequest('/api/admin/products'),
    apiRequest('/api/admin/categories'),
  ]);
  products = pData.products || [];
  categories = cData.categories || [];
  populateCategorySelect();
  render();
}

async function boot() {
  const [session, pData, cData] = await Promise.all([
    initAdminShell('Products'),
    apiRequest('/api/admin/products').catch(() => null),
    apiRequest('/api/admin/categories').catch(() => null),
  ]);
  if (!session) return;
  wireModalDismiss('product-modal');

  document.getElementById('add-prod-btn').addEventListener('click', () => openProductForm());
  document.getElementById('prod-file').addEventListener('change', (e) =>
    uploadImageFile(e.target, document.getElementById('prod-image'))
  );

  document.getElementById('products-tbody').addEventListener('click', async (e) => {
    const editBtn = e.target.closest('button[data-edit]');
    if (editBtn) {
      const p = products.find((x) => Number(x.id) === Number(editBtn.dataset.edit));
      if (p) openProductForm(p);
      return;
    }
    const delBtn = e.target.closest('button[data-delete]');
    if (delBtn) {
      if (!confirm('Delete this product?')) return;
      try {
        await apiRequest(`/api/admin/products/${delBtn.dataset.delete}`, { method: 'DELETE' });
        showToast('Product deleted', 'success');
        await load();
      } catch (err) {
        showToast(err.message, 'error');
      }
    }
  });

  document.getElementById('product-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const id = document.getElementById('prod-id').value;
    const payload = {
      title: document.getElementById('prod-title').value.trim(),
      category_id: Number.parseInt(document.getElementById('prod-category').value, 10),
      price: Number(document.getElementById('prod-price').value),
      unit_label: document.getElementById('prod-unit').value.trim(),
      daily_stock: Number.parseInt(document.getElementById('prod-stock').value, 10) || 0,
      low_stock_threshold: Number.parseInt(document.getElementById('prod-threshold').value, 10) || 10,
      image_url: document.getElementById('prod-image').value.trim(),
      description: document.getElementById('prod-desc').value.trim(),
      is_featured: document.getElementById('prod-featured').checked,
      is_available: document.getElementById('prod-available').checked,
      is_active: document.getElementById('prod-active').checked,
    };
    try {
      await apiRequest(id ? `/api/admin/products/${id}` : '/api/admin/products', {
        method: id ? 'PUT' : 'POST',
        body: payload,
      });
      showToast('Product saved', 'success');
      closeModal('product-modal');
      await load();
    } catch (err) {
      showToast(err.message, 'error');
    }
  });

  if (pData && cData) {
    products = pData.products || [];
    categories = cData.categories || [];
    populateCategorySelect();
    render();
  } else {
    await load();
  }
}

boot();
