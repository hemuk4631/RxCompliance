'use strict';

const { Pool } = require('@neondatabase/serverless');
const {
  DEFAULT_STORE_PROFILE,
  DEFAULT_ADMIN_USER,
  DEFAULT_ADMIN_PASS
} = require('../config');
const { hashPassword } = require('../security');

let poolInstance = null;
let initPromise = null;

function getPool() {
  if (!poolInstance) {
    poolInstance = new Pool({
      connectionString: process.env.DATABASE_URL,
      idleTimeoutMillis: 30000,
      connectionTimeoutMillis: 15000
    });
    // Prevent Node from crashing when Neon closes an idle WebSocket on scale-to-zero
    poolInstance.on('error', (err) => {
      console.warn('Neon idle client closed (will reconnect on next query):', err?.message || 'idle disconnect');
    });
  }
  return poolInstance;
}

async function ensureInitialized() {
  if (!initPromise) {
    initPromise = (async () => {
      const pool = getPool();
      await pool.query(`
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
          updated_at TEXT NOT NULL DEFAULT (to_char(now() AT TIME ZONE 'UTC', 'YYYY-MM-DD HH24:MI:SS'))
        );
      `);

      await pool.query(`
        CREATE TABLE IF NOT EXISTS documents (
          id SERIAL PRIMARY KEY,
          category TEXT NOT NULL CHECK (category IN ('stock', 'ptr_ptc')),
          title TEXT NOT NULL,
          description TEXT NOT NULL DEFAULT '',
          document_date TEXT NOT NULL DEFAULT '',
          original_filename TEXT NOT NULL,
          stored_filename TEXT NOT NULL UNIQUE,
          mime_type TEXT NOT NULL DEFAULT 'application/pdf',
          file_size BIGINT NOT NULL DEFAULT 0,
          is_featured INTEGER NOT NULL DEFAULT 0,
          uploaded_by TEXT NOT NULL DEFAULT 'admin',
          created_at TEXT NOT NULL DEFAULT (to_char(now() AT TIME ZONE 'UTC', 'YYYY-MM-DD HH24:MI:SS'))
        );
      `);

      await pool.query(`
        CREATE INDEX IF NOT EXISTS idx_documents_category_featured
          ON documents (category, is_featured DESC, created_at DESC);
      `);

      await pool.query(`
        CREATE TABLE IF NOT EXISTS admins (
          id SERIAL PRIMARY KEY,
          username TEXT NOT NULL UNIQUE,
          password_hash TEXT NOT NULL,
          role TEXT NOT NULL DEFAULT 'superadmin',
          must_change_password INTEGER NOT NULL DEFAULT 0,
          created_at TEXT NOT NULL DEFAULT (to_char(now() AT TIME ZONE 'UTC', 'YYYY-MM-DD HH24:MI:SS')),
          updated_at TEXT NOT NULL DEFAULT (to_char(now() AT TIME ZONE 'UTC', 'YYYY-MM-DD HH24:MI:SS'))
        );
      `);

      await pool.query(`
        CREATE TABLE IF NOT EXISTS sessions (
          token_hash TEXT PRIMARY KEY,
          admin_id INTEGER NOT NULL REFERENCES admins(id) ON DELETE CASCADE,
          expires_at BIGINT NOT NULL,
          created_at TEXT NOT NULL DEFAULT (to_char(now() AT TIME ZONE 'UTC', 'YYYY-MM-DD HH24:MI:SS'))
        );
      `);

      await pool.query(`
        CREATE INDEX IF NOT EXISTS idx_sessions_expires_at ON sessions (expires_at);
      `);

      // Safe idempotent migrations for existing Neon Postgres databases
      for (const col of ['dev_whatsapp', 'dev_email', 'dev_linkedin', 'dev_github', 'dev_instagram', 'dev_website']) {
        await pool.query(`ALTER TABLE store_profile ADD COLUMN IF NOT EXISTS ${col} TEXT NOT NULL DEFAULT '';`);
      }
      await pool.query(`ALTER TABLE admins ADD COLUMN IF NOT EXISTS role TEXT NOT NULL DEFAULT 'admin';`);
      await pool.query(`UPDATE admins SET role = 'admin' WHERE role = 'owner';`);

      const existing = await pool.query('SELECT id FROM store_profile WHERE id = 1');
      if (existing.rowCount === 0) {
        const p = DEFAULT_STORE_PROFILE;
        await pool.query(
          `INSERT INTO store_profile (
            id, shop_name, tagline, address, contact_no, email, opening_hours, maps_url,
            owner_name, drug_license_no, owner_photo, owner_photo_mime,
            pharmacist_name, pharmacist_reg_no, pharmacist_photo, pharmacist_photo_mime,
            logo_photo, logo_photo_mime,
            stock_section_label, stock_section_note, ptr_section_label, ptr_section_note,
            theme_color, footer_brand, show_powered_by
          ) VALUES (
            1, $1, $2, $3, $4, $5, $6, $7,
            $8, $9, $10, $11,
            $12, $13, $14, $15,
            $16, $17,
            $18, $19, $20, $21,
            $22, $23, $24
          ) ON CONFLICT (id) DO NOTHING`,
          [
            p.shop_name, p.tagline, p.address, p.contact_no, p.email, p.opening_hours, p.maps_url,
            p.owner_name, p.drug_license_no, p.owner_photo, p.owner_photo_mime,
            p.pharmacist_name, p.pharmacist_reg_no, p.pharmacist_photo, p.pharmacist_photo_mime,
            p.logo_photo, p.logo_photo_mime,
            p.stock_section_label, p.stock_section_note, p.ptr_section_label, p.ptr_section_note,
            p.theme_color, p.footer_brand, p.show_powered_by ? 1 : 0
          ]
        );
      }

      const adminCount = await pool.query('SELECT COUNT(*)::int AS count FROM admins');
      if ((adminCount.rows[0]?.count || 0) === 0) {
        const passwordHash = hashPassword(DEFAULT_ADMIN_PASS);
        const mustChange = process.env.ADMIN_PASS ? 0 : 1;
        await pool.query(
          `INSERT INTO admins (username, password_hash, role, must_change_password)
           VALUES ($1, $2, 'superadmin', $3)
           ON CONFLICT (username) DO NOTHING`,
          [DEFAULT_ADMIN_USER, passwordHash, mustChange]
        );
      } else {
        const superCount = await pool.query("SELECT COUNT(*)::int AS count FROM admins WHERE role = 'superadmin'");
        if ((superCount.rows[0]?.count || 0) === 0) {
          await pool.query("UPDATE admins SET role = 'superadmin' WHERE id = (SELECT MIN(id) FROM admins)");
        }
      }
    })().catch((err) => {
      initPromise = null;
      throw err;
    });
  }
  await initPromise;
}

