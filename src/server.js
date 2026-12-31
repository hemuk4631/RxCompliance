'use strict';

const path = require('node:path');
const fs = require('node:fs');
const crypto = require('node:crypto');
const express = require('express');
const multer = require('multer');

const {
  PORT,
  HOST,
  USE_POSTGRES,
  USE_BLOB,
  IS_VERCEL,
  PHOTOS_DIR,
  PDFS_DIR,
  PUBLIC_DIR,
  SESSION_COOKIE_NAME,
  SESSION_TTL_MS,
  THEME_PRESETS,
  ensureDirectories
} = require('./config');
const db = require('./db');
const {
  isExternalUrl,
  isAllowedBlobUrl,
  putBufferToBlob,
  createUploadClientToken,
  copyBlobFile,
  deleteStoredFile,
  getBlobDownloadRedirectUrl
} = require('./storage');
const {
  hashPassword,
  verifyPassword,
  createSessionToken,
  hashToken,
  parseCookies,
  setSessionCookie,
  clearSessionCookie,
  isValidPdfBuffer,
  detectImageMimeFromBuffer,
  sanitizeDownloadFilename,
  normalizeHexColor,
  normalizeSafeUrl,
  normalizeWhatsAppValue,
  normalizeSafeEmail
} = require('./security');
const { uploadPdf, uploadPhoto, safeUnlink, readHeaderBytes } = require('./upload');

ensureDirectories();

const app = express();
app.disable('x-powered-by');
app.set('trust proxy', 1);

// Basic security headers (SAMEORIGIN allows inline PDF iframe viewer on same host)
app.use((req, res, next) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'SAMEORIGIN');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  next();
});

app.use(express.json({ limit: '1mb' }));
app.use(express.urlencoded({ extended: false, limit: '1mb' }));

// Ensure DB schema/seed runs once before API routes
let dbReadyPromise = null;
function ensureDbReady() {
  if (!dbReadyPromise) {
    dbReadyPromise = db.initDb().catch((err) => {
      dbReadyPromise = null;
      throw err;
    });
  }
  return dbReadyPromise;
}

app.use('/api', async (_req, res, next) => {
  try {
    await ensureDbReady();
    next();
  } catch (err) {
    console.error('Database initialization error:', err);
    res.status(500).json({ error: 'Database connection failed. Please check DATABASE_URL configuration.' });
  }
});

// Helper to catch async route errors cleanly
const asyncHandler = (fn) => (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next);

// Simple in-memory login throttling per IP
const loginAttempts = new Map();
const LOGIN_WINDOW_MS = 10 * 60 * 1000;
const LOGIN_MAX_ATTEMPTS = 10;

function checkLoginRateLimit(ip) {
  const now = Date.now();
  const entry = loginAttempts.get(ip);
  if (!entry || entry.resetAt <= now) {
    return { allowed: true, remaining: LOGIN_MAX_ATTEMPTS };
  }
  if (entry.count >= LOGIN_MAX_ATTEMPTS) {
    return { allowed: false, retryAfterSec: Math.ceil((entry.resetAt - now) / 1000) };
  }
  return { allowed: true, remaining: LOGIN_MAX_ATTEMPTS - entry.count };
}

function recordFailedLogin(ip) {
  const now = Date.now();
  const entry = loginAttempts.get(ip);
  if (!entry || entry.resetAt <= now) {
    loginAttempts.set(ip, { count: 1, resetAt: now + LOGIN_WINDOW_MS });
  } else {
    entry.count += 1;
  }
}

function clearLoginFailures(ip) {
  loginAttempts.delete(ip);
}

// Auth helpers
async function getSessionAdmin(req) {
  const cookies = parseCookies(req.headers.cookie);
  const rawToken = cookies[SESSION_COOKIE_NAME];
  if (!rawToken) return null;
  const tokenHash = hashToken(rawToken);
  const row = await db.getSessionWithAdmin(tokenHash);
  if (!row) return null;
  if (Number(row.expires_at) <= Date.now()) {
    await db.deleteSession(tokenHash);
    return null;
  }
  return {
    id: row.id,
    username: row.username,
    role: row.role === 'superadmin' ? 'superadmin' : 'admin',
    mustChangePassword: Boolean(row.must_change_password),
    tokenHash: row.token_hash
  };
}

const requireAdmin = asyncHandler(async (req, res, next) => {
  const admin = await getSessionAdmin(req);
  if (!admin) {
    return res.status(401).json({ error: 'Authentication required. Please log in.' });
  }
  req.admin = admin;
  next();
});

const requireSuperAdmin = asyncHandler(async (req, res, next) => {
  const admin = await getSessionAdmin(req);
  if (!admin) {
    return res.status(401).json({ error: 'Authentication required. Please log in.' });
  }
  if (admin.role !== 'superadmin') {
    return res.status(403).json({ error: 'Forbidden. Superadmin access is required.' });
  }
  req.admin = admin;
  next();
});

async function buildDocumentSummary(category) {
  const docs = await db.getDocumentsByCategory(category);
  const featured = docs.find((d) => d.isFeatured) || docs[0] || null;
  return {
    count: docs.length,
    featured,
    latestUpdatedAt: docs.length > 0 ? docs[0].createdAt : null
  };
}

