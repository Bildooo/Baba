# BARA – sklad a výdej materiálu

Webová aplikace pro evidenci stavebního materiálu. Umožňuje zapisovat příjmy
materiálu na sklad, vydávat materiál na stavby a dělníkům a sledovat aktuální
zásoby i kompletní historii pohybů. Přístup je chráněný přihlášením a rozlišuje
dvě role – správce skladu a kontrolora (pouze prohlížení).

## Co aplikace umí

- **Přihlášení a role** – správce skladu má plný přístup, kontrolor vše vidí,
  ale nemůže nic vkládat ani upravovat.
- **Příjem materiálu** – formulář pro materiál přivezený na sklad (množství,
  dodavatel, číslo dokladu, datum, poznámka).
- **Výdej materiálu** – výdej na konkrétní stavbu a dělníka s kontrolou
  dostupné zásoby na serveru.
- **Přehled skladu** – tabulka zásob (příjem, výdej, sklad, minimum), upozornění
  na položky pod minimální zásobou, poslední pohyby a materiál na stavbách.
- **Historie pohybů** – filtrování podle typu, stavby, materiálu a data.
- **Storno pohybu** – chybně zapsaný příjem nebo výdej lze stornovat
  s povinným důvodem. Původní záznam zůstane v historii označený jako
  stornovaný, zásoby se automaticky přepočítají.
- **Nářadí a výpůjčky** – samostatná evidence nářadí, půjčování dělníkům
  s termínem vrácení, upozornění po termínu a vracení i po částech. U každé
  výpůjčky i vrácení je vidět, který správce akci provedl.
- **Pokladní kniha** – evidence příjmů a výdajů v hotovosti. Přehled stavu
  pokladny, měsíčních součtů, filtrování podle typu a data a storno chybného
  záznamu opačným pohybem.
- **Evidence** – materiály, stavby, dělníci, nářadí a uživatelé.
- **Změna hesla** – každý přihlášený uživatel si může změnit vlastní heslo
  (ikona klíče v horní liště).

## Rychlé spuštění (lokálně)

