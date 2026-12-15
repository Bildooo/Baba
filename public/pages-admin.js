'use strict';

/* =========================================================
   Evidenční stránky: materiály, stavby, dělníci, uživatelé
   ========================================================= */

const UNITS = ['ks', 'kg', 't', 'm', 'm²', 'm³', 'l', 'bal.', 'role', 'pytel'];
const CATEGORIES = [
  'Spojovací materiál',
  'Kamenivo',
  'Zdicí materiál',
  'Ocel',
  'Dřevo',
  'Izolace',
  'Barvy a laky',
  'Sádrokarton',
  'Ostatní',
];

/* ---------- Materiály ---------- */

async function pageMaterialy(view) {
  const data = await api('/api/materials');
  const canEdit = state.user.role === 'spravce';
  const materials = data.materials;

  const unitOptions = UNITS.map((unit) => `<option value="${esc(unit)}">${esc(unit)}</option>`).join('');
  const categoryOptions = CATEGORIES.map((category) => `<option value="${esc(category)}"></option>`).join('');

  const rows = materials.map((row) => `
    <tr>
      <td>
        <div class="cell-title">${esc(row.name)}</div>
        <div class="cell-sub">${esc(row.code)}</div>
      </td>
      <td><span class="tag">${esc(row.category)}</span></td>
      <td>${esc(row.unit)}</td>
      <td class="num">${fmtQty(row.received)}</td>
      <td class="num">${fmtQty(row.issued)}</td>
      <td class="num strong">${fmtQty(row.stock)}</td>
      <td class="num">${row.min_stock ? fmtQty(row.min_stock) : '—'}</td>
      <td>${row.low
        ? '<span class="badge low">Nízká zásoba</span>'
        : '<span class="badge ok">V pořádku</span>'}</td>
    </tr>
  `).join('');

  view.innerHTML = `
    ${!canEdit ? readOnlyBanner() : ''}

    ${canEdit ? `
      <section class="card form-card">
        <div class="card-head">
          <div>
            <h2>Nový materiál</h2>
            <p class="muted">Přidejte položku do číselníku materiálu.</p>
          </div>
        </div>
        <form id="material-form" class="form-grid">
          ${field('Kód materiálu', `
            <input class="input" name="code" maxlength="30" placeholder="např. CEM-02" required>
          `, { required: true, hint: 'Jedinečné označení, např. CEM-02.' })}

          ${field('Název', `
            <input class="input" name="name" maxlength="120" placeholder="např. Cement Portland CEM II" required>
          `, { required: true, span: 2 })}

          ${field('Jednotka', `
            <select class="input" name="unit" required>
              <option value="" disabled selected>Vyberte…</option>
              ${unitOptions}
            </select>
          `, { required: true })}

          ${field('Kategorie', `
            <input class="input" name="category" list="category-list" maxlength="60" placeholder="např. Zdicí materiál">
            <datalist id="category-list">${categoryOptions}</datalist>
          `)}

          ${field('Minimální zásoba', `
            <input class="input" name="min_stock" type="number" min="0" step="0.001" placeholder="0" value="0">
          `, { hint: 'Hodnota pro upozornění na nízkou zásobu. 0 = bez hlídání.' })}

          ${field('Poznámka', `
            <input class="input" name="note" maxlength="300" placeholder="Volitelná poznámka">
          `, { span: 2 })}

          <div class="form-actions">
            <button class="btn btn-primary" type="submit">${icon('plus')} Přidat materiál</button>
          </div>
        </form>
      </section>
    ` : ''}

    <section class="card">
      <div class="card-head">
        <div>
          <h2>Číselník materiálu</h2>
          <p class="muted">Všechny evidované položky a jejich zásoba</p>
        </div>
        <span class="count-chip">${materials.length} položek</span>
      </div>
      <div class="table-wrap">
        <table class="table">
          <thead>
            <tr>
              <th>Materiál</th>
              <th>Kategorie</th>
              <th>Jedn.</th>
              <th class="num">Příjem</th>
              <th class="num">Výdej</th>
              <th class="num">Skladem</th>
              <th class="num">Min.</th>
              <th>Stav</th>
            </tr>
          </thead>
          <tbody>
            ${rows || emptyRow(8, 'Zatím není evidován žádný materiál.')}
          </tbody>
        </table>
      </div>
    </section>
  `;

  if (!canEdit) return;

  const form = $('#material-form');
  form.addEventListener('submit', (event) => {
    event.preventDefault();
    submitForm(form, async (values) => {
      await post('/api/materials', {
        code: values.code,
        name: values.name,
        unit: values.unit,
        category: values.category,
        min_stock: Number(values.min_stock || 0),
        note: values.note,
      });
    }, 'Materiál byl přidán do číselníku.');
  });
}

