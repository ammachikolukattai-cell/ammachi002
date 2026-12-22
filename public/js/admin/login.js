import { apiRequest, escapeHtml } from '../api.js';

const SESSION_CACHE_KEY = 'amk_admin_me';

function saveSession(data) {
  try {
    if (data && data.admin) sessionStorage.setItem(SESSION_CACHE_KEY, JSON.stringify(data));
  } catch {
    // ignore
  }
}

async function boot() {
  // Check if already logged in and status in parallel
  const [meRes, statusRes] = await Promise.all([
    apiRequest('/api/admin/auth/me').catch(() => null),
    apiRequest('/api/admin/auth/status').catch(() => null),
  ]);
  if (meRes?.admin) {
    saveSession(meRes);
    window.location.replace('/admin/dashboard.html');
    return;
  }

  const loginForm = document.getElementById('admin-login-form');
  const setupForm = document.getElementById('admin-setup-form');
  const subtitle = document.getElementById('admin-login-subtitle');
  const errBox = document.getElementById('admin-auth-error');

  if (statusRes?.needsSetup) {
    loginForm.hidden = true;
    setupForm.hidden = false;
    subtitle.textContent = 'First-time setup: choose your administrator password to secure this panel.';
    if (statusRes.defaultEmail) {
      document.getElementById('setup-email').value = statusRes.defaultEmail;
    }
  }

  loginForm?.addEventListener('submit', async (e) => {
    e.preventDefault();
    errBox.innerHTML = '';
    try {
      const res = await apiRequest('/api/admin/auth/login', {
        method: 'POST',
        body: {
          email: document.getElementById('login-email').value.trim(),
          password: document.getElementById('login-password').value,
        },
      });
      saveSession(res);
      window.location.href = '/admin/dashboard.html';
    } catch (err) {
      errBox.innerHTML = `<div class="alert alert-error" style="padding:10px 12px;border-radius:6px;background:#fee2e2;color:#991b1b;font-size:0.875rem;margin-bottom:12px;">${escapeHtml(err.message)}</div>`;
    }
  });

  setupForm?.addEventListener('submit', async (e) => {
    e.preventDefault();
    errBox.innerHTML = '';
    try {
      const res = await apiRequest('/api/admin/auth/setup', {
        method: 'POST',
        body: {
          name: document.getElementById('setup-name').value.trim(),
          email: document.getElementById('setup-email').value.trim(),
          password: document.getElementById('setup-password').value,
        },
      });
      saveSession(res);
      window.location.href = '/admin/dashboard.html';
    } catch (err) {
      errBox.innerHTML = `<div class="alert alert-error" style="padding:10px 12px;border-radius:6px;background:#fee2e2;color:#991b1b;font-size:0.875rem;margin-bottom:12px;">${escapeHtml(err.message)}</div>`;
    }
  });
}

boot();
