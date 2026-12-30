'use strict';

const path = require('node:path');
const crypto = require('node:crypto');
const { USE_BLOB, PHOTOS_DIR, PDFS_DIR, MAX_PDF_SIZE_BYTES, MAX_IMAGE_SIZE_BYTES } = require('./config');
const { safeUnlink } = require('./upload');

function isExternalUrl(value) {
  return typeof value === 'string' && /^https?:\/\//i.test(value.trim());
}

function isAllowedBlobUrl(urlStr) {
  if (!isExternalUrl(urlStr)) return false;
  try {
    const parsed = new URL(urlStr);
    if (parsed.protocol !== 'https:') return false;
    const host = parsed.hostname.toLowerCase();
    return host.endsWith('.blob.vercel-storage.com') || host.endsWith('.vercel-storage.com');
  } catch {
    return false;
  }
}

function getBlobSdk() {
  return require('@vercel/blob');
}

function getBlobClientSdk() {
  return require('@vercel/blob/client');
}

async function createUploadClientToken({ kind, filename, contentType, size }) {
  const isPdf = kind === 'stock' || kind === 'ptr_ptc';
  const isImage = kind === 'owner' || kind === 'pharmacist' || kind === 'logo';
  if (!isPdf && !isImage) {
    throw new Error('Invalid upload target.');
  }

  const ext = path.extname(String(filename || '')).toLowerCase();
  const numSize = Number(size || 0);

  if (isPdf) {
    if (ext !== '.pdf') {
      throw new Error('Only PDF (.pdf) files are allowed.');
    }
    if (numSize > MAX_PDF_SIZE_BYTES) {
      throw new Error('PDF file must be 25 MB or smaller.');
    }
    const pathname = `pdfs/${kind}/${crypto.randomUUID()}.pdf`;
    const allowedContentTypes = ['application/pdf'];
    const { generateClientTokenFromReadWriteToken } = getBlobClientSdk();
    const token = await generateClientTokenFromReadWriteToken({
      token: process.env.BLOB_READ_WRITE_TOKEN,
      pathname,
      allowedContentTypes,
      maximumSizeInBytes: MAX_PDF_SIZE_BYTES,
      addRandomSuffix: false,
      allowOverwrite: false,
      validUntil: Date.now() + 10 * 60 * 1000
    });
    return { token, pathname, contentType: 'application/pdf' };
  }

  const allowedImageExts = { '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.png': 'image/png', '.webp': 'image/webp' };
  const resolvedMime = allowedImageExts[ext];
  if (!resolvedMime) {
    throw new Error('Only JPG, PNG, or WebP images are allowed.');
  }
  if (contentType && !['image/jpeg', 'image/png', 'image/webp'].includes(contentType)) {
    throw new Error('Only JPG, PNG, or WebP images are allowed.');
  }
  if (numSize > MAX_IMAGE_SIZE_BYTES) {
    throw new Error('Image must be 5 MB or smaller.');
  }

  const pathname = `photos/${kind}-${crypto.randomUUID()}${ext}`;
  const { generateClientTokenFromReadWriteToken } = getBlobClientSdk();
  const token = await generateClientTokenFromReadWriteToken({
    token: process.env.BLOB_READ_WRITE_TOKEN,
    pathname,
    allowedContentTypes: ['image/jpeg', 'image/png', 'image/webp'],
    maximumSizeInBytes: MAX_IMAGE_SIZE_BYTES,
    addRandomSuffix: false,
    allowOverwrite: false,
    validUntil: Date.now() + 10 * 60 * 1000
  });
  return { token, pathname, contentType: resolvedMime };
}

async function copyBlobFile(sourceUrl, destKind = 'pharmacist', mimeType = 'image/jpeg') {
  const extMap = { 'image/png': '.png', 'image/webp': '.webp', 'image/jpeg': '.jpg' };
  const ext = extMap[mimeType] || '.jpg';
  const pathname = `photos/${destKind}-${crypto.randomUUID()}${ext}`;
  const { copy, put } = getBlobSdk();
  try {
    const result = await copy(sourceUrl, pathname, {
      access: 'public',
      addRandomSuffix: false,
      contentType: mimeType,
      token: process.env.BLOB_READ_WRITE_TOKEN
    });
    return result.url;
  } catch (copyErr) {
    // Fallback: re-upload bytes if Blob server-side copy fails
    const fetchRes = await fetch(sourceUrl);
    if (!fetchRes.ok) {
      throw new Error(copyErr.message || 'Owner photo could not be read from cloud storage.');
    }
    const buffer = Buffer.from(await fetchRes.arrayBuffer());
    const uploaded = await put(pathname, buffer, {
      access: 'public',
      addRandomSuffix: false,
      contentType: mimeType,
      token: process.env.BLOB_READ_WRITE_TOKEN
    });
    return uploaded.url;
  }
}

async function deleteStoredFile(storedRef, localKind = 'pdf') {
  if (!storedRef) return;
  if (isExternalUrl(storedRef)) {
    if (!USE_BLOB) return;
    try {
      const { del } = getBlobSdk();
      await del(storedRef, { token: process.env.BLOB_READ_WRITE_TOKEN });
    } catch {
      // Best-effort cleanup
    }
    return;
  }
  const baseDir = localKind === 'photo' ? PHOTOS_DIR : PDFS_DIR;
  safeUnlink(path.join(baseDir, path.basename(storedRef)));
}

function getBlobDownloadRedirectUrl(blobUrl) {
  try {
    const { getDownloadUrl } = getBlobSdk();
    return getDownloadUrl(blobUrl);
  } catch {
    const sep = blobUrl.includes('?') ? '&' : '?';
    return `${blobUrl}${sep}download=1`;
  }
}

module.exports = {
  isExternalUrl,
  isAllowedBlobUrl,
  createUploadClientToken,
  copyBlobFile,
  deleteStoredFile,
  getBlobDownloadRedirectUrl
};
