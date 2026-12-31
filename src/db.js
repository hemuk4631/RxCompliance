'use strict';

const { USE_POSTGRES } = require('./config');

const adapter = USE_POSTGRES
  ? require('./db/postgres')
  : require('./db/sqlite');

function isExternalUrl(val) {
  return typeof val === 'string' && /^https?:\/\//i.test(val.trim());
}

function toPublicProfile(row) {
  if (!row) return null;
  const cacheTag = encodeURIComponent(row.updated_at || Date.now());
  const licenseList = String(row.drug_license_no || '')
    .split(/[,;\n]+/)
    .map((item) => item.trim())
    .filter(Boolean);

  const mediaUrl = (kind, val) => {
    if (!val) return null;
    return isExternalUrl(val) ? val : `/api/media/${kind}?v=${cacheTag}`;
  };

  return {
    shopName: row.shop_name,
    tagline: row.tagline,
    address: row.address,
    contactNo: row.contact_no,
    email: row.email,
    openingHours: row.opening_hours,
    mapsUrl: row.maps_url,
    ownerName: row.owner_name,
    drugLicenseNo: row.drug_license_no,
    drugLicenseList: licenseList,
    ownerPhotoUrl: mediaUrl('owner', row.owner_photo),
    pharmacistName: row.pharmacist_name,
    pharmacistRegNo: row.pharmacist_reg_no,
    pharmacistPhotoUrl: mediaUrl('pharmacist', row.pharmacist_photo),
    logoPhotoUrl: mediaUrl('logo', row.logo_photo),
    stockSectionLabel: row.stock_section_label || 'Stock Details',
    stockSectionNote: row.stock_section_note || '',
    ptrSectionLabel: row.ptr_section_label || 'Miscellaneous Highlights',
    ptrSectionNote: row.ptr_section_note || '',
    themeColor: row.theme_color || '#0F6B5D',
    footerBrand: row.footer_brand || 'MedStore Compliance Portal',
    showPoweredBy: Boolean(row.show_powered_by),
    devWhatsapp: row.dev_whatsapp || '',
    devEmail: row.dev_email || '',
    devLinkedin: row.dev_linkedin || '',
    devGithub: row.dev_github || '',
    devInstagram: row.dev_instagram || '',
    devWebsite: row.dev_website || '',
    updatedAt: row.updated_at
  };
}

function toDocumentDTO(row) {
  if (!row) return null;
  return {
    id: Number(row.id),
    category: row.category,
    title: row.title,
    description: row.description,
    documentDate: row.document_date,
    originalFilename: row.original_filename,
    mimeType: row.mime_type,
    fileSize: Number(row.file_size || 0),
    isFeatured: Boolean(row.is_featured),
    createdAt: row.created_at,
    viewUrl: `/api/documents/${row.id}/view`,
    downloadUrl: `/api/documents/${row.id}/download`
  };
}

async function getDocumentsByCategory(category) {
  const rows = await adapter.listDocuments(category);
  return rows.map(toDocumentDTO);
}

module.exports = {
  ...adapter,
  toPublicProfile,
  toDocumentDTO,
  getDocumentsByCategory
};
