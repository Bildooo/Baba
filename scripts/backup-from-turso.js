'use strict';

/*
 * Stáhne data z Turso do lokálního souboru (záloha).
 *
 * Použití (Windows PowerShell):
 *   $env:TURSO_DATABASE_URL = "libsql://nazev.turso.io"
 *   $env:TURSO_AUTH_TOKEN   = "token"
 *   npm run backup
 *
 * Záloha se uloží do backups/sklad-<datum>-<cas>.db
 * Soubor lze otevřít stejně jako běžnou SQLite databázi.
 */

const fs = require('node:fs');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const { createClient } = require('@libsql/client');
const { SCHEMA, TABLES } = require('../schema');

const TURSO_URL = String(process.env.TURSO_DATABASE_URL || '').trim();
const TURSO_TOKEN = String(process.env.TURSO_AUTH_TOKEN || '').trim();

function fail(message) {
  console.error(`\nCHYBA: ${message}\n`);
  process.exit(1);
}

function stamp() {
  const d = new Date();
  const pad = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}${pad(d.getMonth() + 1)}${pad(d.getDate())}-${pad(d.getHours())}${pad(
    d.getMinutes()
  )}${pad(d.getSeconds())}`;
}

async function runSchema(client) {
  const statements = SCHEMA.split(';')
    .map((part) => part.trim())
    .filter(Boolean);
  for (const statement of statements) {
    await client.execute(statement);
  }
}

function quote(name) {
  return `"${String(name).replace(/"/g, '""')}"`;
}

async function copyTable(source, target, table) {
  const result = await source.execute(`SELECT * FROM ${quote(table)}`);
  const rows = result.rows;
  if (rows.length === 0) return 0;

  const columns = result.columns;
  const sql = `INSERT INTO ${quote(table)} (${columns.map(quote).join(', ')}) VALUES (${columns
    .map(() => '?')
    .join(', ')})`;

  const CHUNK = 100;
  for (let i = 0; i < rows.length; i += CHUNK) {
    const statements = rows.slice(i, i + CHUNK).map((row) => ({
      sql,
      args: columns.map((column) => (row[column] === undefined ? null : row[column])),
    }));
    await target.batch(statements, 'write');
  }
  return rows.length;
}

async function main() {
  if (!TURSO_URL || !TURSO_TOKEN) {
    fail('Nejsou nastavené proměnné TURSO_DATABASE_URL a TURSO_AUTH_TOKEN.');
  }

  const backupDir = path.join(__dirname, '..', 'backups');
  fs.mkdirSync(backupDir, { recursive: true });
  const targetFile = path.join(backupDir, `sklad-${stamp()}.db`);

  console.log(`\nZdroj: ${TURSO_URL}`);
  console.log(`Záloha: ${targetFile}\n`);

  const source = createClient({ url: TURSO_URL, authToken: TURSO_TOKEN });
  const target = createClient({ url: pathToFileURL(targetFile).href });

  try {
    await runSchema(target);
    for (const table of TABLES) {
      const count = await copyTable(source, target, table);
      console.log(`  ${table.padEnd(10)} ${String(count).padStart(5)} řádků`);
    }
  } catch (err) {
    try {
      target.close();
    } catch {
      /* ignore */
    }
    for (const suffix of ['', '-wal', '-shm']) {
      fs.rmSync(`${targetFile}${suffix}`, { force: true });
    }
    throw err;
  }

  target.close();
  source.close();

  console.log(`\nZáloha hotova: ${targetFile}\n`);
}

main().catch((err) => {
  console.error('\nZáloha selhala:', err.message || err);
  process.exit(1);
});
