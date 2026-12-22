import { apiRequest, escapeHtml, safeUrl, showToast } from '../api.js';
import { initAdminShell, openModal, closeModal, wireModalDismiss, uploadImageFile } from './common.js';

let categories = [];

function render() {
  const tbody = document.getElementById('categories-tbody');
  tbody.innerHTML = categories
    .map(
      (c) => `<tr>
        <td>${c.image_url ? `<img src="${escapeHtml(safeUrl(c.image_url))}" class="table-thumb" alt="${escapeHtml(c.title)}" />` : '—'}</td>
        <td><strong>${escapeHtml(c.title)}</strong><div style="font-size:0.78rem;color:var(--admin-muted);">${escapeHtml(c.slug)}</div></td>
        <td>${escapeHtml(c.description)}</td>
        <td class="num">${c.sort_order}</td>
        <td class="num">${c.product_count ?? 0}</td>
        <td><span class="status-label ${Number(c.is_active) ? 'status-active' : 'status-inactive'}">${Number(c.is_active) ? 'Active' : 'Hidden'}</span></td>
        <td style="white-space:nowrap;">
          <button type="button" class="btn-admin btn-admin-sm" data-edit="${c.id}">Edit</button>
          <button type="button" class="btn-admin btn-admin-danger btn-admin-sm" data-delete="${c.id}">Delete</button>
        </td>
      </tr>`
    )
    .join('');
}

function openCategoryForm(cat = null) {
  document.getElementById('cat-modal-title').textContent = cat ? 'Edit category' : 'Add category';
  document.getElementById('cat-id').value = cat ? cat.id : '';
  document.getElementById('cat-title').value = cat ? cat.title : '';
  document.getElementById('cat-slug').value = cat ? cat.slug : '';
  document.getElementById('cat-desc').value = cat ? cat.description : '';
  document.getElementById('cat-image').value = cat ? cat.image_url : '';
  document.getElementById('cat-order').value = cat ? cat.sort_order : categories.length + 1;
  document.getElementById('cat-active').checked = cat ? Number(cat.is_active) === 1 : true;
  openModal('category-modal');
}

async function load() {
  const data = await apiRequest('/api/admin/categories');
  categories = data.categories || [];
  render();
}

async function boot() {
  const [session, initialData] = await Promise.all([
    initAdminShell('Categories'),
    apiRequest('/api/admin/categories').catch(() => null),
  ]);
  if (!session) return;
  wireModalDismiss('category-modal');

  document.getElementById('add-cat-btn').addEventListener('click', () => openCategoryForm());
  document.getElementById('cat-file').addEventListener('change', (e) =>
    uploadImageFile(e.target, document.getElementById('cat-image'))
  );

  document.getElementById('categories-tbody').addEventListener('click', async (e) => {
    const editBtn = e.target.closest('button[data-edit]');
    if (editBtn) {
      const cat = categories.find((c) => Number(c.id) === Number(editBtn.dataset.edit));
      if (cat) openCategoryForm(cat);
      return;
    }
    const delBtn = e.target.closest('button[data-delete]');
    if (delBtn) {
      if (!confirm('Delete this category?')) return;
      try {
        await apiRequest(`/api/admin/categories/${delBtn.dataset.delete}`, { method: 'DELETE' });
        showToast('Category deleted', 'success');
        await load();
      } catch (err) {
        showToast(err.message, 'error');
      }
    }
  });

  document.getElementById('category-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const id = document.getElementById('cat-id').value;
    const payload = {
      title: document.getElementById('cat-title').value.trim(),
      slug: document.getElementById('cat-slug').value.trim(),
      description: document.getElementById('cat-desc').value.trim(),
      image_url: document.getElementById('cat-image').value.trim(),
      sort_order: Number.parseInt(document.getElementById('cat-order').value, 10) || 1,
      is_active: document.getElementById('cat-active').checked,
    };
    try {
      await apiRequest(id ? `/api/admin/categories/${id}` : '/api/admin/categories', {
        method: id ? 'PUT' : 'POST',
        body: payload,
      });
      showToast('Category saved', 'success');
      closeModal('category-modal');
      await load();
    } catch (err) {
      showToast(err.message, 'error');
    }
  });

  if (initialData) {
    categories = initialData.categories || [];
    render();
  } else {
    await load();
  }
}

boot();
