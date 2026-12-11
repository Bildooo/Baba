'use strict';

/* =========================================================
   Pokladní kniha – příjmy a výdaje v hotovosti
   ========================================================= */

const CASH_CATEGORIES = [
  'Tržby',
  'Materiál',
  'Mzdy',
  'Nájem',
  'Doprava',
  'Služby',
  'Ostatní',
];

const fmtMoney = (value) => new Intl.NumberFormat('cs-CZ', {
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
}).format(Number(value) || 0) + ' Kč';

function cashStatCard(iconName, value, label) {
  return `
    <div class="stat">
      <div class="stat-icon">${icon(iconName)}</div>
      <div>
        <div class="stat-value">${fmtMoney(value)}</div>
        <div class="stat-label">${esc(label)}</div>
      </div>
    </div>
  `;
}

async function pagePokladna(view) {
  if (!state.cashFilters) {
    state.cashFilters = { type: '', from: '', to: '' };
  }
  const filters = state.cashFilters;

  const params = new URLSearchParams();
  Object.entries(filters).forEach(([key, value]) => {
    if (value) params.set(key, value);
  });

  const data = await api(`/api/cash?${params.toString()}`);
  const canEdit = state.user.role === 'spravce';
  const entries = data.entries;
  const summary = data.summary;
  const month = data.month;
  const filtered = Object.values(filters).some(Boolean);

  const categoryOptions = CASH_CATEGORIES.map((category) => `
    <option value="${esc(category)}"></option>
  `).join('');

  const rows = entries.map((row) => {
    const isStorno = Boolean(row.is_storno);
    const stornoed = Number(row.stornoed) === 1;
    const isIncome = row.direction === 'prijem';
    const typeBadge = isStorno
      ? '<span class="badge storno">Storno</span>'
      : isIncome
        ? `<span class="badge ok">Příjem</span>${stornoed ? ' <span class="badge storno">Stornováno</span>' : ''}`
        : `<span class="badge low">Výdaj</span>${stornoed ? ' <span class="badge storno">Stornováno</span>' : ''}`;
    const detail = [
      row.category,
      row.document_no ? `doklad ${row.document_no}` : '',
      row.note,
    ].filter(Boolean).join(' · ');
    return `
      <tr class="${stornoed ? 'row-stornoed' : ''}${isStorno ? ' row-storno' : ''}">
        <td>${fmtDate(row.entry_on)}</td>
        <td>${typeBadge}</td>
        <td>
          <div class="cell-title">${esc(row.description)}</div>
          ${detail ? `<div class="cell-sub">${esc(detail)}</div>` : ''}
        </td>
        <td class="num strong">${isIncome ? fmtMoney(row.amount) : '—'}</td>
        <td class="num strong">${!isIncome ? fmtMoney(row.amount) : '—'}</td>
        <td class="num strong"${Number(row.running_balance) < 0 ? ' style="color:var(--red)"' : ''}>${fmtMoney(row.running_balance)}</td>
        <td>${esc(row.user_name) || '—'}</td>
        <td>${canEdit && !isStorno && !stornoed
          ? `<button class="btn btn-danger btn-sm" type="button" data-cash-storno="${row.id}">${icon('close')} Storno</button>`
          : '—'}</td>
      </tr>
    `;
  }).join('');

  const emptyMessage = filtered
    ? 'Pro zadané filtry nebyly nalezeny žádné záznamy.'
    : 'Pokladní kniha je zatím prázdná. Zapište první příjem nebo výdaj.';

  view.innerHTML = `
    ${!canEdit ? readOnlyBanner() : ''}

    <div class="stats-grid">
      ${cashStatCard('cash', summary.balance, 'Zůstatek na kase')}
      ${cashStatCard('in', month.income, 'Příjmy tento měsíc')}
      ${cashStatCard('out', month.expense, 'Výdaje tento měsíc')}
      ${statCard('list', summary.count, 'Záznamů v pokladně')}
    </div>

    ${Number(summary.balance) < 0 ? `
      <div class="alert">
        ${icon('alert')}
        <div>
          <strong>Pokladna je v mínusu ${fmtMoney(Math.abs(summary.balance))}</strong>
          <span>Výdaje převýšily příjmy. Zkontrolujte zapsané pohyby.</span>
        </div>
      </div>
    ` : ''}

    ${canEdit ? `
      <section class="card form-card">
        <div class="card-head">
          <div>
            <h2>Nový záznam</h2>
            <p class="muted">Zapište příjem nebo výdaj hotovosti do pokladní knihy.</p>
          </div>
        </div>
        <form id="cash-form" class="form-grid">
          ${field('Typ pohybu', `
            <select class="input" name="direction" required>
              <option value="prijem" selected>Příjem – peníze do pokladny</option>
              <option value="vydaj">Výdaj – peníze z pokladny</option>
            </select>
          `, { required: true })}

          ${field('Datum', `
            <input class="input" name="entry_on" type="date" value="${todayISO()}" required>
          `, { required: true })}

          ${field('Částka', `
            <div class="input-group">
              <input class="input" name="amount" type="number" min="0.01" step="0.01" placeholder="0,00" required>
              <span class="unit-suffix">Kč</span>
            </div>
          `, { required: true })}

          ${field('Popis', `
            <input class="input" name="description" maxlength="200" placeholder="např. Tržba za výdej materiálu" required>
          `, { required: true, span: 2 })}

          ${field('Kategorie', `
            <input class="input" name="category" list="cash-category-list" maxlength="60" placeholder="např. Tržby">
            <datalist id="cash-category-list">${categoryOptions}</datalist>
          `)}

          ${field('Doklad', `
            <input class="input" name="document_no" maxlength="60" placeholder="např. P-2026-001">
          `)}

          ${field('Poznámka', `
            <input class="input" name="note" maxlength="300" placeholder="Volitelná poznámka">
          `, { span: 2 })}

          <div class="form-actions">
            <button class="btn btn-primary" type="submit">${icon('plus')} Zapsat do pokladny</button>
          </div>
        </form>
      </section>
    ` : ''}

    <section class="card">
      <form class="filters" id="cash-filters">
        ${field('Typ pohybu', `
          <select class="input" name="type">
            <option value="">Všechny pohyby</option>
            <option value="prijem" ${filters.type === 'prijem' ? 'selected' : ''}>Příjmy</option>
            <option value="vydaj" ${filters.type === 'vydaj' ? 'selected' : ''}>Výdaje</option>
          </select>
        `)}
        ${field('Od', `<input class="input" type="date" name="from" value="${esc(filters.from)}">`)}
        ${field('Do', `<input class="input" type="date" name="to" value="${esc(filters.to)}">`)}
        <div class="filter-actions">
          <button class="btn btn-dark btn-sm" type="submit">${icon('filter')} Filtrovat</button>
          <button class="btn btn-ghost btn-sm" type="button" id="cash-filter-reset">Zrušit</button>
        </div>
      </form>

      <div class="card-head" style="padding-top:16px">
        <div>
          <h2>Pohyby v pokladně</h2>
          <p class="muted">Příjmy, výdaje a jejich storna – od nejstaršího dolů</p>
        </div>
        <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap">
          ${canEdit && summary.count ? `
            <button class="btn btn-ghost btn-sm" type="button" id="cash-clear-btn">
              ${icon('trash')} Vymazat pokladnu
            </button>
          ` : ''}
          <span class="count-chip">${entries.length} záznamů</span>
        </div>
      </div>

      <div class="table-wrap">
        <table class="table">
          <thead>
            <tr>
              <th>Datum</th>
              <th>Typ</th>
              <th>Popis</th>
              <th class="num">Příjem</th>
              <th class="num">Výdaj</th>
              <th class="num">Zůstatek</th>
              <th>Zapsal</th>
              <th>Akce</th>
            </tr>
          </thead>
          <tbody>
            ${rows || emptyRow(8, emptyMessage)}
          </tbody>
        </table>
      </div>
    </section>
  `;

  if (canEdit) {
    const form = $('#cash-form');
    form.addEventListener('submit', (event) => {
      event.preventDefault();
      const message = form.direction.value === 'vydaj'
        ? 'Výdaj byl zapsán do pokladní knihy.'
        : 'Příjem byl zapsán do pokladní knihy.';
      submitForm(form, async (values) => {
        await post('/api/cash', {
          direction: values.direction,
          entry_on: values.entry_on,
          amount: Number(values.amount),
          description: values.description,
          category: values.category,
          document_no: values.document_no,
          note: values.note,
        });
      }, message);
    });

    $$('[data-cash-storno]').forEach((button) => {
      button.addEventListener('click', () => {
        const row = entries.find((item) => String(item.id) === button.dataset.cashStorno);
        if (row) openCashStornoModal(row);
      });
    });

    $('#cash-clear-btn')?.addEventListener('click', openCashClearModal);
  }

  const filterForm = $('#cash-filters');
  filterForm.addEventListener('submit', (event) => {
    event.preventDefault();
    state.cashFilters = {
      type: filterForm.type.value,
      from: filterForm.from.value,
      to: filterForm.to.value,
    };
    route();
  });

  $('#cash-filter-reset').addEventListener('click', () => {
    state.cashFilters = { type: '', from: '', to: '' };
    route();
  });
}

