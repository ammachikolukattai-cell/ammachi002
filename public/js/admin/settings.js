import { apiRequest, escapeHtml, safeUrl, showToast } from '../api.js';
import { initAdminShell, uploadImageFile } from './common.js';

let navLinks = [];

function updateLogoPreview(customMessage) {
  const input = document.getElementById('set-logo');
  const preview = document.getElementById('set-logo-preview');
  const status = document.getElementById('set-logo-status');
  const clearBtn = document.getElementById('clear-logo-btn');
  const safe = safeUrl(input?.value?.trim() || '', '');

  if (safe) {
    preview.src = safe;
    preview.hidden = false;
    clearBtn.hidden = false;
    status.textContent = customMessage || 'Logo ready. Click "Save business settings" to publish on the storefront.';
  } else {
    preview.removeAttribute('src');
    preview.hidden = true;
    clearBtn.hidden = true;
    status.textContent = input?.value?.trim()
      ? 'Invalid logo URL. Use a PNG/JPG/WebP upload or valid https:// image link.'
      : 'No logo uploaded — showing text wordmark on storefront.';
  }
}

function renderNavEditor() {
  const container = document.getElementById('nav-links-editor');
  container.innerHTML = navLinks
    .map(
      (l, idx) => `
      <div style="display:grid;grid-template-columns:1fr 1fr 76px auto auto;gap:8px;align-items:center;padding:8px 0;border-bottom:1px solid var(--admin-border);" data-nav-row="${idx}">
        <input type="text" class="admin-input" data-nav-field="label" value="${escapeHtml(l.label)}" placeholder="Label" />
        <input type="text" class="admin-input" data-nav-field="href" value="${escapeHtml(l.href)}" placeholder="/menu.html" />
        <input type="number" class="admin-input" data-nav-field="sort_order" value="${l.sort_order ?? idx + 1}" />
        <label style="display:flex;align-items:center;gap:4px;white-space:nowrap;font-size:0.8rem;">
          <input type="checkbox" data-nav-field="is_active" ${Number(l.is_active) ? 'checked' : ''} /> On
        </label>
        <button type="button" class="btn-admin btn-admin-danger btn-admin-sm" data-nav-remove="${idx}">×</button>
      </div>`
    )
    .join('');
}

function readNavFromDom() {
  const rows = [];
  document.querySelectorAll('#nav-links-editor [data-nav-row]').forEach((row, idx) => {
    rows.push({
      label: row.querySelector('[data-nav-field="label"]').value.trim(),
      href: row.querySelector('[data-nav-field="href"]').value.trim(),
      sort_order: Number.parseInt(row.querySelector('[data-nav-field="sort_order"]').value, 10) || idx + 1,
      is_active: row.querySelector('[data-nav-field="is_active"]').checked,
    });
  });
  return rows;
}

async function boot() {
  const [session, data] = await Promise.all([
    initAdminShell('Settings & Navigation'),
    apiRequest('/api/admin/settings').catch(() => null),
  ]);
  if (!session || !data) return;

  const s = data.settings || {};
  navLinks = data.navLinks || [];

  document.getElementById('set-name').value = s.business_name || '';
  document.getElementById('set-tagline').value = s.tagline || '';
  document.getElementById('set-logo').value = s.logo_url || '';
  document.getElementById('set-min-order').value = s.min_order_amount || 200;
  document.getElementById('set-rate').value = s.delivery_rate_per_km || 12;
  document.getElementById('set-lat').value = s.shop_lat || 9.94717;
  document.getElementById('set-lng').value = s.shop_lng || 78.12956;
  document.getElementById('set-coords-label').value = s.shop_coordinates_label || '';
  document.getElementById('set-address').value = s.shop_address || '';
  document.getElementById('set-phone').value = s.contact_phone || '';
  document.getElementById('set-email').value = s.contact_email || '';
  document.getElementById('set-hours').value = s.opening_hours || '';
  document.getElementById('set-announce').value = s.announcement_text || '';

  updateLogoPreview(s.logo_url ? 'Active logo displayed on storefront.' : undefined);

  document.getElementById('set-logo').addEventListener('input', () => updateLogoPreview());
  document.getElementById('set-logo-preview').addEventListener('error', () => {
    const status = document.getElementById('set-logo-status');
    document.getElementById('set-logo-preview').hidden = true;
    status.textContent = 'Could not load this logo image. Please re-upload a JPG, PNG, or WebP.';
  });
  document.getElementById('clear-logo-btn').addEventListener('click', () => {
    document.getElementById('set-logo').value = '';
    document.getElementById('set-logo-file').value = '';
    updateLogoPreview();
  });
  document.getElementById('set-logo-file').addEventListener('change', async (e) => {
    await uploadImageFile(e.target, document.getElementById('set-logo'), { scope: 'logo' });
    updateLogoPreview('New logo uploaded — click "Save business settings" to apply on the storefront.');
  });

  renderNavEditor();

  document.getElementById('add-nav-row-btn').addEventListener('click', () => {
    navLinks = readNavFromDom();
    navLinks.push({ label: 'New link', href: '/menu.html', sort_order: navLinks.length + 1, is_active: 1 });
    renderNavEditor();
  });

  document.getElementById('nav-links-editor').addEventListener('click', (e) => {
    const btn = e.target.closest('button[data-nav-remove]');
    if (!btn) return;
    navLinks = readNavFromDom();
    navLinks.splice(Number(btn.dataset.navRemove), 1);
    renderNavEditor();
  });

  document.getElementById('settings-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    try {
      await apiRequest('/api/admin/settings', {
        method: 'PUT',
        body: {
          business_name: document.getElementById('set-name').value.trim(),
          tagline: document.getElementById('set-tagline').value.trim(),
          logo_url: document.getElementById('set-logo').value.trim(),
          min_order_amount: Number(document.getElementById('set-min-order').value),
          delivery_rate_per_km: Number(document.getElementById('set-rate').value),
          shop_lat: Number(document.getElementById('set-lat').value),
          shop_lng: Number(document.getElementById('set-lng').value),
          shop_coordinates_label: document.getElementById('set-coords-label').value.trim(),
          shop_address: document.getElementById('set-address').value.trim(),
          contact_phone: document.getElementById('set-phone').value.trim(),
          contact_email: document.getElementById('set-email').value.trim(),
          opening_hours: document.getElementById('set-hours').value.trim(),
          announcement_text: document.getElementById('set-announce').value.trim(),
        },
      });
      showToast('Business settings saved', 'success');
    } catch (err) {
      showToast(err.message, 'error');
    }
  });

  document.getElementById('nav-links-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    try {
      const res = await apiRequest('/api/admin/nav-links', {
        method: 'PUT',
        body: { navLinks: readNavFromDom() },
      });
      navLinks = res.navLinks || [];
      renderNavEditor();
      showToast('Header navigation updated', 'success');
    } catch (err) {
      showToast(err.message, 'error');
    }
  });
}

boot();