async function query(sql, params = []) {
  await ensureInitialized();
  return getPool().query(sql, params);
}

module.exports = {
  engineName: 'Neon PostgreSQL',
  dbLocationLabel: 'Neon Cloud Postgres',

  async initDb() {
    await ensureInitialized();
  },

  async getProfileRow() {
    const res = await query('SELECT * FROM store_profile WHERE id = 1');
    return res.rows[0] || null;
  },

  async updateStoreInfo(f) {
    await query(
      `UPDATE store_profile
       SET
         shop_name = $1, tagline = $2, address = $3, contact_no = $4, email = $5,
         opening_hours = $6, maps_url = $7, owner_name = $8, drug_license_no = $9,
         pharmacist_name = $10, pharmacist_reg_no = $11,
         updated_at = to_char(now() AT TIME ZONE 'UTC', 'YYYY-MM-DD HH24:MI:SS')
       WHERE id = 1`,
      [
        f.shopName, f.tagline, f.address, f.contactNo, f.email,
        f.openingHours, f.mapsUrl, f.ownerName, f.drugLicenseNo,
        f.pharmacistName, f.pharmacistRegNo
      ]
    );
    return this.getProfileRow();
  },

  async updateBranding(f) {
    await query(
      `UPDATE store_profile
       SET
         stock_section_label = $1, stock_section_note = $2,
         ptr_section_label = $3, ptr_section_note = $4,
         theme_color = $5, footer_brand = $6, show_powered_by = $7,
         dev_whatsapp = $8, dev_email = $9, dev_linkedin = $10,
         dev_github = $11, dev_instagram = $12, dev_website = $13,
         updated_at = to_char(now() AT TIME ZONE 'UTC', 'YYYY-MM-DD HH24:MI:SS')
       WHERE id = 1`,
      [
        f.stockSectionLabel, f.stockSectionNote,
        f.ptrSectionLabel, f.ptrSectionNote,
        f.themeColor, f.footerBrand, f.showPoweredBy ? 1 : 0,
        f.devWhatsapp, f.devEmail, f.devLinkedin,
        f.devGithub, f.devInstagram, f.devWebsite
      ]
    );
    return this.getProfileRow();
  },

  async updateProfile(f) {
    await query(
      `UPDATE store_profile
       SET
         shop_name = $1, tagline = $2, address = $3, contact_no = $4, email = $5,
         opening_hours = $6, maps_url = $7, owner_name = $8, drug_license_no = $9,
         pharmacist_name = $10, pharmacist_reg_no = $11,
         stock_section_label = $12, stock_section_note = $13,
         ptr_section_label = $14, ptr_section_note = $15,
         theme_color = $16, footer_brand = $17, show_powered_by = $18,
         dev_whatsapp = $19, dev_email = $20, dev_linkedin = $21,
         dev_github = $22, dev_instagram = $23, dev_website = $24,
         updated_at = to_char(now() AT TIME ZONE 'UTC', 'YYYY-MM-DD HH24:MI:SS')
       WHERE id = 1`,
      [
        f.shopName, f.tagline, f.address, f.contactNo, f.email,
        f.openingHours, f.mapsUrl, f.ownerName, f.drugLicenseNo,
        f.pharmacistName, f.pharmacistRegNo,
        f.stockSectionLabel, f.stockSectionNote,
        f.ptrSectionLabel, f.ptrSectionNote,
        f.themeColor, f.footerBrand, f.showPoweredBy ? 1 : 0,
        f.devWhatsapp || '', f.devEmail || '', f.devLinkedin || '',
        f.devGithub || '', f.devInstagram || '', f.devWebsite || ''
      ]
    );
    return this.getProfileRow();
  },

  async updateMediaColumns(fileCol, mimeCol, fileRef, mimeType) {
    await query(
      `UPDATE store_profile
       SET ${fileCol} = $1, ${mimeCol} = $2,
           updated_at = to_char(now() AT TIME ZONE 'UTC', 'YYYY-MM-DD HH24:MI:SS')
       WHERE id = 1`,
      [fileRef, mimeType]
    );
    return this.getProfileRow();
  },

  async listDocuments(category) {
    if (category) {
      const res = await query(
        `SELECT * FROM documents WHERE category = $1 ORDER BY is_featured DESC, id DESC`,
        [category]
      );
      return res.rows;
    }
    const res = await query(`SELECT * FROM documents ORDER BY is_featured DESC, id DESC`);
    return res.rows;
  },

  async getDocumentById(id) {
    const res = await query('SELECT * FROM documents WHERE id = $1', [id]);
    return res.rows[0] || null;
  },

  async insertDocument(doc) {
    await ensureInitialized();
    const client = await getPool().connect();
    try {
      await client.query('BEGIN');
      if (doc.setFeatured) {
        await client.query('UPDATE documents SET is_featured = 0 WHERE category = $1', [doc.category]);
      }
      const existingFeatured = await client.query(
        'SELECT id FROM documents WHERE category = $1 AND is_featured = 1 LIMIT 1',
        [doc.category]
      );
      const featuredFlag = doc.setFeatured || existingFeatured.rowCount === 0 ? 1 : 0;
      const inserted = await client.query(
        `INSERT INTO documents (
           category, title, description, document_date,
           original_filename, stored_filename, mime_type, file_size,
           is_featured, uploaded_by
         ) VALUES ($1, $2, $3, $4, $5, $6, 'application/pdf', $7, $8, $9)
         RETURNING *`,
        [
          doc.category,
          doc.title,
          doc.description,
          doc.documentDate,
          doc.originalFilename,
          doc.storedFilename,
          doc.fileSize,
          featuredFlag,
          doc.uploadedBy
        ]
      );
      await client.query('COMMIT');
      return inserted.rows[0];
    } catch (err) {
      try { await client.query('ROLLBACK'); } catch { /* ignore */ }
      throw err;
    } finally {
      client.release();
    }
  },

  async updateDocument(id, { title, description, documentDate, makeFeatured, category }) {
    await ensureInitialized();
    const client = await getPool().connect();
    try {
      await client.query('BEGIN');
      if (makeFeatured) {
        await client.query('UPDATE documents SET is_featured = 0 WHERE category = $1', [category]);
      }
      const current = await client.query('SELECT is_featured FROM documents WHERE id = $1', [id]);
      const updated = await client.query(
        `UPDATE documents
         SET title = $1, description = $2, document_date = $3, is_featured = $4
         WHERE id = $5
         RETURNING *`,
        [title, description, documentDate, makeFeatured ? 1 : current.rows[0].is_featured, id]
      );
      await client.query('COMMIT');
      return updated.rows[0];
    } catch (err) {
      try { await client.query('ROLLBACK'); } catch { /* ignore */ }
      throw err;
    } finally {
      client.release();
    }
  },

  async deleteDocument(id, existing) {
    await ensureInitialized();
    const client = await getPool().connect();
    try {
      await client.query('BEGIN');
      await client.query('DELETE FROM documents WHERE id = $1', [id]);
      if (existing.is_featured) {
        const nextLatest = await client.query(
          'SELECT id FROM documents WHERE category = $1 ORDER BY id DESC LIMIT 1',
          [existing.category]
        );
        if (nextLatest.rowCount > 0) {
          await client.query('UPDATE documents SET is_featured = 1 WHERE id = $1', [nextLatest.rows[0].id]);
        }
      }
      await client.query('COMMIT');
    } catch (err) {
      try { await client.query('ROLLBACK'); } catch { /* ignore */ }
      throw err;
    } finally {
      client.release();
    }
  },

  async getAdminByUsername(username) {
    const res = await query('SELECT * FROM admins WHERE LOWER(username) = LOWER($1)', [username]);
    return res.rows[0] || null;
  },

  async getAdminById(id) {
    const res = await query('SELECT * FROM admins WHERE id = $1', [id]);
    return res.rows[0] || null;
  },

  async findUsernameConflict(username, excludeId) {
    const res = await query(
      'SELECT id FROM admins WHERE LOWER(username) = LOWER($1) AND id != $2',
      [username, excludeId]
    );
    return res.rows[0] || null;
  },

  async updateAdminCredentials(id, { username, passwordHash }) {
    await query(
      `UPDATE admins
       SET username = $1, password_hash = $2, must_change_password = 0,
           updated_at = to_char(now() AT TIME ZONE 'UTC', 'YYYY-MM-DD HH24:MI:SS')
       WHERE id = $3`,
      [username, passwordHash, id]
    );
  },

  async createSession({ tokenHash, adminId, expiresAt }) {
    await query(
      `INSERT INTO sessions (token_hash, admin_id, expires_at) VALUES ($1, $2, $3)`,
      [tokenHash, adminId, expiresAt]
    );
  },

  async listAdmins() {
    const res = await query(`
      SELECT id, username, role, must_change_password, created_at, updated_at
      FROM admins
      ORDER BY CASE WHEN role = 'superadmin' THEN 0 ELSE 1 END, id ASC
    `);
    return res.rows;
  },

  async createAdmin({ username, passwordHash, role = 'owner', mustChangePassword = 0 }) {
    const res = await query(
      `INSERT INTO admins (username, password_hash, role, must_change_password)
       VALUES ($1, $2, $3, $4)
       RETURNING id, username, role, must_change_password, created_at, updated_at`,
      [username, passwordHash, role, mustChangePassword ? 1 : 0]
    );
    return res.rows[0];
  },

  async deleteAdminById(id) {
    await query('DELETE FROM admins WHERE id = $1', [id]);
  },

  async getSessionWithAdmin(tokenHash) {
    const res = await query(
      `SELECT s.token_hash, s.expires_at, a.id, a.username, a.role, a.must_change_password, a.updated_at
       FROM sessions s
       JOIN admins a ON a.id = s.admin_id
       WHERE s.token_hash = $1`,
      [tokenHash]
    );
    return res.rows[0] || null;
  },

  async deleteSession(tokenHash) {
    await query('DELETE FROM sessions WHERE token_hash = $1', [tokenHash]);
  },

  async deleteOtherSessions(adminId, keepTokenHash) {
    await query('DELETE FROM sessions WHERE admin_id = $1 AND token_hash != $2', [adminId, keepTokenHash]);
  },

  async cleanupExpiredSessions() {
    await query('DELETE FROM sessions WHERE expires_at <= $1', [Date.now()]);
  },

  async getDatabaseStats() {
    const stockRes = await query("SELECT COUNT(*)::int AS c FROM documents WHERE category = 'stock'");
    const ptrRes = await query("SELECT COUNT(*)::int AS c FROM documents WHERE category = 'ptr_ptc'");
    const bytesRes = await query('SELECT COALESCE(SUM(file_size), 0)::bigint AS s FROM documents');
    return {
      engine: 'Neon PostgreSQL',
      dbPath: 'Neon Cloud Postgres',
      dbFileSize: 0,
      stockCount: Number(stockRes.rows[0]?.c || 0),
      ptrCount: Number(ptrRes.rows[0]?.c || 0),
      totalPdfBytes: Number(bytesRes.rows[0]?.s || 0)
    };
  },

  async resetStore() {
    await ensureInitialized();
    const client = await getPool().connect();
    try {
      const profileRes = await client.query('SELECT * FROM store_profile WHERE id = 1');
      const docsRes = await client.query('SELECT stored_filename FROM documents');
      await client.query('BEGIN');
      await client.query('DELETE FROM documents');
      await client.query(`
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
          updated_at = to_char(now() AT TIME ZONE 'UTC', 'YYYY-MM-DD HH24:MI:SS')
        WHERE id = 1
      `);
      await client.query('COMMIT');
      return { currentProfile: profileRes.rows[0] || null, allDocs: docsRes.rows };
    } catch (err) {
      try { await client.query('ROLLBACK'); } catch { /* ignore */ }
      throw err;
    } finally {
      client.release();
    }
  }
};