/* ---------- vymazání pokladny ---------- */

function openCashClearModal() {
  openModal(
    'Vymazat pokladní knihu',
    'Smaže všechny příjmy, výdaje i jejich storna.',
    `
      <div class="banner danger" style="margin:0 0 16px">
        ${icon('alert')}
        <div>
          <strong>Akci nelze vrátit.</strong>
          <span>Pokladní kniha bude úplně prázdná. Uživatelské účty ani jiná evidence se nemění.</span>
        </div>
      </div>

      <form id="cash-clear-form" class="form-grid">
        ${field('Potvrzení', `
          <input class="input" name="confirm" maxlength="20" placeholder="napište VYMAZAT" autocomplete="off" required>
        `, { required: true, span: 2, hint: 'Pro potvrzení napište velkými písmeny VYMAZAT.' })}
        <div class="form-actions">
          <button class="btn btn-ghost" type="button" data-close-modal>Zrušit</button>
          <button class="btn btn-danger" type="submit">${icon('trash')} Vymazat pokladnu</button>
        </div>
      </form>
    `
  );

  const form = $('#cash-clear-form');
  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    if (form.confirm.value.trim().toUpperCase() !== 'VYMAZAT') {
      toast('Pro potvrzení napište VYMAZAT.', 'err');
      return;
    }
    const button = form.querySelector('button[type="submit"]');
    const original = button.innerHTML;
    button.disabled = true;
    button.textContent = 'Mažu…';
    try {
      const result = await post('/api/cash/clear', { confirm: 'VYMAZAT' });
      closeModal();
      toast(`Pokladna byla vymazána (${result.deleted} záznamů).`);
      route();
    } catch (error) {
      toast(error.message, 'err');
      button.disabled = false;
      button.innerHTML = original;
    }
  });
}

