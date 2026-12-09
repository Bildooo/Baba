'use strict';

/* =========================================================
   Provozní stránky: přehled, příjem, výdej, historie pohybů
   ========================================================= */

/* ---------- Přehled ---------- */

async function pageOverview(view) {
  const data = await api('/api/overview');
  const stats = data.stats;

  const stockBody = data.stock.map((row) => {
    const search = `${row.name} ${row.code} ${row.category}`.toLowerCase();
    return `
      <tr data-search="${esc(search)}">
        <td>
          <div class="cell-title">${esc(row.name)}</div>
          <div class="cell-sub">${esc(row.code)}</div>
        </td>
        <td><span class="tag">${esc(row.category)}</span></td>
        <td class="num">${fmtQty(row.received)}</td>
        <td class="num">${fmtQty(row.issued)}</td>
        <td class="num strong">${fmtQty(row.stock)} <span class="unit">${esc(row.unit)}</span></td>
        <td class="num">${row.min_stock ? fmtQty(row.min_stock) : '—'}</td>
        <td>${row.low
          ? '<span class="badge low">Nízká zásoba</span>'
          : '<span class="badge ok">V pořádku</span>'}</td>
      </tr>
    `;
  }).join('');

  view.innerHTML = `
    <div class="stats-grid">
      ${statCard('box', stats.materials, 'Materiálů v evidenci')}
      ${statCard('building', stats.activeSites, 'Aktivní stavby')}
      ${statCard('in', stats.receiptsMonth, 'Příjmy tento měsíc')}
      ${statCard('out', stats.issuesMonth, 'Výdeje tento měsíc')}
    </div>

    ${data.lowStock.length ? `
      <div class="alert">
        ${icon('alert')}
        <div>
          <strong>Pozor: ${data.lowStock.length} položek je pod minimální zásobou</strong>
          <span>${data.lowStock.map((row) => `${esc(row.name)} (${fmtQty(row.stock)} ${esc(row.unit)})`).join(' · ')}</span>
        </div>
      </div>
    ` : ''}

    <div class="overview-grid">
      <section class="card">
        <div class="card-head">
          <div>
            <h2>Stav zásob</h2>
            <p class="muted">Centrální sklad · příjem − výdej</p>
          </div>
          <div class="search-box">
            ${icon('search')}
            <input class="input" id="stock-search" type="search" placeholder="Hledat materiál…" autocomplete="off">
          </div>
        </div>
        <div class="table-wrap">
          <table class="table">
            <thead>
              <tr>
                <th>Materiál</th>
                <th>Kategorie</th>
                <th class="num">Příjem</th>
                <th class="num">Výdej</th>
                <th class="num">Skladem</th>
                <th class="num">Min.</th>
                <th>Stav</th>
              </tr>
            </thead>
            <tbody id="stock-body">
              ${stockBody || emptyRow(7, 'Zatím není evidován žádný materiál.')}
            </tbody>
          </table>
        </div>
      </section>

      <section class="card">
        <div class="card-head">
          <div>
            <h2>Poslední pohyby</h2>
            <p class="muted">Naposledy zapsané příjmy a výdeje</p>
          </div>
        </div>
        <div class="timeline">
          ${data.recent.length
            ? data.recent.map(movementItem).join('')
            : '<p class="muted small pad">Zatím žádné pohyby.</p>'}
        </div>
      </section>
    </div>

    <section class="card">
      <div class="card-head">
        <div>
          <h2>Materiál na stavbách</h2>
          <p class="muted">Vydaný materiál podle jednotlivých staveb</p>
        </div>
      </div>
      <div class="site-stock-grid">${siteStockCards(data.sites, data.siteStock)}</div>
    </section>
  `;

  const search = $('#stock-search');
  search.addEventListener('input', () => {
    const query = search.value.trim().toLowerCase();
    $$('#stock-body tr').forEach((row) => {
      if (!row.dataset.search) return;
      row.style.display = !query || row.dataset.search.includes(query) ? '' : 'none';
    });
  });
}

/* ---------- Příjem ---------- */

