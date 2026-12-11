'use strict';

/* =========================================================
   BARA – sklad a výdej materiálu
   Sdílené jádro aplikace (pomocné funkce, přihlášení, shell)
   ========================================================= */

const $ = (sel, root = document) => root.querySelector(sel);
const $$ = (sel, root = document) => Array.from(root.querySelectorAll(sel));

const esc = (value) => String(value ?? '').replace(/[&<>"']/g, (ch) => ({
  '&': '&amp;',
  '<': '&lt;',
  '>': '&gt;',
  '"': '&quot;',
  "'": '&#39;',
}[ch]));

const nf = new Intl.NumberFormat('cs-CZ', { maximumFractionDigits: 3 });
const fmtQty = (value) => nf.format(Number(value) || 0);
const pad2 = (n) => String(n).padStart(2, '0');

const todayISO = () => {
  const d = new Date();
  return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;
};

const fmtDate = (value) => {
  if (!value) return '—';
  const d = new Date(String(value).slice(0, 10) + 'T00:00:00');
  if (Number.isNaN(d.getTime())) return '—';
  return d.toLocaleDateString('cs-CZ', { day: 'numeric', month: 'numeric', year: 'numeric' }).replace(/\s/g, '\u00a0');
};

const fmtDateTime = (value) => {
  if (!value) return '—';
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return '—';
  return d.toLocaleDateString('cs-CZ', { day: 'numeric', month: 'numeric', year: 'numeric' }) +
    ' ' + d.toLocaleTimeString('cs-CZ', { hour: '2-digit', minute: '2-digit' });
};

const initials = (name) => String(name || '')
  .split(/\s+/)
  .filter(Boolean)
  .slice(0, 2)
  .map((part) => part[0].toUpperCase())
  .join('');

const roleLabel = (role) => (role === 'spravce' ? 'Správce skladu' : 'Kontrolor');
const statusLabel = (status) => ({
  aktivni: 'Aktivní',
  pozastavena: 'Pozastavená',
  dokoncena: 'Dokončená',
}[status] || status);

const STATUS_BADGE = {
  aktivni: 'ok',
  pozastavena: 'amber',
  dokoncena: 'gray',
};

/* ---------- ikony ---------- */

