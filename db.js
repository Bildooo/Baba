'use strict';

const path = require('node:path');
const fs = require('node:fs');
const crypto = require('node:crypto');
const { pathToFileURL } = require('node:url');
const { createClient } = require('@libsql/client');
const { SCHEMA } = require('./schema');
const { loadEnv } = require('./env');

loadEnv();

const DATA_DIR = path.join(__dirname, 'data');
const DB_FILE = path.join(DATA_DIR, 'sklad.db');
const LOCAL_URL = pathToFileURL(DB_FILE).href;

const TURSO_URL = String(process.env.TURSO_DATABASE_URL || '').trim();
const TURSO_TOKEN = String(process.env.TURSO_AUTH_TOKEN || '').trim();
const DB_URL = TURSO_URL || LOCAL_URL;
const IS_REMOTE = /^(libsql|https?):/i.test(DB_URL);

fs.mkdirSync(DATA_DIR, { recursive: true });

const client = createClient({
  url: DB_URL,
  authToken: TURSO_TOKEN || undefined,
});

function normalizeArgs(args) {
  return args.map((value) => {
    if (value === undefined) return null;
    if (value instanceof Date) return value.toISOString();
    if (typeof value === 'boolean') return value ? 1 : 0;
    return value;
  });
}

function resultRow(row) {
  return row ? { ...row } : undefined;
}

function makeStatement(execute) {
  return (sql) => ({
    async get(...args) {
      const result = await execute(sql, args);
      return resultRow(result.rows[0]);
    },
    async all(...args) {
      const result = await execute(sql, args);
      return result.rows.map(resultRow);
    },
    async run(...args) {
      const result = await execute(sql, args);
      return {
        lastInsertRowid: Number(result.lastInsertRowid ?? 0),
        changes: Number(result.rowsAffected ?? 0),
      };
    },
  });
}

const executeOnClient = (sql, args) => client.execute({ sql, args: normalizeArgs(args) });
const prepare = makeStatement(executeOnClient);

async function exec(sql) {
  const statements = String(sql)
    .split(';')
    .map((part) => part.trim())
    .filter(Boolean);
  for (const statement of statements) {
    await client.execute(statement);
  }
}

async function transaction(fn) {
  const tx = await client.transaction('write');
  const txPrepare = makeStatement((sql, args) => tx.execute({ sql, args: normalizeArgs(args) }));
  try {
    const result = await fn({ prepare: txPrepare });
    await tx.commit();
    return result;
  } catch (err) {
    try {
      await tx.rollback();
    } catch {
      /* transakce už může být uzavřená */
    }
    throw err;
  }
}

const db = {
  prepare,
  exec,
  transaction,
  async close() {
    client.close();
  },
};

/* ---------- helpers ---------- */

function pad(n) {
  return String(n).padStart(2, '0');
}