async function pagePrijem(view) {
  const [materials, receipts] = await Promise.all([
    api('/api/materials'),
    api('/api/receipts?limit=20'),
  ]);
  const canEdit = state.user.role === 'spravce';
  const list = materials.materials;

  const materialOptions = list.map((material) => `
    <option value="${material.id}" data-unit="${esc(material.unit)}">
      ${esc(material.name)} (${esc(material.code)})
    </option>
  `).join('');

  const receiptRows = receipts.receipts.map((row) => {
    const stornoed = Number(row.stornoed) === 1;
    return `
      <tr class="${stornoed ? 'row-stornoed' : ''}">
        <td>${fmtDate(row.received_on)}</td>
        <td>
          <div class="cell-title">${esc(row.material_name)}</div>
          <div class="cell-sub">${esc(row.material_code)}</div>
        </td>
        <td class="num strong">${fmtQty(row.qty)} <span class="unit">${esc(row.unit)}</span></td>
        <td>${esc(row.supplier) || '—'}</td>
        <td>${esc(row.document_no) || '—'}</td>
        <td>${esc(row.user_name) || '—'}</td>
        <td>${stornoed
          ? '<span class="badge storno">Stornováno</span>'
          : (canEdit
            ? `<button class="btn btn-danger btn-sm" type="button" data-storno-receipt="${row.id}">${icon('close')} Storno</button>`
            : '—')}</td>
      </tr>
    `;
  }).join('');

  view.innerHTML = `
    ${!canEdit ? readOnlyBanner() : ''}

    ${canEdit ? `
      <section class="card form-card">
        <div class="card-head">
          <div>
            <h2>Nový příjem materiálu</h2>
            <p class="muted">Zapište materiál, který byl přivezen na centrální sklad.</p>
          </div>
        </div>
        <form id="receipt-form" class="form-grid">
          ${field('Materiál', `
            <select class="input" name="material_id" id="receipt-material" required>
              <option value="" disabled selected>Vyberte materiál…</option>
              ${materialOptions}
            </select>
          `, { required: true })}

          ${field('Množství', `
            <div class="input-group">
              <input class="input" name="qty" id="receipt-qty" type="number" min="0.001" step="0.001" placeholder="0" required>
              <span class="unit-suffix" id="receipt-unit">–</span>
            </div>
          `, { required: true })}

          ${field('Dodavatel', `
            <input class="input" name="supplier" maxlength="120" placeholder="např. Stavebniny DEK">
          `)}

          ${field('Číslo dokladu', `
            <input class="input" name="document_no" maxlength="60" placeholder="např. DL-260118">
          `)}

          ${field('Datum příjmu', `
            <input class="input" name="received_on" type="date" value="${todayISO()}" required>
          `, { required: true })}

          ${field('Poznámka', `
            <input class="input" name="note" maxlength="300" placeholder="Volitelná poznámka">
          `)}

          <div class="form-actions">
            <button class="btn btn-primary" type="submit">${icon('plus')} Zapsat příjem</button>
          </div>
        </form>
      </section>
    ` : ''}

    <section class="card">
      <div class="card-head">
        <div>
          <h2>Poslední příjmy</h2>
          <p class="muted">Naposledy zapsaný materiál přivezený na sklad</p>
        </div>
        <span class="count-chip">${receipts.receipts.length} záznamů</span>
      </div>
      <div class="table-wrap">
        <table class="table">
          <thead>
            <tr>
              <th>Datum</th>
              <th>Materiál</th>
              <th class="num">Množství</th>
              <th>Dodavatel</th>
              <th>Doklad</th>
              <th>Zapsal</th>
              <th>Akce</th>
            </tr>
          </thead>
          <tbody>
            ${receiptRows || emptyRow(7, 'Zatím nebyl zapsán žádný příjem.')}
          </tbody>
        </table>
      </div>
    </section>
  `;

  if (!canEdit) return;

  const form = $('#receipt-form');
  const materialSelect = $('#receipt-material');
  const unitSuffix = $('#receipt-unit');

  const syncUnit = () => {
    const option = materialSelect.selectedOptions[0];
    unitSuffix.textContent = option?.dataset.unit || '–';
  };
  materialSelect.addEventListener('change', syncUnit);
  syncUnit();

  form.addEventListener('submit', (event) => {
    event.preventDefault();
    submitForm(form, async (data) => {
      await post('/api/receipts', {
        material_id: Number(data.material_id),
        qty: Number(data.qty),
        supplier: data.supplier,
        document_no: data.document_no,
        received_on: data.received_on,
        note: data.note,
      });
    }, 'Příjem materiálu byl úspěšně zapsán.');
  });

  $$('[data-storno-receipt]').forEach((button) => {
    button.addEventListener('click', () => {
      const row = receipts.receipts.find((item) => Number(item.id) === Number(button.dataset.stornoReceipt));
      if (row) openStornoModal('prijem', row);
    });
  });
}

/* ---------- Výdej ---------- */