const MEDIA_COLUMNS = {
  owner: { fileCol: 'owner_photo', mimeCol: 'owner_photo_mime' },
  pharmacist: { fileCol: 'pharmacist_photo', mimeCol: 'pharmacist_photo_mime' },
  logo: { fileCol: 'logo_photo', mimeCol: 'logo_photo_mime' }
};

function sanitizeText(value, maxLen = 500) {
  if (value === undefined || value === null) return '';
  return String(value).trim().slice(0, maxLen);
}

// ---------- Static Assets ----------
app.use(express.static(PUBLIC_DIR, {
  extensions: ['html'],
  index: 'index.html',
  maxAge: IS_VERCEL ? '1h' : 0
}));

// ---------- Clean Page Routes ----------
app.get('/', (_req, res) => {
  res.sendFile(path.join(PUBLIC_DIR, 'index.html'));
});

app.get('/documents', (_req, res) => {
  res.redirect(302, '/documents/stock');
});

app.get('/documents/stock', (_req, res) => {
  res.sendFile(path.join(PUBLIC_DIR, 'documents.html'));
});

app.get('/documents/ptr-ptc', (_req, res) => {
  res.sendFile(path.join(PUBLIC_DIR, 'documents.html'));
});

app.get('/admin', (_req, res) => {
  res.sendFile(path.join(PUBLIC_DIR, 'admin.html'));
});

// ---------- Public API ----------
app.get('/api/health', (_req, res) => {
  res.json({
    status: 'ok',
    database: USE_POSTGRES ? 'neon-postgres' : 'sqlite',
    storage: USE_BLOB ? 'vercel-blob' : 'local-disk',
    timestamp: new Date().toISOString()
  });
});

app.get('/api/store', asyncHandler(async (_req, res) => {
  const [profileRow, stockSummary, ptrSummary] = await Promise.all([
    db.getProfileRow(),
    buildDocumentSummary('stock'),
    buildDocumentSummary('ptr_ptc')
  ]);
  res.setHeader('Cache-Control', 'no-store');
  res.json({
    profile: db.toPublicProfile(profileRow),
    themePresets: THEME_PRESETS,
    documents: {
      stock: stockSummary,
      ptr_ptc: ptrSummary
    }
  });
}));

app.get('/api/documents', asyncHandler(async (req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  const category = req.query.category;
  if (category) {
    if (category !== 'stock' && category !== 'ptr_ptc') {
      return res.status(400).json({ error: 'Invalid category. Use "stock" or "ptr_ptc".' });
    }
    return res.json({
      category,
      documents: await db.getDocumentsByCategory(category)
    });
  }
  const [stock, ptr_ptc] = await Promise.all([
    db.getDocumentsByCategory('stock'),
    db.getDocumentsByCategory('ptr_ptc')
  ]);
  return res.json({ stock, ptr_ptc });
}));

const serveDocumentFile = (disposition) => asyncHandler(async (req, res) => {
  const id = Number(req.params.id);
  if (!Number.isInteger(id) || id <= 0) {
    return res.status(400).json({ error: 'Invalid document ID.' });
  }
  const doc = await db.getDocumentById(id);
  if (!doc) {
    return res.status(404).json({ error: 'Document not found.' });
  }

  // Cloud Blob mode: redirect directly to Vercel Blob CDN (bypasses 4.5 MB serverless response cap)
  if (isExternalUrl(doc.stored_filename)) {
    const targetUrl = disposition === 'attachment'
      ? getBlobDownloadRedirectUrl(doc.stored_filename)
      : doc.stored_filename;
    res.setHeader('Cache-Control', 'no-cache');
    return res.redirect(302, targetUrl);
  }

  // Local disk mode
  const safeBase = path.basename(doc.stored_filename);
  const filePath = path.join(PDFS_DIR, safeBase);
  if (!fs.existsSync(filePath)) {
    return res.status(404).json({ error: 'PDF file is missing on server.' });
  }
  const downloadName = sanitizeDownloadFilename(doc.original_filename || doc.title);
  const asciiFallback = downloadName.replace(/[^\x20-\x7E]/g, '_');
  const encodedName = encodeURIComponent(downloadName);

  res.setHeader('Content-Type', 'application/pdf');
  res.setHeader(
    'Content-Disposition',
    `${disposition}; filename="${asciiFallback}"; filename*=UTF-8''${encodedName}`
  );
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Cache-Control', 'no-cache');
  res.sendFile(filePath);
});

app.get('/api/documents/:id/view', serveDocumentFile('inline'));
app.get('/api/documents/:id/download', serveDocumentFile('attachment'));

app.get('/api/media/:kind', asyncHandler(async (req, res) => {
  const kind = req.params.kind;
  const cols = MEDIA_COLUMNS[kind];
  if (!cols) {
    return res.status(404).json({ error: 'Media type not found.' });
  }
  const row = await db.getProfileRow();
  const storedFile = row && row[cols.fileCol];
  if (!storedFile) {
    return res.status(404).json({ error: 'No image uploaded.' });
  }
  if (isExternalUrl(storedFile)) {
    return res.redirect(302, storedFile);
  }
  const filePath = path.join(PHOTOS_DIR, path.basename(storedFile));
  if (!fs.existsSync(filePath)) {
    return res.status(404).json({ error: 'Image file missing on server.' });
  }
  res.setHeader('Content-Type', row[cols.mimeCol] || 'image/jpeg');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Cache-Control', 'no-cache');
  res.sendFile(filePath);
}));

