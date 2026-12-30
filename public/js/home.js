/* Home page loader — populates A1-A3, B1-B3, C1-C3, D1-D2 dynamically from /api/store */

(async function loadHomePage() {
  const { applyTheme, escapeHtml, getInitials, formatBytes, formatDate, renderBrandMark, copyText, apiFetch } = window.MedStore;

  const yearEl = document.getElementById('yearNow');
  if (yearEl) yearEl.textContent = String(new Date().getFullYear());

  function makeCopyChip(code, label) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'code-chip';
    btn.title = `Click to copy ${label}`;
    btn.innerHTML = `
      <span>${escapeHtml(code)}</span>
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="9" y="9" width="13" height="13" rx="2" ry="2"/><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"/></svg>
    `;
    btn.addEventListener('click', () => copyText(code, label));
    return btn;
  }

  function renderPortrait(containerId, photoUrl, name, hintLabel) {
    const el = document.getElementById(containerId);
    if (!el) return;
    if (photoUrl) {
      el.innerHTML = `<img src="${escapeHtml(photoUrl)}" alt="${escapeHtml(name || hintLabel)}" />`;
    } else {
      el.innerHTML = `
        <div class="portrait-placeholder">
          <div class="portrait-initials">${escapeHtml(getInitials(name, '--'))}</div>
          <div class="portrait-hint">${escapeHtml(hintLabel)}</div>
        </div>
      `;
    }
  }

  function renderDocCard(summary, prefix, routeUrl) {
    const card = document.getElementById(`${prefix}Card`);
    const docName = document.getElementById(`${prefix}DocName`);
    const docMeta = document.getElementById(`${prefix}DocMeta`);
    const badge = document.getElementById(`${prefix}StatusBadge`);
    const dlQuick = document.getElementById(`${prefix}DownloadQuick`);

    if (summary && summary.featured) {
      const f = summary.featured;
      docName.textContent = f.title || f.originalFilename;
      const parts = [formatDate(f.documentDate || f.createdAt), formatBytes(f.fileSize)];
      if (summary.count > 1) parts.push(`${summary.count} PDFs`);
      docMeta.textContent = parts.join(' • ');
      badge.className = 'status-badge live';
      badge.textContent = 'PDF Live';
      dlQuick.href = f.downloadUrl;
      dlQuick.classList.remove('hidden');
      dlQuick.addEventListener('click', (e) => e.stopPropagation());
    } else {
      docName.textContent = 'No PDF uploaded yet';
      docMeta.textContent = 'Admin can upload PDF from the Admin Portal';
      badge.className = 'status-badge empty';
      badge.textContent = 'Awaiting PDF';
      dlQuick.classList.add('hidden');
    }

    if (card) {
      card.addEventListener('click', (e) => {
        if (e.target.closest('a, button')) return;
        window.location.href = routeUrl;
      });
      card.addEventListener('keydown', (e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          window.location.href = routeUrl;
        }
      });
    }
  }

  try {
    const data = await apiFetch('/api/store');
    const p = data.profile;
    const docs = data.documents;

    applyTheme(p.themeColor);
    document.title = `${p.shopName || 'Medical Store'} — Compliance & Records`;

    // Navbar
    renderBrandMark(document.getElementById('navBrandMark'), p);
    document.getElementById('navShopName').textContent = p.shopName || 'Medical Store';
    document.getElementById('navStockLink').textContent = p.stockSectionLabel || 'Stock Details';
    document.getElementById('navPtrLink').textContent = p.ptrSectionLabel || 'PTR & PTC';

    // Hero (A1, A2, A3)
    document.getElementById('shopName').textContent = p.shopName || 'Medical Store';
    const taglineEl = document.getElementById('shopTagline');
    if (p.tagline) {
      taglineEl.textContent = p.tagline;
    } else {
      taglineEl.classList.add('hidden');
    }

    document.getElementById('heroStockLabel').textContent = p.stockSectionLabel || 'Stock Details';
    document.getElementById('heroPtrLabel').textContent = p.ptrSectionLabel || 'PTR & PTC Details';

    document.getElementById('shopAddress').textContent = p.address || 'Address not set yet';
    if (p.mapsUrl) {
      document.getElementById('mapsLinkWrap').classList.remove('hidden');
      document.getElementById('mapsLink').href = p.mapsUrl;
    }

    const phoneLink = document.getElementById('shopPhoneLink');
    const copyPhoneBtn = document.getElementById('copyPhoneBtn');
    if (p.contactNo) {
      phoneLink.textContent = p.contactNo;
      phoneLink.href = `tel:${p.contactNo.replace(/[^+\d]/g, '')}`;
      copyPhoneBtn.classList.remove('hidden');
      copyPhoneBtn.addEventListener('click', () => copyText(p.contactNo, 'Contact number'));
    } else {
      phoneLink.textContent = 'Not provided';
      phoneLink.removeAttribute('href');
    }

    if (p.openingHours) {
      document.getElementById('hoursRow').classList.remove('hidden');
      document.getElementById('shopHours').textContent = p.openingHours;
    }

    if (p.email) {
      document.getElementById('emailRow').classList.remove('hidden');
      const emailLink = document.getElementById('shopEmailLink');
      emailLink.textContent = p.email;
      emailLink.href = `mailto:${p.email}`;
    }

    // Section D: PDF labels & summaries
    document.getElementById('stockTitle').textContent = p.stockSectionLabel || 'Stock Details';
    document.getElementById('stockDesc').textContent =
      p.stockSectionNote || 'View and download the latest uploaded medicine stock inventory statement (PDF).';
    document.getElementById('ptrTitle').textContent = p.ptrSectionLabel || 'PTR & PTC Details';
    document.getElementById('ptrDesc').textContent =
      p.ptrSectionNote || 'Access official Price to Retailer (PTR) and Price to Chemist (PTC) records (PDF).';

    renderDocCard(docs.stock, 'stock', '/documents/stock');
    renderDocCard(docs.ptr_ptc, 'ptr', '/documents/ptr-ptc');

    // Section B: Owner / License Holder
    document.getElementById('ownerName').textContent = p.ownerName || 'Not provided';
    renderPortrait('ownerPhotoFrame', p.ownerPhotoUrl, p.ownerName, 'Owner Photo');
    const licenseWrap = document.getElementById('drugLicenseList');
    licenseWrap.innerHTML = '';
    if (p.drugLicenseList && p.drugLicenseList.length > 0) {
      for (const lic of p.drugLicenseList) {
        licenseWrap.appendChild(makeCopyChip(lic, 'Drug Licence No.'));
      }
    } else {
      licenseWrap.innerHTML = '<span class="form-hint">Not provided</span>';
    }

    // Section C: Pharmacist
    document.getElementById('pharmacistName').textContent = p.pharmacistName || 'Not provided';
    renderPortrait('pharmacistPhotoFrame', p.pharmacistPhotoUrl, p.pharmacistName, 'Pharmacist Photo');
    const regWrap = document.getElementById('pharmacistRegWrap');
    regWrap.innerHTML = '';
    if (p.pharmacistRegNo) {
      regWrap.appendChild(makeCopyChip(p.pharmacistRegNo, 'Pharmacist Registration No.'));
    } else {
      regWrap.innerHTML = '<span class="form-hint">Not provided</span>';
    }

    // Footer
    document.getElementById('footerShopName').textContent = p.shopName || 'Medical Store';
    document.getElementById('footerAddress').textContent = [p.address, p.contactNo ? `Phone: ${p.contactNo}` : '']
      .filter(Boolean)
      .join(' • ');
    document.getElementById('footerLicenses').textContent = p.drugLicenseNo
      ? `DL No.: ${p.drugLicenseNo}${p.pharmacistRegNo ? `  |  Pharmacist Reg.: ${p.pharmacistRegNo}` : ''}`
      : '';
    document.getElementById('footerCopyright').textContent = `© ${new Date().getFullYear()} ${p.shopName || 'Medical Store'}. All rights reserved.`;
    const brandWrap = document.getElementById('footerBrandWrap');
    if (p.showPoweredBy) {
      document.getElementById('footerBrandName').textContent = p.footerBrand || 'MedStore Compliance Portal';
    } else {
      brandWrap.classList.add('hidden');
    }
  } catch (err) {
    document.getElementById('shopName').textContent = 'Unable to load store details';
    document.getElementById('shopTagline').textContent = err.message || 'Please try refreshing the page.';
  }
})();
