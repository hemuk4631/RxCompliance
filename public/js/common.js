/* Shared frontend utilities for MedStore White-Label Compliance Portal */

(function initMedStoreCommon() {
  function hexToRgb(hex) {
    const clean = String(hex || '').replace('#', '');
    if (!/^[0-9a-fA-F]{6}$/.test(clean)) return { r: 15, g: 107, b: 93 };
    return {
      r: parseInt(clean.slice(0, 2), 16),
      g: parseInt(clean.slice(2, 4), 16),
      b: parseInt(clean.slice(4, 6), 16)
    };
  }

  function rgbToHex(r, g, b) {
    const clamp = (n) => Math.max(0, Math.min(255, Math.round(n)));
    return (
      '#' +
      [clamp(r), clamp(g), clamp(b)]
        .map((n) => n.toString(16).padStart(2, '0'))
        .join('')
    ).toUpperCase();
  }

  function mix(rgb, target, amount) {
    return {
      r: rgb.r + (target.r - rgb.r) * amount,
      g: rgb.g + (target.g - rgb.g) * amount,
      b: rgb.b + (target.b - rgb.b) * amount
    };
  }

  function applyTheme(hexColor) {
    const valid = /^#[0-9a-fA-F]{6}$/.test(String(hexColor || '').trim())
      ? hexColor.trim().toUpperCase()
      : '#0F6B5D';
    const base = hexToRgb(valid);
    const dark = mix(base, { r: 0, g: 0, b: 0 }, 0.28);
    const soft = mix(base, { r: 255, g: 255, b: 255 }, 0.90);
    const softHover = mix(base, { r: 255, g: 255, b: 255 }, 0.82);
    const border = mix(base, { r: 255, g: 255, b: 255 }, 0.68);

    const root = document.documentElement.style;
    root.setProperty('--accent', valid);
    root.setProperty('--accent-dark', rgbToHex(dark.r, dark.g, dark.b));
    root.setProperty('--accent-soft', rgbToHex(soft.r, soft.g, soft.b));
    root.setProperty('--accent-soft-hover', rgbToHex(softHover.r, softHover.g, softHover.b));
    root.setProperty('--accent-border', rgbToHex(border.r, border.g, border.b));
    root.setProperty('--accent-ring', `rgba(${base.r}, ${base.g}, ${base.b}, 0.22)`);

    const metaTheme = document.querySelector('meta[name="theme-color"]');
    if (metaTheme) metaTheme.setAttribute('content', valid);
  }

  function escapeHtml(str) {
    return String(str ?? '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function getInitials(name, fallback = 'MS') {
    const parts = String(name || '')
      .trim()
      .split(/\s+/)
      .filter(Boolean);
    if (parts.length === 0) return fallback;
    if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
    return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase();
  }

  function formatBytes(bytes) {
    const n = Number(bytes || 0);
    if (n <= 0) return '0 KB';
    if (n < 1024) return `${n} B`;
    if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KB`;
    return `${(n / (1024 * 1024)).toFixed(2)} MB`;
  }

  function formatDate(dateStr) {
    if (!dateStr) return '—';
    const normalized = dateStr.includes('T') || dateStr.includes(' ')
      ? dateStr.replace(' ', 'T') + (dateStr.endsWith('Z') ? '' : 'Z')
      : `${dateStr}T00:00:00`;
    const d = new Date(normalized);
    if (Number.isNaN(d.getTime())) return dateStr;
    return d.toLocaleDateString('en-IN', {
      day: '2-digit',
      month: 'short',
      year: 'numeric'
    });
  }

  let activeRequests = 0;

  function ensureProgressBar() {
    let bar = document.getElementById('globalProgressBar');
    if (!bar && document.body) {
      bar = document.createElement('div');
      bar.id = 'globalProgressBar';
      bar.className = 'top-progress';
      bar.setAttribute('aria-hidden', 'true');
      document.body.prepend(bar);
    }
    return bar;
  }

  function setGlobalLoading(delta) {
    activeRequests = Math.max(0, activeRequests + delta);
    const bar = ensureProgressBar();
    if (!bar) return;
    bar.classList.toggle('active', activeRequests > 0);
  }

  function setButtonLoading(btn, isLoading, loadingText) {
    if (!btn) return;
    if (isLoading) {
      if (btn.dataset.origHtml === undefined) {
        btn.dataset.origHtml = btn.innerHTML;
      }
      btn.disabled = true;
      btn.classList.add('is-loading');
      btn.setAttribute('aria-busy', 'true');
      const label = loadingText ? `<span>${escapeHtml(loadingText)}</span>` : '';
      btn.innerHTML = `<span class="spinner" aria-hidden="true"></span>${label}`;
    } else {
      btn.disabled = false;
      btn.classList.remove('is-loading');
      btn.removeAttribute('aria-busy');
      if (btn.dataset.origHtml !== undefined) {
        btn.innerHTML = btn.dataset.origHtml;
        delete btn.dataset.origHtml;
      }
    }
  }

  function attachImageFallback(img, onFail) {
    if (!img) return;
    img.addEventListener('error', () => {
      if (typeof onFail === 'function') onFail();
    }, { once: true });
  }

  function renderBrandMark(el, profile) {
    if (!el || !profile) return;
    const initials = getInitials(profile.shopName, 'RX');
    if (profile.logoPhotoUrl) {
      const img = document.createElement('img');
      img.src = profile.logoPhotoUrl;
      img.alt = profile.shopName || 'Store logo';
      attachImageFallback(img, () => {
        el.textContent = initials;
      });
      el.innerHTML = '';
      el.appendChild(img);
    } else {
      el.textContent = initials;
    }
  }

  function ensureToastContainer() {
    let container = document.querySelector('.toast-container');
    if (!container) {
      container = document.createElement('div');
      container.className = 'toast-container';
      document.body.appendChild(container);
    }
    return container;
  }

  function showToast(message, type = 'default') {
    const container = ensureToastContainer();
    const toast = document.createElement('div');
    toast.className = `toast ${type}`;
    toast.textContent = message;
    container.appendChild(toast);
    setTimeout(() => {
      toast.style.opacity = '0';
      toast.style.transition = 'opacity 0.2s ease';
      setTimeout(() => toast.remove(), 220);
    }, 3000);
  }

  async function copyText(text, label = 'Value') {
    try {
      await navigator.clipboard.writeText(text);
      showToast(`${label} copied to clipboard`, 'success');
    } catch {
      const ta = document.createElement('textarea');
      ta.value = text;
      ta.style.position = 'fixed';
      ta.style.opacity = '0';
      document.body.appendChild(ta);
      ta.select();
      try {
        document.execCommand('copy');
        showToast(`${label} copied to clipboard`, 'success');
      } catch {
        showToast('Could not copy automatically', 'error');
      }
      ta.remove();
    }
  }

  async function apiFetch(url, options = {}) {
    const opts = {
      credentials: 'same-origin',
      ...options
    };
    const isFormData = opts.body instanceof FormData;
    if (!isFormData && opts.body && typeof opts.body === 'object') {
      opts.headers = {
        'Content-Type': 'application/json',
        ...(opts.headers || {})
      };
      opts.body = JSON.stringify(opts.body);
    }
    setGlobalLoading(1);
    try {
      const res = await fetch(url, opts);
      let data = null;
      const contentType = res.headers.get('content-type') || '';
      if (contentType.includes('application/json')) {
        data = await res.json();
      } else {
        data = { text: await res.text() };
      }
      if (!res.ok) {
        const err = new Error(data?.error || `Request failed (${res.status})`);
        err.status = res.status;
        err.data = data;
        throw err;
      }
      return data;
    } finally {
      setGlobalLoading(-1);
    }
  }

  window.MedStore = {
    applyTheme,
    escapeHtml,
    getInitials,
    formatBytes,
    formatDate,
    renderBrandMark,
    setGlobalLoading,
    setButtonLoading,
    attachImageFallback,
    showToast,
    copyText,
    apiFetch
  };
})();
