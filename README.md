# RxCompliance White-Label Compliance Portal

A turnkey, white-labelled medical store / pharmacy information and compliance portal supporting **two modes automatically**:

- **Free Cloud Mode (Vercel + Neon Postgres + Vercel Blob)** — **\$0, No Credit Card, No 7-Day Pause**, handles large PDF uploads (up to 25 MB) directly to Vercel Blob CDN.
- **Local Mode (SQLite + Local Disk)** — Zero cloud setup needed on your laptop (`npm start`).

---

## Deploy Free on Vercel (No Card • No 7-Day Pause)

### Step 1: Push this folder to GitHub
Create a GitHub repository and push this project. (Make sure `.env`, `data/`, and `node_modules/` stay ignored — they already are in `.gitignore`.)

### Step 2: Create a Free Neon PostgreSQL Database (No Card)
1. Go to https://neon.tech and sign up free (**no credit card required**).
2. Create a new project (e.g. `RxCompliance-db`).
3. Copy your **Connection String** (`postgresql://...@ep-xxx.neon.tech/neondb?sslmode=require`).
5. Under **Environment Variables**, add:
   - `DATABASE_URL` = *(paste your Neon connection string)*
   - `ADMIN_USER` = `admin` *(or any username you prefer)*
   - `ADMIN_PASS` = *(choose a strong password, min 8 characters)*
   - `FORCE_SECURE_COOKIES` = `true`
6. In your Vercel project dashboard, open **Storage → Create Database → Blob** (Free tier — **1 GB storage, 10 GB/mo transfer, no card**).
   - Connect it to your project so Vercel automatically adds `BLOB_READ_WRITE_TOKEN`.

Done! PDF/photo uploads go straight to Vercel Blob CDN (no 4.5 MB limit).

---

## Local Development (Zero Setup)
```bash
npm install
npm start
```
Open:
- **Public Home Page:** `http://localhost:3000`
- **Stock Details PDF Viewer:** `http://localhost:3000/documents/stock`
- **Miscellaneous Highlights PDF Viewer:** `http://localhost:3000/documents/ptr-ptc`
- **Admin Portal:** `http://localhost:3000/admin`

Default local admin credentials (when `ADMIN_PASS` isn't set):
- **Username:** `admin`
- **Password:** `Admin@...1`

To reset an admin password from the terminal:
```bash
npm run reset-admin -- admin YourNewStrongPass123
```

---

## White-Label Features Included
- **Home Page (`/`):**
  - Shop Name, Address, Contact No. (click-to-call + copy)
  - Owner / License Holder Name, Drug Licence No. (copyable badges), Owner's Photo
  - Pharmacist Name, Pharmacist Registration No., Pharmacist's Photo
  - Stock Details (clickable PDF viewer `/documents/stock`), Miscellaneous Highlights (clickable PDF viewer `/documents/ptr-ptc`)
- **Admin Console (`/admin`):**
  - Secure `scrypt` password hashing + `HttpOnly` sessions stored in DB (Neon Postgres or SQLite)
  - Readiness checklist for all shop, owner, pharmacist, and PDF document fields
  - Drag-and-drop PDF uploads (up to 25 MB, validated by PDF magic bytes)
  - Direct upload progress percentage in Vercel Blob mode
  - One-click **Copy Owner → Pharmacist** name & photo helper
  - Theme color presets + custom hex color picker + editable labels & footer branding
  - Portable JSON Export / Import + **Clear & Reset Store** (`RESET`) to hand the portal to a new owner