const ICON_PATHS = {
  grid: '<rect x="3" y="3" width="7" height="7" rx="1.5"/><rect x="14" y="3" width="7" height="7" rx="1.5"/><rect x="3" y="14" width="7" height="7" rx="1.5"/><rect x="14" y="14" width="7" height="7" rx="1.5"/>',
  in: '<path d="M12 3v12"/><path d="m7 10 5 5 5-5"/><path d="M4 21h16"/>',
  out: '<path d="M12 21V9"/><path d="m7 14 5-5 5 5"/><path d="M4 3h16"/>',
  list: '<path d="M8 6h13M8 12h13M8 18h13"/><path d="M3 6h.01M3 12h.01M3 18h.01"/>',
  box: '<path d="m21 8-9-5-9 5v8l9 5 9-5Z"/><path d="m3 8 9 5 9-5"/><path d="M12 13v8"/>',
  building: '<rect x="4" y="3" width="16" height="18" rx="1.5"/><path d="M9 21v-4h6v4"/><path d="M8 7h.01M12 7h.01M16 7h.01M8 11h.01M12 11h.01M16 11h.01"/>',
  users: '<path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M22 21v-2a4 4 0 0 0-3-3.87"/><path d="M16 3.13a4 4 0 0 1 0 7.75"/>',
  shield: '<path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10Z"/>',
  logout: '<path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4"/><path d="m16 17 5-5-5-5"/><path d="M21 12H9"/>',
  search: '<circle cx="11" cy="11" r="7"/><path d="m21 21-4.3-4.3"/>',
  alert: '<path d="M10.3 3.9 1.8 18a2 2 0 0 0 1.7 3h17a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0Z"/><path d="M12 9v4"/><path d="M12 17h.01"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  close: '<path d="M18 6 6 18M6 6l12 12"/>',
  eye: '<path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12Z"/><circle cx="12" cy="12" r="3"/>',
  calendar: '<rect x="3" y="4" width="18" height="18" rx="2"/><path d="M16 2v4M8 2v4M3 10h18"/>',
  check: '<path d="m20 6-11 11-5-5"/>',
  truck: '<path d="M1 3h15v13H1z"/><path d="M16 8h4l3 3v5h-7"/><circle cx="5.5" cy="18.5" r="2.5"/><circle cx="18.5" cy="18.5" r="2.5"/>',
  clock: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
  filter: '<path d="M22 3H2l8 9.5V19l4 2v-8.5L22 3Z"/>',
  pin: '<path d="M20 10c0 6-8 12-8 12s-8-6-8-12a8 8 0 0 1 16 0Z"/><circle cx="12" cy="10" r="3"/>',
  worker: '<circle cx="12" cy="8" r="4"/><path d="M4 21v-1a6 6 0 0 1 6-6h4a6 6 0 0 1 6 6v1"/>',
  tool: '<path d="M14.7 6.3a1 1 0 0 0 0 1.4l1.6 1.6a1 1 0 0 0 1.4 0l3.77-3.77a6 6 0 0 1-7.94 7.94l-6.91 6.91a2.12 2.12 0 0 1-3-3l6.91-6.91a6 6 0 0 1 7.94-7.94l-3.76 3.76z"/>',
  cash: '<rect x="2" y="6" width="20" height="12" rx="2"/><circle cx="12" cy="12" r="2.5"/><path d="M6 12h.01M18 12h.01"/>',
  trash: '<path d="M3 6h18"/><path d="M8 6V4h8v2"/><path d="M19 6l-1 14H6L5 6"/><path d="M10 11v6M14 11v6"/>',
  key: '<circle cx="7.5" cy="15.5" r="4.5"/><path d="m10.8 12.2 8.2-8.2"/><path d="m16 7 2.5 2.5"/><path d="m13.3 9.7 2.5 2.5"/>',
};

function icon(name, extraClass = '') {
  const paths = ICON_PATHS[name] || '';
  return `<svg class="ico ${extraClass}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${paths}</svg>`;
}

/* ---------- stav a API ---------- */

const state = {
  user: null,
  page: 'prehled',
};

async function api(path, options = {}) {
  const headers = { ...(options.body ? { 'Content-Type': 'application/json' } : {}), ...(options.headers || {}) };
  const response = await fetch(path, { ...options, headers });
  let data = null;
  try {
    data = await response.json();
  } catch {
    data = null;
  }
  if (!response.ok) {
    if (response.status === 401 && state.user) {
      state.user = null;
      renderLogin('Platnost přihlášení vypršela. Přihlaste se znovu.');
    }
    const error = new Error(data?.error || 'Nastala chyba. Zkuste to prosím znovu.');
    error.status = response.status;
    throw error;
  }
  return data;
}

const post = (path, body) => api(path, { method: 'POST', body: JSON.stringify(body) });

/* ---------- toast ---------- */

function toast(message, type = 'ok') {
  const wrap = $('#toasts');
  if (!wrap) return;
  const el = document.createElement('div');
  el.className = `toast ${type}`;
  el.innerHTML = `${icon(type === 'err' ? 'alert' : 'check')}<span>${esc(message)}</span>`;
  wrap.appendChild(el);
  requestAnimationFrame(() => el.classList.add('show'));
  setTimeout(() => {
    el.classList.remove('show');
    setTimeout(() => el.remove(), 260);
  }, 4200);
}

/* ---------- přihlášení ---------- */

