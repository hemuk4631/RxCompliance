/* White-Label Admin Portal Logic (/admin) */

(async function initAdminPortal() {
  const { applyTheme, escapeHtml, formatBytes, formatDate, renderBrandMark, showToast, apiFetch } = window.MedStore;

  let state = {
    admin: null,
    uploadMode: 'local',
    storageLabel: 'Local Server Disk',
    profile: null,
    themePresets: [],
    stockDocuments: [],
    ptrDocuments: [],
    stats: null
  };

  async function verifyPdfMagicBytes(file) {
    const slice = await file.slice(0, 16).arrayBuffer();
    const text = new TextDecoder('latin1').decode(new Uint8Array(slice));
    return text.includes('%PDF-');
  }

  async function detectImageMagicMime(file) {
    const slice = new Uint8Array(await file.slice(0, 16).arrayBuffer());
    if (slice.length >= 4 && slice[0] === 0x89 && slice[1] === 0x50 && slice[2] === 0x4e && slice[3] === 0x47) {
      return 'image/png';
    }
    if (slice.length >= 3 && slice[0] === 0xff && slice[1] === 0xd8 && slice[2] === 0xff) {
      return 'image/jpeg';
    }
    if (slice.length >= 12) {
      const dec = new TextDecoder('ascii');
      if (dec.decode(slice.subarray(0, 4)) === 'RIFF' && dec.decode(slice.subarray(8, 12)) === 'WEBP') {
        return 'image/webp';
      }
    }
    return null;
  }

  async function uploadDirectToBlob(kind, file, contentType, onProgress) {
    if (!window.VercelBlobClient || typeof window.VercelBlobClient.put !== 'function') {
      throw new Error('Cloud uploader failed to load. Please refresh the page.');
    }
    const { token, pathname, contentType: resolvedType } = await apiFetch('/api/admin/blob/client-token', {
      method: 'POST',
      body: {
        kind,
        filename: file.name,
        contentType,
        size: file.size
      }
    });
    const result = await window.VercelBlobClient.put(pathname, file, {
      access: 'public',
      token,
      contentType: resolvedType || contentType,
      multipart: file.size > 4 * 1024 * 1024,
      onUploadProgress: onProgress
    });
    return { url: result.url, contentType: resolvedType || contentType };
  }

  let selectedPdfFile = null;

  const loginView = document.getElementById('loginView');
  const dashboardView = document.getElementById('dashboardView');
  const logoutBtn = document.getElementById('logoutBtn');

  // ---------- Tab Navigation ----------
  function activateTab(tabName) {
    document.querySelectorAll('.admin-tab-btn').forEach((btn) => {
      btn.classList.toggle('active', btn.dataset.tab === tabName);
    });
    document.querySelectorAll('.admin-panel').forEach((panel) => {
      panel.classList.toggle('hidden', panel.dataset.panel !== tabName);
    });
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  document.querySelectorAll('.admin-tab-btn').forEach((btn) => {
    btn.addEventListener('click', () => activateTab(btn.dataset.tab));
  });

  document.querySelectorAll('[data-goto-tab]').forEach((btn) => {
    btn.addEventListener('click', () => activateTab(btn.dataset.gotoTab));
  });

  // Set default date in upload form
  const pdfDateInput = document.getElementById('pdfDate');
  if (pdfDateInput) {
    pdfDateInput.value = new Date().toISOString().slice(0, 10);
  }

  // ---------- Render Helpers ----------
  function syncBrandingHeader(profile) {
    if (!profile) return;
    applyTheme(profile.themeColor);
    renderBrandMark(document.getElementById('navBrandMark'), profile);
    document.getElementById('navShopName').textContent = profile.shopName || 'Medical Store';
    document.title = `Admin — ${profile.shopName || 'Medical Store'}`;
  }

  function renderPhotoBox(boxId, removeBtnId, photoUrl, emptyText) {
    const box = document.getElementById(boxId);
    const removeBtn = document.getElementById(removeBtnId);
    if (photoUrl) {
      box.innerHTML = `<img src="${escapeHtml(photoUrl)}" alt="${escapeHtml(emptyText)}" />`;
      removeBtn.classList.remove('hidden');
    } else {
      box.textContent = emptyText;
      removeBtn.classList.add('hidden');
    }
  }

  function renderChecklist() {
    const p = state.profile;
    const items = [
      { code: 'A1', label: 'Name of Shop', ok: Boolean(p.shopName) },
      { code: 'A2', label: 'Shop Address', ok: Boolean(p.address) },
      { code: 'A3', label: 'Contact No.', ok: Boolean(p.contactNo) },
      { code: 'B1', label: 'Owner / License Holder Name', ok: Boolean(p.ownerName) },
      { code: 'B2', label: 'Drug Licence No.', ok: Boolean(p.drugLicenseNo) },
      { code: 'B3', label: "Owner's Photo", ok: Boolean(p.ownerPhotoUrl) },
      { code: 'C1', label: 'Pharmacist Name', ok: Boolean(p.pharmacistName) },
      { code: 'C2', label: 'Pharmacist Registration No.', ok: Boolean(p.pharmacistRegNo) },
      { code: 'C3', label: "Pharmacist's Photo", ok: Boolean(p.pharmacistPhotoUrl) },
      { code: 'D1', label: 'Stock Details PDF', ok: state.stockDocuments.length > 0 },
      { code: 'D2', label: 'PTR & PTC Details PDF', ok: state.ptrDocuments.length > 0 }
    ];

    const wrap = document.getElementById('readinessChecklist');
    wrap.innerHTML = items.map((item) => `
      <div class="check-item">
        <span><span class="tag">${item.code}</span>${escapeHtml(item.label)}</span>
        <span class="check-pill ${item.ok ? 'ok' : 'missing'}">${item.ok ? 'Ready' : 'Pending'}</span>
      </div>
    `).join('');
  }

  function renderDocsTable(containerId, docs) {
    const container = document.getElementById(containerId);
    if (!docs || docs.length === 0) {
      container.innerHTML = '<div class="form-hint" style="padding: 12px 0;">No PDF files uploaded yet. Use the form above to upload your first PDF.</div>';
      return;
    }

    const rows = docs.map((doc) => `
      <tr>
        <td>
          <div style="font-weight: 700; color: var(--ink);">${escapeHtml(doc.title)}</div>
          <div class="form-hint">${escapeHtml(doc.originalFilename)}${doc.description ? ` — ${escapeHtml(doc.description)}` : ''}</div>
        </td>
        <td style="white-space: nowrap;">${escapeHtml(formatDate(doc.documentDate || doc.createdAt))}</td>
        <td style="white-space: nowrap;">${escapeHtml(formatBytes(doc.fileSize))}</td>
        <td style="white-space: nowrap;">
          ${doc.isFeatured
            ? '<span class="status-badge live">Primary / Latest</span>'
            : '<span class="status-badge" style="background: var(--bg); color: var(--ink-muted);">Archived</span>'}
        </td>
        <td>
          <div class="table-actions">
            <a href="${escapeHtml(doc.viewUrl)}" target="_blank" rel="noopener noreferrer" class="btn btn-secondary btn-sm">View</a>
            <a href="${escapeHtml(doc.downloadUrl)}" download class="btn btn-soft btn-sm">Download</a>
            ${!doc.isFeatured
              ? `<button type="button" class="btn btn-secondary btn-sm" data-feature-id="${doc.id}">Make Primary</button>`
              : ''}
            <button type="button" class="btn btn-danger btn-sm" data-delete-id="${doc.id}" data-doc-title="${escapeHtml(doc.title)}">Delete</button>
          </div>
        </td>
      </tr>
    `).join('');

    container.innerHTML = `
      <div class="doc-table-wrap">
        <table class="doc-table">
          <thead>
            <tr>
              <th>Document</th>
              <th>Date</th>
              <th>Size</th>
              <th>Status</th>
              <th style="text-align: right;">Actions</th>
            </tr>
          </thead>
          <tbody>${rows}</tbody>
        </table>
      </div>
    `;

    container.querySelectorAll('[data-feature-id]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        try {
          await apiFetch(`/api/admin/documents/${btn.dataset.featureId}`, {
            method: 'PATCH',
            body: { isFeatured: true }
          });
          showToast('Updated primary PDF shown on home page', 'success');
          await loadDashboard();
        } catch (err) {
          showToast(err.message, 'error');
        }
      });
    });

    container.querySelectorAll('[data-delete-id]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const title = btn.dataset.docTitle || 'this PDF';
        if (!window.confirm(`Delete "${title}" permanently?`)) return;
        try {
          await apiFetch(`/api/admin/documents/${btn.dataset.deleteId}`, { method: 'DELETE' });
          showToast('PDF deleted successfully', 'success');
          await loadDashboard();
        } catch (err) {
          showToast(err.message, 'error');
        }
      });
    });
  }

  function renderThemeSwatches(currentColor) {
    const wrap = document.getElementById('themeSwatches');
    wrap.innerHTML = '';
    const upper = String(currentColor || '#0F6B5D').toUpperCase();
    for (const preset of state.themePresets) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = `swatch-btn ${preset.color.toUpperCase() === upper ? 'active' : ''}`;
      btn.innerHTML = `
        <span class="swatch-dot" style="background: ${escapeHtml(preset.color)};"></span>
        <span>${escapeHtml(preset.name)}</span>
      `;
      btn.addEventListener('click', () => {
        document.getElementById('customColorPicker').value = preset.color;
        document.getElementById('customColorHex').value = preset.color;
        applyTheme(preset.color);
        renderThemeSwatches(preset.color);
      });
      wrap.appendChild(btn);
    }
  }

  function populateDashboard() {
    const p = state.profile;
    syncBrandingHeader(p);

    // Security banner
    document.getElementById('defaultPassBanner').classList.toggle('hidden', !state.admin.mustChangePassword);

    // Stats
    document.getElementById('statStockCount').textContent = String(state.stats.stockCount);
    document.getElementById('statPtrCount').textContent = String(state.stats.ptrCount);
    document.getElementById('statStorage').textContent = formatBytes(state.stats.totalPdfBytes);
    document.getElementById('statStorageLabel').textContent = state.storageLabel || 'Saved on server disk';
    document.getElementById('statDbEngine').textContent =
      state.stats.engine === 'Neon PostgreSQL' ? 'Neon PG' : 'SQLite';
    document.getElementById('statDbSize').textContent =
      state.stats.dbFileSize > 0
        ? `${state.stats.dbPath} (${formatBytes(state.stats.dbFileSize)})`
        : state.stats.dbPath;

    renderChecklist();

    // Shop details form (A1-A3)
    document.getElementById('shopNameInput').value = p.shopName || '';
    document.getElementById('shopTaglineInput').value = p.tagline || '';
    document.getElementById('shopAddressInput').value = p.address || '';
    document.getElementById('shopContactInput').value = p.contactNo || '';
    document.getElementById('shopEmailInput').value = p.email || '';
    document.getElementById('shopHoursInput').value = p.openingHours || '';
    document.getElementById('shopMapsInput').value = p.mapsUrl || '';

    // People form (B1-B2, C1-C2)
    document.getElementById('ownerNameInput').value = p.ownerName || '';
    document.getElementById('drugLicenseInput').value = p.drugLicenseNo || '';
    document.getElementById('pharmacistNameInput').value = p.pharmacistName || '';
    document.getElementById('pharmacistRegInput').value = p.pharmacistRegNo || '';

    // Photos (Logo, B3, C3)
    renderPhotoBox('logoPreviewBox', 'removeLogoBtn', p.logoPhotoUrl, 'No Logo');
    renderPhotoBox('ownerPhotoPreview', 'removeOwnerPhotoBtn', p.ownerPhotoUrl, 'No Photo');
    renderPhotoBox('pharmacistPhotoPreview', 'removePharmacistPhotoBtn', p.pharmacistPhotoUrl, 'No Photo');
    document.getElementById('copyPhotoBtn').classList.toggle('hidden', !p.ownerPhotoUrl);

    // PDF tables
    renderDocsTable('stockDocsTableWrap', state.stockDocuments);
    renderDocsTable('ptrDocsTableWrap', state.ptrDocuments);

    // White-label branding settings
    const color = p.themeColor || '#0F6B5D';
    document.getElementById('customColorPicker').value = color;
    document.getElementById('customColorHex').value = color;
    renderThemeSwatches(color);
    document.getElementById('stockLabelInput').value = p.stockSectionLabel || 'Stock Details';
    document.getElementById('stockNoteInput').value = p.stockSectionNote || '';
    document.getElementById('ptrLabelInput').value = p.ptrSectionLabel || 'PTR & PTC Details';
    document.getElementById('ptrNoteInput').value = p.ptrSectionNote || '';
    document.getElementById('footerBrandInput').value = p.footerBrand || 'MedStore Compliance Portal';
    document.getElementById('showPoweredByInput').checked = Boolean(p.showPoweredBy);

    // Security form
    document.getElementById('newUsernameInput').value = state.admin.username || 'admin';
  }

  function collectProfilePayload(overrides = {}) {
    const p = state.profile;
    return {
      shopName: p.shopName,
      tagline: p.tagline,
      address: p.address,
      contactNo: p.contactNo,
      email: p.email,
      openingHours: p.openingHours,
      mapsUrl: p.mapsUrl,
      ownerName: p.ownerName,
      drugLicenseNo: p.drugLicenseNo,
      pharmacistName: p.pharmacistName,
      pharmacistRegNo: p.pharmacistRegNo,
      stockSectionLabel: p.stockSectionLabel,
      stockSectionNote: p.stockSectionNote,
      ptrSectionLabel: p.ptrSectionLabel,
      ptrSectionNote: p.ptrSectionNote,
      themeColor: p.themeColor,
      footerBrand: p.footerBrand,
      showPoweredBy: p.showPoweredBy,
      ...overrides
    };
  }

  async function loadDashboard() {
    const data = await apiFetch('/api/admin/dashboard');
    state = data;
    loginView.classList.add('hidden');
    dashboardView.classList.remove('hidden');
    logoutBtn.classList.remove('hidden');
    populateDashboard();
  }

  // ---------- Auth Flows ----------
  document.getElementById('loginForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    const errEl = document.getElementById('loginError');
    const submitBtn = document.getElementById('loginSubmitBtn');
    errEl.classList.add('hidden');
    submitBtn.disabled = true;
    submitBtn.textContent = 'Signing in...';

    try {
      await apiFetch('/api/auth/login', {
        method: 'POST',
        body: {
          username: document.getElementById('loginUsername').value.trim(),
          password: document.getElementById('loginPassword').value
        }
      });
      document.getElementById('loginPassword').value = '';
      await loadDashboard();
      showToast('Signed in successfully', 'success');
    } catch (err) {
      errEl.textContent = err.message;
      errEl.classList.remove('hidden');
    } finally {
      submitBtn.disabled = false;
      submitBtn.textContent = 'Sign In to Admin Console';
    }
  });

  logoutBtn.addEventListener('click', async () => {
    try {
      await apiFetch('/api/auth/logout', { method: 'POST' });
    } catch {
      // ignore
    }
    dashboardView.classList.add('hidden');
    logoutBtn.classList.add('hidden');
    loginView.classList.remove('hidden');
    showToast('Signed out');
  });

  // ---------- Save Forms ----------
  document.getElementById('shopForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    const btn = document.getElementById('saveShopBtn');
    btn.disabled = true;
    try {
      const res = await apiFetch('/api/admin/profile', {
        method: 'PUT',
        body: collectProfilePayload({
          shopName: document.getElementById('shopNameInput').value.trim(),
          tagline: document.getElementById('shopTaglineInput').value.trim(),
          address: document.getElementById('shopAddressInput').value.trim(),
          contactNo: document.getElementById('shopContactInput').value.trim(),
          email: document.getElementById('shopEmailInput').value.trim(),
          openingHours: document.getElementById('shopHoursInput').value.trim(),
          mapsUrl: document.getElementById('shopMapsInput').value.trim()
        })
      });
      state.profile = res.profile;
      populateDashboard();
      showToast('Shop details saved!', 'success');
    } catch (err) {
      showToast(err.message, 'error');
    } finally {
      btn.disabled = false;
    }
  });

  document.getElementById('peopleForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    const btn = document.getElementById('savePeopleBtn');
    btn.disabled = true;
    try {
      const res = await apiFetch('/api/admin/profile', {
        method: 'PUT',
        body: collectProfilePayload({
          ownerName: document.getElementById('ownerNameInput').value.trim(),
          drugLicenseNo: document.getElementById('drugLicenseInput').value.trim(),
          pharmacistName: document.getElementById('pharmacistNameInput').value.trim(),
          pharmacistRegNo: document.getElementById('pharmacistRegInput').value.trim()
        })
      });
      state.profile = res.profile;
      populateDashboard();
      showToast('Owner & Pharmacist details saved!', 'success');
    } catch (err) {
      showToast(err.message, 'error');
    } finally {
      btn.disabled = false;
    }
  });

  document.getElementById('copyOwnerToPharmacistBtn').addEventListener('click', async () => {
    const ownerName = document.getElementById('ownerNameInput').value.trim();
    document.getElementById('pharmacistNameInput').value = ownerName;
    if (state.profile.ownerPhotoUrl) {
      try {
        const res = await apiFetch('/api/admin/media/copy-owner-to-pharmacist', { method: 'POST' });
        state.profile = res.profile;
        renderPhotoBox('pharmacistPhotoPreview', 'removePharmacistPhotoBtn', res.profile.pharmacistPhotoUrl, 'No Photo');
        renderChecklist();
        showToast('Copied Owner Name & Photo to Pharmacist (remember to Save!)', 'success');
        return;
      } catch (err) {
        showToast(err.message, 'error');
        return;
      }
    }
    showToast('Copied Owner Name to Pharmacist field (remember to Save!)', 'success');
  });

  // ---------- Image Upload & Remove Handlers ----------
  function bindImageUpload(inputId, kind, removeBtnId) {
    document.getElementById(inputId).addEventListener('change', async (e) => {
      const file = e.target.files?.[0];
      e.target.value = '';
      if (!file) return;
      try {
        if (file.size > 5 * 1024 * 1024) {
          throw new Error('Image must be 5 MB or smaller.');
        }
        const detectedMime = await detectImageMagicMime(file);
        if (!detectedMime) {
          throw new Error('Please choose a valid JPG, PNG, or WebP image.');
        }

        let res;
        if (state.uploadMode === 'blob') {
          showToast('Uploading image to cloud storage...');
          const uploaded = await uploadDirectToBlob(kind, file, detectedMime);
          res = await apiFetch(`/api/admin/media/${kind}/register`, {
            method: 'POST',
            body: { url: uploaded.url, contentType: detectedMime }
          });
        } else {
          const fd = new FormData();
          fd.append('photo', file);
          res = await apiFetch(`/api/admin/media/${kind}`, {
            method: 'POST',
            body: fd
          });
        }
        state.profile = res.profile;
        populateDashboard();
        showToast('Image uploaded successfully!', 'success');
      } catch (err) {
        showToast(err.message, 'error');
      }
    });

    document.getElementById(removeBtnId).addEventListener('click', async () => {
      if (!window.confirm('Remove this image?')) return;
      try {
        const res = await apiFetch(`/api/admin/media/${kind}`, { method: 'DELETE' });
        state.profile = res.profile;
        populateDashboard();
        showToast('Image removed', 'success');
      } catch (err) {
        showToast(err.message, 'error');
      }
    });
  }

  bindImageUpload('logoFileInput', 'logo', 'removeLogoBtn');
  bindImageUpload('ownerPhotoInput', 'owner', 'removeOwnerPhotoBtn');
  bindImageUpload('pharmacistPhotoInput', 'pharmacist', 'removePharmacistPhotoBtn');

  document.getElementById('copyPhotoBtn').addEventListener('click', async () => {
    try {
      const res = await apiFetch('/api/admin/media/copy-owner-to-pharmacist', { method: 'POST' });
      state.profile = res.profile;
      populateDashboard();
      showToast('Owner photo copied to Pharmacist photo!', 'success');
    } catch (err) {
      showToast(err.message, 'error');
    }
  });

  // ---------- PDF Dropzone & Upload ----------
  const dropzone = document.getElementById('pdfDropzone');
  const pdfFileInput = document.getElementById('pdfFileInput');
  const dropzoneTitle = document.getElementById('dropzoneTitle');
  const dropzoneSub = document.getElementById('dropzoneSub');

  function setSelectedPdf(file) {
    if (!file) {
      selectedPdfFile = null;
      dropzoneTitle.textContent = 'Click to choose a PDF file or drag & drop here';
      dropzoneSub.textContent = 'Only valid PDF documents (.pdf) • Maximum size 25 MB';
      return;
    }
    if (!file.name.toLowerCase().endsWith('.pdf')) {
      showToast('Please select a valid .pdf file', 'error');
      return;
    }
    selectedPdfFile = file;
    dropzoneTitle.textContent = `Selected: ${file.name}`;
    dropzoneSub.textContent = `Size: ${formatBytes(file.size)} — Click "Upload PDF Document" to publish`;
    const titleInput = document.getElementById('pdfTitle');
    if (!titleInput.value.trim()) {
      titleInput.value = file.name.replace(/\.pdf$/i, '').replace(/[_-]+/g, ' ').trim();
    }
  }

  dropzone.addEventListener('click', () => pdfFileInput.click());
  pdfFileInput.addEventListener('change', (e) => setSelectedPdf(e.target.files?.[0] || null));

  dropzone.addEventListener('dragover', (e) => {
    e.preventDefault();
    dropzone.classList.add('dragover');
  });
  dropzone.addEventListener('dragleave', () => dropzone.classList.remove('dragover'));
  dropzone.addEventListener('drop', (e) => {
    e.preventDefault();
    dropzone.classList.remove('dragover');
    const file = e.dataTransfer?.files?.[0];
    if (file) setSelectedPdf(file);
  });

  document.getElementById('pdfUploadForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    if (!selectedPdfFile) {
      showToast('Please choose a PDF file first', 'error');
      return;
    }
    const btn = document.getElementById('uploadPdfBtn');
    btn.disabled = true;
    btn.textContent = 'Validating PDF...';

    const category = document.getElementById('pdfCategory').value;
    const title = document.getElementById('pdfTitle').value.trim();
    const description = document.getElementById('pdfDesc').value.trim();
    const documentDate = document.getElementById('pdfDate').value;
    const setFeatured = document.getElementById('pdfSetFeatured').checked;

    try {
      if (selectedPdfFile.size > 25 * 1024 * 1024) {
        throw new Error('PDF file must be 25 MB or smaller.');
      }
      const isRealPdf = await verifyPdfMagicBytes(selectedPdfFile);
      if (!isRealPdf) {
        throw new Error('Selected file is not a valid PDF document.');
      }

      if (state.uploadMode === 'blob') {
        btn.textContent = 'Uploading PDF (0%)...';
        const uploaded = await uploadDirectToBlob(category, selectedPdfFile, 'application/pdf', (ev) => {
          const pct = Math.min(99, Math.round(ev.percentage || 0));
          btn.textContent = `Uploading PDF (${pct}%)...`;
        });
        await apiFetch('/api/admin/documents/register', {
          method: 'POST',
          body: {
            category,
            title,
            description,
            documentDate,
            setFeatured,
            url: uploaded.url,
            originalFilename: selectedPdfFile.name,
            fileSize: selectedPdfFile.size
          }
        });
      } else {
        btn.textContent = 'Uploading PDF...';
        const fd = new FormData();
        fd.append('file', selectedPdfFile);
        fd.append('category', category);
        fd.append('title', title);
        fd.append('description', description);
        fd.append('documentDate', documentDate);
        fd.append('setFeatured', setFeatured ? 'true' : 'false');

        await apiFetch('/api/admin/documents', {
          method: 'POST',
          body: fd
        });
      }

      showToast('PDF uploaded & published!', 'success');
      document.getElementById('pdfTitle').value = '';
      document.getElementById('pdfDesc').value = '';
      pdfFileInput.value = '';
      setSelectedPdf(null);
      await loadDashboard();
    } catch (err) {
      showToast(err.message, 'error');
    } finally {
      btn.disabled = false;
      btn.textContent = 'Upload PDF Document';
    }
  });

  // ---------- Branding & Theme ----------
  const colorPicker = document.getElementById('customColorPicker');
  const colorHex = document.getElementById('customColorHex');

  colorPicker.addEventListener('input', () => {
    const val = colorPicker.value.toUpperCase();
    colorHex.value = val;
    applyTheme(val);
    renderThemeSwatches(val);
  });

  colorHex.addEventListener('input', () => {
    const val = colorHex.value.trim();
    if (/^#[0-9a-fA-F]{6}$/.test(val)) {
      colorPicker.value = val;
      applyTheme(val);
      renderThemeSwatches(val);
    }
  });

  document.getElementById('brandingForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    const btn = document.getElementById('saveBrandingBtn');
    btn.disabled = true;
    try {
      const res = await apiFetch('/api/admin/profile', {
        method: 'PUT',
        body: collectProfilePayload({
          themeColor: colorHex.value.trim(),
          stockSectionLabel: document.getElementById('stockLabelInput').value.trim() || 'Stock Details',
          stockSectionNote: document.getElementById('stockNoteInput').value.trim(),
          ptrSectionLabel: document.getElementById('ptrLabelInput').value.trim() || 'PTR & PTC Details',
          ptrSectionNote: document.getElementById('ptrNoteInput').value.trim(),
          footerBrand: document.getElementById('footerBrandInput').value.trim(),
          showPoweredBy: document.getElementById('showPoweredByInput').checked
        })
      });
      state.profile = res.profile;
      populateDashboard();
      showToast('White-label branding saved!', 'success');
    } catch (err) {
      showToast(err.message, 'error');
    } finally {
      btn.disabled = false;
    }
  });

  // ---------- Password / Credentials ----------
  document.getElementById('passwordForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    const newPassword = document.getElementById('newPassInput').value;
    const confirmPassword = document.getElementById('confirmPassInput').value;
    if (newPassword && newPassword !== confirmPassword) {
      showToast('New password and confirmation do not match', 'error');
      return;
    }
    const btn = document.getElementById('savePassBtn');
    btn.disabled = true;
    try {
      const res = await apiFetch('/api/auth/change-password', {
        method: 'POST',
        body: {
          newUsername: document.getElementById('newUsernameInput').value.trim(),
          currentPassword: document.getElementById('currentPassInput').value,
          newPassword
        }
      });
      state.admin = res.admin;
      document.getElementById('currentPassInput').value = '';
      document.getElementById('newPassInput').value = '';
      document.getElementById('confirmPassInput').value = '';
      populateDashboard();
      showToast('Admin credentials updated securely!', 'success');
    } catch (err) {
      showToast(err.message, 'error');
    } finally {
      btn.disabled = false;
    }
  });

  // ---------- Config Import ----------
  document.getElementById('importConfigInput').addEventListener('change', async (e) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    try {
      const text = await file.text();
      const parsed = JSON.parse(text);
      const res = await apiFetch('/api/admin/import-config', {
        method: 'POST',
        body: parsed
      });
      state.profile = res.profile;
      populateDashboard();
      showToast('Store configuration imported!', 'success');
    } catch (err) {
      showToast(err.message || 'Invalid JSON config file', 'error');
    }
  });

  // ---------- Reset Store ----------
  document.getElementById('resetStoreBtn').addEventListener('click', async () => {
    const confirmText = document.getElementById('resetConfirmInput').value.trim();
    if (confirmText.toUpperCase() !== 'RESET') {
      showToast('Please type RESET in the box to confirm', 'error');
      return;
    }
    try {
      await apiFetch('/api/admin/reset-store', {
        method: 'POST',
        body: { confirmText }
      });
      document.getElementById('resetConfirmInput').value = '';
      await loadDashboard();
      showToast('Store reset to blank white-label template', 'success');
    } catch (err) {
      showToast(err.message, 'error');
    }
  });

  // ---------- Initial Boot ----------
  try {
    const storeRes = await apiFetch('/api/store');
    syncBrandingHeader(storeRes.profile);
  } catch {
    // ignore initial branding fetch error
  }

  try {
    const authRes = await apiFetch('/api/auth/me');
    if (authRes.authenticated) {
      await loadDashboard();
    } else {
      loginView.classList.remove('hidden');
    }
  } catch {
    loginView.classList.remove('hidden');
  }
})();
