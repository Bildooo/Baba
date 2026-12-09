'use strict';

/* Schéma databáze – používá ho aplikace (db.js) i migrační skript. */
const SCHEMA = `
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
`;

const TABLES = ['users', 'materials', 'sites', 'workers', 'receipts', 'issues', 'stornos'];

module.exports = { SCHEMA, TABLES };
