'use strict';

const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { db, ready, verifyPassword, hashPassword, stockRows, materialStock, toolRows, round3, localDate } = require('./db');

const PORT = Number(process.env.PORT) || 3000;
const HOST = process.env.HOST || '127.0.0.1';
const PUBLIC_DIR = path.join(__dirname, 'public');
const COOKIE_NAME = 'bara_session';
const SESSION_MS = 7 * 24 * 60 * 60 * 1000;
const COOKIE_SECURE = process.env.COOKIE_SECURE === '1' || process.env.NODE_ENV === 'production';

const UNITS = ['ks', 'kg', 't', 'm', 'm²', 'm³', 'l', 'bal.', 'role', 'pytel'];
const SITE_STATUSES = ['aktivni', 'pozastavena', 'dokoncena'];
const ROLES = ['spravce', 'kontrolor'];
const ROLE_LABELS = { spravce: 'Správce skladu', kontrolor: 'Kontrolor' };
const STATUS_LABELS = { aktivni: 'Aktivní', pozastavena: 'Pozastavená', dokoncena: 'Dokončená' };

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.ico': 'image/x-icon',
  '.json': 'application/json; charset=utf-8',
  '.woff2': 'font/woff2',
};

const nf = new Intl.NumberFormat('cs-CZ', { maximumFractionDigits: 3 });

class HttpError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

/* ---------- request helpers ---------- */

function sendJson(res, status, payload) {
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
    'X-Content-Type-Options': 'nosniff',
  });
  res.end(JSON.stringify(payload));
}

function parseCookies(header = '') {
  const out = {};
  for (const part of String(header).split(';')) {
    const i = part.indexOf('=');
    if (i === -1) continue;
    out[part.slice(0, i).trim()] = decodeURIComponent(part.slice(i + 1).trim());
  }
  return out;
}

async function getAuth(req) {
  const token = parseCookies(req.headers.cookie)[COOKIE_NAME];
  if (!token) return null;
  const row = await db.prepare(`
    SELECT u.id, u.username, u.name, u.role, s.token, s.expires_at
    FROM sessions s
    JOIN users u ON u.id = s.user_id
    WHERE s.token = ?
  `).get(token);
  if (!row) return null;
  if (Date.parse(row.expires_at) < Date.now()) {
    await db.prepare('DELETE FROM sessions WHERE token = ?').run(token);
    return null;
  }
  return { id: row.id, username: row.username, name: row.name, role: row.role, token: row.token };
}

function readBody(req, limit = 1_000_000) {
  return new Promise((resolve, reject) => {
    let size = 0;
    const chunks = [];
    req.on('data', (chunk) => {
      size += chunk.length;
      if (size > limit) {
        reject(new HttpError(413, 'Odeslaná data jsou příliš velká.'));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => {
      if (!chunks.length) return resolve({});
      try {
        resolve(JSON.parse(Buffer.concat(chunks).toString('utf8')));
      } catch {
        reject(new HttpError(400, 'Neplatný formát dat.'));
      }
    });
    req.on('error', reject);
  });
}

/* ---------- validation ---------- */

function text(value, field, { required = false, max = 200, min = 0 } = {}) {
  const s = String(value ?? '').trim().replace(/\s+/g, ' ');
  if (!s) {
    if (required) throw new HttpError(400, `Pole „${field}“ je povinné.`);
    return '';
  }
  if (s.length < min) throw new HttpError(400, `Pole „${field}“ musí mít alespoň ${min} znaků.`);
  if (s.length > max) throw new HttpError(400, `Pole „${field}“ může mít nejvýše ${max} znaků.`);
  return s;
}

function number(value, field, { min = 0.001, max = 1e9 } = {}) {
  const n = Number(value);
  if (!Number.isFinite(n) || n < min || n > max) {
    throw new HttpError(400, `Pole „${field}“ musí být číslo od ${nf.format(min)} do ${nf.format(max)}.`);
  }
  return round3(n);
}

function money(value, field, { min = 0.01, max = 1e9 } = {}) {
  const n = Number(value);
  if (!Number.isFinite(n) || n < min || n > max) {
    throw new HttpError(400, `Pole „${field}“ musí být částka od ${nf.format(min)} do ${nf.format(max)} Kč.`);
  }
  return Math.round((n + Number.EPSILON) * 100) / 100;
}

function id(value, field) {
  const n = Number(value);
  if (!Number.isInteger(n) || n <= 0) throw new HttpError(400, `Pole „${field}“ není platné.`);
  return n;
}

function date(value, field) {
  const s = String(value ?? '').trim();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s)) throw new HttpError(400, `Pole „${field}“ musí být platné datum.`);
  const d = new Date(s + 'T00:00:00');
  if (Number.isNaN(d.getTime()) || localDate(d) !== s) {
    throw new HttpError(400, `Pole „${field}“ musí být platné datum.`);
  }
  return s;
}

function oneOf(value, field, allowed) {
  const s = String(value ?? '').trim();
  if (!allowed.includes(s)) throw new HttpError(400, `Pole „${field}“ nemá platnou hodnotu.`);
  return s;
}

async function ensureExists(table, value, label) {
  const row = await db.prepare(`SELECT id FROM ${table} WHERE id = ?`).get(value);
  if (!row) throw new HttpError(400, `Vybraná položka (${label}) neexistuje.`);
  return row.id;
}

/* ---------- data helpers ---------- */

function publicUser(user) {
  return { id: user.id, username: user.username, name: user.name, role: user.role };
}

