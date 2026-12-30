'use strict';

const db = require('../db');
const { hashPassword } = require('../security');
const { DEFAULT_ADMIN_USER, DEFAULT_ADMIN_PASS } = require('../config');

(async () => {
  const args = process.argv.slice(2);
  const username = (args[0] || DEFAULT_ADMIN_USER).trim();
  const newPassword = args[1] || DEFAULT_ADMIN_PASS;

  if (newPassword.length < 8) {
    console.error('Error: Password must be at least 8 characters long.');
    process.exit(1);
  }

  await db.initDb();
  const hash = hashPassword(newPassword);
  const existing = await db.getAdminByUsername(username);

  if (existing) {
    await db.updateAdminCredentials(existing.id, { username, passwordHash: hash });
    await db.deleteOtherSessions(existing.id, '__none__');
    console.log(`Password updated for admin "${username}". All active sessions cleared.`);
  } else {
    console.error(`Admin "${username}" not found.`);
    process.exit(1);
  }
})().catch((err) => {
  console.error(err);
  process.exit(1);
});
