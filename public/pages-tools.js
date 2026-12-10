'use strict';

/* =========================================================
   Nářadí – evidence, půjčování dělníkům a vracení na sklad
   ========================================================= */

const TOOL_CATEGORIES = [
  'Ruční nářadí',
  'Elektrické nářadí',
  'Měřicí technika',
  'Stroje',
  'Ostatní',
];

async function pageNaradi(view) {
  const [toolsData, loansData, returnsData, workersData, sitesData] = await Promise.all([
    api('/api/tools'),
    api('/api/tool-loans?limit=1000'),
    api('/api/tool-returns?limit=100'),
    api('/api/workers'),
    api('/api/sites'),
  ]);

  const canEdit = state.user.role === 'spravce';
  const tools = toolsData.tools;
  const loans = loansData.loans;
  const returns = returnsData.returns;
  const openLoans = loans.filter((loan) => loan.open);
  const overdueLoans = openLoans.filter((loan) => loan.overdue);
  const workers = workersData.workers.filter((worker) => worker.active);
  const sites = sitesData.sites;

  const totalQty = tools.reduce((sum, tool) => sum + Number(tool.total_qty || 0), 0);
  const loanedQty = tools.reduce((sum, tool) => sum + Number(tool.loaned || 0), 0);
  const availableQty = tools.reduce((sum, tool) => sum + Number(tool.available || 0), 0);

  const categoryOptions = TOOL_CATEGORIES.map((category) => `
    <option value="${esc(category)}"></option>
  `).join('');

  const toolRows = tools.map((tool) => {
    const available = Number(tool.available) || 0;
    const loaned = Number(tool.loaned) || 0;
    const status = available <= 0
      ? '<span class="badge low">Vše půjčeno</span>'
      : loaned > 0
        ? '<span class="badge amber">Částečně půjčeno</span>'
        : '<span class="badge ok">Skladem</span>';
    return `
      <tr>
        <td>
          <div class="cell-title">${esc(tool.name)}</div>
          <div class="cell-sub">${esc(tool.code)} · ${esc(tool.category)}</div>
        </td>
        <td class="num">${fmtQty(tool.total_qty)}</td>
        <td class="num">${fmtQty(loaned)}</td>
        <td class="num strong">${fmtQty(available)}</td>
        <td>${status}</td>
        <td>${canEdit && available > 0 && workers.length
          ? `<button class="btn btn-primary btn-sm" type="button" data-loan-tool="${tool.id}">${icon('out')} Půjčit</button>`
          : '—'}</td>
      </tr>
    `;
  }).join('');

  const loanRows = openLoans.map((loan) => `
    <tr>
      <td>
        <div class="cell-title">${esc(loan.tool_name)}</div>
        <div class="cell-sub">${esc(loan.tool_code)}</div>
      </td>
      <td class="num strong">
        ${fmtQty(loan.outstanding)} <span class="unit">ks</span>
        ${Number(loan.returned_qty) > 0
          ? `<div class="cell-sub">z ${fmtQty(loan.qty)} ks</div>`
          : ''}
      </td>
      <td>${esc(loan.worker_name) || '—'}</td>
      <td>${esc(loan.site_name) || '—'}</td>
      <td>${fmtDate(loan.loaned_on)}</td>
      <td>${loan.due_on ? fmtDate(loan.due_on) : '—'}${loan.overdue
        ? ' <span class="badge low">Po termínu</span>'
        : ''}</td>
      <td>${esc(loan.user_name) || '—'}</td>
      <td>${canEdit
        ? `<button class="btn btn-ghost btn-sm" type="button" data-return-loan="${loan.id}">${icon('in')} Vrátit</button>`
        : '—'}</td>
    </tr>
  `).join('');

  const returnRows = returns.map((row) => `
    <tr>
      <td>${fmtDate(row.returned_on)}</td>
      <td>
        <div class="cell-title">${esc(row.tool_name)}</div>
        <div class="cell-sub">${esc(row.tool_code)}</div>
      </td>
      <td class="num strong">${fmtQty(row.qty)} <span class="unit">ks</span></td>
      <td>${esc(row.worker_name) || '—'}</td>
      <td>${esc(row.condition) || '—'}</td>
      <td>${esc(row.issued_by_name) || '—'}</td>
      <td>${esc(row.user_name) || '—'}</td>
      <td class="muted small">${esc(row.note) || '—'}</td>
    </tr>
  `).join('');

  view.innerHTML = `
    ${!canEdit ? readOnlyBanner() : ''}

    <div class="stats-grid">
      ${statCard('tool', totalQty, 'Nářadí celkem')}
      ${statCard('out', loanedQty, 'Půjčeno')}
      ${statCard('box', availableQty, 'K dispozici')}
      ${statCard('alert', overdueLoans.length, 'Po termínu')}
    </div>

    ${overdueLoans.length ? `
      <div class="alert">
        ${icon('alert')}
        <div>
          <strong>Pozor: ${overdueLoans.length} výpůjček je po termínu vrácení</strong>
          <span>${overdueLoans.map((loan) => `${esc(loan.tool_name)} – ${esc(loan.worker_name) || 'bez dělníka'} (${fmtDate(loan.due_on)})`).join(' · ')}</span>
        </div>
      </div>
    ` : ''}

    ${canEdit && tools.length && workers.length === 0 ? `
      <div class="banner info">
        ${icon('alert')}
        <div>
          <strong>Není evidován žádný aktivní dělník</strong>
          <span>Nejprve přidejte dělníka v sekci Dělníci, potom bude možné nářadí půjčovat.</span>
        </div>
      </div>
    ` : ''}

    ${canEdit ? `
      <section class="card form-card">
        <div class="card-head">
          <div>
            <h2>Nové nářadí</h2>
            <p class="muted">Přidejte položku do evidence nářadí.</p>
          </div>
        </div>
        <form id="tool-form" class="form-grid">
          ${field('Kód nářadí', `
            <input class="input" name="code" maxlength="30" placeholder="např. NAR-01" required>
          `, { required: true, hint: 'Jedinečné označení, např. NAR-01.' })}

          ${field('Název', `
            <input class="input" name="name" maxlength="120" placeholder="např. Vrtačka Bosch GSB 13" required>
          `, { required: true, span: 2 })}

          ${field('Kategorie', `
            <input class="input" name="category" list="tool-category-list" maxlength="60" placeholder="např. Elektrické nářadí">
            <datalist id="tool-category-list">${categoryOptions}</datalist>
          `)}

          ${field('Celkový počet', `
            <div class="input-group">
              <input class="input" name="total_qty" type="number" min="0.001" step="0.001" value="1" required>
              <span class="unit-suffix">ks</span>
            </div>
          `, { required: true, hint: 'Kolik kusů nářadí celkem vlastníte.' })}

          ${field('Poznámka', `
            <input class="input" name="note" maxlength="300" placeholder="Volitelná poznámka">
          `, { span: 2 })}

          <div class="form-actions">
            <button class="btn btn-primary" type="submit">${icon('plus')} Přidat nářadí</button>
          </div>
        </form>
      </section>
    ` : ''}

    <section class="card">
      <div class="card-head">
        <div>
          <h2>Evidence nářadí</h2>
          <p class="muted">Celkový stav, půjčené kusy a co je k dispozici</p>
        </div>
        <span class="count-chip">${tools.length} položek</span>
      </div>
      <div class="table-wrap">
        <table class="table">
          <thead>
            <tr>
              <th>Nářadí</th>
              <th class="num">Celkem</th>
              <th class="num">Půjčeno</th>
              <th class="num">K dispozici</th>
              <th>Stav</th>
              <th>Akce</th>
            </tr>
          </thead>
          <tbody>
            ${toolRows || emptyRow(6, 'Zatím není evidováno žádné nářadí.')}
          </tbody>
        </table>
      </div>
    </section>

    <section class="card">
      <div class="card-head">
        <div>
          <h2>Aktivní výpůjčky</h2>
          <p class="muted">Nářadí, které je u dělníků nebo na stavbách</p>
        </div>
        <span class="count-chip">${openLoans.length} výpůjček</span>
      </div>
      <div class="table-wrap">
        <table class="table">
          <thead>
            <tr>
              <th>Nářadí</th>
              <th class="num">Zbývá vrátit</th>
              <th>Dělník</th>
              <th>Stavba</th>
              <th>Půjčeno</th>
              <th>Termín vrácení</th>
              <th>Vydal</th>
              <th>Akce</th>
            </tr>
          </thead>
          <tbody>
            ${loanRows || emptyRow(8, 'Momentálně není nikomu nic půjčeno.')}
          </tbody>
        </table>
      </div>
    </section>

    <section class="card">
      <div class="card-head">
        <div>
          <h2>Historie vrácení</h2>
          <p class="muted">Naposledy vrácené nářadí zpět na sklad</p>
        </div>
        <span class="count-chip">${returns.length} záznamů</span>
      </div>
      <div class="table-wrap">
        <table class="table">
          <thead>
            <tr>
              <th>Datum</th>
              <th>Nářadí</th>
              <th class="num">Množství</th>
              <th>Dělník</th>
              <th>Stav</th>
              <th>Vydal</th>
              <th>Přijal</th>
              <th>Poznámka</th>
            </tr>
          </thead>
          <tbody>
            ${returnRows || emptyRow(8, 'Zatím nebylo vráceno žádné nářadí.')}
          </tbody>
        </table>
      </div>
    </section>
  `;

  if (canEdit) {
    const toolForm = $('#tool-form');
    toolForm.addEventListener('submit', (event) => {
      event.preventDefault();
      submitForm(toolForm, async (values) => {
        await post('/api/tools', {
          code: values.code,
          name: values.name,
          category: values.category,
          total_qty: Number(values.total_qty),
          note: values.note,
        });
      }, 'Nářadí bylo přidáno do evidence.');
    });

    $$('[data-loan-tool]').forEach((button) => {
      button.addEventListener('click', () => {
        const tool = tools.find((item) => String(item.id) === button.dataset.loanTool);
        if (tool) openToolLoanModal(tool, workers, sites);
      });
    });

    $$('[data-return-loan]').forEach((button) => {
      button.addEventListener('click', () => {
        const loan = loans.find((item) => String(item.id) === button.dataset.returnLoan);
        if (loan) openToolReturnModal(loan);
      });
    });
  }
}