async function movementRows(filters = {}) {
  const rows = await db.prepare(`
    SELECT 'prijem' AS type, r.id AS id, r.received_on AS date, r.material_id AS material_id,
           r.qty AS qty, m.name AS material_name, m.unit AS unit,
           NULL AS site_id, NULL AS site_name, NULL AS worker_name,
           r.supplier AS supplier, r.document_no AS document_no, r.note AS note,
           u.name AS user_name, r.created_at AS created_at,
           0 AS is_storno,
           EXISTS (SELECT 1 FROM stornos st
                   WHERE st.movement_type = 'prijem' AND st.movement_id = r.id) AS stornoed
    FROM receipts r
    JOIN materials m ON m.id = r.material_id
    LEFT JOIN users u ON u.id = r.created_by
    UNION ALL
    SELECT 'vydej', i.id, i.issued_on, i.material_id, i.qty, m.name, m.unit,
           s.id, s.name, w.name, NULL, NULL, i.note, u.name, i.created_at,
           0,
           EXISTS (SELECT 1 FROM stornos st
                   WHERE st.movement_type = 'vydej' AND st.movement_id = i.id)
    FROM issues i
    JOIN materials m ON m.id = i.material_id
    JOIN sites s ON s.id = i.site_id
    LEFT JOIN workers w ON w.id = i.worker_id
    LEFT JOIN users u ON u.id = i.created_by
    UNION ALL
    SELECT st.movement_type, st.movement_id, st.storno_on, st.material_id,
           CASE WHEN st.movement_type = 'prijem' THEN -st.qty ELSE st.qty END,
           m.name, m.unit, st.site_id, s.name, w.name,
           NULL, NULL, st.reason, u.name, st.created_at,
           1,
           0
    FROM stornos st
    JOIN materials m ON m.id = st.material_id
    LEFT JOIN sites s ON s.id = st.site_id
    LEFT JOIN workers w ON w.id = st.worker_id
    LEFT JOIN users u ON u.id = st.created_by
  `).all();

  let out = rows.map((row) => ({ ...row, qty: round3(row.qty) }));
  if (filters.type === 'storno') {
    out = out.filter((r) => Number(r.is_storno) === 1);
  } else if (filters.type) {
    out = out.filter((r) => r.type === filters.type);
  }
  if (filters.siteId) out = out.filter((r) => Number(r.site_id) === filters.siteId);
  if (filters.materialId) out = out.filter((r) => Number(r.material_id) === filters.materialId);
  if (filters.from) out = out.filter((r) => r.date >= filters.from);
  if (filters.to) out = out.filter((r) => r.date <= filters.to);

  out.sort((a, b) => {
    const byDate = String(b.date).localeCompare(String(a.date));
    if (byDate !== 0) return byDate;
    return String(b.created_at).localeCompare(String(a.created_at)) || b.id - a.id;
  });

  const limit = Math.min(Number(filters.limit) || 500, 2000);
  return out.slice(0, limit);
}

async function overviewPayload() {
  const stock = await stockRows();
  const now = new Date();
  const monthStart = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-01`;

  const activeSites = await db.prepare("SELECT COUNT(*) AS c FROM sites WHERE status = 'aktivni'").get();
  const receiptsMonth = await db.prepare(`
    SELECT COUNT(*) AS c FROM receipts r
    WHERE r.received_on >= ?
      AND NOT EXISTS (SELECT 1 FROM stornos st
                      WHERE st.movement_type = 'prijem' AND st.movement_id = r.id)
  `).get(monthStart);
  const issuesMonth = await db.prepare(`
    SELECT COUNT(*) AS c FROM issues i
    WHERE i.issued_on >= ?
      AND NOT EXISTS (SELECT 1 FROM stornos st
                      WHERE st.movement_type = 'vydej' AND st.movement_id = i.id)
  `).get(monthStart);

  const stats = {
    materials: stock.length,
    activeSites: Number(activeSites.c),
    receiptsMonth: Number(receiptsMonth.c),
    issuesMonth: Number(issuesMonth.c),
    lowStock: stock.filter((r) => r.low).length,
  };

  const siteStock = (await db.prepare(`
    SELECT x.site_id, x.site_name, x.site_code, x.material_id,
           x.material_name, x.unit, SUM(x.qty) AS qty
    FROM (
      SELECT i.site_id, s.name AS site_name, s.code AS site_code,
             m.id AS material_id, m.name AS material_name, m.unit, i.qty AS qty
      FROM issues i
      JOIN sites s ON s.id = i.site_id
      JOIN materials m ON m.id = i.material_id
      UNION ALL
      SELECT st.site_id, s.name, s.code, m.id, m.name, m.unit, -st.qty
      FROM stornos st
      JOIN sites s ON s.id = st.site_id
      JOIN materials m ON m.id = st.material_id
      WHERE st.movement_type = 'vydej'
    ) x
    GROUP BY x.site_id, x.material_id
    HAVING SUM(x.qty) > 0
    ORDER BY x.site_name COLLATE NOCASE, x.material_name COLLATE NOCASE
  `).all()).map((row) => ({ ...row, qty: round3(row.qty) }));

  const sites = await db.prepare(`
    SELECT id, code, name, status FROM sites
    WHERE status <> 'dokoncena'
    ORDER BY name COLLATE NOCASE
  `).all();

  return {
    stats,
    stock,
    lowStock: stock.filter((r) => r.low),
    recent: await movementRows({ limit: 6 }),
    siteStock,
    sites,
  };
}

/* ---------- API ---------- */

async function stornoMovement(type, movementId, req, res, user) {
  const body = await readBody(req);
  const reason = text(body.reason, 'důvod storna', { required: true, max: 300 });

  const table = type === 'prijem' ? 'receipts' : 'issues';
  const original = await db.prepare(`SELECT * FROM ${table} WHERE id = ?`).get(movementId);
  if (!original) throw new HttpError(404, 'Pohyb nebyl nalezen.');

  const existing = await db.prepare(
    'SELECT id FROM stornos WHERE movement_type = ? AND movement_id = ?'
  ).get(type, movementId);
  if (existing) throw new HttpError(409, 'Tento pohyb už byl stornován.');

  if (type === 'prijem') {
    const stock = await materialStock(original.material_id);
    if (!stock) throw new HttpError(400, 'Materiál neexistuje.');
    if (stock.stock - original.qty < -1e-9) {
      throw new HttpError(
        400,
        `Storno nelze provést. Na skladě je ${nf.format(stock.stock)} ${stock.unit}, ale stornovaný příjem je ${nf.format(original.qty)} ${stock.unit}. Materiál už byl částečně vydán – nejprve stornujte příslušné výdeje.`
      );
    }
  }

  try {
    const result = await db.prepare(`
      INSERT INTO stornos
        (movement_type, movement_id, material_id, qty, site_id, worker_id, reason, storno_on, created_by, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      type,
      movementId,
      original.material_id,
      original.qty,
      type === 'vydej' ? original.site_id : null,
      type === 'vydej' ? original.worker_id : null,
      reason,
      localDate(),
      user.id,
      new Date().toISOString()
    );
    return sendJson(res, 201, { ok: true, id: Number(result.lastInsertRowid) });
  } catch (err) {
    if (String(err.message).includes('UNIQUE')) {
      throw new HttpError(409, 'Tento pohyb už byl stornován.');
    }
    throw err;
  }
}

