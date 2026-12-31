/* Public PDF Viewer logic for /documents/stock and /documents/ptr-ptc with loading overlays & retry */

(function initDocumentsPage() {
  const { applyTheme, escapeHtml, formatBytes, formatDate, renderBrandMark, renderDevCredit, apiFetch } = window.MedStore;

  const isPtr = window.location.pathname.includes('ptr-ptc');
  const category = isPtr ? 'ptr_ptc' : 'stock';

  const tabStock = document.getElementById('tabStock');
  const tabPtr = document.getElementById('tabPtr');
  if (isPtr) {
    tabPtr.classList.add('active');
    document.getElementById('docCategoryCode').textContent = 'Public Document';
  } else {
    tabStock.classList.add('active');
    document.getElementById('docCategoryCode').textContent = 'Public Document';
  }

  let documentsList = [];
  let iframeOverlayTimer = null;

  function selectDocument(doc) {
    const toolbar = document.getElementById('viewerToolbar');
    const frameWrap = document.getElementById('viewerFrameWrap');
    const loadingState = document.getElementById('viewerLoadingState');
    const emptyState = document.getElementById('viewerEmpty');
    const iframe = document.getElementById('pdfFrame');
    const overlay = document.getElementById('pdfLoadingOverlay');

    loadingState.classList.add('hidden');

    if (!doc) {
      toolbar.classList.add('hidden');
      frameWrap.classList.add('hidden');
      emptyState.classList.remove('hidden');
      iframe.src = 'about:blank';
      return;
    }

    toolbar.classList.remove('hidden');
    frameWrap.classList.remove('hidden');
    emptyState.classList.add('hidden');
    overlay.classList.remove('hidden');

    if (iframeOverlayTimer) clearTimeout(iframeOverlayTimer);
    iframe.onload = () => {
      if (iframeOverlayTimer) clearTimeout(iframeOverlayTimer);
      overlay.classList.add('hidden');
    };
    // Safety hide in case browser PDF plugin suppresses onload
    iframeOverlayTimer = setTimeout(() => {
      overlay.classList.add('hidden');
    }, 4500);

    document.getElementById('activeDocTitle').textContent = doc.title || doc.originalFilename;
    const metaParts = [
      `Date: ${formatDate(doc.documentDate || doc.createdAt)}`,
      `Size: ${formatBytes(doc.fileSize)}`,
      doc.originalFilename
    ];
    document.getElementById('activeDocMeta').textContent = metaParts.join(' • ');

    const descEl = document.getElementById('activeDocDesc');
    if (doc.description) {
      descEl.textContent = doc.description;
      descEl.classList.remove('hidden');
    } else {
      descEl.classList.add('hidden');
    }

    document.getElementById('openNewTabBtn').href = doc.viewUrl;
    document.getElementById('downloadPdfBtn').href = doc.downloadUrl;
    iframe.src = `${doc.viewUrl}#view=FitH`;

    document.querySelectorAll('.archive-item').forEach((btn) => {
      btn.classList.toggle('active', Number(btn.dataset.id) === doc.id);
    });
  }

  function renderArchive() {
    const listEl = document.getElementById('archiveList');
    const countPill = document.getElementById('docCountPill');
    countPill.textContent = String(documentsList.length);

    if (documentsList.length === 0) {
      listEl.innerHTML = '<span class="form-hint">No PDF files uploaded in this section yet.</span>';
      return;
    }

    listEl.innerHTML = '';
    for (const doc of documentsList) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'archive-item';
      btn.dataset.id = String(doc.id);
      btn.innerHTML = `
        <div class="archive-item-title">${escapeHtml(doc.title || doc.originalFilename)}</div>
        <div class="archive-item-meta">
          <span>${escapeHtml(formatDate(doc.documentDate || doc.createdAt))}</span>
          <span>${escapeHtml(formatBytes(doc.fileSize))}</span>
          ${doc.isFeatured ? '<span class="status-badge featured" style="padding: 1px 7px; font-size: 10.5px;">Latest</span>' : ''}
        </div>
      `;
      btn.addEventListener('click', () => selectDocument(doc));
      listEl.appendChild(btn);
    }
  }

  async function loadPage() {
    document.getElementById('viewerLoadingState').classList.remove('hidden');
    document.getElementById('viewerEmpty').classList.add('hidden');
    document.getElementById('viewerToolbar').classList.add('hidden');
    document.getElementById('viewerFrameWrap').classList.add('hidden');
    document.getElementById('archiveList').innerHTML =
      '<span class="skeleton-line" style="height: 56px; border-radius: 10px;"></span><span class="skeleton-line" style="height: 56px; border-radius: 10px;"></span>';

    try {
      const [storeRes, docsRes] = await Promise.all([
        apiFetch('/api/store'),
        apiFetch(`/api/documents?category=${encodeURIComponent(category)}`)
      ]);

      const p = storeRes.profile;
      applyTheme(p.themeColor);
      renderBrandMark(document.getElementById('navBrandMark'), p);
      document.getElementById('navShopName').textContent = p.shopName || 'Medical Store';

      const stockLabel = p.stockSectionLabel || 'Stock Details';
      const ptrLabel = p.ptrSectionLabel || 'Miscellaneous Highlights';
      tabStock.textContent = stockLabel;
      tabPtr.textContent = ptrLabel;

      const sectionTitle = isPtr ? ptrLabel : stockLabel;
      const sectionNote = isPtr ? p.ptrSectionNote : p.stockSectionNote;

      document.title = `${sectionTitle} — ${p.shopName || 'Medical Store'}`;
      document.getElementById('docPageTitle').textContent = sectionTitle;
      document.getElementById('docPageSubtitle').textContent =
        sectionNote || 'View and download official PDF documents uploaded by the store administrator.';

      document.getElementById('footerShopName').textContent = p.shopName || 'Medical Store';
      document.getElementById('footerMeta').textContent = [p.address, p.contactNo ? `Phone: ${p.contactNo}` : '']
        .filter(Boolean)
        .join(' • ');
      const fc = document.getElementById('footerCopyright');
      if (fc) fc.textContent = `© ${new Date().getFullYear()} ${p.shopName || 'Medical Store'}. All rights reserved.`;
      renderDevCredit(document.getElementById('footerBrandWrap'), p);

      documentsList = docsRes.documents || [];
      renderArchive();

      const featured = documentsList.find((d) => d.isFeatured) || documentsList[0] || null;
      selectDocument(featured);
    } catch (err) {
      document.getElementById('viewerLoadingState').classList.add('hidden');
      document.getElementById('viewerEmpty').classList.remove('hidden');
      document.getElementById('emptyTitle').textContent = 'Could not load documents';
      document.getElementById('emptyDesc').textContent = err.message || 'Please check your connection and try again.';
      document.getElementById('archiveList').innerHTML =
        '<button type="button" class="btn btn-primary btn-sm" id="retryDocsBtn">Retry</button>';
      document.getElementById('retryDocsBtn')?.addEventListener('click', loadPage);
    }
  }

  loadPage();
})();
