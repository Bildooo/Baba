'use strict';

const path = require('node:path');
const fs = require('node:fs');
const crypto = require('node:crypto');
const { DatabaseSync } = require('node:sqlite');

const DATA_DIR = path.join(__dirname, 'data');
fs.mkdirSync(DATA_DIR, { recursive: true });

const db = new DatabaseSync(path.join(DATA_DIR, 'sklad.db'));
db.exec('PRAGMA journal_mode = WAL;');
db.exec('PRAGMA foreign_keys = ON;');

db.exec(`
  CREATE TABLE IF NOT EXISTS users (
    id            INTEGER PRIMARY KEY AUTOINCREMENT,
    username      TEXT NOT NULL UNIQUE COLLATE NOCASE,
    name          TEXT NOT NULL,
    password_hash TEXT NOT NULL,
    role          TEXT NOT NULL CHECK (role IN ('spravce', 'kontrolor')),
    created_at    TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS sessions (
    token      TEXT PRIMARY KEY,
    user_id    INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    created_at TEXT NOT NULL,
    expires_at TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS materials (
    id         INTEGER PRIMARY KEY AUTOINCREMENT,
    code       TEXT NOT NULL UNIQUE COLLATE NOCASE,
    name       TEXT NOT NULL,
    unit       TEXT NOT NULL,
    category   TEXT NOT NULL DEFAULT 'Ostatní',
    min_stock  REAL NOT NULL DEFAULT 0,
    note       TEXT NOT NULL DEFAULT '',
    created_at TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS sites (
    id         INTEGER PRIMARY KEY AUTOINCREMENT,
    code       TEXT NOT NULL UNIQUE COLLATE NOCASE,
    name       TEXT NOT NULL,
    address    TEXT NOT NULL DEFAULT '',
    status     TEXT NOT NULL DEFAULT 'aktivni' CHECK (status IN ('aktivni', 'pozastavena', 'dokoncena')),
    created_at TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS workers (
    id         INTEGER PRIMARY KEY AUTOINCREMENT,
    name       TEXT NOT NULL,
    position   TEXT NOT NULL DEFAULT '',
    site_id    INTEGER REFERENCES sites(id) ON DELETE SET NULL,
    phone      TEXT NOT NULL DEFAULT '',
    active     INTEGER NOT NULL DEFAULT 1,
    created_at TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS receipts (
    id          INTEGER PRIMARY KEY AUTOINCREMENT,
    material_id INTEGER NOT NULL REFERENCES materials(id),
    qty         REAL NOT NULL CHECK (qty > 0),
    supplier    TEXT NOT NULL DEFAULT '',
    document_no TEXT NOT NULL DEFAULT '',
    received_on TEXT NOT NULL,
    note        TEXT NOT NULL DEFAULT '',
    created_by  INTEGER REFERENCES users(id),
    created_at  TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS issues (
    id         INTEGER PRIMARY KEY AUTOINCREMENT,
    material_id INTEGER NOT NULL REFERENCES materials(id),
    qty        REAL NOT NULL CHECK (qty > 0),
    site_id    INTEGER NOT NULL REFERENCES sites(id),
    worker_id  INTEGER REFERENCES workers(id),
    issued_on  TEXT NOT NULL,
    note       TEXT NOT NULL DEFAULT '',
    created_by INTEGER REFERENCES users(id),
    created_at TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS stornos (
    id            INTEGER PRIMARY KEY AUTOINCREMENT,
    movement_type TEXT NOT NULL CHECK (movement_type IN ('prijem', 'vydej')),
    movement_id   INTEGER NOT NULL,
    material_id   INTEGER NOT NULL REFERENCES materials(id),
    qty           REAL NOT NULL CHECK (qty > 0),
    site_id       INTEGER REFERENCES sites(id) ON DELETE SET NULL,
    worker_id     INTEGER REFERENCES workers(id) ON DELETE SET NULL,
    reason        TEXT NOT NULL,
    storno_on     TEXT NOT NULL,
    created_by    INTEGER REFERENCES users(id),
    created_at    TEXT NOT NULL,
    UNIQUE (movement_type, movement_id)
  );

  CREATE INDEX IF NOT EXISTS idx_receipts_material ON receipts(material_id);
  CREATE INDEX IF NOT EXISTS idx_issues_material ON issues(material_id);
  CREATE INDEX IF NOT EXISTS idx_issues_site ON issues(site_id);
  CREATE INDEX IF NOT EXISTS idx_stornos_material ON stornos(movement_type, material_id);
  CREATE INDEX IF NOT EXISTS idx_stornos_site ON stornos(movement_type, site_id);
`);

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

function stockRows() {
  const rows = db.prepare(`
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

function materialStock(materialId) {
  const row = db.prepare(`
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

/* ---------- demo data ---------- */

function seed() {
  const { c } = db.prepare('SELECT COUNT(*) AS c FROM users').get();
  if (Number(c) > 0) return;

  db.exec('BEGIN');
  try {
    const now = new Date().toISOString();
    const insertUser = db.prepare(
      'INSERT INTO users (username, name, password_hash, role, created_at) VALUES (?, ?, ?, ?, ?)'
    );
    const spravceId = Number(
      insertUser.run('spravce', 'Jan Novák', hashPassword('spravce123'), 'spravce', now).lastInsertRowid
    );
    insertUser.run('kontrolor', 'Petra Dvořáková', hashPassword('kontrolor123'), 'kontrolor', now);

    const insertMaterial = db.prepare(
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
        insertMaterial.run(code, name, unit, category, minStock, note, now).lastInsertRowid
      );
    }

    const insertSite = db.prepare(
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
      siteIds[code] = Number(insertSite.run(code, name, address, status, now).lastInsertRowid);
    }

    const insertWorker = db.prepare(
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
        insertWorker.run(name, position, siteCode ? siteIds[siteCode] : null, phone, now).lastInsertRowid
      );
    }

    const insertReceipt = db.prepare(`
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
      insertReceipt.run(materialIds[code], qty, supplier, doc, localDate(d), spravceId, d.toISOString());
    }

    const insertIssue = db.prepare(`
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
      insertIssue.run(
        materialIds[code],
        qty,
        siteIds[siteCode],
        workerName ? workerIds[workerName] : null,
        localDate(d),
        spravceId,
        d.toISOString()
      );
    }

    db.exec('COMMIT');
  } catch (err) {
    db.exec('ROLLBACK');
    throw err;
  }
}

seed();

module.exports = {
  db,
  hashPassword,
  verifyPassword,
  stockRows,
  materialStock,
  round3,
  localDate,
};