/* ---------- Stavby ---------- */

async function pageStavby(view) {
  const data = await api('/api/sites');
  const canEdit = state.user.role === 'spravce';
  const sites = data.sites;

  const statusOptions = ['aktivni', 'pozastavena', 'dokoncena'].map((status) => `
    <option value="${status}" ${status === 'aktivni' ? 'selected' : ''}>${statusLabel(status)}</option>
  `).join('');

  const tiles = sites.map((site) => `
    <article class="site-tile">
      <div class="site-tile-head">
        <div>
          <h3>${esc(site.name)}</h3>
          <div class="code">${esc(site.code)}</div>
        </div>
        <span class="badge ${STATUS_BADGE[site.status] || 'gray'}">${statusLabel(site.status)}</span>
      </div>

      <div class="site-tile-address">
        ${icon('pin')}
        <span>${esc(site.address) || 'Adresa není uvedena'}</span>
      </div>

      <div class="site-tile-stats">
        <div>
          <strong>${fmtQty(site.issues_count)}</strong>
          <span>výdejů</span>
        </div>
        <div>
          <strong>${site.last_issue ? fmtDate(site.last_issue) : '—'}</strong>
          <span>poslední výdej</span>
        </div>
      </div>

      <div class="site-tile-foot">
        <button class="btn btn-ghost btn-sm" type="button" data-site-stock="${site.id}">
          ${icon('box')} Materiál na stavbě
        </button>
      </div>
    </article>
  `).join('');

  view.innerHTML = `
    ${!canEdit ? readOnlyBanner() : ''}

    ${canEdit ? `
      <section class="card form-card">
        <div class="card-head">
          <div>
            <h2>Nová stavba</h2>
            <p class="muted">Založte stavbu, na kterou se bude materiál vydávat.</p>
          </div>
        </div>
        <form id="site-form" class="form-grid">
          ${field('Kód stavby', `
            <input class="input" name="code" maxlength="30" placeholder="např. ST-05" required>
          `, { required: true })}

          ${field('Název stavby', `
            <input class="input" name="name" maxlength="120" placeholder="např. Bytový dům Kopečná" required>
          `, { required: true, span: 2 })}

          ${field('Adresa', `
            <input class="input" name="address" maxlength="160" placeholder="ulice, město">
          `, { span: 2 })}

          ${field('Stav', `
            <select class="input" name="status">${statusOptions}</select>
          `)}

          <div class="form-actions">
            <button class="btn btn-primary" type="submit">${icon('plus')} Přidat stavbu</button>
          </div>
        </form>
      </section>
    ` : ''}

    <div class="card-head" style="padding-left:2px;padding-right:2px">
      <div>
        <h2 style="font-size:16px">Přehled staveb</h2>
        <p class="muted">${sites.length} evidovaných staveb</p>
      </div>
    </div>

    <div class="sites-grid">
      ${tiles || `<div class="card empty-state">${icon('building')}<h3>Zatím žádné stavby</h3><p>Přidejte první stavbu pomocí formuláře.</p></div>`}
    </div>
  `;

  if (canEdit) {
    const form = $('#site-form');
    form.addEventListener('submit', (event) => {
      event.preventDefault();
      submitForm(form, async (values) => {
        await post('/api/sites', {
          code: values.code,
          name: values.name,
          address: values.address,
          status: values.status,
        });
      }, 'Stavba byla úspěšně přidána.');
    });
  }

  $$('[data-site-stock]').forEach((button) => {
    button.addEventListener('click', async () => {
      const site = sites.find((item) => String(item.id) === button.dataset.siteStock);
      if (!site) return;
      try {
        const stock = await api(`/api/sites/${site.id}/stock`);
        const rows = stock.items.map((row) => `
          <tr>
            <td>
              <div class="cell-title">${esc(row.material_name)}</div>
              <div class="cell-sub">${esc(row.material_code)}</div>
            </td>
            <td class="num strong">${fmtQty(row.qty)} <span class="unit">${esc(row.unit)}</span></td>
            <td>${fmtDate(row.last_issued)}</td>
          </tr>
        `).join('');
        openModal('Materiál na stavbě', `${site.name} · ${site.code}`, `
          <div class="table-wrap" style="margin-top:10px">
            <table class="table">
              <thead>
                <tr><th>Materiál</th><th class="num">Vydáno</th><th>Poslední výdej</th></tr>
              </thead>
              <tbody>
                ${rows || emptyRow(3, 'Na tuto stavbu zatím nebyl vydán žádný materiál.')}
              </tbody>
            </table>
          </div>
        `);
      } catch (error) {
        toast(error.message, 'err');
      }
    });
  });
}