/* ---------- storno záznamu ---------- */

function openCashStornoModal(row) {
  const isIncome = row.direction === 'prijem';

  openModal(
    'Stornovat záznam',
    `${row.description} · ${fmtMoney(row.amount)} · ${fmtDate(row.entry_on)}`,
    `
      <div class="banner danger" style="margin:0 0 16px">
        ${icon('alert')}
        <div>
          <strong>Storno vytvoří opačný záznam v pokladní knize.</strong>
          <span>Původní záznam zůstane v historii označený jako stornovaný. Akci nelze vzít zpět.</span>
        </div>
      </div>

      <div class="storno-summary">
        <div><span>Popis</span><strong>${esc(row.description)}</strong></div>
        <div><span>Typ</span><strong>${isIncome ? 'Příjem' : 'Výdaj'}</strong></div>
        <div><span>Částka</span><strong>${fmtMoney(row.amount)}</strong></div>
        <div><span>Datum</span><strong>${fmtDate(row.entry_on)}</strong></div>
      </div>

      <form id="cash-storno-form" class="form-grid">
        ${field('Důvod storna', `
          <textarea class="input" name="reason" rows="3" maxlength="300" required placeholder="Např. chybně zadaná částka, duplicitní záznam…"></textarea>
        `, { required: true, span: 2, hint: 'Důvod se uloží k opačnému záznamu.' })}
        <div class="form-actions">
          <button class="btn btn-ghost" type="button" data-close-modal>Zrušit</button>
          <button class="btn btn-danger" type="submit">${icon('close')} Stornovat</button>
        </div>
      </form>
    `
  );

  const form = $('#cash-storno-form');
  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    const button = form.querySelector('button[type="submit"]');
    const original = button.innerHTML;
    button.disabled = true;
    button.textContent = 'Stornuji…';
    try {
      await post(`/api/cash/${row.id}/storno`, { reason: form.reason.value });
      closeModal();
      toast('Záznam byl stornován.');
      route();
    } catch (error) {
      toast(error.message, 'err');
      button.disabled = false;
      button.innerHTML = original;
    }
  });
}