/* ---------- půjčení ---------- */

function openToolLoanModal(tool, workers, sites) {
  const activeSites = sites.filter((site) => site.status !== 'dokoncena');
  const available = Number(tool.available) || 0;

  const workerOptions = workers.map((worker) => `
    <option value="${worker.id}" data-site="${worker.site_id || ''}">
      ${esc(worker.name)}${worker.position ? ` – ${esc(worker.position)}` : ''}${worker.site_name ? ` (${esc(worker.site_name)})` : ''}
    </option>
  `).join('');

  const siteOptions = activeSites.map((site) => `
    <option value="${site.id}">${esc(site.name)}</option>
  `).join('');

  openModal('Půjčit nářadí', `${tool.name} · ${tool.code}`, `
    <div class="storno-summary" style="margin-bottom:14px">
      <div><span>Celkem</span><strong>${fmtQty(tool.total_qty)} ks</strong></div>
      <div><span>Půjčeno</span><strong>${fmtQty(tool.loaned)} ks</strong></div>
      <div><span>K dispozici</span><strong>${fmtQty(available)} ks</strong></div>
    </div>

    <form id="tool-loan-form" class="form-grid">
      ${field('Dělník', `
        <select class="input" name="worker_id" id="loan-worker" required>
          <option value="" disabled selected>Vyberte dělníka…</option>
          ${workerOptions}
        </select>
      `, { required: true })}

      ${field('Množství', `
        <div class="input-group">
          <input class="input" name="qty" type="number" min="0.001" step="0.001" max="${available}" value="1" required>
          <span class="unit-suffix">ks</span>
        </div>
      `, { required: true, hint: `K dispozici ${fmtQty(available)} ks.` })}

      ${field('Stavba', `
        <select class="input" name="site_id" id="loan-site">
          <option value="">— bez stavby —</option>
          ${siteOptions}
        </select>
      `, { hint: 'Předvyplní se podle dělníka.' })}

      ${field('Datum výpůjčky', `
        <input class="input" name="loaned_on" type="date" value="${todayISO()}" required>
      `, { required: true })}

      ${field('Termín vrácení', `
        <input class="input" name="due_on" type="date" min="${todayISO()}">
      `, { hint: 'Nepovinné. Po termínu se výpůjčka zvýrazní.' })}

      ${field('Poznámka', `
        <input class="input" name="note" maxlength="300" placeholder="Volitelná poznámka">
      `, { span: 2 })}

      <div class="form-actions">
        <button class="btn btn-ghost" type="button" data-close-modal>Zrušit</button>
        <button class="btn btn-primary" type="submit">${icon('out')} Půjčit nářadí</button>
      </div>
    </form>
  `);

  const form = $('#tool-loan-form');
  const workerSelect = $('#loan-worker');
  const siteSelect = $('#loan-site');

  const syncSite = () => {
    const option = workerSelect.selectedOptions[0];
    if (option?.dataset.site) siteSelect.value = option.dataset.site;
  };

  workerSelect.addEventListener('change', syncSite);
  syncSite();

  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    const button = form.querySelector('button[type="submit"]');
    const original = button.innerHTML;
    button.disabled = true;
    button.textContent = 'Půjčuji…';
    try {
      await post('/api/tool-loans', {
        tool_id: tool.id,
        qty: Number(form.qty.value),
        worker_id: Number(form.worker_id.value),
        site_id: form.site_id.value ? Number(form.site_id.value) : null,
        loaned_on: form.loaned_on.value,
        due_on: form.due_on.value,
        note: form.note.value,
      });
      closeModal();
      toast('Nářadí bylo půjčeno.');
      route();
    } catch (error) {
      toast(error.message, 'err');
      button.disabled = false;
      button.innerHTML = original;
    }
  });
}

