'use strict';

const fs = require('node:fs');
const { DatabaseSync } = require('node:sqlite');
const {
  DB_PATH,
  DEFAULT_STORE_PROFILE,
  DEFAULT_ADMIN_USER,
  DEFAULT_ADMIN_PASS,
  ensureDirectories
} = require('../config');
const { hashPassword } = require('../security');

let dbInstance = null;

function getDb() {
  if (dbInstance) return dbInstance;
  ensureDirectories();
  const db = new DatabaseSync(DB_PATH);
  db.exec('PRAGMA journal_mode = WAL;');
  db.exec('PRAGMA foreign_keys = ON;');
  db.exec('PRAGMA busy_timeout = 5000;');
  initializeSchema(db);
  seedDefaults(db);
  dbInstance = db;
  return db;
}

function initializeSchema(db) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS store_profile (
      id INTEGER PRIMARY KEY CHECK (id = 1),
      shop_name TEXT NOT NULL DEFAULT '',
      tagline TEXT NOT NULL DEFAULT '',
      address TEXT NOT NULL DEFAULT '',
      contact_no TEXT NOT NULL DEFAULT '',
      email TEXT NOT NULL DEFAULT '',
      opening_hours TEXT NOT NULL DEFAULT '',
      maps_url TEXT NOT NULL DEFAULT '',
      owner_name TEXT NOT NULL DEFAULT '',
      drug_license_no TEXT NOT NULL DEFAULT '',
      owner_photo TEXT,
      owner_photo_mime TEXT,
      pharmacist_name TEXT NOT NULL DEFAULT '',
      pharmacist_reg_no TEXT NOT NULL DEFAULT '',
      pharmacist_photo TEXT,
      pharmacist_photo_mime TEXT,
      logo_photo TEXT,
      logo_photo_mime TEXT,
      stock_section_label TEXT NOT NULL DEFAULT 'Stock Details',
      stock_section_note TEXT NOT NULL DEFAULT '',
      ptr_section_label TEXT NOT NULL DEFAULT 'Miscellaneous Highlights',
      ptr_section_note TEXT NOT NULL DEFAULT '',
      theme_color TEXT NOT NULL DEFAULT '#0F6B5D',
      footer_brand TEXT NOT NULL DEFAULT 'MedStore Compliance Portal',
      show_powered_by INTEGER NOT NULL DEFAULT 1,
      dev_whatsapp TEXT NOT NULL DEFAULT '',
      dev_email TEXT NOT NULL DEFAULT '',
      dev_linkedin TEXT NOT NULL DEFAULT '',
      dev_github TEXT NOT NULL DEFAULT '',
      dev_instagram TEXT NOT NULL DEFAULT '',
      dev_website TEXT NOT NULL DEFAULT '',
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS documents (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      category TEXT NOT NULL CHECK (category IN ('stock', 'ptr_ptc')),
      title TEXT NOT NULL,
      description TEXT NOT NULL DEFAULT '',
      document_date TEXT NOT NULL DEFAULT '',
      original_filename TEXT NOT NULL,
      stored_filename TEXT NOT NULL UNIQUE,
      mime_type TEXT NOT NULL DEFAULT 'application/pdf',
      file_size INTEGER NOT NULL DEFAULT 0,
      is_featured INTEGER NOT NULL DEFAULT 0,
      uploaded_by TEXT NOT NULL DEFAULT 'admin',
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE INDEX IF NOT EXISTS idx_documents_category_featured
      ON documents (category, is_featured DESC, created_at DESC);

    CREATE TABLE IF NOT EXISTS admins (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      username TEXT NOT NULL UNIQUE COLLATE NOCASE,
      password_hash TEXT NOT NULL,
      role TEXT NOT NULL DEFAULT 'superadmin',
      must_change_password INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS sessions (
      token_hash TEXT PRIMARY KEY,
      admin_id INTEGER NOT NULL,
      expires_at INTEGER NOT NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      FOREIGN KEY (admin_id) REFERENCES admins(id) ON DELETE CASCADE
    );

    CREATE INDEX IF NOT EXISTS idx_sessions_expires_at
      ON sessions (expires_at);
  `);

  // Safe migrations for existing SQLite databases
  const profileCols = new Set(db.prepare('PRAGMA table_info(store_profile)').all().map((c) => c.name));
  for (const col of ['dev_whatsapp', 'dev_email', 'dev_linkedin', 'dev_github', 'dev_instagram', 'dev_website']) {
    if (!profileCols.has(col)) {
      db.exec(`ALTER TABLE store_profile ADD COLUMN ${col} TEXT NOT NULL DEFAULT '';`);
    }
  }
  const adminCols = new Set(db.prepare('PRAGMA table_info(admins)').all().map((c) => c.name));
  if (!adminCols.has('role')) {
    db.exec(`ALTER TABLE admins ADD COLUMN role TEXT NOT NULL DEFAULT 'admin';`);
    // Promote existing accounts to superadmin if no superadmin exists
    db.exec(`UPDATE admins SET role = 'superadmin';`);
  }
  db.exec(`UPDATE admins SET role = 'admin' WHERE role = 'owner';`);
}

function seedDefaults(db) {
  const existingProfile = db.prepare('SELECT id FROM store_profile WHERE id = 1').get();
  if (!existingProfile) {
    const p = DEFAULT_STORE_PROFILE;
    db.prepare(`
      INSERT INTO store_profile (
        id, shop_name, tagline, address, contact_no, email, opening_hours, maps_url,
        owner_name, drug_license_no, owner_photo, owner_photo_mime,
        pharmacist_name, pharmacist_reg_no, pharmacist_photo, pharmacist_photo_mime,
        logo_photo, logo_photo_mime,
        stock_section_label, stock_section_note, ptr_section_label, ptr_section_note,
        theme_color, footer_brand, show_powered_by, updated_at
      ) VALUES (
        1, ?, ?, ?, ?, ?, ?, ?,
        ?, ?, ?, ?,
        ?, ?, ?, ?,
        ?, ?,
        ?, ?, ?, ?,
        ?, ?, ?, datetime('now')
      )
    `).run(
      p.shop_name, p.tagline, p.address, p.contact_no, p.email, p.opening_hours, p.maps_url,
      p.owner_name, p.drug_license_no, p.owner_photo, p.owner_photo_mime,
      p.pharmacist_name, p.pharmacist_reg_no, p.pharmacist_photo, p.pharmacist_photo_mime,
      p.logo_photo, p.logo_photo_mime,
      p.stock_section_label, p.stock_section_note, p.ptr_section_label, p.ptr_section_note,
      p.theme_color, p.footer_brand, p.show_powered_by ? 1 : 0
    );
  }

  const adminCount = db.prepare('SELECT COUNT(*) AS count FROM admins').get();
  if (!adminCount || Number(adminCount.count) === 0) {
    const passwordHash = hashPassword(DEFAULT_ADMIN_PASS);
    const mustChange = process.env.ADMIN_PASS ? 0 : 1;
    db.prepare(`
      INSERT INTO admins (username, password_hash, role, must_change_password)
      VALUES (?, ?, 'superadmin', ?)
    `).run(DEFAULT_ADMIN_USER, passwordHash, mustChange);
  } else {
    const superCount = db.prepare("SELECT COUNT(*) AS count FROM admins WHERE role = 'superadmin'").get();
    if (!superCount || Number(superCount.count) === 0) {
      db.exec("UPDATE admins SET role = 'superadmin' WHERE id = (SELECT MIN(id) FROM admins);");
    }
  }
}

module.exports = {
  engineName: 'SQLite (WAL)',
  dbLocationLabel: 'data/medstore.db',

  async initDb() {
    getDb();
  },

  async getProfileRow() {
    return getDb().prepare('SELECT * FROM store_profile WHERE id = 1').get();
  },

  async updateStoreInfo(f) {
    getDb().prepare(`
      UPDATE store_profile
      SET
        shop_name = ?, tagline = ?, address = ?, contact_no = ?, email = ?,
        opening_hours = ?, maps_url = ?, owner_name = ?, drug_license_no = ?,
        pharmacist_name = ?, pharmacist_reg_no = ?,
        updated_at = datetime('now')
      WHERE id = 1
    `).run(
      f.shopName, f.tagline, f.address, f.contactNo, f.email,
      f.openingHours, f.mapsUrl, f.ownerName, f.drugLicenseNo,
      f.pharmacistName, f.pharmacistRegNo
    );
    return this.getProfileRow();
  },

  async updateBranding(f) {
    getDb().prepare(`
      UPDATE store_profile
      SET
        stock_section_label = ?, stock_section_note = ?,
        ptr_section_label = ?, ptr_section_note = ?,
        theme_color = ?, footer_brand = ?, show_powered_by = ?,
        dev_whatsapp = ?, dev_email = ?, dev_linkedin = ?,
        dev_github = ?, dev_instagram = ?, dev_website = ?,
        updated_at = datetime('now')
      WHERE id = 1
    `).run(
      f.stockSectionLabel, f.stockSectionNote,
      f.ptrSectionLabel, f.ptrSectionNote,
      f.themeColor, f.footerBrand, f.showPoweredBy ? 1 : 0,
      f.devWhatsapp, f.devEmail, f.devLinkedin,
      f.devGithub, f.devInstagram, f.devWebsite
    );
    return this.getProfileRow();
  },

  async updateProfile(f) {
    getDb().prepare(`
      UPDATE store_profile
      SET
        shop_name = ?, tagline = ?, address = ?, contact_no = ?, email = ?,
        opening_hours = ?, maps_url = ?, owner_name = ?, drug_license_no = ?,
        pharmacist_name = ?, pharmacist_reg_no = ?,
        stock_section_label = ?, stock_section_note = ?,
        ptr_section_label = ?, ptr_section_note = ?,
        theme_color = ?, footer_brand = ?, show_powered_by = ?,
        dev_whatsapp = ?, dev_email = ?, dev_linkedin = ?,
        dev_github = ?, dev_instagram = ?, dev_website = ?,
        updated_at = datetime('now')
      WHERE id = 1
    `).run(
      f.shopName, f.tagline, f.address, f.contactNo, f.email,
      f.openingHours, f.mapsUrl, f.ownerName, f.drugLicenseNo,
      f.pharmacistName, f.pharmacistRegNo,
      f.stockSectionLabel, f.stockSectionNote,
      f.ptrSectionLabel, f.ptrSectionNote,
      f.themeColor, f.footerBrand, f.showPoweredBy ? 1 : 0,
      f.devWhatsapp || '', f.devEmail || '', f.devLinkedin || '',
      f.devGithub || '', f.devInstagram || '', f.devWebsite || ''
    );
    return this.getProfileRow();
  },

  async updateMediaColumns(fileCol, mimeCol, fileRef, mimeType) {
    getDb().prepare(`
      UPDATE store_profile
      SET ${fileCol} = ?, ${mimeCol} = ?, updated_at = datetime('now')
      WHERE id = 1
    `).run(fileRef, mimeType);
    return this.getProfileRow();
  },

  async listDocuments(category) {
    const db = getDb();
    if (category) {
      return db.prepare(`
        SELECT * FROM documents
        WHERE category = ?
        ORDER BY is_featured DESC, id DESC
      `).all(category);
    }
    return db.prepare(`
      SELECT * FROM documents
      ORDER BY is_featured DESC, id DESC
    `).all();
  },

  async getDocumentById(id) {
    return getDb().prepare('SELECT * FROM documents WHERE id = ?').get(id);
  },

  async insertDocument(doc) {
    const db = getDb();
    db.exec('BEGIN');
    try {
      if (doc.setFeatured) {
        db.prepare('UPDATE documents SET is_featured = 0 WHERE category = ?').run(doc.category);
      }
      const existingFeatured = db.prepare(
        'SELECT id FROM documents WHERE category = ? AND is_featured = 1 LIMIT 1'
      ).get(doc.category);
      const featuredFlag = doc.setFeatured || !existingFeatured ? 1 : 0;

      const info = db.prepare(`
        INSERT INTO documents (
          category, title, description, document_date,
          original_filename, stored_filename, mime_type, file_size,
          is_featured, uploaded_by, created_at
        ) VALUES (?, ?, ?, ?, ?, ?, 'application/pdf', ?, ?, ?, datetime('now'))
      `).run(
        doc.category,
        doc.title,
        doc.description,
        doc.documentDate,
        doc.originalFilename,
        doc.storedFilename,
        doc.fileSize,
        featuredFlag,
        doc.uploadedBy
      );
      db.exec('COMMIT');
      return db.prepare('SELECT * FROM documents WHERE id = ?').get(info.lastInsertRowid);
    } catch (err) {
      try { db.exec('ROLLBACK'); } catch { /* ignore */ }
      throw err;
    }
  },

  async updateDocument(id, { title, description, documentDate, makeFeatured, category }) {
    const db = getDb();
    db.exec('BEGIN');
    try {
      if (makeFeatured) {
        db.prepare('UPDATE documents SET is_featured = 0 WHERE category = ?').run(category);
      }
      const current = db.prepare('SELECT is_featured FROM documents WHERE id = ?').get(id);
      db.prepare(`
        UPDATE documents
        SET title = ?, description = ?, document_date = ?, is_featured = ?
        WHERE id = ?
      `).run(title, description, documentDate, makeFeatured ? 1 : current.is_featured, id);
      db.exec('COMMIT');
      return db.prepare('SELECT * FROM documents WHERE id = ?').get(id);
    } catch (err) {
      try { db.exec('ROLLBACK'); } catch { /* ignore */ }
      throw err;
    }
  },

  async deleteDocument(id, existing) {
    const db = getDb();
    db.exec('BEGIN');
    try {
      db.prepare('DELETE FROM documents WHERE id = ?').run(id);
      if (existing.is_featured) {
        const nextLatest = db.prepare(`
          SELECT id FROM documents WHERE category = ? ORDER BY id DESC LIMIT 1
        `).get(existing.category);
        if (nextLatest) {
          db.prepare('UPDATE documents SET is_featured = 1 WHERE id = ?').run(nextLatest.id);
        }
      }
      db.exec('COMMIT');
    } catch (err) {
      try { db.exec('ROLLBACK'); } catch { /* ignore */ }
      throw err;
    }
  },

  async getAdminByUsername(username) {
    return getDb().prepare('SELECT * FROM admins WHERE username = ?').get(username);
  },

  async getAdminById(id) {
    return getDb().prepare('SELECT * FROM admins WHERE id = ?').get(id);
  },

  async findUsernameConflict(username, excludeId) {
    return getDb().prepare('SELECT id FROM admins WHERE username = ? AND id != ?').get(username, excludeId);
  },

  async updateAdminCredentials(id, { username, passwordHash }) {
    getDb().prepare(`
      UPDATE admins
      SET username = ?, password_hash = ?, must_change_password = 0, updated_at = datetime('now')
      WHERE id = ?
    `).run(username, passwordHash, id);
  },

  async createSession({ tokenHash, adminId, expiresAt }) {
    getDb().prepare(`
      INSERT INTO sessions (token_hash, admin_id, expires_at)
      VALUES (?, ?, ?)
    `).run(tokenHash, adminId, expiresAt);
  },

  async listAdmins() {
    return getDb().prepare(`
      SELECT id, username, role, must_change_password, created_at, updated_at
      FROM admins
      ORDER BY CASE WHEN role = 'superadmin' THEN 0 ELSE 1 END, id ASC
    `).all();
  },

  async createAdmin({ username, passwordHash, role = 'owner', mustChangePassword = 0 }) {
    const info = getDb().prepare(`
      INSERT INTO admins (username, password_hash, role, must_change_password, updated_at)
      VALUES (?, ?, ?, ?, datetime('now'))
    `).run(username, passwordHash, role, mustChangePassword ? 1 : 0);
    return getDb().prepare('SELECT id, username, role, must_change_password, created_at, updated_at FROM admins WHERE id = ?').get(info.lastInsertRowid);
  },

  async deleteAdminById(id) {
    getDb().prepare('DELETE FROM admins WHERE id = ?').run(id);
  },

  async getSessionWithAdmin(tokenHash) {
    return getDb().prepare(`
      SELECT s.token_hash, s.expires_at, a.id, a.username, a.role, a.must_change_password, a.updated_at
      FROM sessions s
      JOIN admins a ON a.id = s.admin_id
      WHERE s.token_hash = ?
    `).get(tokenHash);
  },

  async deleteSession(tokenHash) {
    getDb().prepare('DELETE FROM sessions WHERE token_hash = ?').run(tokenHash);
  },

  async deleteOtherSessions(adminId, keepTokenHash) {
    getDb().prepare('DELETE FROM sessions WHERE admin_id = ? AND token_hash != ?').run(adminId, keepTokenHash);
  },

  async cleanupExpiredSessions() {
    getDb().prepare('DELETE FROM sessions WHERE expires_at <= ?').run(Date.now());
  },

  async getDatabaseStats() {
    const db = getDb();
    let dbFileSize = 0;
    try {
      dbFileSize = fs.statSync(DB_PATH).size;
    } catch {
      dbFileSize = 0;
    }
    const stockCount = db.prepare("SELECT COUNT(*) AS c FROM documents WHERE category = 'stock'").get().c;
    const ptrCount = db.prepare("SELECT COUNT(*) AS c FROM documents WHERE category = 'ptr_ptc'").get().c;
    const totalBytes = db.prepare('SELECT COALESCE(SUM(file_size), 0) AS s FROM documents').get().s;
    return {
      engine: 'SQLite (WAL)',
      dbPath: 'data/medstore.db',
      dbFileSize,
      stockCount: Number(stockCount),
      ptrCount: Number(ptrCount),
      totalPdfBytes: Number(totalBytes)
    };
  },

  async resetStore() {
    const db = getDb();
    const currentProfile = db.prepare('SELECT * FROM store_profile WHERE id = 1').get();
    const allDocs = db.prepare('SELECT stored_filename FROM documents').all();
    db.exec('BEGIN');
    try {
      db.prepare('DELETE FROM documents').run();
      db.prepare(`
        UPDATE store_profile
        SET
          shop_name = 'New Medical Store',
          tagline = 'Licensed Retail Pharmacy',
          address = '',
          contact_no = '',
          email = '',
          opening_hours = '',
          maps_url = '',
          owner_name = '',
          drug_license_no = '',
          owner_photo = NULL,
          owner_photo_mime = NULL,
          pharmacist_name = '',
          pharmacist_reg_no = '',
          pharmacist_photo = NULL,
          pharmacist_photo_mime = NULL,
          logo_photo = NULL,
          logo_photo_mime = NULL,
          stock_section_label = 'Stock Details',
          stock_section_note = 'View and download the latest uploaded medicine stock inventory statement (PDF).',
          ptr_section_label = 'Miscellaneous Highlights',
          ptr_section_note = 'Access Miscellaneous Highlights documents and notices.',
          theme_color = '#0F6B5D',
          footer_brand = 'MedStore Compliance Portal',
          show_powered_by = 1,
          updated_at = datetime('now')
        WHERE id = 1
      `).run();
      db.exec('COMMIT');
    } catch (err) {
      try { db.exec('ROLLBACK'); } catch { /* ignore */ }
      throw err;
    }
    return { currentProfile, allDocs };
  }
};