// ---------- Authentication API ----------
app.get('/api/auth/me', asyncHandler(async (req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  const admin = await getSessionAdmin(req);
  if (!admin) {
    return res.json({ authenticated: false });
  }
  return res.json({
    authenticated: true,
    admin: {
      id: admin.id,
      username: admin.username,
      role: admin.role,
      mustChangePassword: admin.mustChangePassword
    }
  });
}));

app.post('/api/auth/login', asyncHandler(async (req, res) => {
  const clientIp = req.ip || req.socket.remoteAddress || 'unknown';
  const rate = checkLoginRateLimit(clientIp);
  if (!rate.allowed) {
    return res.status(429).json({
      error: `Too many failed login attempts. Try again in ${rate.retryAfterSec} seconds.`
    });
  }

  const username = sanitizeText(req.body?.username, 100);
  const password = String(req.body?.password || '');

  if (!username || !password) {
    return res.status(400).json({ error: 'Username and password are required.' });
  }

  const admin = await db.getAdminByUsername(username);
  if (!admin || !verifyPassword(password, admin.password_hash)) {
    recordFailedLogin(clientIp);
    return res.status(401).json({ error: 'Invalid username or password.' });
  }

  clearLoginFailures(clientIp);
  const rawToken = createSessionToken();
  const tokenHash = hashToken(rawToken);
  const expiresAt = Date.now() + SESSION_TTL_MS;

  await db.createSession({ tokenHash, adminId: admin.id, expiresAt });
  setSessionCookie(res, req, SESSION_COOKIE_NAME, rawToken);

  return res.json({
    authenticated: true,
    admin: {
      id: admin.id,
      username: admin.username,
      role: admin.role === 'superadmin' ? 'superadmin' : 'admin',
      mustChangePassword: Boolean(admin.must_change_password)
    }
  });
}));

app.post('/api/auth/logout', asyncHandler(async (req, res) => {
  const cookies = parseCookies(req.headers.cookie);
  const rawToken = cookies[SESSION_COOKIE_NAME];
  if (rawToken) {
    await db.deleteSession(hashToken(rawToken));
  }
  clearSessionCookie(res, req, SESSION_COOKIE_NAME);
  return res.json({ ok: true });
}));

app.post('/api/auth/change-password', requireSuperAdmin, asyncHandler(async (req, res) => {
  const currentPassword = String(req.body?.currentPassword || '');
  const newPassword = String(req.body?.newPassword || '');
  const newUsername = sanitizeText(req.body?.newUsername || req.admin.username, 60);

  if (!currentPassword) {
    return res.status(400).json({ error: 'Current password is required.' });
  }
  if (newPassword && newPassword.length < 8) {
    return res.status(400).json({ error: 'New password must be at least 8 characters long.' });
  }
  if (!/^[a-zA-Z0-9._-]{3,40}$/.test(newUsername)) {
    return res.status(400).json({
      error: 'Username must be 3–40 characters (letters, numbers, dots, underscores, or hyphens).'
    });
  }

  const adminRow = await db.getAdminById(req.admin.id);
  if (!adminRow || !verifyPassword(currentPassword, adminRow.password_hash)) {
    return res.status(403).json({ error: 'Current password is incorrect.' });
  }

  const conflict = await db.findUsernameConflict(newUsername, req.admin.id);
  if (conflict) {
    return res.status(409).json({ error: 'That username is already taken.' });
  }

  const nextHash = newPassword ? hashPassword(newPassword) : adminRow.password_hash;
  await db.updateAdminCredentials(req.admin.id, { username: newUsername, passwordHash: nextHash });
  await db.deleteOtherSessions(req.admin.id, req.admin.tokenHash);

  return res.json({
    ok: true,
    admin: {
      id: req.admin.id,
      username: newUsername,
      role: req.admin.role,
      mustChangePassword: false
    }
  });
}));

// ---------- Admin API ----------
app.get('/api/admin/dashboard', requireAdmin, asyncHandler(async (req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  const [profileRow, stockDocuments, ptrDocuments, stats, accounts] = await Promise.all([
    db.getProfileRow(),
    db.getDocumentsByCategory('stock'),
    db.getDocumentsByCategory('ptr_ptc'),
    db.getDatabaseStats(),
    req.admin.role === 'superadmin' ? db.listAdmins() : Promise.resolve([])
  ]);

  return res.json({
    admin: {
      id: req.admin.id,
      username: req.admin.username,
      role: req.admin.role,
      mustChangePassword: req.admin.mustChangePassword
    },
    uploadMode: USE_BLOB ? 'blob' : 'local',
    storageLabel: USE_BLOB ? 'Vercel Blob CDN' : (IS_VERCEL ? 'Ephemeral /tmp (Connect Blob!)' : 'Local Server Disk'),
    cloudStorageMissing: Boolean(IS_VERCEL && !USE_BLOB),
    profile: db.toPublicProfile(profileRow),
    themePresets: THEME_PRESETS,
    stockDocuments,
    ptrDocuments,
    stats,
    accounts: req.admin.role === 'superadmin'
      ? accounts.map((a) => ({
          id: Number(a.id),
          username: a.username,
          role: a.role,
          mustChangePassword: Boolean(a.must_change_password),
          createdAt: a.created_at
        }))
      : []
  });
}));

