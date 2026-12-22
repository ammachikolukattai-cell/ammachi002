import { apiRequest, escapeHtml, showToast } from './api.js';
import { initSiteChrome } from './header.js';

async function boot() {
  const { user } = await initSiteChrome();
  if (user && (location.pathname.endsWith('login.html') || location.pathname.endsWith('signup.html'))) {
    window.location.replace('/account.html');
    return;
  }

  // Login form
  document.getElementById('login-form')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    const errBox = document.getElementById('auth-error');
    errBox.innerHTML = '';
    const btn = e.target.querySelector('button[type="submit"]');
    btn.disabled = true;
    try {
      await apiRequest('/api/auth/login', {
        method: 'POST',
        body: {
          identifier: document.getElementById('login-identifier').value.trim(),
          password: document.getElementById('login-password').value,
        },
      });
      const next = new URLSearchParams(window.location.search).get('next');
      window.location.href = next && next.startsWith('/') ? next : '/account.html';
    } catch (err) {
      errBox.innerHTML = `<div class="alert alert-error">${escapeHtml(err.message)}</div>`;
      btn.disabled = false;
    }
  });

  // Signup form
  document.getElementById('signup-form')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    const errBox = document.getElementById('auth-error');
    errBox.innerHTML = '';
    const btn = e.target.querySelector('button[type="submit"]');
    btn.disabled = true;
    try {
      await apiRequest('/api/auth/signup', {
        method: 'POST',
        body: {
          name: document.getElementById('signup-name').value.trim(),
          phone: document.getElementById('signup-phone').value.trim(),
          email: document.getElementById('signup-email').value.trim(),
          password: document.getElementById('signup-password').value,
        },
      });
      window.location.href = '/account.html';
    } catch (err) {
      errBox.innerHTML = `<div class="alert alert-error">${escapeHtml(err.message)}</div>`;
      btn.disabled = false;
    }
  });

  // Forgot Password toggle & flows
  const forgotToggle = document.getElementById('forgot-toggle');
  const forgotPanel = document.getElementById('forgot-panel');
  forgotToggle?.addEventListener('click', () => {
    forgotPanel.hidden = !forgotPanel.hidden;
  });

  document.getElementById('forgot-request-form')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    const msgEl = document.getElementById('forgot-msg');
    msgEl.innerHTML = '';
    const identifier = document.getElementById('forgot-identifier').value.trim();
    try {
      const res = await apiRequest('/api/auth/forgot-password', {
        method: 'POST',
        body: { identifier },
      });
      const previewNote = res.previewResetCode
        ? `<br/><strong>Preview reset code:</strong> <span class="mono">${escapeHtml(res.previewResetCode)}</span>`
        : '';
      msgEl.innerHTML = `<div class="alert alert-info">${escapeHtml(res.message)}${previewNote}</div>`;
      document.getElementById('reset-identifier').value = identifier;
      document.getElementById('forgot-reset-form').hidden = false;
    } catch (err) {
      msgEl.innerHTML = `<div class="alert alert-error">${escapeHtml(err.message)}</div>`;
    }
  });

  document.getElementById('forgot-reset-form')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    const msgEl = document.getElementById('forgot-msg');
    try {
      const res = await apiRequest('/api/auth/reset-password', {
        method: 'POST',
        body: {
          identifier: document.getElementById('reset-identifier').value.trim(),
          code: document.getElementById('reset-code').value.trim(),
          newPassword: document.getElementById('reset-new-password').value,
        },
      });
      showToast(res.message, 'success');
      msgEl.innerHTML = `<div class="alert alert-success">${escapeHtml(res.message)}</div>`;
      document.getElementById('forgot-reset-form').hidden = true;
    } catch (err) {
      msgEl.innerHTML = `<div class="alert alert-error">${escapeHtml(err.message)}</div>`;
    }
  });
}

boot();
