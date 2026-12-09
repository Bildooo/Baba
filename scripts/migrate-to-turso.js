'use strict';

/*
 * Překopíruje lokální databázi data/sklad.db do Turso.
 *
 * Použití (Windows PowerShell):
 *   $env:TURSO_DATABASE_URL = "libsql://nazev.turso.io"
 *   $env:TURSO_AUTH_TOKEN   = "token"
 *   npm run migrate
 *
 * Pokud vzdálená databáze už obsahuje data, skript se zastaví.
 * Přepisování povolíte parametrem --force (smaže vzdálená data).
 *
 * Migraci spouštějte ideálně dřív, než aplikaci poprvé nastartujete
 * proti Turso – jinak se do prázdné databáze vloží ukázková data.
 */

const fs = require('node:fs');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const { createClient } = require('@libsql/client');
const { SCHEMA, TABLES } = require('../schema');
const { loadEnv } = require('../env');

loadEnv();

const FORCE = process.argv.includes('--force');
const LOCAL_FILE = path.join(__dirname, '..', 'data', 'sklad.db');
const TURSO_URL = String(process.env.TURSO_DATABASE_URL || '').trim();
const TURSO_TOKEN = String(process.env.TURSO_AUTH_TOKEN || '').trim();

function fail(message) {
  console.error(`\nCHYBA: ${message}\n`);
  process.exit(1);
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

function normalize(value) {
  if (value === undefined) return null;
  if (value instanceof Uint8Array) return value;
  return value;
}

async function copyTable(source, target, table) {
  const result = await source.execute(`SELECT * FROM ${quote(table)}`);
  const rows = result.rows;
  if (rows.length === 0) return 0;

  const columns = result.columns;
  const sql = `INSERT INTO ${quote(table)} (${columns.map(quote).join(', ')}) VALUES (${columns
    .map(() => '?')
    .join(', ')})`;

  const CHUNK = 50;
  for (let i = 0; i < rows.length; i += CHUNK) {
    const statements = rows.slice(i, i + CHUNK).map((row) => ({
      sql,
      args: columns.map((column) => normalize(row[column])),
    }));
    await target.batch(statements, 'write');
  }
  return rows.length;
}

async function main() {
  if (!TURSO_URL || !TURSO_TOKEN) {
    fail('Nejsou nastavené proměnné TURSO_DATABASE_URL a TURSO_AUTH_TOKEN.');
  }
  if (!/^(libsql|https?|file):/i.test(TURSO_URL)) {
    fail('TURSO_DATABASE_URL musí začínat na libsql:// (nebo https://).');
  }
  if (!fs.existsSync(LOCAL_FILE)) {
    fail(`Lokální databáze ${LOCAL_FILE} neexistuje. Není co migrovat.`);
  }

  console.log(`\nZdroj:  ${LOCAL_FILE}`);
  console.log(`Cíl:    ${TURSO_URL}\n`);

  const source = createClient({ url: pathToFileURL(LOCAL_FILE).href });
  const target = createClient({ url: TURSO_URL, authToken: TURSO_TOKEN });

  try {
    await runSchema(target);

    const existing = await target.execute('SELECT COUNT(*) AS c FROM users');
    const userCount = Number(existing.rows[0].c);
    if (userCount > 0 && !FORCE) {
      fail(
        'Vzdálená databáze už obsahuje uživatele. Pokud chcete data přepsat, spusťte skript s parametrem --force.'
      );
    }

    if (FORCE) {
      console.log('Mažu stávající vzdálená data (--force)...');
      for (const table of [...TABLES].reverse()) {
        await target.execute(`DELETE FROM ${quote(table)}`);
      }
    }

    for (const table of TABLES) {
      const count = await copyTable(source, target, table);
      console.log(`  ${table.padEnd(10)} ${String(count).padStart(5)} řádků`);
    }

    console.log('\nMigrace dokončena. Přihlaste se stávajícími účty.');
    console.log('Po prvním přihlášení změňte hesla (ikona klíče).\n');
  } finally {
    source.close();
    target.close();
  }
}

main().catch((err) => {
  console.error('\nMigrace selhala:', err.message || err);
  process.exit(1);
});