1. Nainstalujte **Node.js 22.13 nebo novější** (https://nodejs.org).
2. Ve složce aplikace spusťte dvojklikem **`start.bat`**.
   Ten při prvním spuštění sám nainstaluje závislosti a spustí server.
   Nebo v terminálu:

   ```bash
   npm install
   npm start
   ```

3. Otevřete **http://localhost:3000**.

Okno s běžícím serverem nechte otevřené – zavřením okna se aplikace vypne.
Při prvním spuštění se automaticky vytvoří databáze `data/sklad.db` a naplní
se ukázkovými daty.

## Demo přihlášení

| Role | Uživatelské jméno | Heslo |
| --- | --- | --- |
| Správce skladu | `spravce` | `spravce123` |
| Kontrolor (jen čtení) | `kontrolor` | `kontrolor123` |

Vlastní heslo lze změnit po přihlášení kliknutím na **ikonu klíče** v horní
liště. Správce může v sekci **Uživatelé** tlačítkem **Změnit heslo** nastavit
nové heslo kterémukoli uživateli (např. při zapomenutém heslu); uživatel bude
odhlášen ze všech ostatních zařízení. Nové uživatele vytváří správce v sekci
**Uživatelé**.

Když se nelze přihlásit ani jako správce, lze heslo změnit přímo v databázi
(např. z lokálního počítače s nastavenými `TURSO_DATABASE_URL` a `TURSO_AUTH_TOKEN`):

```powershell
npm run set-password -- Robertt Mojebaraheslo1
```

> Demo účty jsou určené pro první vyzkoušení. Před nasazením do provozu
> změňte obě hesla a případně zvažte odstranění nápovědy s demo účty
> z přihlašovací stránky (`public/app.js`, blok `demo-box`).

## Role a oprávnění

| Akce | Správce skladu | Kontrolor |
| --- | --- | --- |
| Prohlížení přehledů a tabulek | ano | ano |
| Příjem a výdej materiálu | ano | ne |
| Půjčení a vrácení nářadí | ano | ne |
| Zápis příjmů a výdajů do pokladní knihy | ano | ne |
| Storno příjmu nebo výdeje | ano | ne |
| Přidávání materiálů, staveb, dělníků, nářadí | ano | ne |
| Správa uživatelů | ano | ne |
| Reset hesla jiného uživatele | ano | ne |
| Změna vlastního hesla | ano | ano |

Oprávnění se kontrolují na serveru, nejen skrytím formulářů v prohlížeči.

## Storno chybně zapsaného pohybu

- Storno se provádí tlačítkem **Storno** u příjmu nebo výdeje (pouze správce).
- U storna je povinné zadat **důvod**, který se uloží do historie.
- Původní pohyb se **nemaže** – v historii zůstane označený jako
  „Stornováno“ a vedle něj přibude samostatný storno záznam.
- Storno příjmu sníží zásobu, storno výdeje vrátí materiál na sklad a odečte
  ho z materiálu na stavbě.
- Storno příjmu nelze provést, pokud by zásoba klesla pod nulu (materiál už
  byl částečně vydán). V takovém případě nejprve stornujte příslušné výdeje.
- Každý pohyb lze stornovat pouze jednou; akci nelze vzít zpět.

## Nářadí a výpůjčky

Nářadí má vlastní sekci **Nářadí** v levém menu. Neodečítá se ze zásob
materiálu – půjčuje se dělníkům a vrací zpět.

1. V sekci **Nářadí** přidejte položku: kód (např. `NAR-01`), název, kategorii
   a celkový počet kusů.
2. U položky klikněte na **Půjčit**, vyberte dělníka, množství, případně stavbu,
   datum výpůjčky a volitelný **termín vrácení**.
3. Nářadí se odečte z dostupných kusů. Když je výpůjčka po termínu, v přehledu
   se zvýrazní a nahoře se zobrazí upozornění.
4. Při vrácení klikněte u výpůjčky na **Vrátit**. Vracet lze i jen část
   vypůjčeného množství (např. ze 3 vrtaček vrátíte 2).
5. V historii vrácení zůstává záznam o množství, stavu při vrácení a tom,
   který správce nářadí přijal.

U aktivních výpůjček je vidět, kdo nářadí vydal; u vrácení, kdo je přijal.
Půjčit a vracet může pouze správce skladu, kontrolor vše vidí.

## Pokladní kniha

Sekce **Pokladní kniha** slouží k evidenci hotovosti – příjmů a výdajů.

1. Otevřete **Pokladní kniha** v části **Finance**.
2. Ve formuláři **Nový záznam** vyberte typ (Příjem / Výdaj), datum, částku,
   popis a volitelně kategorii, číslo dokladu a poznámku.
3. Nahoře vidíte **stav pokladny** (příjmy minus výdaje) a letošní měsíční
   příjmy a výdaje.
4. Tabulku lze filtrovat podle typu pohybu a rozsahu dat.
5. Chybný záznam lze **stornovat** – vytvoří se opačný pohyb s důvodem,
   původní záznam zůstane v knize označený jako stornovaný.
6. Záznamy jsou řazené **od nejstaršího po nejnovější** a u každého je vidět
   průběžný **zůstatek na kase**.
7. Celou knihu lze vyprázdnit tlačítkem **Vymazat pokladnu** – pro potvrzení
   je potřeba napsat slovo `VYMAZAT`. Akce je nevratná.

Zapisovat může pouze správce skladu, kontrolor vidí celou knihu, ale nic
nemění.

## Nasazení na internet zdarma (Render + Turso)

Aplikace se skládá ze dvou částí:

- **Render** – spustí samotný Node.js server (bezplatný tarif, adresa
  `https://neco.onrender.com`).
- **Turso** – hostovaná SQLite databáze, takže data přežijí restart i deploy
  (bezplatný tarif s limity).

Soubor `render.yaml` už obsahuje připravenou konfiguraci služby.

### 1. Vytvoření databáze Turso

1. Přihlaste se na **https://app.turso.tech** (lze přes GitHub).
2. Vytvořte databázi, název např. `bara` a region co nejblíž (Frankfurt).
3. Zkopírujte **Database URL** – začíná `libsql://`.
4. Vytvořte **token** s právem čtení i zápisu (Create Token / Database Token)
   a zkopírujte ho. Token se zobrazí jen jednou.

### 2. Nasazení na Render

1. Přihlaste se na **https://render.com** (lze přes GitHub).
2. **New → Blueprint**, vyberte repozitář `Bildooo/Baba` a potvrďte.
   Render přečte `render.yaml` a nabídne službu `bara-sklad`.
3. Doplňte proměnné prostředí:
   - `TURSO_DATABASE_URL` – adresa `libsql://...` z Turso
   - `TURSO_AUTH_TOKEN` – token z Turso
4. Potvrďte **Apply / Deploy** a počkejte na první build.
5. Aplikace poběží na adrese typu `https://bara-sklad.onrender.com`.

> Pokud Blueprint nepůjde použít, vytvořte ručně **New → Web Service**:
> build command `npm ci`, start command `npm start`, a stejné dvě proměnné
> prostředí. `HOST` a `COOKIE_SECURE` už nastaví `render.yaml`; při ručním
> nastavení je doplňte také (`HOST=0.0.0.0`, `COOKIE_SECURE=1`).

Při prvním startu se schéma databáze vytvoří automaticky. Pokud je databáze
prázdná, vloží se i ukázková data. Pak se přihlaste a **změňte hesla**.

### 3. Přenesení stávajících dat z počítače

Pokud už máte v aplikaci ostrá data a nechcete začínat s ukázkovými, spusťte
migraci **dřív, než aplikaci na Renderu poprvé otevřete**:

```powershell
$env:TURSO_DATABASE_URL = "libsql://nazev.turso.io"
$env:TURSO_AUTH_TOKEN   = "vas_token"
npm install
npm run migrate
```

Skript zkopíruje uživatele, materiály, stavby, dělníky, příjmy, výdeje i storna.
Když už vzdálená databáze nějaká data obsahuje, skript se zastaví. Přepsání
vynutíte parametrem `--force` (smaže vzdálená data).

### 4. Zálohy (volitelně na Google Drive)

Databáze v Turso se zálohuje stažením do počítače:

```powershell
$env:TURSO_DATABASE_URL = "libsql://nazev.turso.io"
$env:TURSO_AUTH_TOKEN   = "vas_token"
npm run backup
```

Vznikne soubor `backups/sklad-<datum>-<cas>.db`, což je běžná SQLite databáze.
Zálohu doporučuji dělat pravidelně (např. jednou týdně).

**Kam zálohy ukládat:** do souboru `.env` přidejte cestu ke složce, například
do Google Disku:

```
BARA_BACKUP_DIR=C:\Users\jmeno\My Drive\BARA zalohy
```

Složka se vytvoří sama. Google Drive pro počítač pak soubor automaticky
nahraje do cloudu. Do Disku dávejte jen **zálohy**, nikdy ne živou databázi –
synchronizace by ji mohla poškodit.

**Dávkové soubory pro pohodlnou zálohu:**

- **`zaloha.bat`** – dvojklikem stáhne zálohu z Turso do nastavené složky.
- **`naplanovat-zalohu.bat`** – vytvoří ve Windows naplánovanou úlohu
  „BARA zaloha“, která se spustí každý den ve 20:00 (a dožene i zmeškaný běh,
  pokud byl počítač vypnutý). Zrušení: `schtasks /Delete /TN "BARA zaloha" /F`.

Pro fungování stačí mít v `.env` vyplněné `TURSO_DATABASE_URL`,
`TURSO_AUTH_TOKEN` a případně `BARA_BACKUP_DIR`. Aplikace i skripty `.env`
načítají automaticky.

### Bezplatné limity a co od nich čekat

- **Render Free** po asi 15 minutách nečinnosti usne. První otevření pak může
  trvat desítky sekund, než se server probudí. Data v Turso to neovlivní.
- **Turso Free** má limity na objem dat a počet operací. Pro malou evidenci
  obvykle stačí; konkrétní čísla se mohou měnit, sledujte dashboard.
- Free tarify nejsou záruka dostupnosti. Pro ostrý každodenní provoz je
  vhodnější malý placený server nebo trvalý disk (řádově stovky Kč měsíčně).

### 5. Vyčištění ukázkových dat

Až budete chtít začít s vlastními materiály a stavbami, smažte ukázková data.
Uživatelské účty zůstanou zachované.

```powershell
npm run backup                    # nejdřív záloha
npm run clear-data -- --dry-run   # jen ukáže, co by se smazalo
npm run clear-data -- --yes       # skutečně smaže
```

Smaže materiály, stavby, dělníky, nářadí, příjmy, výdeje, storna, výpůjčky
a záznamy pokladní knihy. Přihlašovací účty
i přihlášené relace zůstávají. Cíl se bere z `.env`; bez `TURSO_DATABASE_URL`
se vyčistí lokální `data/sklad.db`.

Potom v aplikaci přidejte vlastní materiály (sekce **Materiály**) a stavby
(sekce **Stavby**) a případně dělníky.

### Jiné varianty hostingu

- **Vlastní počítač + Cloudflare Tunnel** – zdarma, ale počítač musí být
  zapnutý a online.
- **VPS (Hetzner, Oracle Always Free)** – aplikace i lokální SQLite na jednom
  místě, žádná migrace databáze; Oracle Always Free je zdarma, Hetzner placený.
- **Vercel** – vyžadoval by přepsání serveru do serverless funkcí; pro tuto
  aplikaci není vhodný.

## Kde jsou data a jak je zálohovat (lokální provoz)

- Bez nastavených `TURSO_*` proměnných jsou všechna data v souboru
  **`data/sklad.db`** (SQLite).
- Zálohu pořídíte zkopírováním celé složky `data/` při zastaveném serveru.
- Obnovení provedete nahrazením složky `data/` zálohou.
- Smazáním složky `data/` při zastaveném serveru vrátíte aplikaci do stavu
  s ukázkovými daty (pozor, nevratné).
- Aplikace je umístěná ve složce OneDrive. Pro ostrý provoz doporučuji složku
  mimo synchronizaci (nebo synchronizaci během práce pozastavit), aby sync
  nezasahoval do souborů SQLite.
- Při provozu na Turso viz část **Zálohy** výše.

## Struktura projektu

```
server.js                 HTTP server, API, přihlašování a oprávnění
db.js                     databázová vrstva (lokální SQLite nebo Turso), ukázková data
schema.js                 schéma tabulek (společné pro aplikaci a skripty)
env.js                    načtení volitelného .env
scripts/
  migrate-to-turso.js     překopírování lokální databáze do Turso
  backup-from-turso.js    stažení dat z Turso do záložního souboru
  clear-data.js           smazání ukázkových dat (účty zůstávají)
  set-password.js         změna hesla uživatele přímo v databázi
  schedule-backup.ps1     naplánování denní zálohy ve Windows
public/
  index.html              vstupní stránka
  styles.css              vzhled aplikace
  app.js                  přihlášení, navigace, sdílené komponenty
  pages-ops.js            přehled, příjem, výdej, historie pohybů
  pages-admin.js          materiály, stavby, dělníci, uživatelé
data/
  sklad.db                lokální databáze (vytvoří se při prvním spuštění)
backups/                  zálohy (vytvoří se při první záloze)
render.yaml               konfigurace nasazení na Render
.env.example              ukázka proměnných prostředí
start.bat                 pohodlné spuštění ve Windows
zaloha.bat                ruční záloha databáze
naplanovat-zalohu.bat     naplánování denní zálohy
```

## Technické poznámky

- Server používá vestavěné moduly Node.js (`node:http`, `node:crypto`) a jedinou
  závislost `@libsql/client`, která umí jak lokální SQLite soubor, tak Turso.
- Databáze se vybere podle proměnné `TURSO_DATABASE_URL`: když je prázdná,
  použije se `data/sklad.db`; když začíná `libsql://`, použije se Turso.
- Node.js 22 může u SQLite zobrazit hlášku `ExperimentalWarning`; na funkci
  aplikace to nemá vliv.
- Výchozí adresa je `127.0.0.1:3000` (přístup pouze z tohoto počítače).
  Port lze změnit proměnnou prostředí `PORT`, rozhraní proměnnou `HOST`
  (např. `HOST=0.0.0.0` pro přístup z jiných zařízení v síti).
- Přihlašovací relace je uložená v HttpOnly cookie a platí 7 dní. Na HTTPS
  se cookie označí jako `Secure` (proměnná `COOKIE_SECURE=1`).
- Hesla jsou v databázi uložená jako hash (scrypt), nikoli v otevřené podobě.
- Lokální konfiguraci lze dát do souboru `.env` (podle `.env.example`); aplikace
  i skripty ho načítají automaticky. Na Renderu se proměnné nastavují
  v dashboardu.

### Pro ostrý provoz

- Změňte výchozí hesla a vytvořte si vlastní uživatele.
- Používejte HTTPS (Render ho nabízí automaticky) a silná hesla.
- Pravidelně zálohujte databázi a udržujte Node.js aktuální.
