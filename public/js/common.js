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

  function renderDevCredit(containerEl, profile) {
    if (!containerEl || !profile) return;
    if (!profile.showPoweredBy) {
      containerEl.classList.add('hidden');
      return;
    }
    containerEl.classList.remove('hidden');
    const brandName = profile.footerBrand || 'MedStore Compliance Portal';

    const socials = [
      {
        key: 'devWhatsapp',
        cls: 'whatsapp',
        label: 'WhatsApp',
        href: profile.devWhatsapp || '',
        external: true,
        svg: '<svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M17.47 14.38c-.3-.15-1.76-.87-2.03-.97-.27-.1-.47-.15-.67.15-.2.3-.77.97-.94 1.17-.17.2-.35.22-.64.07-.3-.15-1.26-.46-2.39-1.48-.88-.79-1.48-1.76-1.65-2.06-.17-.3-.02-.46.13-.61.13-.13.3-.35.45-.52.15-.17.2-.3.3-.5.1-.2.05-.37-.02-.52-.07-.15-.67-1.61-.92-2.2-.24-.58-.49-.5-.67-.51h-.57c-.2 0-.52.07-.79.37-.27.3-1.04 1.02-1.04 2.48s1.07 2.88 1.21 3.07c.15.2 2.1 3.2 5.08 4.49.71.31 1.26.49 1.69.63.71.22 1.36.19 1.87.12.57-.09 1.76-.72 2.01-1.41.25-.7.25-1.29.17-1.42-.07-.12-.27-.2-.57-.35M12.05 21.8h-.01a9.87 9.87 0 0 1-5.03-1.38l-.36-.21-3.74.98 1-3.65-.24-.37a9.86 9.86 0 0 1-1.51-5.26c0-5.45 4.44-9.88 9.89-9.88 2.64 0 5.12 1.03 6.99 2.9a9.83 9.83 0 0 1 2.89 6.99c0 5.45-4.44 9.88-9.88 9.88m8.41-18.3A11.82 11.82 0 0 0 12.05 0C5.5 0 .16 5.33.16 11.89c0 2.1.55 4.14 1.59 5.95L.06 24l6.3-1.65a11.87 11.87 0 0 0 5.68 1.45h.01c6.55 0 11.89-5.33 11.89-11.89 0-3.18-1.24-6.16-3.48-8.41"/></svg>'
      },
      {
        key: 'devEmail',
        cls: 'gmail',
        label: 'Gmail',
        href: profile.devEmail ? `mailto:${profile.devEmail}` : '',
        external: false,
        svg: '<svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M24 5.457v13.909c0 .904-.732 1.636-1.636 1.636h-3.819V11.73L12 16.64l-6.545-4.91v9.273H1.636A1.636 1.636 0 0 1 0 19.366V5.457c0-2.023 2.309-3.178 3.927-1.964L5.455 4.64 12 9.548l6.545-4.91 1.528-1.145C21.69 2.28 24 3.434 24 5.457z"/></svg>'
      },
      {
        key: 'devLinkedin',
        cls: 'linkedin',
        label: 'LinkedIn',
        href: profile.devLinkedin || '',
        external: true,
        svg: '<svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M20.447 20.452h-3.554v-5.569c0-1.328-.027-3.037-1.852-3.037-1.853 0-2.136 1.445-2.136 2.939v5.667H9.351V9h3.414v1.561h.046c.477-.9 1.637-1.85 3.37-1.85 3.601 0 4.267 2.37 4.267 5.455v6.286zM5.337 7.433a2.062 2.062 0 1 1 0-4.125 2.062 2.062 0 0 1 0 4.125zM6.898 20.452H3.775V9h3.123v11.452zM22.225 0H1.771C.792 0 0 .774 0 1.729v20.542C0 23.227.792 24 1.771 24h20.451C23.2 24 24 23.227 24 22.271V1.729C24 .774 23.2 0 22.222 0h.003z"/></svg>'
      },
      {
        key: 'devGithub',
        cls: 'github',
        label: 'GitHub',
        href: profile.devGithub || '',
        external: true,
        svg: '<svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M12 .297c-6.63 0-12 5.373-12 12 0 5.303 3.438 9.8 8.205 11.385.6.113.82-.258.82-.577 0-.285-.01-1.04-.015-2.04-3.338.724-4.042-1.61-4.042-1.61C4.422 18.07 3.633 17.7 3.633 17.7c-1.087-.744.084-.729.084-.729 1.205.084 1.838 1.236 1.838 1.236 1.07 1.835 2.809 1.305 3.495.998.108-.776.417-1.305.76-1.605-2.665-.3-5.466-1.332-5.466-5.93 0-1.31.465-2.38 1.235-3.22-.135-.303-.54-1.523.105-3.176 0 0 1.005-.322 3.3 1.23.96-.267 1.98-.399 3-.405 1.02.006 2.04.138 3 .405 2.28-1.552 3.285-1.23 3.285-1.23.645 1.653.24 2.873.12 3.176.765.84 1.23 1.91 1.23 3.22 0 4.61-2.805 5.625-5.475 5.92.42.36.81 1.096.81 2.22 0 1.606-.015 2.896-.015 3.286 0 .315.21.69.825.57C20.565 22.092 24 17.592 24 12.297c0-6.627-5.373-12-12-12"/></svg>'
      },
      {
        key: 'devInstagram',
        cls: 'instagram',
        label: 'Instagram',
        href: profile.devInstagram || '',
        external: true,
        svg: '<svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M12 2.163c3.204 0 3.584.012 4.85.07 3.252.148 4.771 1.691 4.919 4.919.058 1.265.069 1.645.069 4.849 0 3.205-.012 3.584-.069 4.849-.149 3.225-1.664 4.771-4.919 4.919-1.266.058-1.644.07-4.85.07-3.204 0-3.584-.012-4.849-.07-3.26-.149-4.771-1.699-4.919-4.92-.058-1.265-.07-1.644-.07-4.849 0-3.204.013-3.583.07-4.849.149-3.227 1.664-4.771 4.919-4.919 1.266-.057 1.645-.069 4.849-.069zM12 0C8.741 0 8.333.014 7.053.072 2.695.272.273 2.69.073 7.052.014 8.333 0 8.741 0 12c0 3.259.014 3.668.072 4.948.2 4.358 2.618 6.78 6.98 6.98C8.333 23.986 8.741 24 12 24c3.259 0 3.668-.014 4.948-.072 4.354-.2 6.782-2.618 6.979-6.98.059-1.28.073-1.689.073-4.948 0-3.259-.014-3.667-.072-4.947-.196-4.354-2.617-6.78-6.979-6.98C15.668.014 15.259 0 12 0zm0 5.838a6.162 6.162 0 1 0 0 12.324 6.162 6.162 0 0 0 0-12.324zM12 16a4 4 0 1 1 0-8 4 4 0 0 1 0 8zm6.406-11.845a1.44 1.44 0 1 0 0 2.881 1.44 1.44 0 0 0 0-2.881z"/></svg>'
      },
      {
        key: 'devWebsite',
        cls: 'website',
        label: 'Website',
        href: profile.devWebsite || '',
        external: true,
        svg: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="10"/><path d="M2 12h20"/><path d="M12 2a15.3 15.3 0 0 1 4 10 15.3 15.3 0 0 1-4 10 15.3 15.3 0 0 1-4-10 15.3 15.3 0 0 1 4-10z"/></svg>'
      }
    ].filter((s) => Boolean(s.href));

    const iconsHtml = socials.length > 0
      ? `<div class="dev-socials">${socials.map((s) => `
          <a href="${escapeHtml(s.href)}"
             class="dev-social-link ${s.cls}"
             title="${escapeHtml(s.label)}"
             aria-label="${escapeHtml(s.label)}"
             ${s.external ? 'target="_blank" rel="noopener noreferrer"' : ''}>${s.svg}</a>
        `).join('')}</div>`
      : '';

    containerEl.innerHTML = `
      <span class="dev-credit-text">Developed By <strong>${escapeHtml(brandName)}</strong></span>
      ${iconsHtml}
    `;
  }

  window.MedStore = {
    applyTheme,
    escapeHtml,
    getInitials,
    formatBytes,
    formatDate,
    renderBrandMark,
    renderDevCredit,
    setGlobalLoading,
    setButtonLoading,
    attachImageFallback,
    showToast,
    copyText,
    apiFetch
  };
})();