async function handleApi(req, res, url) {
  const { pathname } = url;
  const method = req.method;

  /* login (public) */
  if (pathname === '/api/login' && method === 'POST') {
    const body = await readBody(req);
    const username = text(body.username, 'uživatelské jméno', { required: true, max: 64 });
    const password = String(body.password ?? '');
    if (!password) throw new HttpError(400, 'Zadejte heslo.');

    const user = await db.prepare('SELECT * FROM users WHERE username = ?').get(username);
    if (!user || !verifyPassword(password, user.password_hash)) {
      throw new HttpError(401, 'Neplatné uživatelské jméno nebo heslo.');
    }

    await db.prepare('DELETE FROM sessions WHERE expires_at < ?').run(new Date().toISOString());
    const token = crypto.randomBytes(32).toString('hex');
    const expires = new Date(Date.now() + SESSION_MS);
    await db.prepare('INSERT INTO sessions (token, user_id, created_at, expires_at) VALUES (?, ?, ?, ?)')
      .run(token, user.id, new Date().toISOString(), expires.toISOString());

    res.setHeader('Set-Cookie', `${COOKIE_NAME}=${token}; HttpOnly; SameSite=Lax; Path=/; Max-Age=${SESSION_MS / 1000}${COOKIE_SECURE ? '; Secure' : ''}`);
    return sendJson(res, 200, { user: publicUser(user) });
  }

  const user = await getAuth(req);
  if (!user) throw new HttpError(401, 'Nejste přihlášeni. Přihlaste se prosím.');

  if (pathname === '/api/logout' && method === 'POST') {
    await db.prepare('DELETE FROM sessions WHERE token = ?').run(user.token);
    res.setHeader('Set-Cookie', `${COOKIE_NAME}=; HttpOnly; SameSite=Lax; Path=/; Max-Age=0${COOKIE_SECURE ? '; Secure' : ''}`);
    return sendJson(res, 200, { ok: true });
  }

  if (pathname === '/api/password' && method === 'POST') {
    const body = await readBody(req);
    const current = String(body.current_password ?? '');
    const next = String(body.new_password ?? '');
    if (!current) throw new HttpError(400, 'Zadejte současné heslo.');
    if (next.length < 6) throw new HttpError(400, 'Nové heslo musí mít alespoň 6 znaků.');
    if (next.length > 128) throw new HttpError(400, 'Nové heslo je příliš dlouhé.');

    const row = await db.prepare('SELECT password_hash FROM users WHERE id = ?').get(user.id);
    if (!row || !verifyPassword(current, row.password_hash)) {
      throw new HttpError(400, 'Současné heslo není správné.');
    }

    await db.prepare('UPDATE users SET password_hash = ? WHERE id = ?').run(hashPassword(next), user.id);
    await db.prepare('DELETE FROM sessions WHERE user_id = ? AND token <> ?').run(user.id, user.token);
    return sendJson(res, 200, { ok: true });
  }

  if (method !== 'GET' && user.role !== 'spravce') {
    throw new HttpError(403, 'Režim kontrolora umožňuje pouze prohlížení.');
  }

  if (pathname === '/api/me' && method === 'GET') {
    return sendJson(res, 200, { user: publicUser(user) });
  }

  if (pathname === '/api/overview' && method === 'GET') {
    return sendJson(res, 200, await overviewPayload());
  }

  /* materials */
  if (pathname === '/api/materials' && method === 'GET') {
    return sendJson(res, 200, { materials: await stockRows() });
  }

  if (pathname === '/api/materials' && method === 'POST') {
    const body = await readBody(req);
    const code = text(body.code, 'kód materiálu', { required: true, max: 30 }).toUpperCase();
    const name = text(body.name, 'název materiálu', { required: true, max: 120 });
    const unit = oneOf(body.unit, 'jednotka', UNITS);
    const category = text(body.category, 'kategorie', { max: 60 }) || 'Ostatní';
    const minStock = number(body.min_stock ?? 0, 'minimální zásoba', { min: 0 });
    const note = text(body.note, 'poznámka', { max: 300 });

    try {
      const result = await db.prepare(`
        INSERT INTO materials (code, name, unit, category, min_stock, note, created_at)
        VALUES (?, ?, ?, ?, ?, ?, ?)
      `).run(code, name, unit, category, minStock, note, new Date().toISOString());
      return sendJson(res, 201, { ok: true, id: Number(result.lastInsertRowid) });
    } catch (err) {
      if (String(err.message).includes('UNIQUE')) {
        throw new HttpError(409, `Materiál s kódem „${code}“ už existuje.`);
      }
      throw err;
    }
  }

  /* sites */
  if (pathname === '/api/sites' && method === 'GET') {
    const sites = await db.prepare(`
      SELECT s.id, s.code, s.name, s.address, s.status, s.created_at,
             (SELECT COUNT(*) FROM issues i
               WHERE i.site_id = s.id
                 AND NOT EXISTS (SELECT 1 FROM stornos st
                                 WHERE st.movement_type = 'vydej' AND st.movement_id = i.id)) AS issues_count,
             (SELECT MAX(i.issued_on) FROM issues i
               WHERE i.site_id = s.id
                 AND NOT EXISTS (SELECT 1 FROM stornos st
                                 WHERE st.movement_type = 'vydej' AND st.movement_id = i.id)) AS last_issue
      FROM sites s
      ORDER BY CASE s.status WHEN 'aktivni' THEN 0 WHEN 'pozastavena' THEN 1 ELSE 2 END,
               s.name COLLATE NOCASE
    `).all();
    return sendJson(res, 200, { sites });
  }

  if (pathname === '/api/sites' && method === 'POST') {
    const body = await readBody(req);
    const code = text(body.code, 'kód stavby', { required: true, max: 30 }).toUpperCase();
    const name = text(body.name, 'název stavby', { required: true, max: 120 });
    const address = text(body.address, 'adresa', { max: 160 });
    const status = oneOf(body.status ?? 'aktivni', 'stav', SITE_STATUSES);

    try {
      const result = await db.prepare(`
        INSERT INTO sites (code, name, address, status, created_at) VALUES (?, ?, ?, ?, ?)
      `).run(code, name, address, status, new Date().toISOString());
      return sendJson(res, 201, { ok: true, id: Number(result.lastInsertRowid) });
    } catch (err) {
      if (String(err.message).includes('UNIQUE')) {
        throw new HttpError(409, `Stavba s kódem „${code}“ už existuje.`);
      }
      throw err;
    }
  }

  const siteStockMatch = pathname.match(/^\/api\/sites\/(\d+)\/stock$/);
  if (siteStockMatch && method === 'GET') {
    const siteId = Number(siteStockMatch[1]);
    await ensureExists('sites', siteId, 'stavba');
    const items = (await db.prepare(`
      SELECT x.material_id, x.material_code, x.material_name, x.unit,
             SUM(x.qty) AS qty, MAX(x.last_date) AS last_issued
      FROM (
        SELECT m.id AS material_id, m.code AS material_code, m.name AS material_name,
               m.unit, i.qty AS qty, i.issued_on AS last_date
        FROM issues i
        JOIN materials m ON m.id = i.material_id
        WHERE i.site_id = ?
        UNION ALL
        SELECT m.id, m.code, m.name, m.unit, -st.qty, st.storno_on
        FROM stornos st
        JOIN materials m ON m.id = st.material_id
        WHERE st.movement_type = 'vydej' AND st.site_id = ?
      ) x
      GROUP BY x.material_id
      HAVING SUM(x.qty) > 0
      ORDER BY x.material_name COLLATE NOCASE
    `).all(siteId, siteId)).map((row) => ({ ...row, qty: round3(row.qty) }));
    return sendJson(res, 200, { items });
  }

  /* workers */
  if (pathname === '/api/workers' && method === 'GET') {
    const workers = await db.prepare(`
      SELECT w.id, w.name, w.position, w.phone, w.active, w.site_id, s.name AS site_name,
             (SELECT COUNT(*) FROM issues i
               WHERE i.worker_id = w.id
                 AND NOT EXISTS (SELECT 1 FROM stornos st
                                 WHERE st.movement_type = 'vydej' AND st.movement_id = i.id)) AS issues_count
      FROM workers w
      LEFT JOIN sites s ON s.id = w.site_id
      ORDER BY w.active DESC, w.name COLLATE NOCASE
    `).all();
    return sendJson(res, 200, { workers });
  }

  if (pathname === '/api/workers' && method === 'POST') {
    const body = await readBody(req);
    const name = text(body.name, 'jméno dělníka', { required: true, max: 120 });
    const position = text(body.position, 'pozice', { max: 80 });
    const phone = text(body.phone, 'telefon', { max: 40 });
    let siteId = null;
    if (body.site_id !== null && body.site_id !== undefined && body.site_id !== '') {
      siteId = id(body.site_id, 'stavba');
      await ensureExists('sites', siteId, 'stavba');
    }

    const result = await db.prepare(`
      INSERT INTO workers (name, position, site_id, phone, active, created_at)
      VALUES (?, ?, ?, ?, 1, ?)
    `).run(name, position, siteId, phone, new Date().toISOString());
    return sendJson(res, 201, { ok: true, id: Number(result.lastInsertRowid) });
  }

  /* receipts */
  if (pathname === '/api/receipts' && method === 'GET') {
    const limit = Math.min(Number(url.searchParams.get('limit')) || 25, 500);
    const receipts = await db.prepare(`
      SELECT r.id, r.qty, r.supplier, r.document_no, r.received_on, r.note, r.created_at,
             m.name AS material_name, m.code AS material_code, m.unit, u.name AS user_name,
             EXISTS (SELECT 1 FROM stornos st
                     WHERE st.movement_type = 'prijem' AND st.movement_id = r.id) AS stornoed
      FROM receipts r
      JOIN materials m ON m.id = r.material_id
      LEFT JOIN users u ON u.id = r.created_by
      ORDER BY r.received_on DESC, r.id DESC
      LIMIT ?
    `).all(limit);
    return sendJson(res, 200, { receipts });
  }

  if (pathname === '/api/receipts' && method === 'POST') {
    const body = await readBody(req);
    const materialId = id(body.material_id, 'materiál');
    await ensureExists('materials', materialId, 'materiál');
    const qty = number(body.qty, 'množství');
    const supplier = text(body.supplier, 'dodavatel', { max: 120 });
    const documentNo = text(body.document_no, 'číslo dokladu', { max: 60 });
    const receivedOn = date(body.received_on, 'datum příjmu');
    const note = text(body.note, 'poznámka', { max: 300 });

    const result = await db.prepare(`
      INSERT INTO receipts (material_id, qty, supplier, document_no, received_on, note, created_by, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?)
    `).run(materialId, qty, supplier, documentNo, receivedOn, note, user.id, new Date().toISOString());
    return sendJson(res, 201, { ok: true, id: Number(result.lastInsertRowid) });
  }

  /* issues */
  if (pathname === '/api/issues' && method === 'GET') {
    const limit = Math.min(Number(url.searchParams.get('limit')) || 25, 500);
    const issues = await db.prepare(`
      SELECT i.id, i.qty, i.issued_on, i.note, i.created_at,
             m.name AS material_name, m.code AS material_code, m.unit,
             s.name AS site_name, w.name AS worker_name, u.name AS user_name,
             EXISTS (SELECT 1 FROM stornos st
                     WHERE st.movement_type = 'vydej' AND st.movement_id = i.id) AS stornoed
      FROM issues i
      JOIN materials m ON m.id = i.material_id
      JOIN sites s ON s.id = i.site_id
      LEFT JOIN workers w ON w.id = i.worker_id
      LEFT JOIN users u ON u.id = i.created_by
      ORDER BY i.issued_on DESC, i.id DESC
      LIMIT ?
    `).all(limit);
    return sendJson(res, 200, { issues });
  }

  if (pathname === '/api/issues' && method === 'POST') {
    const body = await readBody(req);
    const materialId = id(body.material_id, 'materiál');
    await ensureExists('materials', materialId, 'materiál');
    const siteId = id(body.site_id, 'stavba');
    await ensureExists('sites', siteId, 'stavba');

    let workerId = null;
    if (body.worker_id !== null && body.worker_id !== undefined && body.worker_id !== '') {
      workerId = id(body.worker_id, 'dělník');
      await ensureExists('workers', workerId, 'dělník');
    }

    const qty = number(body.qty, 'množství');
    const issuedOn = date(body.issued_on, 'datum výdeje');
    const note = text(body.note, 'poznámka', { max: 300 });

    const stockRow = await materialStock(materialId);
    if (!stockRow) throw new HttpError(400, 'Vybraný materiál neexistuje.');

    if (qty > stockRow.stock + 1e-9) {
      throw new HttpError(
        400,
        `Na skladě je pouze ${nf.format(stockRow.stock)} ${stockRow.unit}. Nelze vydat ${nf.format(qty)} ${stockRow.unit}.`
      );
    }

    const result = await db.prepare(`
      INSERT INTO issues (material_id, qty, site_id, worker_id, issued_on, note, created_by, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?)
    `).run(materialId, qty, siteId, workerId, issuedOn, note, user.id, new Date().toISOString());
    return sendJson(res, 201, { ok: true, id: Number(result.lastInsertRowid) });
  }

  /* tools – nářadí a výpůjčky */
  if (pathname === '/api/tools' && method === 'GET') {
    return sendJson(res, 200, { tools: await toolRows() });
  }

  if (pathname === '/api/tools' && method === 'POST') {
    const body = await readBody(req);
    const code = text(body.code, 'kód nářadí', { required: true, max: 30 }).toUpperCase();
    const name = text(body.name, 'název nářadí', { required: true, max: 120 });
    const category = text(body.category, 'kategorie', { max: 60 }) || 'Ostatní';
    const totalQty = number(body.total_qty, 'celkový počet', { min: 0.001 });
    const note = text(body.note, 'poznámka', { max: 300 });

    try {
      const result = await db.prepare(`
        INSERT INTO tools (code, name, category, total_qty, note, active, created_at)
        VALUES (?, ?, ?, ?, ?, 1, ?)
      `).run(code, name, category, totalQty, note, new Date().toISOString());
      return sendJson(res, 201, { ok: true, id: Number(result.lastInsertRowid) });
    } catch (err) {
      if (String(err.message).includes('UNIQUE')) {
        throw new HttpError(409, `Nářadí s kódem „${code}“ už existuje.`);
      }
      throw err;
    }
  }

  if (pathname === '/api/tool-loans' && method === 'GET') {
    const limit = Math.min(Number(url.searchParams.get('limit')) || 500, 2000);
    const openOnly = url.searchParams.get('open') === '1';
    const rows = await db.prepare(`
      SELECT l.id, l.tool_id, l.qty, l.loaned_on, l.due_on, l.note, l.created_at,
             t.code AS tool_code, t.name AS tool_name,
             w.name AS worker_name, s.name AS site_name, u.name AS user_name,
             COALESCE((SELECT SUM(r.qty) FROM tool_returns r WHERE r.loan_id = l.id), 0) AS returned_qty
      FROM tool_loans l
      JOIN tools t ON t.id = l.tool_id
      LEFT JOIN workers w ON w.id = l.worker_id
      LEFT JOIN sites s ON s.id = l.site_id
      LEFT JOIN users u ON u.id = l.created_by
      ORDER BY l.loaned_on DESC, l.id DESC
      LIMIT ?
    `).all(limit);

    const today = localDate();
    const loans = rows.map((row) => {
      const qty = round3(row.qty);
      const returned = round3(row.returned_qty);
      const outstanding = round3(qty - returned);
      return {
        ...row,
        qty,
        returned_qty: returned,
        outstanding,
        open: outstanding > 1e-9,
        overdue: outstanding > 1e-9 && row.due_on ? String(row.due_on) < today : false,
      };
    }).filter((row) => !openOnly || row.open);

    return sendJson(res, 200, { loans });
  }

  if (pathname === '/api/tool-loans' && method === 'POST') {
    const body = await readBody(req);
    const toolId = id(body.tool_id, 'nářadí');
    const tool = await db.prepare('SELECT * FROM tools WHERE id = ?').get(toolId);
    if (!tool) throw new HttpError(400, 'Vybrané nářadí neexistuje.');

    const qty = number(body.qty, 'množství');
    const workerId = id(body.worker_id, 'dělník');
    const worker = await db.prepare('SELECT id, site_id FROM workers WHERE id = ?').get(workerId);
    if (!worker) throw new HttpError(400, 'Vybraný dělník neexistuje.');

    let siteId = null;
    if (body.site_id !== null && body.site_id !== undefined && body.site_id !== '') {
      siteId = id(body.site_id, 'stavba');
      await ensureExists('sites', siteId, 'stavba');
    } else if (worker.site_id) {
      siteId = Number(worker.site_id);
    }

    const loanedOn = date(body.loaned_on, 'datum výpůjčky');
    let dueOn = null;
    if (body.due_on) {
      dueOn = date(body.due_on, 'termín vrácení');
      if (dueOn < loanedOn) {
        throw new HttpError(400, 'Termín vrácení nemůže být dřív než datum výpůjčky.');
      }
    }
    const note = text(body.note, 'poznámka', { max: 300 });

    const usage = await db.prepare(`
      SELECT COALESCE((SELECT SUM(qty) FROM tool_loans WHERE tool_id = ?), 0)
           - COALESCE((SELECT SUM(qty) FROM tool_returns WHERE tool_id = ?), 0) AS loaned
    `).get(toolId, toolId);
    const available = round3(Number(tool.total_qty) - Number(usage.loaned));
    if (qty > available + 1e-9) {
      throw new HttpError(
        400,
        `K dispozici je pouze ${nf.format(Math.max(available, 0))} ks. Nelze půjčit ${nf.format(qty)} ks.`
      );
    }

    const result = await db.prepare(`
      INSERT INTO tool_loans
        (tool_id, qty, worker_id, site_id, loaned_on, due_on, note, created_by, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(toolId, qty, workerId, siteId, loanedOn, dueOn, note, user.id, new Date().toISOString());
    return sendJson(res, 201, { ok: true, id: Number(result.lastInsertRowid) });
  }

  const toolReturnMatch = pathname.match(/^\/api\/tool-loans\/(\d+)\/returns$/);
  if (toolReturnMatch && method === 'POST') {
    const loanId = Number(toolReturnMatch[1]);
    const loan = await db.prepare('SELECT * FROM tool_loans WHERE id = ?').get(loanId);
    if (!loan) throw new HttpError(404, 'Výpůjčka nebyla nalezena.');

    const returnedRow = await db.prepare(
      'SELECT COALESCE(SUM(qty), 0) AS c FROM tool_returns WHERE loan_id = ?'
    ).get(loanId);
    const outstanding = round3(Number(loan.qty) - Number(returnedRow.c));
    if (outstanding <= 1e-9) {
      throw new HttpError(409, 'Tato výpůjčka už je celá vrácená.');
    }

    const body = await readBody(req);
    const qty = number(body.qty, 'vracené množství');
    if (qty > outstanding + 1e-9) {
      throw new HttpError(
        400,
        `Zbývá vrátit pouze ${nf.format(outstanding)} ks. Nelze vrátit ${nf.format(qty)} ks.`
      );
    }
    const returnedOn = date(body.returned_on, 'datum vrácení');
    const condition = text(body.condition, 'stav při vrácení', { max: 120 });
    const note = text(body.note, 'poznámka', { max: 300 });

    const result = await db.prepare(`
      INSERT INTO tool_returns
        (loan_id, tool_id, qty, returned_on, condition, note, created_by, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?)
    `).run(loanId, loan.tool_id, qty, returnedOn, condition, note, user.id, new Date().toISOString());
    return sendJson(res, 201, { ok: true, id: Number(result.lastInsertRowid) });
  }

  if (pathname === '/api/tool-returns' && method === 'GET') {
    const limit = Math.min(Number(url.searchParams.get('limit')) || 100, 1000);
    const returns = await db.prepare(`
      SELECT r.id, r.loan_id, r.qty, r.returned_on, r.condition, r.note, r.created_at,
             t.code AS tool_code, t.name AS tool_name,
             w.name AS worker_name, s.name AS site_name,
             u.name AS user_name, ui.name AS issued_by_name
      FROM tool_returns r
      JOIN tools t ON t.id = r.tool_id
      JOIN tool_loans l ON l.id = r.loan_id
      LEFT JOIN workers w ON w.id = l.worker_id
      LEFT JOIN sites s ON s.id = l.site_id
      LEFT JOIN users u ON u.id = r.created_by
      LEFT JOIN users ui ON ui.id = l.created_by
      ORDER BY r.returned_on DESC, r.id DESC
      LIMIT ?
    `).all(limit);
    return sendJson(res, 200, { returns });
  }

  /* pokladní kniha */
  if (pathname === '/api/cash' && method === 'GET') {
    const q = url.searchParams;
    const type = q.get('type');
    const from = q.get('from') ? date(q.get('from'), 'datum od') : '';
    const to = q.get('to') ? date(q.get('to'), 'datum do') : '';
    if (from && to && from > to) {
      throw new HttpError(400, 'Datum „od“ nesmí být pozdější než datum „do“.');
    }
    const limit = Math.min(Number(q.get('limit')) || 1000, 5000);

    const where = [];
    const args = [];
    if (type === 'prijem' || type === 'vydaj') {
      where.push('c.direction = ?');
      args.push(type);
    }
    if (from) {
      where.push('c.entry_on >= ?');
      args.push(from);
    }
    if (to) {
      where.push('c.entry_on <= ?');
      args.push(to);
    }

    const entries = await db.prepare(`
      WITH running AS (
        SELECT id,
               SUM(CASE WHEN direction = 'prijem' THEN amount ELSE -amount END)
                 OVER (ORDER BY entry_on, id ROWS BETWEEN UNBOUNDED PRECEDING AND CURRENT ROW) AS running_balance
        FROM cash_entries
      )
      SELECT c.id, c.entry_on, c.direction, c.amount, c.description, c.category,
             c.document_no, c.note, c.storno_of, c.created_at, u.name AS user_name,
             r.running_balance,
             EXISTS (SELECT 1 FROM cash_entries s WHERE s.storno_of = c.id) AS stornoed
      FROM cash_entries c
      JOIN running r ON r.id = c.id
      LEFT JOIN users u ON u.id = c.created_by
      ${where.length ? `WHERE ${where.join(' AND ')}` : ''}
      ORDER BY c.entry_on ASC, c.id ASC
      LIMIT ?
    `).all(...args, limit);

    const totals = await db.prepare(`
      SELECT COUNT(*) AS count,
             COALESCE(SUM(CASE WHEN direction = 'prijem' THEN amount END), 0) AS income,
             COALESCE(SUM(CASE WHEN direction = 'vydaj' THEN amount END), 0) AS expense
      FROM cash_entries
    `).get();

    const now = new Date();
    const monthStart = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-01`;
    const month = await db.prepare(`
      SELECT COALESCE(SUM(CASE WHEN direction = 'prijem' THEN amount END), 0) AS income,
             COALESCE(SUM(CASE WHEN direction = 'vydaj' THEN amount END), 0) AS expense
      FROM cash_entries
      WHERE entry_on >= ?
    `).get(monthStart);

    const income = Number(totals.income);
    const expense = Number(totals.expense);
    return sendJson(res, 200, {
      entries: entries.map((row) => ({
        ...row,
        amount: round3(row.amount),
        running_balance: round3(row.running_balance),
        is_storno: row.storno_of !== null && row.storno_of !== undefined,
      })),
      summary: {
        count: Number(totals.count),
        income: round3(income),
        expense: round3(expense),
        balance: round3(income - expense),
      },
      month: {
        income: round3(month.income),
        expense: round3(month.expense),
      },
    });
  }

  if (pathname === '/api/cash' && method === 'POST') {
    const body = await readBody(req);
    const direction = oneOf(body.direction, 'typ pohybu', ['prijem', 'vydaj']);
    const amount = money(body.amount, 'částka');
    const entryOn = date(body.entry_on, 'datum');
    const description = text(body.description, 'popis', { required: true, max: 200 });
    const category = text(body.category, 'kategorie', { max: 60 });
    const documentNo = text(body.document_no, 'doklad', { max: 60 });
    const note = text(body.note, 'poznámka', { max: 300 });

    const result = await db.prepare(`
      INSERT INTO cash_entries
        (entry_on, direction, amount, description, category, document_no, note, created_by, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(entryOn, direction, amount, description, category, documentNo, note, user.id, new Date().toISOString());
    return sendJson(res, 201, { ok: true, id: Number(result.lastInsertRowid) });
  }

  /* načtení údajů z fotky paragonu/faktury pomocí AI (klíč zůstává na serveru) */
  if (pathname === '/api/cash/scan' && method === 'POST') {
    const apiKey = process.env.ANTHROPIC_API_KEY;
    if (!apiKey) throw new HttpError(503, 'Automatické čtení není na serveru nastaveno (chybí ANTHROPIC_API_KEY).');
    const body = await readBody(req, 6_000_000);
    const mediaType = String(body.media_type ?? '');
    const data = String(body.image_base64 ?? '');
    if (!['image/jpeg', 'image/png', 'image/webp'].includes(mediaType)) {
      throw new HttpError(400, 'Fotka musí být JPEG, PNG nebo WebP.');
    }
    if (!data || data.length > 5_000_000) throw new HttpError(400, 'Fotka je prázdná nebo příliš velká.');

    const prompt = [
      'Z fotografie českého paragonu nebo faktury vyber údaje a vrať POUZE JSON bez dalšího textu:',
      '{"entry_on":"YYYY-MM-DD nebo null","amount":celková částka včetně DPH jako číslo,"description":"dodavatel a stručný předmět, max 150 znaků","document_no":"číslo dokladu nebo prázdný řetězec","vat":"DPH jako číslo nebo null","confidence":"high|medium|low"}',
      'Pokud údaj nelze přečíst, použij null (u částky 0). Nevymýšlej si hodnoty.',
    ].join('\n');

    const upstream = await fetch('https://api.anthropic.com/v1/messages', {
      method: 'POST',
      headers: {
        'x-api-key': apiKey,
        'anthropic-version': '2023-06-01',
        'content-type': 'application/json',
      },
      body: JSON.stringify({
        model: process.env.SCAN_MODEL || 'claude-haiku-5-5',
        max_tokens: 400,
        messages: [{
          role: 'user',
          content: [
            { type: 'image', source: { type: 'base64', media_type: mediaType, data } },
            { type: 'text', text: prompt },
          ],
        }],
      }),
    });
    if (!upstream.ok) throw new HttpError(502, 'Čtení paragonu se nepodařilo. Zkuste to znovu nebo údaje zadejte ručně.');

    const reply = await upstream.json();
    const raw = (reply.content || []).map((b) => b.text || '').join('');
    const match = raw.match(/\{[\s\S]*\}/);
    let parsed = {};
    try { parsed = match ? JSON.parse(match[0]) : {}; } catch { parsed = {}; }

    const amount = Number(parsed.amount);
    const entryOn = /^\d{4}-\d{2}-\d{2}$/.test(parsed.entry_on || '') ? parsed.entry_on : '';
    return sendJson(res, 200, {
      ok: true,
      direction: 'vydaj',
      entry_on: entryOn,
      amount: Number.isFinite(amount) && amount > 0 ? Math.round(amount * 100) / 100 : '',
      description: text(parsed.description, 'popis', { max: 200 }),
      document_no: text(parsed.document_no, 'doklad', { max: 60 }),
      vat: parsed.vat ?? null,
      confidence: ['high', 'medium', 'low'].includes(parsed.confidence) ? parsed.confidence : 'low',
    });
  }

  if (pathname === '/api/cash/clear' && method === 'POST') {
    const body = await readBody(req);
    if (String(body.confirm ?? '').trim().toUpperCase() !== 'VYMAZAT') {
      throw new HttpError(400, 'Pro potvrzení napište „VYMAZAT“.');
    }
    const before = await db.prepare('SELECT COUNT(*) AS c FROM cash_entries').get();
    await db.transaction(async (tx) => {
      await tx.prepare('DELETE FROM cash_entries WHERE storno_of IS NOT NULL').run();
      await tx.prepare('DELETE FROM cash_entries').run();
    });
    return sendJson(res, 200, { ok: true, deleted: Number(before.c) });
  }

  const cashStornoMatch = pathname.match(/^\/api\/cash\/(\d+)\/storno$/);
  if (cashStornoMatch && method === 'POST') {
    const cashId = Number(cashStornoMatch[1]);
    const original = await db.prepare('SELECT * FROM cash_entries WHERE id = ?').get(cashId);
    if (!original) throw new HttpError(404, 'Záznam v pokladní knize nebyl nalezen.');
    if (original.storno_of) throw new HttpError(400, 'Storno záznam nelze znovu stornovat.');

    const existing = await db.prepare('SELECT id FROM cash_entries WHERE storno_of = ?').get(cashId);
    if (existing) throw new HttpError(409, 'Tento záznam už byl stornován.');

    const body = await readBody(req);
    const reason = text(body.reason, 'důvod storna', { required: true, max: 300 });

    try {
      const result = await db.prepare(`
        INSERT INTO cash_entries
          (entry_on, direction, amount, description, category, document_no, note, storno_of, created_by, created_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `).run(
        localDate(),
        original.direction === 'prijem' ? 'vydaj' : 'prijem',
        original.amount,
        `Storno: ${original.description}`,
        original.category,
        original.document_no,
        `Důvod: ${reason}`,
        cashId,
        user.id,
        new Date().toISOString()
      );
      return sendJson(res, 201, { ok: true, id: Number(result.lastInsertRowid) });
    } catch (err) {
      if (String(err.message).includes('UNIQUE')) {
        throw new HttpError(409, 'Tento záznam už byl stornován.');
      }
      throw err;
    }
  }

  /* storna */
  const receiptStornoMatch = pathname.match(/^\/api\/receipts\/(\d+)\/storno$/);
  if (receiptStornoMatch && method === 'POST') {
    return stornoMovement('prijem', Number(receiptStornoMatch[1]), req, res, user);
  }

  const issueStornoMatch = pathname.match(/^\/api\/issues\/(\d+)\/storno$/);
  if (issueStornoMatch && method === 'POST') {
    return stornoMovement('vydej', Number(issueStornoMatch[1]), req, res, user);
  }

  /* movements */
  if (pathname === '/api/movements' && method === 'GET') {
    const q = url.searchParams;
    const type = q.get('type');
    const filters = {
      type: type === 'prijem' || type === 'vydej' || type === 'storno' ? type : '',
      siteId: q.get('site') ? Number(q.get('site')) : null,
      materialId: q.get('material') ? Number(q.get('material')) : null,
      from: q.get('from') ? String(q.get('from')) : '',
      to: q.get('to') ? String(q.get('to')) : '',
      limit: q.get('limit') ? Number(q.get('limit')) : 500,
    };
    return sendJson(res, 200, { movements: await movementRows(filters) });
  }

  /* users (admin only) */
  if (pathname === '/api/users' && method === 'GET') {
    if (user.role !== 'spravce') throw new HttpError(403, 'Uživatele může prohlížet pouze správce.');
    const users = await db.prepare(`
      SELECT id, username, name, role, created_at FROM users ORDER BY name COLLATE NOCASE
    `).all();
    return sendJson(res, 200, { users });
  }

  if (pathname === '/api/users' && method === 'POST') {
    const body = await readBody(req);
    const name = text(body.name, 'jméno', { required: true, max: 120 });
    const username = text(body.username, 'uživatelské jméno', { required: true, max: 32 });
    if (!/^[a-zA-Z0-9._-]{3,32}$/.test(username)) {
      throw new HttpError(400, 'Uživatelské jméno musí mít 3–32 znaků (písmena, číslice, tečka, pomlčka, podtržítko).');
    }
    const password = String(body.password ?? '');
    if (password.length < 6) throw new HttpError(400, 'Heslo musí mít alespoň 6 znaků.');
    if (password.length > 128) throw new HttpError(400, 'Heslo je příliš dlouhé.');
    const role = oneOf(body.role, 'role', ROLES);

    try {
      const result = await db.prepare(`
        INSERT INTO users (username, name, password_hash, role, created_at) VALUES (?, ?, ?, ?, ?)
      `).run(username, name, hashPassword(password), role, new Date().toISOString());
      return sendJson(res, 201, { ok: true, id: Number(result.lastInsertRowid) });
    } catch (err) {
      if (String(err.message).includes('UNIQUE')) {
        throw new HttpError(409, `Uživatel „${username}“ už existuje.`);
      }
      throw err;
    }
  }

  const userPasswordMatch = pathname.match(/^\/api\/users\/(\d+)\/password$/);
  if (userPasswordMatch && method === 'POST') {
    const body = await readBody(req);
    const password = String(body.password ?? '');
    if (password.length < 6) throw new HttpError(400, 'Heslo musí mít alespoň 6 znaků.');
    if (password.length > 128) throw new HttpError(400, 'Heslo je příliš dlouhé.');

    const targetId = Number(userPasswordMatch[1]);
    const target = await db.prepare('SELECT id, username FROM users WHERE id = ?').get(targetId);
    if (!target) throw new HttpError(404, 'Uživatel nebyl nalezen.');

    await db.prepare('UPDATE users SET password_hash = ? WHERE id = ?').run(hashPassword(password), targetId);
    if (targetId === user.id) {
      await db.prepare('DELETE FROM sessions WHERE user_id = ? AND token <> ?').run(targetId, user.token);
    } else {
      await db.prepare('DELETE FROM sessions WHERE user_id = ?').run(targetId);
    }
    return sendJson(res, 200, { ok: true });
  }

  throw new HttpError(404, 'Požadovaná adresa neexistuje.');
}

/* ---------- static files ---------- */

function serveStatic(req, res, pathname) {
  let rel = pathname.replace(/^\/+/, '');
  if (rel === '' || rel.endsWith('/')) rel += 'index.html';
  const filePath = path.resolve(PUBLIC_DIR, rel);
  if (filePath !== PUBLIC_DIR && !filePath.startsWith(PUBLIC_DIR + path.sep)) {
    res.writeHead(403, { 'Content-Type': 'text/plain; charset=utf-8' });
    return res.end('Přístup zamítnut.');
  }

  fs.readFile(filePath, (err, data) => {
    if (err) {
      res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
      return res.end('Soubor nenalezen.');
    }
    const type = MIME[path.extname(filePath).toLowerCase()] || 'application/octet-stream';
    res.writeHead(200, {
      'Content-Type': type,
      'Cache-Control': 'no-cache',
      'X-Content-Type-Options': 'nosniff',
      'Referrer-Policy': 'no-referrer',
    });
    res.end(req.method === 'HEAD' ? undefined : data);
  });
}

/* ---------- server ---------- */

const server = http.createServer(async (req, res) => {
  try {
    const url = new URL(req.url, `http://${req.headers.host || 'localhost'}`);
    if (url.pathname.startsWith('/api/')) {
      await handleApi(req, res, url);
    } else if (req.method === 'GET' || req.method === 'HEAD') {
      serveStatic(req, res, decodeURIComponent(url.pathname));
    } else {
      res.writeHead(405, { 'Content-Type': 'text/plain; charset=utf-8' });
      res.end('Metoda není povolena.');
    }
  } catch (err) {
    if (res.headersSent) {
      res.end();
      return;
    }
    const status = err instanceof HttpError ? err.status : 500;
    if (status === 500) console.error('[server]', err);
    sendJson(res, status, {
      error: status === 500 ? 'Na serveru došlo k neočekávané chybě.' : err.message,
    });
  }
});

ready.then(() => {
  server.listen(PORT, HOST, () => {
    console.log('');
    console.log('  BARA – sklad a výdej materiálu');
    console.log(`  Server běží na http://localhost:${PORT}`);
    console.log(`  Databáze: ${/^(libsql|https?):/i.test(process.env.TURSO_DATABASE_URL || '') ? 'Turso (vzdálená)' : 'lokální SQLite'}`);
    console.log('');
    console.log('  Demo přístupy:');
    console.log('    správce:   spravce / spravce123');
    console.log('    kontrolor: kontrolor / kontrolor123');
    console.log('');
    console.log('  Ukončení: Ctrl+C');
  });
}).catch((err) => {
  console.error('[db] Nepodařilo se inicializovat databázi:', err);
  process.exit(1);
});

async function shutdown() {
  server.close(async () => {
    try {
      await db.close();
    } finally {
      process.exit(0);
    }
  });
}

process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
