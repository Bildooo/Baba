'use strict';

/*
 * Změní heslo existujícího uživatele přímo v databázi.
 * Použijte, když se nemůžete přihlásit jako správce a resetovat heslo v aplikaci.
 *
 * Použití (Windows PowerShell):
 *   $env:TURSO_DATABASE_URL = "libsql://nazev.turso.io"
 *   $env:TURSO_AUTH_TOKEN   = "token"
 *   npm run set-password -- Robertt Mojebaraheslo1
 *
 * Cíl se bere z TURSO_DATABASE_URL v .env; bez ní se použije data/sklad.db.
 */

const crypto = require('node:crypto');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const { createClient } = require('@libsql/client');
const { loadEnv } = require('../env');

loadEnv();

const TURSO_URL = String(process.env.TURSO_DATABASE_URL || '').trim();
const TURSO_TOKEN = String(process.env.TURSO_AUTH_TOKEN || '').trim();
const LOCAL_URL = pathToFileURL(path.join(__dirname, '..', 'data', 'sklad.db')).href;
const DB_URL = TURSO_URL || LOCAL_URL;

function fail(message) {
  console.error(`\nCHYBA: ${message}\n`);
  process.exit(1);
}

function hashPassword(password) {
  const salt = crypto.randomBytes(16).toString('hex');
  const hash = crypto.scryptSync(String(password), salt, 64).toString('hex');
  return `scrypt$${salt}$${hash}`;
}

async function main() {
  const [username, password] = process.argv.slice(2);
  if (!username || !password) {
    fail('Použití: npm run set-password -- <uživatelské jméno> <nové heslo>');
  }
  if (password.length < 6) fail('Heslo musí mít alespoň 6 znaků.');
  if (password.length > 128) fail('Heslo je příliš dlouhé.');

  const client = createClient({ url: DB_URL, authToken: TURSO_TOKEN || undefined });

  try {
    const found = await client.execute({
      sql: 'SELECT id, username, name, role FROM users WHERE username = ?',
      args: [username],
    });
    const user = found.rows[0];
    if (!user) fail(`Uživatel „${username}“ neexistuje.`);

    await client.execute({
      sql: 'UPDATE users SET password_hash = ? WHERE id = ?',
      args: [hashPassword(password), user.id],
    });
    await client.execute({
      sql: 'DELETE FROM sessions WHERE user_id = ?',
      args: [user.id],
    });

    console.log(`\nHeslo uživatele ${user.username} (${user.name}) bylo změněno.`);
    console.log('Všechna jeho přihlášení byla odhlášena.\n');
  } finally {
    client.close();
  }
}

main().catch((err) => fail(err && err.message ? err.message : String(err)));
