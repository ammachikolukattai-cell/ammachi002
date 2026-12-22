import { apiRequest, escapeHtml, formatINR, showToast } from '../api.js';
import { initAdminShell, openModal, closeModal, wireModalDismiss, uploadImageFile } from './common.js';

let offers = [];

function render() {
  const tbody = document.getElementById('offers-tbody');
  tbody.innerHTML = offers
    .map(
      (o) => `<tr>
        <td><strong style="font-family:'IBM Plex Mono',monospace;">${escapeHtml(o.code)}</strong></td>
        <td><strong>${escapeHtml(o.title)}</strong><div style="font-size:0.78rem;color:var(--admin-muted);">${escapeHtml(o.description)}</div></td>
        <td>${o.discount_type === 'percentage' ? `${o.discount_value}%` : formatINR(o.discount_value)}</td>
        <td class="num">${formatINR(o.min_order_amount)}</td>
        <td>${escapeHtml(String(o.valid_from).slice(0, 10))} → ${escapeHtml(String(o.valid_until).slice(0, 10))}</td>
        <td><span class="status-label ${Number(o.is_active) ? 'status-active' : 'status-inactive'}">${Number(o.is_active) ? 'Active' : 'Inactive'}</span></td>
        <td style="white-space:nowrap;">
          <button type="button" class="btn-admin btn-admin-sm" data-edit="${o.id}">Edit</button>
          <button type="button" class="btn-admin btn-admin-danger btn-admin-sm" data-delete="${o.id}">Delete</button>
        </td>
      </tr>`
    )
    .join('');
}

function openOfferForm(o = null) {
  document.getElementById('offer-modal-title').textContent = o ? 'Edit offer' : 'Add offer';
  document.getElementById('offer-id').value = o ? o.id : '';
  document.getElementById('offer-code').value = o ? o.code : '';
  document.getElementById('offer-title').value = o ? o.title : '';
  document.getElementById('offer-type').value = o ? o.discount_type : 'percentage';
  document.getElementById('offer-value').value = o ? o.discount_value : 10;
  document.getElementById('offer-min').value = o ? o.min_order_amount : 200;
  document.getElementById('offer-max').value = o && o.max_discount_amount ? o.max_discount_amount : '';
  document.getElementById('offer-from').value = o ? String(o.valid_from).slice(0, 10) : new Date().toISOString().slice(0, 10);
  document.getElementById('offer-until').value = o ? String(o.valid_until).slice(0, 10) : '2027-12-31';
  document.getElementById('offer-image').value = o ? o.image_url : '';
  document.getElementById('offer-desc').value = o ? o.description : '';
  document.getElementById('offer-active').checked = o ? Number(o.is_active) === 1 : true;
  openModal('offer-modal');
}

async function load() {
  const data = await apiRequest('/api/admin/offers');
  offers = data.offers || [];
  render();
}

async function boot() {
  const [session, initialData] = await Promise.all([
    initAdminShell('Offers'),
    apiRequest('/api/admin/offers').catch(() => null),
  ]);
  if (!session) return;
  wireModalDismiss('offer-modal');

  document.getElementById('add-offer-btn').addEventListener('click', () => openOfferForm());
  document.getElementById('offer-file').addEventListener('change', (e) =>
    uploadImageFile(e.target, document.getElementById('offer-image'))
  );

  document.getElementById('offers-tbody').addEventListener('click', async (e) => {
    const editBtn = e.target.closest('button[data-edit]');
    if (editBtn) {
      const o = offers.find((x) => Number(x.id) === Number(editBtn.dataset.edit));
      if (o) openOfferForm(o);
      return;
    }
    const delBtn = e.target.closest('button[data-delete]');
    if (delBtn) {
      if (!confirm('Delete this offer?')) return;
      try {
        await apiRequest(`/api/admin/offers/${delBtn.dataset.delete}`, { method: 'DELETE' });
        showToast('Offer deleted', 'success');
        await load();
      } catch (err) {
        showToast(err.message, 'error');
      }
    }
  });

  document.getElementById('offer-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const id = document.getElementById('offer-id').value;
    const payload = {
      code: document.getElementById('offer-code').value.trim().toUpperCase(),
      title: document.getElementById('offer-title').value.trim(),
      discount_type: document.getElementById('offer-type').value,
      discount_value: Number(document.getElementById('offer-value').value),
      min_order_amount: Number(document.getElementById('offer-min').value),
      max_discount_amount: document.getElementById('offer-max').value ? Number(document.getElementById('offer-max').value) : null,
      valid_from: document.getElementById('offer-from').value,
      valid_until: document.getElementById('offer-until').value,
      image_url: document.getElementById('offer-image').value.trim(),
      description: document.getElementById('offer-desc').value.trim(),
      is_active: document.getElementById('offer-active').checked,
    };
    try {
      await apiRequest(id ? `/api/admin/offers/${id}` : '/api/admin/offers', {
        method: id ? 'PUT' : 'POST',
        body: payload,
      });
      showToast('Offer saved', 'success');
      closeModal('offer-modal');
      await load();
    } catch (err) {
      showToast(err.message, 'error');
    }
  });

  if (initialData) {
    offers = initialData.offers || [];
    render();
  } else {
    await load();
  }
}

boot();