function renderLogin(notice = '') {
  state.user = null;
  window.onhashchange = null;
  document.title = 'Přihlášení · BARA';
  document.body.className = 'login-body';

  $('#app').innerHTML = `
    <div class="login">
      <section class="login-brand">
        <div class="login-logo">
          <div class="brand-logo">B</div>
          <div>
            <div class="brand-name">BARA</div>
            <div class="brand-sub">Sklad a výdej</div>
          </div>
        </div>

        <h2>Materiál pod kontrolou.<br><em>Od příjmu až na stavbu.</em></h2>

        <ul class="login-points">
          <li>
            <span class="pt-icon">${icon('truck')}</span>
            <div><strong>Příjem materiálu</strong>Zapište, co bylo přivezeno na sklad, včetně dodavatele a dokladu.</div>
          </li>
          <li>
            <span class="pt-icon">${icon('building')}</span>
            <div><strong>Výdej na stavby</strong>Vydávejte materiál na konkrétní stavbu a dělníkovi.</div>
          </li>
          <li>
            <span class="pt-icon">${icon('list')}</span>
            <div><strong>Přehled a historie</strong>Skladové zásoby, pohyby a rozpis materiálu podle staveb.</div>
          </li>
        </ul>

        <div class="login-foot">Interní evidence stavebního materiálu · BARA</div>
      </section>

      <section class="login-panel">
        <div class="login-card">
          <h3>Přihlášení</h3>
          <p class="muted">Vstupte do evidence materiálu.</p>

          ${notice ? `<div class="form-error" style="margin-top:16px">${esc(notice)}</div>` : ''}

          <form id="login-form" autocomplete="on" novalidate>
            <label class="field">
              <span class="field-label">Uživatelské jméno</span>
              <input name="username" autocomplete="username" required autofocus placeholder="např. spravce">
            </label>
            <label class="field">
              <span class="field-label">Heslo</span>
              <input name="password" type="password" autocomplete="current-password" required placeholder="Vaše heslo">
            </label>
            <div class="form-error" id="login-error" hidden></div>
            <button class="btn btn-primary btn-block" type="submit">Přihlásit se</button>
          </form>

          <div class="demo-box">
            <div class="demo-title">Demo účty</div>
            <button type="button" class="demo-account" data-user="spravce" data-pass="spravce123">
              <span>Správce skladu</span><code>spravce / spravce123</code>
            </button>
            <button type="button" class="demo-account" data-user="kontrolor" data-pass="kontrolor123">
              <span>Kontrolor – jen čtení</span><code>kontrolor / kontrolor123</code>
            </button>
          </div>
        </div>
      </section>
    </div>
  `;

  const form = $('#login-form');
  const errorBox = $('#login-error');

  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    errorBox.hidden = true;
    const submit = form.querySelector('button[type="submit"]');
    submit.disabled = true;
    submit.textContent = 'Přihlašuji…';

    try {
      const data = await post('/api/login', {
        username: form.username.value,
        password: form.password.value,
      });
      state.user = data.user;
      if (!location.hash.startsWith('#/')) location.hash = '#/prehled';
      renderApp();
      toast(`Vítejte, ${data.user.name}.`);
    } catch (error) {
      errorBox.textContent = error.message;
      errorBox.hidden = false;
      submit.disabled = false;
      submit.textContent = 'Přihlásit se';
    }
  });

  $$('.demo-account').forEach((button) => {
    button.addEventListener('click', () => {
      form.username.value = button.dataset.user;
      form.password.value = button.dataset.pass;
      form.querySelector('button[type="submit"]').focus();
    });
  });
}

/* ---------- navigace ---------- */

