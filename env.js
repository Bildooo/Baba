'use strict';

const fs = require('node:fs');
const path = require('node:path');

/*
 * Načte volitelné .env z kořene projektu (bez externí závislosti).
 * Zvládne i soubor s BOM (uložený v Poznámkovém bloku) a uvozovky.
 * Proměnné, které už jsou v prostředí nastavené, se nepřepisují –
 * na Renderu mají přednost hodnoty z dashboardu.
 */
function loadEnv() {
  const file = path.join(__dirname, '.env');
  if (!fs.existsSync(file)) return;

  let content;
  try {
    content = fs.readFileSync(file, 'utf8').replace(/^\uFEFF/, '');
  } catch (err) {
    console.warn(`[env] .env se nepodařilo načíst: ${err.message}`);
    return;
  }

  for (const rawLine of content.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith('#')) continue;

    const match = line.match(/^(?:export\s+)?([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*)$/);
    if (!match) continue;

    const key = match[1];
    let value = match[2].trim();

    if (
      (value.startsWith('"') && value.endsWith('"') && value.length >= 2) ||
      (value.startsWith("'") && value.endsWith("'") && value.length >= 2)
    ) {
      value = value.slice(1, -1);
    } else {
      value = value.replace(/\s+#.*$/, '').trim();
    }

    if (process.env[key] === undefined) {
      process.env[key] = value;
    }
  }
}

module.exports = { loadEnv };