async function pageVydej(view) {
  const [materials, sites, workers, issues] = await Promise.all([
    api('/api/materials'),
    api('/api/sites'),
    api('/api/workers'),
    api('/api/issues?limit=20'),
  ]);
  const canEdit = state.user.role === 'spravce';
  const materialList = materials.materials;
  const siteList = sites.sites.filter((site) => site.status !== 'dokoncena');
  const workerList = workers.workers.filter((worker) => worker.active);

  const materialOptions = materialList.map((material) => {
    const empty = material.stock <= 0;
    return `
      <option value="${material.id}" data-unit="${esc(material.unit)}" data-stock="${material.stock}" ${empty ? 'disabled' : ''}>
        ${esc(material.name)} — skladem ${fmtQty(material.stock)} ${esc(material.unit)}${empty ? ' (vyprodáno)' : ''}
      </option>
    `;
  }).join('');

  const siteOptions = siteList.map((site) => `
    <option value="${site.id}" data-status="${esc(site.status)}">
      ${esc(site.name)}${site.status !== 'aktivni' ? ` (${statusLabel(site.status)})` : ''}
    </option>
  `).join('');

  const issueRows = issues.issues.map((row) => {
    const stornoed = Number(row.stornoed) === 1;
    return `
      <tr class="${stornoed ? 'row-stornoed' : ''}">
        <td>${fmtDate(row.issued_on)}</td>
        <td>
          <div class="cell-title">${esc(row.material_name)}</div>
          <div class="cell-sub">${esc(row.material_code)}</div>
        </td>
        <td class="num strong">${fmtQty(row.qty)} <span class="unit">${esc(row.unit)}</span></td>
        <td>${esc(row.site_name)}</td>
        <td>${esc(row.worker_name) || '—'}</td>
        <td>${esc(row.user_name) || '—'}</td>
        <td>${stornoed
          ? '<span class="badge storno">Stornováno</span>'
          : (canEdit
            ? `<button class="btn btn-danger btn-sm" type="button" data-storno-issue="${row.id}">${icon('close')} Storno</button>`
            : '—')}</td>
      </tr>
    `;
  }).join('');

  const hasStock = materialList.some((material) => material.stock > 0);
  const canIssue = canEdit && siteList.length > 0 && hasStock;

  view.innerHTML = `
    ${!canEdit ? readOnlyBanner() : ''}

    ${canEdit ? `
      <section class="card form-card">
        <div class="card-head">
          <div>
            <h2>Nový výdej materiálu</h2>
            <p class="muted">Vydaný materiál se odečte ze skladu a přiřadí ke stavbě a dělníkovi.</p>
          </div>
        </div>

        ${!siteList.length ? `
          <div style="padding: 0 20px 20px">
            <div class="banner info" style="margin:0">
              ${icon('alert')}
              <div><strong>Není evidována žádná aktivní stavba</strong><span>Nejprve přidejte stavbu v sekci Stavby.</span></div>
            </div>
          </div>
        ` : ''}

        ${!hasStock ? `
          <div style="padding: 0 20px 20px">
            <div class="banner info" style="margin:0">
              ${icon('alert')}
              <div><strong>Na skladě není žádný dostupný materiál</strong><span>Nejprve zapište příjem materiálu.</span></div>
            </div>
          </div>
        ` : ''}

        <form id="issue-form" class="form-grid">
          ${field('Materiál', `
            <select class="input" name="material_id" id="issue-material" required ${canIssue ? '' : 'disabled'}>
              <option value="" disabled selected>Vyberte materiál…</option>
              ${materialOptions}
            </select>
            <span class="hint" id="issue-stock-hint">Vyberte materiál pro zobrazení zásoby.</span>
          `, { required: true })}

          ${field('Množství', `
            <div class="input-group">
              <input class="input" name="qty" id="issue-qty" type="number" min="0.001" step="0.001" placeholder="0" required ${canIssue ? '' : 'disabled'}>
              <span class="unit-suffix" id="issue-unit">–</span>
            </div>
          `, { required: true })}

          ${field('Stavba', `
            <select class="input" name="site_id" id="issue-site" required ${canIssue ? '' : 'disabled'}>
              <option value="" disabled selected>Vyberte stavbu…</option>
              ${siteOptions}
            </select>
          `, { required: true })}

          ${field('Dělník', `
            <select class="input" name="worker_id" id="issue-worker" ${canIssue ? '' : 'disabled'}>
              <option value="">— bez dělníka —</option>
            </select>
            <span class="hint" id="issue-worker-hint">Dělníci se filtrují podle vybrané stavby.</span>
          `)}

          ${field('Datum výdeje', `
            <input class="input" name="issued_on" type="date" value="${todayISO()}" required ${canIssue ? '' : 'disabled'}>
          `, { required: true })}

          ${field('Poznámka', `
            <input class="input" name="note" maxlength="300" placeholder="Volitelná poznámka" ${canIssue ? '' : 'disabled'}>
          `)}

          <div class="form-actions">
            <button class="btn btn-primary" type="submit" ${canIssue ? '' : 'disabled'}>${icon('out')} Vydat materiál</button>
          </div>
        </form>
      </section>
    ` : ''}

    <section class="card">
      <div class="card-head">
        <div>
          <h2>Poslední výdeje</h2>
          <p class="muted">Materiál naposledy vydaný na stavby</p>
        </div>
        <span class="count-chip">${issues.issues.length} záznamů</span>
      </div>
      <div class="table-wrap">
        <table class="table">
          <thead>
            <tr>
              <th>Datum</th>
              <th>Materiál</th>
              <th class="num">Množství</th>
              <th>Stavba</th>
              <th>Dělník</th>
              <th>Zapsal</th>
              <th>Akce</th>
            </tr>
          </thead>
          <tbody>
            ${issueRows || emptyRow(7, 'Zatím nebyl zapsán žádný výdej.')}
          </tbody>
        </table>
      </div>
    </section>
  `;

  if (!canEdit) return;

  const form = $('#issue-form');
  const materialSelect = $('#issue-material');
  const siteSelect = $('#issue-site');
  const workerSelect = $('#issue-worker');
  const qtyInput = $('#issue-qty');
  const unitSuffix = $('#issue-unit');
  const stockHint = $('#issue-stock-hint');

  const fillWorkers = () => {
    const siteId = siteSelect.value;
    const previous = workerSelect.value;
    const matches = workerList.filter((worker) => {
      if (!siteId) return true;
      return !worker.site_id || String(worker.site_id) === siteId;
    });
    workerSelect.innerHTML = `<option value="">— bez dělníka —</option>` + matches.map((worker) => `
      <option value="${worker.id}" ${String(worker.id) === previous ? 'selected' : ''}>
        ${esc(worker.name)}${worker.position ? ` – ${esc(worker.position)}` : ''}${!siteId && worker.site_name ? ` (${esc(worker.site_name)})` : ''}
      </option>
    `).join('');
  };

  const syncMaterial = () => {
    const option = materialSelect.selectedOptions[0];
    if (!option || !option.value) {
      unitSuffix.textContent = '–';
      stockHint.textContent = 'Vyberte materiál pro zobrazení zásoby.';
      return;
    }
    const stock = Number(option.dataset.stock) || 0;
    const unit = option.dataset.unit || '';
    unitSuffix.textContent = unit || '–';
    stockHint.innerHTML = `Skladem: <strong>${fmtQty(stock)} ${esc(unit)}</strong>`;
    qtyInput.max = String(stock);
    if (Number(qtyInput.value) > stock) qtyInput.value = String(stock);
  };

  if (canIssue) {
    materialSelect.addEventListener('change', syncMaterial);
    siteSelect.addEventListener('change', fillWorkers);
    fillWorkers();
    syncMaterial();
  }

  form.addEventListener('submit', (event) => {
    event.preventDefault();
    submitForm(form, async (data) => {
      await post('/api/issues', {
        material_id: Number(data.material_id),
        qty: Number(data.qty),
        site_id: Number(data.site_id),
        worker_id: data.worker_id ? Number(data.worker_id) : null,
        issued_on: data.issued_on,
        note: data.note,
      });
    }, 'Výdej materiálu byl úspěšně zapsán.');
  });

  $$('[data-storno-issue]').forEach((button) => {
    button.addEventListener('click', () => {
      const row = issues.issues.find((item) => Number(item.id) === Number(button.dataset.stornoIssue));
      if (row) openStornoModal('vydej', row);
    });
  });
}