const NAV = [
  { id: 'prehled', label: 'Přehled', title: 'Přehled skladu', sub: 'Aktuální stav zásob a poslední pohyby', icon: 'grid' },
  { id: 'prijem', label: 'Příjem materiálu', title: 'Příjem materiálu', sub: 'Zápis nově přivezeného materiálu na sklad', icon: 'in' },
  { id: 'vydej', label: 'Výdej materiálu', title: 'Výdej materiálu', sub: 'Výdej materiálu na stavbu a dělníkovi', icon: 'out' },
  { id: 'naradi', label: 'Nářadí', title: 'Nářadí', sub: 'Půjčování a vracení nářadí dělníkům', icon: 'tool' },
  { id: 'pohyby', label: 'Historie pohybů', title: 'Historie pohybů', sub: 'Kompletní přehled příjmů a výdejů', icon: 'list' },
  { id: 'pokladna', label: 'Pokladní kniha', title: 'Pokladní kniha', sub: 'Příjmy a výdaje v hotovosti', icon: 'cash' },
  { id: 'materialy', label: 'Materiály', title: 'Materiály', sub: 'Číselník materiálu a stav zásob', icon: 'box' },
  { id: 'stavby', label: 'Stavby', title: 'Stavby', sub: 'Přehled staveb a materiálu na nich', icon: 'building' },
  { id: 'delnici', label: 'Dělníci', title: 'Dělníci', sub: 'Evidence dělníků a jejich zařazení', icon: 'users' },
  { id: 'uzivatele', label: 'Uživatelé', title: 'Uživatelé', sub: 'Přístupy do aplikace a role', icon: 'shield', adminOnly: true },
];

function buildNav() {
  const groups = [
    { label: 'Provoz', ids: ['prehled', 'prijem', 'vydej', 'naradi', 'pohyby'] },
    { label: 'Finance', ids: ['pokladna'] },
    { label: 'Evidence', ids: ['materialy', 'stavby', 'delnici', 'uzivatele'] },
  ];

  return groups.map((group) => {
    const items = group.ids
      .map((id) => NAV.find((item) => item.id === id))
      .filter((item) => item && (!item.adminOnly || state.user.role === 'spravce'));
    if (!items.length) return '';
    return `
      <div class="nav-group">
        <div class="nav-group-label">${group.label}</div>
        ${items.map((item) => `
          <a class="nav-item" href="#/${item.id}" data-nav="${item.id}">
            ${icon(item.icon)}<span>${item.label}</span>
          </a>
        `).join('')}
      </div>
    `;
  }).join('');
}

function renderApp() {
  const user = state.user;
  if (!user) return renderLogin();
  document.body.className = 'app-body';

  $('#app').innerHTML = `
    <div class="shell">
      <aside class="sidebar">
        <div class="brand">
          <div class="brand-logo">B</div>
          <div>
            <div class="brand-name">BARA</div>
            <div class="brand-sub">Sklad a výdej</div>
          </div>
        </div>
        <nav class="nav">${buildNav()}</nav>
        <div class="sidebar-foot">
          <div class="user-card">
            <div class="avatar">${esc(initials(user.name))}</div>
            <div class="user-meta">
              <strong>${esc(user.name)}</strong>
              <span>${roleLabel(user.role)}</span>
            </div>
          </div>
          <button class="btn-logout" id="logout-btn" type="button">${icon('logout')} Odhlásit se</button>
        </div>
      </aside>

      <div class="main">
        <header class="topbar">
          <div class="page-head">
            <h1 id="page-title">Přehled skladu</h1>
            <p id="page-sub"></p>
          </div>
          <div class="topbar-right">
            <span class="date-chip">${icon('calendar')} ${fmtDate(todayISO())}</span>
            <span class="role-badge ${user.role}">${roleLabel(user.role)}</span>
            <div class="topbar-user">
              <span class="avatar sm">${esc(initials(user.name))}</span>
              <span>${esc(user.name)}</span>
            </div>
            <button class="icon-btn" id="password-btn" type="button" title="Změnit heslo" aria-label="Změnit heslo">${icon('key')}</button>
            <button class="icon-btn topbar-logout" id="logout-btn-top" type="button" title="Odhlásit se" aria-label="Odhlásit se">${icon('logout')}</button>
          </div>
        </header>
        <div class="view" id="view"></div>
      </div>
    </div>
  `;

  const logout = async () => {
    try {
      await post('/api/logout', {});
    } catch {
      /* ignore */
    }
    state.user = null;
    history.replaceState(null, '', location.pathname);
    renderLogin();
  };

  $('#logout-btn')?.addEventListener('click', logout);
  $('#logout-btn-top')?.addEventListener('click', logout);
  $('#password-btn')?.addEventListener('click', openPasswordModal);

  window.onhashchange = route;
  if (!location.hash.startsWith('#/')) {
    location.hash = '#/prehled';
  } else {
    route();
  }
}

