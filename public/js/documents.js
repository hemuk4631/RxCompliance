/* Public PDF Viewer logic for /documents/stock (D1) and /documents/ptr-ptc (D2) */

(async function initDocumentsPage() {
  const { applyTheme, escapeHtml, formatBytes, formatDate, renderBrandMark, apiFetch } = window.MedStore;

  const isPtr = window.location.pathname.includes('ptr-ptc');
  const category = isPtr ? 'ptr_ptc' : 'stock';

  const tabStock = document.getElementById('tabStock');
  const tabPtr = document.getElementById('tabPtr');
  if (isPtr) {
    tabPtr.classList.add('active');
    document.getElementById('docCategoryCode').textContent = 'D2 • Public Document';
  } else {
    tabStock.classList.add('active');
    document.getElementById('docCategoryCode').textContent = 'D1 • Public Document';
  }

  let documentsList = [];

  function selectDocument(doc) {
    const toolbar = document.getElementById('viewerToolbar');
    const frameWrap = document.getElementById('viewerFrameWrap');
    const emptyState = document.getElementById('viewerEmpty');
    const iframe = document.getElementById('pdfFrame');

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

    // Highlight active item in sidebar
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
    const ptrLabel = p.ptrSectionLabel || 'PTR & PTC Details';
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

    documentsList = docsRes.documents || [];
    renderArchive();

    const featured = documentsList.find((d) => d.isFeatured) || documentsList[0] || null;
    selectDocument(featured);
  } catch (err) {
    document.getElementById('emptyTitle').textContent = 'Could not load documents';
    document.getElementById('emptyDesc').textContent = err.message || 'Please try again.';
  }
})();
