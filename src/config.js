'use strict';

const path = require('node:path');
const fs = require('node:fs');

const ROOT_DIR = path.resolve(__dirname, '..');
const IS_VERCEL = Boolean(process.env.VERCEL);
const USE_POSTGRES = Boolean(process.env.DATABASE_URL && process.env.DATABASE_URL.trim());
const USE_BLOB = Boolean(process.env.BLOB_READ_WRITE_TOKEN && process.env.BLOB_READ_WRITE_TOKEN.trim());

const DATA_DIR = path.resolve(process.env.DATA_DIR || (IS_VERCEL ? '/tmp/medstore-data' : path.join(ROOT_DIR, 'data')));
const UPLOADS_DIR = path.join(DATA_DIR, 'uploads');
const PHOTOS_DIR = path.join(UPLOADS_DIR, 'photos');
const PDFS_DIR = path.join(UPLOADS_DIR, 'pdfs');
const DB_PATH = path.resolve(process.env.DB_PATH || path.join(DATA_DIR, 'medstore.db'));
const PUBLIC_DIR = path.join(ROOT_DIR, 'public');

function ensureDirectories() {
  if (USE_POSTGRES && USE_BLOB) return;
  for (const dir of [DATA_DIR, UPLOADS_DIR, PHOTOS_DIR, PDFS_DIR]) {
    try {
      fs.mkdirSync(dir, { recursive: true });
    } catch {
      // Ignore read-only fs errors in serverless environments when cloud storage is enabled
    }
  }
}

const DEFAULT_STORE_PROFILE = {
  shop_name: 'Janta Medical Stores',
  tagline: 'Licensed Retail Pharmacy & Healthcare Essentials',
  address: 'Durga Bari Road, Surajkund Gate, Tiwaripur, Gorakhpur-273001, Uttar Pradesh, India.',
  contact_no: '8564839677',
  email: '',
  opening_hours: 'Mon – Sun: 9:00 AM – 9:30 PM',
  maps_url: '',
  owner_name: 'Aman Kumar Chaturvedi',
  drug_license_no: 'RLF20UP2026007467, RLF21UP2026007456',
  owner_photo: null,
  owner_photo_mime: null,
  pharmacist_name: 'Aman Kumar Chaturvedi',
  pharmacist_reg_no: 'REG/260925/0175303',
  pharmacist_photo: null,
  pharmacist_photo_mime: null,
  logo_photo: null,
  logo_photo_mime: null,
  stock_section_label: 'Stock Details',
  stock_section_note: 'View and download the latest uploaded medicine stock inventory statement.',
  ptr_section_label: 'Miscellaneous Highlights',
  ptr_section_note: 'Access Miscellaneous Highlights documents and notices.',
  theme_color: '#0F6B5D',
  footer_brand: 'MedStore Compliance Portal',
  show_powered_by: 1,
  dev_whatsapp: '',
  dev_email: '',
  dev_linkedin: '',
  dev_github: '',
  dev_instagram: '',
  dev_website: ''
};

const THEME_PRESETS = [
  { id: 'teal', name: 'Clinical Teal', color: '#0F6B5D' },
  { id: 'blue', name: 'Royal Medical', color: '#1D4E89' },
  { id: 'forest', name: 'Forest Pharmacy', color: '#1E6B45' },
  { id: 'indigo', name: 'Indigo Care', color: '#39468F' },
  { id: 'terracotta', name: 'Warm Apothecary', color: '#9C4A2D' },
  { id: 'slate', name: 'Modern Slate', color: '#2C4251' }
];

module.exports = {
  PORT: Number(process.env.PORT || 3000),
  HOST: process.env.HOST || '0.0.0.0',
  IS_VERCEL,
  USE_POSTGRES,
  USE_BLOB,
  ROOT_DIR,
  DATA_DIR,
  UPLOADS_DIR,
  PHOTOS_DIR,
  PDFS_DIR,
  DB_PATH,
  PUBLIC_DIR,
  SESSION_COOKIE_NAME: 'medstore_session',
  SESSION_TTL_MS: 1000 * 60 * 60 * 24 * 7, // 7 days
  MAX_PDF_SIZE_BYTES: 25 * 1024 * 1024, // 25 MB
  MAX_IMAGE_SIZE_BYTES: 5 * 1024 * 1024, // 5 MB
  DEFAULT_ADMIN_USER: process.env.ADMIN_USER || 'admin',
  DEFAULT_ADMIN_PASS: process.env.ADMIN_PASS || 'ChangeMe@123',
  DEFAULT_STORE_PROFILE,
  THEME_PRESETS,
  ensureDirectories
};
