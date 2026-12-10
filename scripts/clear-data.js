'use strict';

/*
 * Vyčistí ukázková data z databáze – materiály, stavby, dělníky, nářadí
 * a všechny pohyby (příjmy, výdeje, storna, výpůjčky). Účty zůstávají.
 *
 * Použití (Windows PowerShell):
 *   npm run backup              # nejdřív záloha
 *   npm run clear-data -- --dry-run   # jen ukáže, co se smaže
 *   npm run clear-data -- --yes       # skutečně smaže
 *
 * Cíl se bere z TURSO_DATABASE_URL v .env; bez ní se použije data/sklad.db.
 */

const path = require('node:path');
const { pathToFileURL } = require('node:url');
const { createClient } = require('@libsql/client');
const { loadEnv } = require('../env');

loadEnv();

const TURSO_URL = String(process.env.TURSO_DATABASE_URL || '').trim();
const TURSO_TOKEN = String(process.env.TURSO_AUTH_TOKEN || '').trim();
const LOCAL_URL = pathToFileURL(path.join(__dirname, '..', 'data', 'sklad.db')).href;
const DB_URL = TURSO_URL || LOCAL_URL;
const IS_REMOTE = /^(libsql|https?):/i.test(DB_URL);

const CONFIRMED = process.argv.includes('--yes');
const DRY_RUN = process.argv.includes('--dry-run');

/* Pořadí je kvůli cizím klíčům: nejdřív závislé tabulky, nakonec rodiče. */
const DELETE_ORDER = [
  'tool_returns',
  'tool_loans',
  'stornos',
  'receipts',
  'issues',
  'tools',
  'workers',
  'materials',
  'sites',
];
const KEEP = ['users', 'sessions'];

function fail(message) {
  console.error(`\nCHYBA: ${message}\n`);
  process.exit(1);
}

async function counts(client, tables) {
  const result = {};
  for (const table of tables) {
    const row = await client.execute(`SELECT COUNT(*) AS c FROM "${table}"`);
    result[table] = Number(row.rows[0].c);
  }
  return result;
}

function printCounts(label, values) {
  console.log(label);
  for (const [table, count] of Object.entries(values)) {
    console.log(`  ${table.padEnd(10)} ${String(count).padStart(5)}`);
  }
}

async function main() {
  if (!CONFIRMED && !DRY_RUN) {
    console.log('');
    console.log('Tento příkaz smaže VŠECHNA ukázková data:');
    console.log('  materiály, stavby, dělníky, příjmy, výdeje, storna a nářadí.');
    console.log('Uživatelské účty zůstanou zachované.');
    console.log('');
    console.log('Nejdřív si udělejte zálohu:  npm run backup');
    console.log('Zkušební běh:                npm run clear-data -- --dry-run');
    console.log('Ostré smazání:               npm run clear-data -- --yes');
    console.log('');
    process.exit(1);
  }

  console.log(`\nCíl: ${IS_REMOTE ? 'Turso (vzdálená databáze)' : DB_URL}`);
  const client = createClient({ url: DB_URL, authToken: TURSO_TOKEN || undefined });

  try {
    const before = await counts(client, [...DELETE_ORDER, ...KEEP]);
    printCounts('\nStav před vyčištěním:', before);

    if (DRY_RUN) {
      console.log('\nZkušební běh – nic se nesmazalo. Pro smazání spusťte:');
      console.log('  npm run clear-data -- --yes\n');
      return;
    }

    await client.batch(
      DELETE_ORDER.map((table) => ({ sql: `DELETE FROM "${table}"`, args: [] })),
      'write'
    );

    const after = await counts(client, [...DELETE_ORDER, ...KEEP]);
    printCounts('\nStav po vyčištění:', after);

    console.log('\nHotovo. Ukázková data jsou smazaná, přihlašovací účty zůstaly.');
    console.log('Nové materiály a stavby přidejte v aplikaci.\n');
  } finally {
    client.close();
  }
}

main().catch((err) => {
  console.error('\nVyčištění selhalo:', err.message || err);
  process.exit(1);
});