// Owner-allowed store profile update (Shop Details + Owner & Pharmacist ONLY)
app.put('/api/admin/profile', requireAdmin, asyncHandler(async (req, res) => {
  const b = req.body || {};
  const shopName = sanitizeText(b.shopName, 160);
  if (!shopName) {
    return res.status(400).json({ error: 'Shop Name is required.' });
  }

  const updatedRow = await db.updateStoreInfo({
    shopName,
    tagline: sanitizeText(b.tagline, 200),
    address: sanitizeText(b.address, 600),
    contactNo: sanitizeText(b.contactNo, 60),
    email: sanitizeText(b.email, 160),
    openingHours: sanitizeText(b.openingHours, 160),
    mapsUrl: normalizeSafeUrl(b.mapsUrl),
    ownerName: sanitizeText(b.ownerName, 160),
    drugLicenseNo: sanitizeText(b.drugLicenseNo, 300),
    pharmacistName: sanitizeText(b.pharmacistName, 160),
    pharmacistRegNo: sanitizeText(b.pharmacistRegNo, 160)
  });

  return res.json({
    ok: true,
    profile: db.toPublicProfile(updatedRow)
  });
}));

// Superadmin-only branding, developer credit & social links update
app.put('/api/admin/superadmin/branding', requireSuperAdmin, asyncHandler(async (req, res) => {
  const b = req.body || {};
  const updatedRow = await db.updateBranding({
    stockSectionLabel: sanitizeText(b.stockSectionLabel, 80) || 'Stock Details',
    stockSectionNote: sanitizeText(b.stockSectionNote, 300),
    ptrSectionLabel: sanitizeText(b.ptrSectionLabel, 80) || 'Miscellaneous Highlights',
    ptrSectionNote: sanitizeText(b.ptrSectionNote, 300),
    themeColor: normalizeHexColor(b.themeColor, '#0F6B5D'),
    footerBrand: sanitizeText(b.footerBrand, 120) || 'MedStore Compliance Portal',
    showPoweredBy: b.showPoweredBy === undefined ? true : Boolean(b.showPoweredBy),
    devWhatsapp: normalizeWhatsAppValue(b.devWhatsapp),
    devEmail: normalizeSafeEmail(b.devEmail),
    devLinkedin: normalizeSafeUrl(b.devLinkedin),
    devGithub: normalizeSafeUrl(b.devGithub),
    devInstagram: normalizeSafeUrl(b.devInstagram),
    devWebsite: normalizeSafeUrl(b.devWebsite)
  });

  return res.json({
    ok: true,
    profile: db.toPublicProfile(updatedRow)
  });
}));

// Superadmin-only owner account manager
app.get('/api/admin/superadmin/accounts', requireSuperAdmin, asyncHandler(async (_req, res) => {
  const accounts = await db.listAdmins();
  return res.json({
    accounts: accounts.map((a) => ({
      id: Number(a.id),
      username: a.username,
      role: a.role,
      mustChangePassword: Boolean(a.must_change_password),
      createdAt: a.created_at
    }))
  });
}));

app.post('/api/admin/superadmin/owner-account', requireSuperAdmin, asyncHandler(async (req, res) => {
  const username = sanitizeText(req.body?.username, 60);
  const password = String(req.body?.password || '');

  if (!/^[a-zA-Z0-9._-]{3,40}$/.test(username)) {
    return res.status(400).json({
      error: 'Username must be 3–40 characters (letters, numbers, dots, underscores, or hyphens).'
    });
  }
  if (password.length < 8) {
    return res.status(400).json({ error: 'Password must be at least 8 characters long.' });
  }

  const existing = await db.getAdminByUsername(username);
  const passwordHash = hashPassword(password);

  if (existing) {
    if (existing.role === 'superadmin') {
      return res.status(400).json({ error: 'Use Superadmin Account Security to update your own superadmin password.' });
    }
    await db.updateAdminCredentials(existing.id, { username, passwordHash });
    await db.deleteOtherSessions(existing.id, '__none__');
  } else {
    await db.createAdmin({ username, passwordHash, role: 'admin', mustChangePassword: 0 });
  }

  const accounts = await db.listAdmins();
  return res.json({
    ok: true,
    accounts: accounts.map((a) => ({
      id: Number(a.id),
      username: a.username,
      role: a.role,
      mustChangePassword: Boolean(a.must_change_password),
      createdAt: a.created_at
    }))
  });
}));