/* ---------- Dělníci ---------- */

async function pageDelnici(view) {
  const [workersData, sitesData] = await Promise.all([
    api('/api/workers'),
    api('/api/sites'),
  ]);
  const canEdit = state.user.role === 'spravce';
  const workers = workersData.workers;
  const sites = sitesData.sites;

  const siteOptions = sites.map((site) => `
    <option value="${site.id}">${esc(site.name)}</option>
  `).join('');

  const rows = workers.map((worker) => `
    <tr>
      <td>
        <div class="cell-title">${esc(worker.name)}</div>
        <div class="cell-sub">${worker.active ? 'Aktivní' : 'Neaktivní'}</div>
      </td>
      <td>${esc(worker.position) || '—'}</td>
      <td>${esc(worker.site_name) || '—'}</td>
      <td>${esc(worker.phone) || '—'}</td>
      <td class="num">${fmtQty(worker.issues_count)}</td>
    </tr>
  `).join('');

  view.innerHTML = `
    ${!canEdit ? readOnlyBanner() : ''}

    ${canEdit ? `
      <section class="card form-card">
        <div class="card-head">
          <div>
            <h2>Nový dělník</h2>
            <p class="muted">Přidejte dělníka a přiřaďte ho ke stavbě.</p>
          </div>
        </div>
        <form id="worker-form" class="form-grid">
          ${field('Jméno a příjmení', `
            <input class="input" name="name" maxlength="120" placeholder="např. Jan Dvořák" required>
          `, { required: true, span: 2 })}

          ${field('Pozice', `
            <input class="input" name="position" maxlength="80" placeholder="např. Zedník">
          `)}

          ${field('Stavba', `
            <select class="input" name="site_id">
              <option value="">— bez přiřazení —</option>
              ${siteOptions}
            </select>
          `)}

          ${field('Telefon', `
            <input class="input" name="phone" maxlength="40" placeholder="+420 …">
          `)}

          <div class="form-actions">
            <button class="btn btn-primary" type="submit">${icon('plus')} Přidat dělníka</button>
          </div>
        </form>
      </section>
    ` : ''}

    <section class="card">
      <div class="card-head">
        <div>
          <h2>Evidence dělníků</h2>
          <p class="muted">Dělníci a jejich zařazení ke stavbám</p>
        </div>
        <span class="count-chip">${workers.length} dělníků</span>
      </div>
      <div class="table-wrap">
        <table class="table">
          <thead>
            <tr>
              <th>Jméno</th>
              <th>Pozice</th>
              <th>Stavba</th>
              <th>Telefon</th>
              <th class="num">Výdejů</th>
            </tr>
          </thead>
          <tbody>
            ${rows || emptyRow(5, 'Zatím není evidován žádný dělník.')}
          </tbody>
        </table>
      </div>
    </section>
  `;

  if (!canEdit) return;

  const form = $('#worker-form');
  form.addEventListener('submit', (event) => {
    event.preventDefault();
    submitForm(form, async (values) => {
      await post('/api/workers', {
        name: values.name,
        position: values.position,
        site_id: values.site_id ? Number(values.site_id) : null,
        phone: values.phone,
      });
    }, 'Dělník byl úspěšně přidán.');
  });
}

/* ---------- Uživatelé ---------- */