function route() {
  if (!state.user) return;
  const requested = location.hash.replace(/^#\/?/, '');
  const allowed = NAV.find((item) => item.id === requested && (!item.adminOnly || state.user.role === 'spravce'));
  const page = allowed ? allowed.id : 'prehled';
  state.page = page;

  const meta = NAV.find((item) => item.id === page);
  document.title = `${meta.title} · BARA`;
  $('#page-title').textContent = meta.title;
  $('#page-sub').textContent = meta.sub;
  $$('.nav-item').forEach((link) => link.classList.toggle('active', link.dataset.nav === page));

  const view = $('#view');
  view.innerHTML = `<div class="loading"><span class="spinner"></span> Načítám data…</div>`;

  const renderer = PAGES[page];
  if (!renderer) {
    view.innerHTML = `<div class="empty-state">${icon('alert')}<h3>Stránka nenalezena</h3></div>`;
    return;
  }

  Promise.resolve(renderer(view)).catch((error) => {
    view.innerHTML = `
      <div class="card empty-state">
        ${icon('alert')}
        <h3>Data se nepodařilo načíst</h3>
        <p>${esc(error.message)}</p>
        <button class="btn btn-ghost btn-sm" type="button" onclick="route()">Zkusit znovu</button>
      </div>
    `;
  });
}

/* ---------- sdílené UI prvky ---------- */

function statCard(iconName, value, label) {
  return `
    <div class="stat">
      <div class="stat-icon">${icon(iconName)}</div>
      <div>
        <div class="stat-value">${fmtQty(value)}</div>
        <div class="stat-label">${esc(label)}</div>
      </div>
    </div>
  `;
}

function emptyRow(cols, message) {
  return `<tr class="empty-row"><td colspan="${cols}">${esc(message)}</td></tr>`;
}

function readOnlyBanner() {
  return `
    <div class="banner info">
      ${icon('eye')}
      <div>
        <strong>Režim kontrolora – pouze prohlížení</strong>
        <span>Máte přístup ke všem přehledům, ale vkládání a úpravy nejsou povoleny.</span>
      </div>
    </div>
  `;
}

function field(label, control, options = {}) {
  const { hint = '', span = 1, required = false } = options;
  return `
    <label class="field${span === 2 ? ' span-2' : ''}">
      <span class="field-label">${esc(label)}${required ? ' <span class="req">*</span>' : ''}</span>
      ${control}
      ${hint ? `<span class="hint">${hint}</span>` : ''}
    </label>
  `;
}

function formDataObject(form) {
  const data = {};
  new FormData(form).forEach((value, key) => { data[key] = value; });
  return data;
}

async function submitForm(form, handler, successMessage) {
  const button = form.querySelector('button[type="submit"]');
  const original = button ? button.textContent : '';
  if (button) {
    button.disabled = true;
    button.textContent = 'Ukládám…';
  }
  try {
    await handler(formDataObject(form));
    toast(successMessage);
    route();
  } catch (error) {
    toast(error.message, 'err');
    if (button) {
      button.disabled = false;
      button.textContent = original;
    }
  }
}

function movementItem(movement) {
  const isStorno = Number(movement.is_storno) === 1;
  const isIn = movement.type === 'prijem';
  const qty = Number(movement.qty) || 0;
  const stornoed = Number(movement.stornoed) === 1;
  const sign = isStorno ? (qty < 0 ? '−' : '+') : (isIn ? '+' : '−');
  const cls = isStorno ? 'storno' : (isIn ? 'in' : 'out');
  const label = isStorno ? `Storno ${isIn ? 'příjmu' : 'výdeje'}` : (isIn ? 'Příjem' : 'Výdej');
  const detail = isStorno
    ? [movement.note].filter(Boolean).join(' · ')
    : isIn
      ? [movement.supplier, movement.document_no ? `doklad ${movement.document_no}` : ''].filter(Boolean).join(' · ')
      : [movement.site_name, movement.worker_name].filter(Boolean).join(' · ');
  return `
    <div class="tl-item">
      <div class="tl-dot ${cls}">${icon(isStorno ? 'close' : isIn ? 'in' : 'out')}</div>
      <div class="tl-main">
        <div class="tl-title">${esc(movement.material_name)}</div>
        <div class="tl-meta">${label} · ${fmtDate(movement.date)}${detail ? ' · ' + esc(detail) : ''}${stornoed ? ' · stornováno' : ''}</div>
      </div>
      <div class="tl-qty ${cls}">${sign}${fmtQty(Math.abs(qty))} ${esc(movement.unit)}</div>
    </div>
  `;
}

function siteStockCards(sites, siteStock) {
  if (!sites.length) {
    return `<p class="muted small pad">Nejsou evidovány žádné aktivní stavby.</p>`;
  }
  return sites.map((site) => {
    const items = siteStock.filter((row) => row.site_id === site.id);
    const visible = items.slice(0, 5);
    return `
      <div class="site-card">
        <div class="site-card-head">
          <h3>${esc(site.name)}</h3>
          <span class="code">${esc(site.code)}</span>
        </div>
        ${visible.length ? `
          <ul>
            ${visible.map((row) => `
              <li><span>${esc(row.material_name)}</span><strong>${fmtQty(row.qty)} ${esc(row.unit)}</strong></li>
            `).join('')}
          </ul>
          ${items.length > visible.length ? `<div class="more">+ ${items.length - visible.length} dalších položek</div>` : ''}
        ` : `<div class="none">Zatím žádný vydaný materiál.</div>`}
      </div>
    `;
  }).join('');
}

/* ---------- modal ---------- */

function openModal(title, subtitle, bodyHtml) {
  closeModal();
  const backdrop = document.createElement('div');
  backdrop.className = 'modal-backdrop';
  backdrop.innerHTML = `
    <div class="modal" role="dialog" aria-modal="true" aria-label="${esc(title)}">
      <div class="modal-head">
        <div>
          <h3>${esc(title)}</h3>
          ${subtitle ? `<p class="muted">${esc(subtitle)}</p>` : ''}
        </div>
        <button class="icon-btn" type="button" data-close-modal aria-label="Zavřít">${icon('close')}</button>
      </div>
      <div class="modal-body">${bodyHtml}</div>
    </div>
  `;
  document.body.appendChild(backdrop);
  backdrop.addEventListener('click', (event) => {
    if (event.target === backdrop || event.target.closest('[data-close-modal]')) closeModal();
  });
  document.addEventListener('keydown', modalEscape);
  return backdrop;
}

function modalEscape(event) {
  if (event.key === 'Escape') closeModal();
}

function closeModal() {
  const existing = $('.modal-backdrop');
  if (existing) existing.remove();
  document.removeEventListener('keydown', modalEscape);
}

function openStornoModal(type, row) {
  const isReceipt = type === 'prijem';
  const movementDate = isReceipt ? row.received_on : row.issued_on;
  const context = isReceipt
    ? [row.supplier, row.document_no ? `doklad ${row.document_no}` : ''].filter(Boolean).join(' · ')
    : [row.site_name, row.worker_name].filter(Boolean).join(' · ');

  openModal(
    isReceipt ? 'Stornovat příjem' : 'Stornovat výdej',
    `${row.material_name} · ${fmtQty(row.qty)} ${row.unit} · ${fmtDate(movementDate)}`,
    `
      <div class="banner danger" style="margin:0 0 16px">
        ${icon('alert')}
        <div>
          <strong>${isReceipt
            ? 'Stornovaný příjem bude odečten ze skladu.'
            : 'Stornovaný výdej vrátí materiál zpět na sklad.'}</strong>
          <span>Původní záznam zůstane v historii označený jako stornovaný. Akci nelze vrátit zpět.</span>
        </div>
      </div>

      <div class="storno-summary">
        <div><span>Materiál</span><strong>${esc(row.material_name)}</strong></div>
        <div><span>Množství</span><strong>${fmtQty(row.qty)} ${esc(row.unit)}</strong></div>
        <div><span>Datum</span><strong>${fmtDate(movementDate)}</strong></div>
        ${context ? `<div><span>${isReceipt ? 'Dodavatel / doklad' : 'Stavba / dělník'}</span><strong>${esc(context)}</strong></div>` : ''}
      </div>

      <form id="storno-form" class="form-grid">
        ${field('Důvod storna', `
          <textarea class="input" name="reason" rows="3" maxlength="300" required placeholder="Např. chybně zadané množství, duplicitní záznam…"></textarea>
        `, { required: true, span: 2, hint: 'Důvod se uloží do historie pohybů.' })}
        <div class="form-actions">
          <button class="btn btn-ghost" type="button" data-close-modal>Zrušit</button>
          <button class="btn btn-danger" type="submit">${icon('close')} Stornovat</button>
        </div>
      </form>
    `
  );

  const form = $('#storno-form');
  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    const button = form.querySelector('button[type="submit"]');
    const original = button.innerHTML;
    button.disabled = true;
    button.textContent = 'Stornuji…';
    try {
      await post(`/api/${isReceipt ? 'receipts' : 'issues'}/${row.id}/storno`, {
        reason: form.reason.value,
      });
      closeModal();
      toast(isReceipt ? 'Příjem byl stornován.' : 'Výdej byl stornován.');
      route();
    } catch (error) {
      toast(error.message, 'err');
      button.disabled = false;
      button.innerHTML = original;
    }
  });
}