app.delete('/api/admin/superadmin/accounts/:id', requireSuperAdmin, asyncHandler(async (req, res) => {
  const id = Number(req.params.id);
  if (!Number.isInteger(id) || id <= 0) {
    return res.status(400).json({ error: 'Invalid account ID.' });
  }
  if (id === Number(req.admin.id)) {
    return res.status(400).json({ error: 'You cannot delete your own active superadmin account.' });
  }
  const target = await db.getAdminById(id);
  if (!target) {
    return res.status(404).json({ error: 'Account not found.' });
  }
  if (target.role === 'superadmin') {
    return res.status(400).json({ error: 'Cannot delete a superadmin account.' });
  }
  await db.deleteAdminById(id);
  const accounts = await db.listAdmins();
  return res.json({
    ok: true,
    accounts: accounts.map((a) => ({
      id: Number(a.id),
      username: a.username,
      role: a.role,
      mustChangePassword: Boolean(a.must_change_password),
      createdAt: a.created_at
    }))
  });
}));

// ---------- Vercel Blob Direct Upload Token Endpoint ----------
app.post('/api/admin/blob/client-token', requireAdmin, asyncHandler(async (req, res) => {
  if (!USE_BLOB) {
    return res.status(400).json({ error: 'Vercel Blob is not configured on this server.' });
  }
  try {
    const result = await createUploadClientToken({
      kind: sanitizeText(req.body?.kind, 30),
      filename: sanitizeText(req.body?.filename, 200),
      contentType: sanitizeText(req.body?.contentType, 100),
      size: Number(req.body?.size || 0)
    });
    return res.json(result);
  } catch (err) {
    return res.status(400).json({ error: err.message || 'Could not generate upload token.' });
  }
}));

// Register directly uploaded image Blob
app.post('/api/admin/media/:kind/register', requireAdmin, asyncHandler(async (req, res) => {
  const kind = req.params.kind;
  const cols = MEDIA_COLUMNS[kind];
  if (!cols) {
    return res.status(404).json({ error: 'Invalid media target.' });
  }
  const url = sanitizeText(req.body?.url, 1000);
  const mimeType = sanitizeText(req.body?.contentType, 60);
  if (!isAllowedBlobUrl(url)) {
    return res.status(400).json({ error: 'Invalid Vercel Blob URL.' });
  }
  if (!['image/jpeg', 'image/png', 'image/webp'].includes(mimeType)) {
    return res.status(400).json({ error: 'Invalid image content type.' });
  }

  const currentRow = await db.getProfileRow();
  const oldRef = currentRow ? currentRow[cols.fileCol] : null;
  const updatedRow = await db.updateMediaColumns(cols.fileCol, cols.mimeCol, url, mimeType);
  if (oldRef && oldRef !== url) {
    await deleteStoredFile(oldRef, 'photo');
  }
  return res.json({ ok: true, profile: db.toPublicProfile(updatedRow) });
}));

// Register directly uploaded PDF Blob
app.post('/api/admin/documents/register', requireAdmin, asyncHandler(async (req, res) => {
  const category = sanitizeText(req.body?.category, 20);
  if (category !== 'stock' && category !== 'ptr_ptc') {
    return res.status(400).json({ error: 'Invalid document category.' });
  }
  const url = sanitizeText(req.body?.url, 1000);
  if (!isAllowedBlobUrl(url)) {
    return res.status(400).json({ error: 'Invalid Vercel Blob URL.' });
  }
  const originalFilename = sanitizeText(req.body?.originalFilename, 200) || 'document.pdf';
  const defaultTitle = path.basename(originalFilename, path.extname(originalFilename))
    .replace(/[_-]+/g, ' ')
    .trim() || (category === 'stock' ? 'Stock Details Statement' : 'Miscellaneous Highlights Statement');
  const title = sanitizeText(req.body?.title, 180) || defaultTitle;
  const description = sanitizeText(req.body?.description, 500);
  const documentDate = sanitizeText(req.body?.documentDate, 30) || new Date().toISOString().slice(0, 10);
  const fileSize = Math.max(0, Number(req.body?.fileSize || 0));
  const setFeatured = req.body?.setFeatured !== false;

  const inserted = await db.insertDocument({
    category,
    title,
    description,
    documentDate,
    originalFilename,
    storedFilename: url,
    fileSize,
    setFeatured,
    uploadedBy: req.admin.username
  });

  return res.status(201).json({
    ok: true,
    document: db.toDocumentDTO(inserted),
    stats: await db.getDatabaseStats()
  });
}));

// ---------- Copy Owner Photo -> Pharmacist Photo (Local or Blob) ----------
function isPhotoStillReferenced(profileRow, ref, excludeCol) {
  if (!profileRow || !ref) return false;
  for (const col of ['owner_photo', 'pharmacist_photo', 'logo_photo']) {
    if (col !== excludeCol && profileRow[col] === ref) {
      return true;
    }
  }
  return false;
}

