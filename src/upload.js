'use strict';

const path = require('node:path');
const fs = require('node:fs');
const crypto = require('node:crypto');
const multer = require('multer');
const {
  USE_BLOB,
  PHOTOS_DIR,
  PDFS_DIR,
  MAX_PDF_SIZE_BYTES,
  MAX_IMAGE_SIZE_BYTES
} = require('./config');

function safeUnlink(filePath) {
  if (!filePath) return;
  try {
    if (fs.existsSync(filePath)) {
      fs.unlinkSync(filePath);
    }
  } catch {
    // Best-effort cleanup
  }
}

function readHeaderBytes(filePath, length = 32) {
  let fd;
  try {
    fd = fs.openSync(filePath, 'r');
    const buf = Buffer.alloc(length);
    const bytesRead = fs.readSync(fd, buf, 0, length, 0);
    return buf.subarray(0, bytesRead);
  } finally {
    if (fd !== undefined) fs.closeSync(fd);
  }
}

const pdfStorage = USE_BLOB
  ? multer.memoryStorage()
  : multer.diskStorage({
      destination: (_req, _file, cb) => cb(null, PDFS_DIR),
      filename: (_req, _file, cb) => cb(null, `${crypto.randomUUID()}.pdf`)
    });

const uploadPdf = multer({
  storage: pdfStorage,
  limits: {
    fileSize: MAX_PDF_SIZE_BYTES,
    files: 1
  },
  fileFilter: (_req, file, cb) => {
    const ext = path.extname(file.originalname || '').toLowerCase();
    const mimeOk =
      file.mimetype === 'application/pdf' ||
      file.mimetype === 'application/x-pdf' ||
      file.mimetype === 'application/octet-stream';
    if (ext !== '.pdf' || !mimeOk) {
      return cb(new Error('Only valid PDF (.pdf) files are allowed.'));
    }
    cb(null, true);
  }
});

const photoStorage = USE_BLOB
  ? multer.memoryStorage()
  : multer.diskStorage({
      destination: (_req, _file, cb) => cb(null, PHOTOS_DIR),
      filename: (_req, file, cb) => {
        const ext = path.extname(file.originalname || '').toLowerCase();
        const safeExt = ['.jpg', '.jpeg', '.png', '.webp'].includes(ext) ? ext : '.img';
        cb(null, `${crypto.randomUUID()}${safeExt}`);
      }
    });

const uploadPhoto = multer({
  storage: photoStorage,
  limits: {
    fileSize: MAX_IMAGE_SIZE_BYTES,
    files: 1
  },
  fileFilter: (_req, file, cb) => {
    const allowedMimes = ['image/jpeg', 'image/png', 'image/webp'];
    const ext = path.extname(file.originalname || '').toLowerCase();
    const allowedExts = ['.jpg', '.jpeg', '.png', '.webp'];
    if (!allowedMimes.includes(file.mimetype) || !allowedExts.includes(ext)) {
      return cb(new Error('Only JPG, PNG, or WebP images are allowed.'));
    }
    cb(null, true);
  }
});

module.exports = {
  uploadPdf,
  uploadPhoto,
  safeUnlink,
  readHeaderBytes
};