function openPasswordModal() {
  openModal(
    'Změnit heslo',
    `Přihlášen jako ${state.user.name} (${state.user.username})`,
    `
      <form id="password-form" class="form-grid" style="padding:12px 0 0">
        ${field('Současné heslo', `
          <input class="input" type="password" name="current_password" required autocomplete="current-password">
        `, { required: true, span: 2 })}
        ${field('Nové heslo', `
          <input class="input" type="password" name="new_password" minlength="6" maxlength="128" required autocomplete="new-password">
        `, { required: true, span: 2, hint: 'Alespoň 6 znaků.' })}
        ${field('Nové heslo znovu', `
          <input class="input" type="password" name="new_password2" minlength="6" maxlength="128" required autocomplete="new-password">
        `, { required: true, span: 2 })}
        <div class="form-actions">
          <button class="btn btn-primary" type="submit">Uložit nové heslo</button>
        </div>
      </form>
    `
  );

  const form = $('#password-form');
  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    if (form.new_password.value !== form.new_password2.value) {
      toast('Nová hesla se neshodují.', 'err');
      return;
    }
    const button = form.querySelector('button[type="submit"]');
    button.disabled = true;
    button.textContent = 'Ukládám…';
    try {
      await post('/api/password', {
        current_password: form.current_password.value,
        new_password: form.new_password.value,
      });
      closeModal();
      toast('Heslo bylo úspěšně změněno.');
    } catch (error) {
      toast(error.message, 'err');
      button.disabled = false;
      button.textContent = 'Uložit nové heslo';
    }
  });
}

/* ---------- start ---------- */

async function boot() {
  try {
    const data = await api('/api/me');
    state.user = data.user;
    renderApp();
  } catch {
    renderLogin();
  }
}