app.post('/api/admin/media/copy-owner-to-pharmacist', requireAdmin, asyncHandler(async (_req, res) => {
  const row = await db.getProfileRow();
  if (!row || !row.owner_photo) {
    return res.status(400).json({ error: 'Upload an Owner Photo first.' });
  }

  let newRef;
  const mimeType = row.owner_photo_mime || 'image/jpeg';

  if (isExternalUrl(row.owner_photo)) {
    if (USE_BLOB) {
      newRef = await copyBlobFile(row.owner_photo, 'pharmacist', mimeType);
    } else {
      newRef = row.owner_photo;
    }
  } else {
    const srcPath = path.join(PHOTOS_DIR, path.basename(row.owner_photo));
    if (!fs.existsSync(srcPath)) {
      if (IS_VERCEL && !USE_BLOB) {
        return res.status(400).json({
          error: 'Cloud file storage (Vercel Blob) is not connected on this deployment, so the previously uploaded photo is no longer available on this serverless instance. Connect Vercel Blob under Storage, redeploy, and re-upload the Owner Photo.'
        });
      }
      return res.status(404).json({
        error: 'Owner photo file is missing from server storage. Please re-upload the Owner Photo and try again.'
      });
    }
    const ext = path.extname(row.owner_photo) || '.jpg';
    newRef = `${crypto.randomUUID()}${ext}`;
    fs.copyFileSync(srcPath, path.join(PHOTOS_DIR, newRef));
  }

  const oldPharmacistRef = row.pharmacist_photo;
  const updatedRow = await db.updateMediaColumns('pharmacist_photo', 'pharmacist_photo_mime', newRef, mimeType);
  if (oldPharmacistRef && oldPharmacistRef !== newRef && !isPhotoStillReferenced(updatedRow, oldPharmacistRef, 'pharmacist_photo')) {
    await deleteStoredFile(oldPharmacistRef, 'photo');
  }

  return res.json({
    ok: true,
    profile: db.toPublicProfile(updatedRow)
  });
}));

// ---------- Same-Origin Image Upload (Server-side Blob OR Local Disk) ----------
app.post('/api/admin/media/:kind', requireAdmin, (req, res) => {
  const kind = req.params.kind;
  const cols = MEDIA_COLUMNS[kind];
  if (!cols) {
    return res.status(404).json({ error: 'Invalid media target.' });
  }
  if (IS_VERCEL && !USE_BLOB) {
    return res.status(400).json({
      error: 'Vercel Blob is not connected yet. Add a Blob store in Vercel → Storage → Blob and redeploy before uploading photos.'
    });
  }
  uploadPhoto.single('photo')(req, res, async (err) => {
    try {
      if (err) {
        if (err instanceof multer.MulterError && err.code === 'LIMIT_FILE_SIZE') {
          return res.status(400).json({ error: 'Image must be 5 MB or smaller.' });
        }
        return res.status(400).json({ error: err.message || 'Image upload failed.' });
      }
      if (!req.file) {
        return res.status(400).json({ error: 'Please select an image file.' });
      }

      const header = req.file.buffer
        ? req.file.buffer.subarray(0, 32)
        : readHeaderBytes(req.file.path, 32);
      const detectedMime = detectImageMimeFromBuffer(header);
      if (!detectedMime) {
        if (req.file.path) safeUnlink(req.file.path);
        return res.status(400).json({ error: 'Uploaded file is not a valid JPG, PNG, or WebP image.' });
      }

      let storedRef;
      if (USE_BLOB) {
        storedRef = await putBufferToBlob({
          kind,
          buffer: req.file.buffer,
          originalFilename: req.file.originalname,
          mimeType: detectedMime
        });
      } else {
        storedRef = req.file.filename;
      }

      const currentRow = await db.getProfileRow();
      const oldFilename = currentRow ? currentRow[cols.fileCol] : null;
      const updatedRow = await db.updateMediaColumns(cols.fileCol, cols.mimeCol, storedRef, detectedMime);

      if (oldFilename && oldFilename !== storedRef && !isPhotoStillReferenced(updatedRow, oldFilename, cols.fileCol)) {
        await deleteStoredFile(oldFilename, 'photo');
      }

      return res.json({ ok: true, profile: db.toPublicProfile(updatedRow) });
    } catch (innerErr) {
      if (req.file?.path) safeUnlink(req.file.path);
      return res.status(500).json({ error: innerErr.message || 'Image save failed.' });
    }
  });
});

app.delete('/api/admin/media/:kind', requireAdmin, asyncHandler(async (req, res) => {
  const kind = req.params.kind;
  const cols = MEDIA_COLUMNS[kind];
  if (!cols) {
    return res.status(404).json({ error: 'Invalid media target.' });
  }
  const currentRow = await db.getProfileRow();
  const oldRef = currentRow ? currentRow[cols.fileCol] : null;
  const updatedRow = await db.updateMediaColumns(cols.fileCol, cols.mimeCol, null, null);
  if (oldRef && !isPhotoStillReferenced(updatedRow, oldRef, cols.fileCol)) {
    await deleteStoredFile(oldRef, 'photo');
  }
  return res.json({ ok: true, profile: db.toPublicProfile(updatedRow) });
}));