function localDate(d = new Date()) {
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

function round3(n) {
  return Math.round((Number(n) + Number.EPSILON) * 1000) / 1000;
}

function daysAgo(n) {
  const d = new Date();
  d.setDate(d.getDate() - n);
  return d;
}

function hashPassword(password) {
  const salt = crypto.randomBytes(16).toString('hex');
  const hash = crypto.scryptSync(String(password), salt, 64).toString('hex');
  return `scrypt$${salt}$${hash}`;
}

function verifyPassword(password, stored) {
  const parts = String(stored || '').split('$');
  if (parts.length !== 3 || parts[0] !== 'scrypt') return false;
  const salt = parts[1];
  const expected = Buffer.from(parts[2], 'hex');
  const actual = crypto.scryptSync(String(password), salt, 64);
  return expected.length === actual.length && crypto.timingSafeEqual(expected, actual);
}

async function stockRows() {
  const rows = await db.prepare(`
    SELECT m.id, m.code, m.name, m.unit, m.category, m.min_stock, m.note,
           COALESCE((SELECT SUM(qty) FROM receipts WHERE material_id = m.id), 0)
             - COALESCE((SELECT SUM(qty) FROM stornos WHERE movement_type = 'prijem' AND material_id = m.id), 0) AS received,
           COALESCE((SELECT SUM(qty) FROM issues WHERE material_id = m.id), 0)
             - COALESCE((SELECT SUM(qty) FROM stornos WHERE movement_type = 'vydej' AND material_id = m.id), 0) AS issued
    FROM materials m
    ORDER BY m.name COLLATE NOCASE
  `).all();

  return rows.map((row) => {
    const received = round3(row.received);
    const issued = round3(row.issued);
    const stock = round3(received - issued);
    return {
      ...row,
      received,
      issued,
      stock,
      low: row.min_stock > 0 && stock < row.min_stock,
    };
  });
}

async function materialStock(materialId) {
  const row = await db.prepare(`
    SELECT m.id, m.unit,
           COALESCE((SELECT SUM(qty) FROM receipts WHERE material_id = m.id), 0)
             - COALESCE((SELECT SUM(qty) FROM stornos WHERE movement_type = 'prijem' AND material_id = m.id), 0) AS received,
           COALESCE((SELECT SUM(qty) FROM issues WHERE material_id = m.id), 0)
             - COALESCE((SELECT SUM(qty) FROM stornos WHERE movement_type = 'vydej' AND material_id = m.id), 0) AS issued
    FROM materials m
    WHERE m.id = ?
  `).get(materialId);

  if (!row) return null;
  const received = round3(row.received);
  const issued = round3(row.issued);
  return { ...row, received, issued, stock: round3(received - issued) };
}

async function toolRows() {
  const rows = await db.prepare(`
    SELECT t.id, t.code, t.name, t.category, t.total_qty, t.note, t.active, t.created_at,
           COALESCE((SELECT SUM(l.qty) FROM tool_loans l WHERE l.tool_id = t.id), 0)
             - COALESCE((SELECT SUM(r.qty) FROM tool_returns r WHERE r.tool_id = t.id), 0) AS loaned,
           (SELECT COUNT(*) FROM tool_loans l WHERE l.tool_id = t.id) AS loans_count
    FROM tools t
    ORDER BY t.name COLLATE NOCASE
  `).all();

  return rows.map((row) => {
    const total = round3(row.total_qty);
    const loaned = round3(row.loaned);
    return {
      ...row,
      total_qty: total,
      loaned,
      available: round3(total - loaned),
    };
  });
}

/* ---------- demo data ---------- */

async function seed() {
  const countRow = await db.prepare('SELECT COUNT(*) AS c FROM users').get();
  if (Number(countRow.c) > 0) return;

  await db.transaction(async (tx) => {
    const now = new Date().toISOString();
    const insertUser = tx.prepare(
      'INSERT INTO users (username, name, password_hash, role, created_at) VALUES (?, ?, ?, ?, ?)'
    );
    const spravceId = Number(
      (await insertUser.run('spravce', 'Jan Novák', hashPassword('spravce123'), 'spravce', now)).lastInsertRowid
    );
    await insertUser.run('kontrolor', 'Petra Dvořáková', hashPassword('kontrolor123'), 'kontrolor', now);

    const insertMaterial = tx.prepare(
      'INSERT INTO materials (code, name, unit, category, min_stock, note, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)'
    );
    const materials = [
      ['CEM-01', 'Cement Portland CEM I 42,5 R', 'kg', 'Spojovací materiál', 500, 'Skladovat v suchu.'],
      ['PIS-01', 'Písek stavební praný', 't', 'Kamenivo', 2, ''],
      ['CIH-01', 'Cihla plná pálená 290/140/65', 'ks', 'Zdicí materiál', 200, ''],
      ['VYZ-01', 'Ocelová výztuž B500B 12 mm', 'kg', 'Ocel', 300, ''],
      ['DRE-01', 'Dřevo konstrukční KVH 60/120', 'm', 'Dřevo', 50, ''],
      ['TVA-01', 'Tvárnice betonová 300/250/500', 'ks', 'Zdicí materiál', 100, ''],
      ['BAR-01', 'Barva fasádní bílá', 'l', 'Barvy a laky', 50, ''],
      ['IZO-01', 'Izolace EPS 100 mm', 'm²', 'Izolace', 40, ''],
      ['SAD-01', 'Sádrokarton 12,5 mm 1200/2600', 'ks', 'Sádrokarton', 60, ''],
      ['HMO-01', 'Hmoždinka univerzální 8/60', 'ks', 'Spojovací materiál', 500, ''],
    ];
    const materialIds = {};
    for (const [code, name, unit, category, minStock, note] of materials) {
      materialIds[code] = Number(
        (await insertMaterial.run(code, name, unit, category, minStock, note, now)).lastInsertRowid
      );
    }

    const insertSite = tx.prepare(
      'INSERT INTO sites (code, name, address, status, created_at) VALUES (?, ?, ?, ?, ?)'
    );
    const sites = [
      ['ST-01', 'Rezidence Slunečná', 'Slunečná 12, Brno', 'aktivni'],
      ['ST-02', 'Rodinný dům Líšeň', 'U Hřiště 8, Brno-Líšeň', 'aktivni'],
      ['ST-03', 'Rekonstrukce školy Zlín', 'Školní 3, Zlín', 'aktivni'],
      ['ST-04', 'Skladová hala Modřice', 'Průmyslová 21, Modřice', 'dokoncena'],
    ];
    const siteIds = {};
    for (const [code, name, address, status] of sites) {
      siteIds[code] = Number((await insertSite.run(code, name, address, status, now)).lastInsertRowid);
    }

    const insertWorker = tx.prepare(
      'INSERT INTO workers (name, position, site_id, phone, active, created_at) VALUES (?, ?, ?, ?, 1, ?)'
    );
    const workers = [
      ['Petr Svoboda', 'Zedník', 'ST-01', '+420 601 112 233'],
      ['Martin Kučera', 'Zedník', 'ST-01', '+420 602 334 455'],
      ['Lukáš Horák', 'Tesař', 'ST-02', '+420 603 556 677'],
      ['Jakub Marek', 'Zámečník', 'ST-02', '+420 604 778 899'],
      ['Ondřej Veselý', 'Pomocný dělník', 'ST-03', '+420 605 990 011'],
      ['Radek Novotný', 'Stavbyvedoucí', 'ST-03', '+420 606 223 344'],
      ['Michal Černý', 'Elektrikář', null, '+420 607 445 566'],
    ];
    const workerIds = {};
    for (const [name, position, siteCode, phone] of workers) {
      workerIds[name] = Number(
        (await insertWorker.run(name, position, siteCode ? siteIds[siteCode] : null, phone, now)).lastInsertRowid
      );
    }

    const insertReceipt = tx.prepare(`
      INSERT INTO receipts (material_id, qty, supplier, document_no, received_on, note, created_by, created_at)
      VALUES (?, ?, ?, ?, ?, '', ?, ?)
    `);
    const receipts = [
      ['CEM-01', 2000, 'Stavebniny DEK', 'DL-260118', 3],
      ['PIS-01', 8, 'Českomoravský štěrk', 'DL-260121', 4],
      ['CIH-01', 1200, 'Wienerberger', 'FA-260044', 6],
      ['VYZ-01', 1500, 'Ferona', 'FA-260051', 8],
      ['DRE-01', 120, 'Dřevoprodej Novák', 'DL-260132', 12],
      ['TVA-01', 400, 'Presbeton', 'FA-260060', 15],
      ['BAR-01', 60, 'Colorlak', 'FA-260066', 20],
      ['IZO-01', 200, 'Bachl', 'FA-260071', 22],
      ['SAD-01', 80, 'Knauf', 'FA-260079', 30],
      ['HMO-01', 2000, 'Fast ČR', 'FA-260084', 33],
      ['CEM-01', 1000, 'Stavebniny DEK', 'DL-260095', 40],
      ['PIS-01', 5, 'Českomoravský štěrk', 'DL-260102', 45],
    ];
    for (const [code, qty, supplier, doc, ago] of receipts) {
      const d = daysAgo(ago);
      await insertReceipt.run(materialIds[code], qty, supplier, doc, localDate(d), spravceId, d.toISOString());
    }

    const insertIssue = tx.prepare(`
      INSERT INTO issues (material_id, qty, site_id, worker_id, issued_on, note, created_by, created_at)
      VALUES (?, ?, ?, ?, ?, '', ?, ?)
    `);
    const issues = [
      ['CEM-01', 600, 'ST-01', 'Petr Svoboda', 2],
      ['CEM-01', 300, 'ST-02', 'Lukáš Horák', 1],
      ['CIH-01', 500, 'ST-01', 'Martin Kučera', 3],
      ['VYZ-01', 700, 'ST-01', 'Petr Svoboda', 3],
      ['PIS-01', 3, 'ST-02', 'Lukáš Horák', 5],
      ['TVA-01', 150, 'ST-03', 'Ondřej Veselý', 7],
      ['DRE-01', 40, 'ST-02', 'Lukáš Horák', 9],
      ['IZO-01', 60, 'ST-03', 'Ondřej Veselý', 10],
      ['SAD-01', 25, 'ST-03', null, 11],
      ['BAR-01', 15, 'ST-01', 'Petr Svoboda', 13],
      ['HMO-01', 400, 'ST-01', 'Martin Kučera', 14],
      ['CEM-01', 250, 'ST-03', 'Ondřej Veselý', 16],
      ['CIH-01', 300, 'ST-02', 'Lukáš Horák', 18],
    ];
    for (const [code, qty, siteCode, workerName, ago] of issues) {
      const d = daysAgo(ago);
      await insertIssue.run(
        materialIds[code],
        qty,
        siteIds[siteCode],
        workerName ? workerIds[workerName] : null,
        localDate(d),
        spravceId,
        d.toISOString()
      );
    }
  });
}

const ready = (async () => {
  if (!IS_REMOTE) {
    await client.execute('PRAGMA journal_mode = WAL');
    await client.execute('PRAGMA foreign_keys = ON');
  }
  await exec(SCHEMA);
  await seed();
})();

module.exports = {
  db,
  ready,
  hashPassword,
  verifyPassword,
  stockRows,
  materialStock,
  toolRows,
  round3,
  localDate,
};