/* ---------- vrácení ---------- */

function openToolReturnModal(loan) {
  const outstanding = Number(loan.outstanding) || 0;

  openModal('Vrátit nářadí', `${loan.tool_name} · ${loan.worker_name || 'bez dělníka'}`, `
    <div class="storno-summary" style="margin-bottom:14px">
      <div><span>Půjčeno</span><strong>${fmtQty(loan.qty)} ks</strong></div>
      <div><span>Již vráceno</span><strong>${fmtQty(loan.returned_qty)} ks</strong></div>
      <div><span>Zbývá vrátit</span><strong>${fmtQty(outstanding)} ks</strong></div>
      <div><span>Datum půjčení</span><strong>${fmtDate(loan.loaned_on)}</strong></div>
      <div><span>Termín</span><strong>${loan.due_on ? fmtDate(loan.due_on) : '—'}</strong></div>
      ${loan.site_name ? `<div><span>Stavba</span><strong>${esc(loan.site_name)}</strong></div>` : ''}
    </div>

    <form id="tool-return-form" class="form-grid">
      ${field('Vracené množství', `
        <div class="input-group">
          <input class="input" name="qty" type="number" min="0.001" step="0.001" max="${outstanding}" value="${outstanding}" required>
          <span class="unit-suffix">ks</span>
        </div>
      `, { required: true, hint: 'Lze vrátit i jen část výpůjčky.' })}

      ${field('Datum vrácení', `
        <input class="input" name="returned_on" type="date" value="${todayISO()}" required>
      `, { required: true })}

      ${field('Stav při vrácení', `
        <input class="input" name="condition" maxlength="120" placeholder="např. v pořádku, poškozené…">
      `)}

      ${field('Poznámka', `
        <input class="input" name="note" maxlength="300" placeholder="Volitelná poznámka">
      `, { span: 2 })}

      <div class="form-actions">
        <button class="btn btn-ghost" type="button" data-close-modal>Zrušit</button>
        <button class="btn btn-primary" type="submit">${icon('in')} Vrátit na sklad</button>
      </div>
    </form>
  `);

  const form = $('#tool-return-form');
  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    const button = form.querySelector('button[type="submit"]');
    const original = button.innerHTML;
    button.disabled = true;
    button.textContent = 'Vracím…';
    try {
      await post(`/api/tool-loans/${loan.id}/returns`, {
        qty: Number(form.qty.value),
        returned_on: form.returned_on.value,
        condition: form.condition.value,
        note: form.note.value,
      });
      closeModal();
      toast('Nářadí bylo vráceno na sklad.');
      route();
    } catch (error) {
      toast(error.message, 'err');
      button.disabled = false;
      button.innerHTML = original;
    }
  });
}