// ---------- Same-Origin PDF Upload (Server-side Blob OR Local Disk) ----------
app.post('/api/admin/documents', requireAdmin, (req, res) => {
  if (IS_VERCEL && !USE_BLOB) {
    return res.status(400).json({
      error: 'Vercel Blob is not connected yet. Add a Blob store in Vercel → Storage → Blob and redeploy before uploading PDFs.'
    });
  }
  uploadPdf.single('file')(req, res, async (err) => {
    try {
      if (err) {
        if (err instanceof multer.MulterError && err.code === 'LIMIT_FILE_SIZE') {
          return res.status(400).json({ error: 'PDF file must be 25 MB or smaller.' });
        }
        return res.status(400).json({ error: err.message || 'PDF upload failed.' });
      }
      if (!req.file) {
        return res.status(400).json({ error: 'Please select a PDF file to upload.' });
      }

      const category = sanitizeText(req.body?.category, 20);
      if (category !== 'stock' && category !== 'ptr_ptc') {
        if (req.file.path) safeUnlink(req.file.path);
        return res.status(400).json({ error: 'Invalid document category. Must be "stock" or "ptr_ptc".' });
      }

      const header = req.file.buffer
        ? req.file.buffer.subarray(0, 32)
        : readHeaderBytes(req.file.path, 32);
      if (!isValidPdfBuffer(header)) {
        if (req.file.path) safeUnlink(req.file.path);
        return res.status(400).json({ error: 'Uploaded file is not a valid PDF document.' });
      }

      let storedFilename;
      if (USE_BLOB) {
        storedFilename = await putBufferToBlob({
          kind: category,
          buffer: req.file.buffer,
          originalFilename: req.file.originalname,
          mimeType: 'application/pdf'
        });
      } else {
        storedFilename = req.file.filename;
      }

      const defaultTitle = path.basename(req.file.originalname, path.extname(req.file.originalname))
        .replace(/[_-]+/g, ' ')
        .trim() || (category === 'stock' ? 'Stock Details Statement' : 'Miscellaneous Highlights Statement');
      const title = sanitizeText(req.body?.title, 180) || defaultTitle;
      const description = sanitizeText(req.body?.description, 500);
      const documentDate = sanitizeText(req.body?.documentDate, 30) || new Date().toISOString().slice(0, 10);
      const setFeatured = req.body?.setFeatured !== 'false' && req.body?.setFeatured !== '0';

      const inserted = await db.insertDocument({
        category,
        title,
        description,
        documentDate,
        originalFilename: sanitizeText(req.file.originalname, 200) || 'document.pdf',
        storedFilename,
        fileSize: req.file.size,
        setFeatured,
        uploadedBy: req.admin.username
      });

      return res.status(201).json({
        ok: true,
        document: db.toDocumentDTO(inserted),
        stats: await db.getDatabaseStats()
      });
    } catch (innerErr) {
      if (req.file?.path) safeUnlink(req.file.path);
      return res.status(500).json({ error: innerErr.message || 'Failed to save document metadata.' });
    }
  });
});

app.patch('/api/admin/documents/:id', requireAdmin, asyncHandler(async (req, res) => {
  const id = Number(req.params.id);
  if (!Number.isInteger(id) || id <= 0) {
    return res.status(400).json({ error: 'Invalid document ID.' });
  }
  const existing = await db.getDocumentById(id);
  if (!existing) {
    return res.status(404).json({ error: 'Document not found.' });
  }

  const title = req.body?.title !== undefined ? sanitizeText(req.body.title, 180) : existing.title;
  const description = req.body?.description !== undefined ? sanitizeText(req.body.description, 500) : existing.description;
  const documentDate = req.body?.documentDate !== undefined ? sanitizeText(req.body.documentDate, 30) : existing.document_date;
  const makeFeatured = req.body?.isFeatured === true;

  if (!title) {
    return res.status(400).json({ error: 'Document title cannot be empty.' });
  }

  const updated = await db.updateDocument(id, {
    title,
    description,
    documentDate,
    makeFeatured,
    category: existing.category
  });

  return res.json({ ok: true, document: db.toDocumentDTO(updated) });
}));

app.delete('/api/admin/documents/:id', requireAdmin, asyncHandler(async (req, res) => {
  const id = Number(req.params.id);
  if (!Number.isInteger(id) || id <= 0) {
    return res.status(400).json({ error: 'Invalid document ID.' });
  }
  const existing = await db.getDocumentById(id);
  if (!existing) {
    return res.status(404).json({ error: 'Document not found.' });
  }

  await db.deleteDocument(id, existing);
  await deleteStoredFile(existing.stored_filename, 'pdf');

  return res.json({ ok: true, stats: await db.getDatabaseStats() });
}));

app.get('/api/admin/export-config', requireSuperAdmin, asyncHandler(async (_req, res) => {
  const profile = db.toPublicProfile(await db.getProfileRow());
  const payload = {
    schemaVersion: 1,
    exportedAt: new Date().toISOString(),
    store: {
      shopName: profile.shopName,
      tagline: profile.tagline,
      address: profile.address,
      contactNo: profile.contactNo,
      email: profile.email,
      openingHours: profile.openingHours,
      mapsUrl: profile.mapsUrl,
      ownerName: profile.ownerName,
      drugLicenseNo: profile.drugLicenseNo,
      pharmacistName: profile.pharmacistName,
      pharmacistRegNo: profile.pharmacistRegNo,
      stockSectionLabel: profile.stockSectionLabel,
      stockSectionNote: profile.stockSectionNote,
      ptrSectionLabel: profile.ptrSectionLabel,
      ptrSectionNote: profile.ptrSectionNote,
      themeColor: profile.themeColor,
      footerBrand: profile.footerBrand,
      showPoweredBy: profile.showPoweredBy,
      devWhatsapp: profile.devWhatsapp,
      devEmail: profile.devEmail,
      devLinkedin: profile.devLinkedin,
      devGithub: profile.devGithub,
      devInstagram: profile.devInstagram,
      devWebsite: profile.devWebsite
    }
  };
  const safeName = (profile.shopName || 'medstore')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '') || 'medstore';
  res.setHeader('Content-Type', 'application/json');
  res.setHeader('Content-Disposition', `attachment; filename="${safeName}-config.json"`);
  res.send(JSON.stringify(payload, null, 2));
}));