/* ---------- Historie pohybů ---------- */

async function pagePohyby(view) {
  if (!state.movementFilters) {
    state.movementFilters = { type: '', site: '', material: '', from: '', to: '' };
  }
  const filters = state.movementFilters;

  const params = new URLSearchParams();
  Object.entries(filters).forEach(([key, value]) => {
    if (value) params.set(key, value);
  });

  const [data, materials, sites] = await Promise.all([
    api(`/api/movements?${params.toString()}`),
    api('/api/materials'),
    api('/api/sites'),
  ]);

  const materialOptions = materials.materials.map((material) => `
    <option value="${material.id}" ${String(filters.material) === String(material.id) ? 'selected' : ''}>
      ${esc(material.name)}
    </option>
  `).join('');

  const siteOptions = sites.sites.map((site) => `
    <option value="${site.id}" ${String(filters.site) === String(site.id) ? 'selected' : ''}>
      ${esc(site.name)}
    </option>
  `).join('');

  const rows = data.movements.map((movement) => {
    const isIn = movement.type === 'prijem';
    const isStorno = Number(movement.is_storno) === 1;
    const stornoed = Number(movement.stornoed) === 1;
    const qty = Number(movement.qty) || 0;
    const sign = isStorno ? (qty < 0 ? '−' : '+') : (isIn ? '+' : '−');
    const second = isIn
      ? (movement.supplier || '—')
      : (movement.site_name || '—');
    const third = isIn
      ? (movement.document_no || '—')
      : (movement.worker_name || '—');
    const typeBadge = isStorno
      ? `<span class="badge storno">Storno ${isIn ? 'příjmu' : 'výdeje'}</span>`
      : isIn
        ? `<span class="badge ok">Příjem</span>${stornoed ? ' <span class="badge storno">Stornováno</span>' : ''}`
        : `<span class="badge amber">Výdej</span>${stornoed ? ' <span class="badge storno">Stornováno</span>' : ''}`;
    return `
      <tr class="${stornoed ? 'row-stornoed' : ''}${isStorno ? ' row-storno' : ''}">
        <td>${fmtDate(movement.date)}</td>
        <td>${typeBadge}</td>
        <td>
          <div class="cell-title">${esc(movement.material_name)}</div>
        </td>
        <td class="num strong">${sign}${fmtQty(Math.abs(qty))} <span class="unit">${esc(movement.unit)}</span></td>
        <td>${esc(second)}</td>
        <td>${esc(third)}</td>
        <td>${esc(movement.user_name) || '—'}</td>
        <td class="muted small">${esc(movement.note) || '—'}</td>
      </tr>
    `;
  }).join('');

  view.innerHTML = `
    <section class="card">
      <form class="filters" id="movement-filters">
        ${field('Typ pohybu', `
          <select class="input" name="type">
            <option value="">Všechny pohyby</option>
            <option value="prijem" ${filters.type === 'prijem' ? 'selected' : ''}>Příjmy</option>
            <option value="vydej" ${filters.type === 'vydej' ? 'selected' : ''}>Výdeje</option>
            <option value="storno" ${filters.type === 'storno' ? 'selected' : ''}>Storna</option>
          </select>
        `)}
        ${field('Stavba', `
          <select class="input" name="site">
            <option value="">Všechny stavby</option>
            ${siteOptions}
          </select>
        `)}
        ${field('Materiál', `
          <select class="input" name="material">
            <option value="">Všechny materiály</option>
            ${materialOptions}
          </select>
        `)}
        ${field('Od', `<input class="input" type="date" name="from" value="${esc(filters.from)}">`)}
        ${field('Do', `<input class="input" type="date" name="to" value="${esc(filters.to)}">`)}
        <div class="filter-actions">
          <button class="btn btn-dark btn-sm" type="submit">${icon('filter')} Filtrovat</button>
          <button class="btn btn-ghost btn-sm" type="button" id="filter-reset">Zrušit</button>
        </div>
      </form>

      <div class="card-head" style="padding-top:16px">
        <div>
          <h2>Pohyby materiálu</h2>
          <p class="muted">Příjmy, výdeje a storna podle zadaných filtrů</p>
        </div>
        <span class="count-chip">${data.movements.length} záznamů</span>
      </div>

      <div class="table-wrap">
        <table class="table">
          <thead>
            <tr>
              <th>Datum</th>
              <th>Typ</th>
              <th>Materiál</th>
              <th class="num">Množství</th>
              <th>Stavba / dodavatel</th>
              <th>Dělník / doklad</th>
              <th>Zapsal</th>
              <th>Poznámka</th>
            </tr>
          </thead>
          <tbody>
            ${rows || emptyRow(8, 'Pro zadané filtry nebyly nalezeny žádné pohyby.')}
          </tbody>
        </table>
      </div>
    </section>
  `;

  const form = $('#movement-filters');
  form.addEventListener('submit', (event) => {
    event.preventDefault();
    state.movementFilters = {
      type: form.type.value,
      site: form.site.value,
      material: form.material.value,
      from: form.from.value,
      to: form.to.value,
    };
    route();
  });

  $('#filter-reset').addEventListener('click', () => {
    state.movementFilters = { type: '', site: '', material: '', from: '', to: '' };
    route();
  });
}
