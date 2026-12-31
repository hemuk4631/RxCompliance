'use strict';

const crypto = require('node:crypto');

const SESSION_COOKIE_MAX_AGE_SEC = 60 * 60 * 24 * 7;

function hashPassword(password) {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(password, salt, 64).toString('hex');
  return `${salt}:${derived}`;
}

function verifyPassword(password, storedHash) {
  if (!storedHash || typeof storedHash !== 'string' || !storedHash.includes(':')) {
    return false;
  }
  const [salt, keyHex] = storedHash.split(':');
  if (!salt || !keyHex) return false;
  const expectedBuf = Buffer.from(keyHex, 'hex');
  const actualBuf = crypto.scryptSync(password, salt, expectedBuf.length);
  if (expectedBuf.length !== actualBuf.length) return false;
  return crypto.timingSafeEqual(expectedBuf, actualBuf);
}

function createSessionToken() {
  return crypto.randomBytes(32).toString('base64url');
}

function hashToken(token) {
  return crypto.createHash('sha256').update(String(token)).digest('hex');
}

function parseCookies(cookieHeader) {
  const cookies = {};
  if (!cookieHeader || typeof cookieHeader !== 'string') return cookies;
  const parts = cookieHeader.split(';');
  for (const part of parts) {
    const eqIndex = part.indexOf('=');
    if (eqIndex <= 0) continue;
    const key = part.slice(0, eqIndex).trim();
    const rawVal = part.slice(eqIndex + 1).trim();
    try {
      cookies[key] = decodeURIComponent(rawVal);
    } catch {
      cookies[key] = rawVal;
    }
  }
  return cookies;
}

function isSecureRequest(req) {
  if (process.env.FORCE_SECURE_COOKIES === 'true') return true;
  if (req.secure) return true;
  const xfProto = req.headers['x-forwarded-proto'];
  if (typeof xfProto === 'string' && xfProto.split(',')[0].trim() === 'https') return true;
  return false;
}

function setSessionCookie(res, req, cookieName, token) {
  const attrs = [
    `${cookieName}=${encodeURIComponent(token)}`,
    'Path=/',
    'HttpOnly',
    'SameSite=Lax',
    `Max-Age=${SESSION_COOKIE_MAX_AGE_SEC}`
  ];
  if (isSecureRequest(req)) {
    attrs.push('Secure');
  }
  res.setHeader('Set-Cookie', attrs.join('; '));
}

function clearSessionCookie(res, req, cookieName) {
  const attrs = [
    `${cookieName}=`,
    'Path=/',
    'HttpOnly',
    'SameSite=Lax',
    'Max-Age=0'
  ];
  if (isSecureRequest(req)) {
    attrs.push('Secure');
  }
  res.setHeader('Set-Cookie', attrs.join('; '));
}

function isValidPdfBuffer(buffer) {
  if (!buffer || buffer.length < 5) return false;
  // Standard PDF header starts with %PDF- (allow optional leading whitespace/BOM within first 16 bytes)
  const headerSlice = buffer.subarray(0, 16).toString('latin1');
  return headerSlice.includes('%PDF-');
}

function detectImageMimeFromBuffer(buffer) {
  if (!buffer || buffer.length < 12) return null;
  // PNG: 89 50 4E 47 0D 0A 1A 0A
  if (
    buffer[0] === 0x89 &&
    buffer[1] === 0x50 &&
    buffer[2] === 0x4e &&
    buffer[3] === 0x47
  ) {
    return 'image/png';
  }
  // JPEG: FF D8 FF
  if (buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) {
    return 'image/jpeg';
  }
  // WEBP: RIFF....WEBP
  if (
    buffer.subarray(0, 4).toString('ascii') === 'RIFF' &&
    buffer.subarray(8, 12).toString('ascii') === 'WEBP'
  ) {
    return 'image/webp';
  }
  return null;
}

function sanitizeDownloadFilename(name, fallback = 'document.pdf') {
  const base = String(name || fallback)
    .replace(/[\r\n"\\/:*?<>|]/g, '_')
    .replace(/\s+/g, ' ')
    .trim();
  if (!base) return fallback;
  return base.toLowerCase().endsWith('.pdf') ? base : `${base}.pdf`;
}

function normalizeHexColor(value, fallback = '#0F6B5D') {
  const str = String(value || '').trim();
  if (/^#[0-9a-fA-F]{6}$/.test(str)) {
    return str.toUpperCase();
  }
  return fallback;
}

function normalizeSafeUrl(value) {
  const str = String(value || '').trim();
  if (!str) return '';
  try {
    const parsed = new URL(str);
    if (parsed.protocol === 'https:' || parsed.protocol === 'http:') {
      return parsed.toString();
    }
    return '';
  } catch {
    return '';
  }
}

function normalizeWhatsAppValue(value) {
  const str = String(value || '').trim();
  if (!str) return '';
  if (/^https?:\/\//i.test(str)) {
    return normalizeSafeUrl(str);
  }
  const digits = str.replace(/[^\d]/g, '');
  if (!digits) return '';
  // Auto-prefix India code 91 for standard 10-digit mobile numbers
  const fullDigits = digits.length === 10 ? `91${digits}` : digits;
  return `https://wa.me/${fullDigits}`;
}

function normalizeSafeEmail(value) {
  const str = String(value || '').trim();
  if (!str) return '';
  if (/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(str)) {
    return str;
  }
  return '';
}

module.exports = {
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
};