app.post('/api/admin/import-config', requireSuperAdmin, asyncHandler(async (req, res) => {
  const raw = req.body?.store || req.body;
  if (!raw || typeof raw !== 'object') {
    return res.status(400).json({ error: 'Invalid configuration JSON payload.' });
  }
  const shopName = sanitizeText(raw.shopName, 160);
  if (!shopName) {
    return res.status(400).json({ error: 'Imported JSON must contain a valid "shopName".' });
  }
  const updatedRow = await db.updateProfile({
    shopName,
    tagline: sanitizeText(raw.tagline, 200),
    address: sanitizeText(raw.address, 600),
    contactNo: sanitizeText(raw.contactNo, 60),
    email: sanitizeText(raw.email, 160),
    openingHours: sanitizeText(raw.openingHours, 160),
    mapsUrl: normalizeSafeUrl(raw.mapsUrl),
    ownerName: sanitizeText(raw.ownerName, 160),
    drugLicenseNo: sanitizeText(raw.drugLicenseNo, 300),
    pharmacistName: sanitizeText(raw.pharmacistName, 160),
    pharmacistRegNo: sanitizeText(raw.pharmacistRegNo, 160),
    stockSectionLabel: sanitizeText(raw.stockSectionLabel, 80) || 'Stock Details',
    stockSectionNote: sanitizeText(raw.stockSectionNote, 300),
    ptrSectionLabel: sanitizeText(raw.ptrSectionLabel, 80) || 'Miscellaneous Highlights',
    ptrSectionNote: sanitizeText(raw.ptrSectionNote, 300),
    themeColor: normalizeHexColor(raw.themeColor, '#0F6B5D'),
    footerBrand: sanitizeText(raw.footerBrand, 120) || 'MedStore Compliance Portal',
    showPoweredBy: raw.showPoweredBy !== false,
    devWhatsapp: normalizeWhatsAppValue(raw.devWhatsapp),
    devEmail: normalizeSafeEmail(raw.devEmail),
    devLinkedin: normalizeSafeUrl(raw.devLinkedin),
    devGithub: normalizeSafeUrl(raw.devGithub),
    devInstagram: normalizeSafeUrl(raw.devInstagram),
    devWebsite: normalizeSafeUrl(raw.devWebsite)
  });

  return res.json({ ok: true, profile: db.toPublicProfile(updatedRow) });
}));

app.post('/api/admin/reset-store', requireSuperAdmin, asyncHandler(async (req, res) => {
  const confirmation = String(req.body?.confirmText || '').trim().toUpperCase();
  if (confirmation !== 'RESET') {
    return res.status(400).json({ error: 'Please type RESET to confirm clearing store data.' });
  }

  const { currentProfile, allDocs } = await db.resetStore();

  for (const doc of allDocs) {
    await deleteStoredFile(doc.stored_filename, 'pdf');
  }
  if (currentProfile) {
    for (const key of ['owner_photo', 'pharmacist_photo', 'logo_photo']) {
      if (currentProfile[key]) {
        await deleteStoredFile(currentProfile[key], 'photo');
      }
    }
  }

  return res.json({
    ok: true,
    profile: db.toPublicProfile(await db.getProfileRow()),
    stats: await db.getDatabaseStats()
  });
}));

// Fallback 404 for unknown API routes
app.use('/api', (_req, res) => {
  res.status(404).json({ error: 'API endpoint not found.' });
});

// Fallback error handler
app.use((err, _req, res, _next) => {
  console.error('Unhandled server error:', err);
  res.status(500).json({ error: 'An unexpected server error occurred.' });
});

// Start standalone HTTP server when run directly (not when imported by Vercel serverless)
if (require.main === module && !IS_VERCEL) {
  ensureDbReady()
    .then(() => {
      db.cleanupExpiredSessions().catch(() => {});
      setInterval(() => {
        db.cleanupExpiredSessions().catch(() => {});
      }, 1000 * 60 * 60).unref();

      app.listen(PORT, HOST, () => {
        console.log(`MedStore White-Label Portal running at http://localhost:${PORT}`);
        console.log(`Admin Portal: http://localhost:${PORT}/admin`);
        console.log(`Database: ${db.engineName} | Storage: ${USE_BLOB ? 'Vercel Blob' : 'Local Disk'}`);
      });
    })
    .catch((err) => {
      console.error('Failed to start server:', err);
      process.exit(1);
    });
}

module.exports = app;