async function pageUzivatele(view) {
  const data = await api('/api/users');
  const users = data.users;

  const rows = users.map((user) => `
    <tr>
      <td>
        <div class="cell-title">${esc(user.name)}</div>
        <div class="cell-sub">${esc(user.username)}</div>
      </td>
      <td><span class="badge ${user.role === 'spravce' ? 'amber' : 'blue'}">${roleLabel(user.role)}</span></td>
      <td>${fmtDateTime(user.created_at)}</td>
      <td class="num">
        <button class="btn btn-ghost btn-sm" type="button" data-user-password="${user.id}">${icon('key')} Změnit heslo</button>
      </td>
    </tr>
  `).join('');

  view.innerHTML = `
    <section class="card form-card">
      <div class="card-head">
        <div>
          <h2>Nový uživatel</h2>
          <p class="muted">Vytvořte přístup pro správce skladu nebo kontrolora.</p>
        </div>
      </div>
      <form id="user-form" class="form-grid">
        ${field('Jméno a příjmení', `
          <input class="input" name="name" maxlength="120" placeholder="např. Karel Novák" required>
        `, { required: true, span: 2 })}

        ${field('Uživatelské jméno', `
          <input class="input" name="username" maxlength="32" placeholder="např. karel.novak" required autocomplete="off">
        `, { required: true, hint: '3–32 znaků, bez diakritiky a mezer.' })}

        ${field('Heslo', `
          <input class="input" name="password" type="password" minlength="6" maxlength="128" required autocomplete="new-password">
        `, { required: true, hint: 'Alespoň 6 znaků.' })}

        ${field('Role', `
          <select class="input" name="role" required>
            <option value="spravce">Správce skladu – plný přístup</option>
            <option value="kontrolor">Kontrolor – pouze prohlížení</option>
          </select>
        `, { required: true })}

        <div class="form-actions">
          <button class="btn btn-primary" type="submit">${icon('plus')} Vytvořit uživatele</button>
        </div>
      </form>
    </section>

    <section class="card">
      <div class="card-head">
        <div>
          <h2>Uživatelé aplikace</h2>
          <p class="muted">Přístupy a role v evidenci materiálu</p>
        </div>
        <span class="count-chip">${users.length} uživatelů</span>
      </div>
      <div class="table-wrap">
        <table class="table">
          <thead>
            <tr>
              <th>Uživatel</th>
              <th>Role</th>
              <th>Vytvořen</th>
              <th class="num">Akce</th>
            </tr>
          </thead>
          <tbody>
            ${rows || emptyRow(4, 'Nejsou evidováni žádní uživatelé.')}
          </tbody>
        </table>
      </div>
    </section>
  `;

  const form = $('#user-form');
  form.addEventListener('submit', (event) => {
    event.preventDefault();
    submitForm(form, async (values) => {
      await post('/api/users', {
        name: values.name,
        username: values.username,
        password: values.password,
        role: values.role,
      });
    }, 'Uživatel byl úspěšně vytvořen.');
  });

  $$('[data-user-password]').forEach((button) => {
    button.addEventListener('click', () => {
      const user = users.find((item) => String(item.id) === button.dataset.userPassword);
      if (user) openUserPasswordModal(user);
    });
  });
}

function openUserPasswordModal(user) {
  openModal(
    'Změnit heslo uživatele',
    `${user.name} · ${user.username}`,
    `
      <form id="user-password-form" class="form-grid">
        ${field('Nové heslo', `
          <input class="input" name="password" type="password" minlength="6" maxlength="128" required autocomplete="new-password">
        `, { required: true, span: 2, hint: 'Alespoň 6 znaků. Uživatel bude odhlášen ze všech ostatních zařízení.' })}

        ${field('Nové heslo znovu', `
          <input class="input" name="password2" type="password" minlength="6" maxlength="128" required autocomplete="new-password">
        `, { required: true, span: 2 })}

        <div class="form-actions">
          <button class="btn btn-ghost" type="button" data-close-modal>Zrušit</button>
          <button class="btn btn-primary" type="submit">${icon('key')} Uložit nové heslo</button>
        </div>
      </form>
    `
  );

  const form = $('#user-password-form');
  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    if (form.password.value !== form.password2.value) {
      toast('Hesla se neshodují.', 'err');
      return;
    }
    const button = form.querySelector('button[type="submit"]');
    const original = button.innerHTML;
    button.disabled = true;
    button.textContent = 'Ukládám…';
    try {
      await post(`/api/users/${user.id}/password`, { password: form.password.value });
      closeModal();
      toast(`Heslo uživatele ${user.username} bylo změněno.`);
    } catch (error) {
      toast(error.message, 'err');
      button.disabled = false;
      button.innerHTML = original;
    }
  });
}

/* ---------- registrace stránek ---------- */

const PAGES = {
  prehled: pageOverview,
  prijem: pagePrijem,
  vydej: pageVydej,
  naradi: pageNaradi,
  pohyby: pagePohyby,
  pokladna: pagePokladna,
  materialy: pageMaterialy,
  stavby: pageStavby,
  delnici: pageDelnici,
  uzivatele: pageUzivatele,
};

boot();
