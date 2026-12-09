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
- **Evidence** – materiály, stavby, dělníci a uživatelé.
- **Změna hesla** – každý přihlášený uživatel si může změnit vlastní heslo
  (ikona klíče v horní liště).

## Rychlé spuštění

1. Nainstalujte **Node.js 22.13 nebo novější** (https://nodejs.org).
2. Ve složce aplikace spusťte dvojklikem **`start.bat`**.
   Nebo v terminálu:

   ```bash
   npm start
   ```

3. Otevřete **http://localhost:3000**.

Okno s běžícím serverem nechte otevřené – zavřením okna se aplikace vypne.
Aplikace nemá žádné externí závislosti, není potřeba spouštět `npm install`.
Při prvním spuštění se automaticky vytvoří databáze `data/sklad.db` a naplní
se ukázkovými daty.

## Demo přihlášení

| Role | Uživatelské jméno | Heslo |
| --- | --- | --- |
| Správce skladu | `spravce` | `spravce123` |
| Kontrolor (jen čtení) | `kontrolor` | `kontrolor123` |

Hesla lze změnit po přihlášení kliknutím na **ikonu klíče** v horní liště.
Nové uživatele vytváří správce v sekci **Uživatelé**.

> Demo účty jsou určené pro první vyzkoušení. Před nasazením do provozu
> změňte obě hesla a případně zvažte odstranění nápovědy s demo účty
> z přihlašovací stránky (`public/app.js`, blok `demo-box`).

## Role a oprávnění

| Akce | Správce skladu | Kontrolor |
| --- | --- | --- |
| Prohlížení přehledů a tabulek | ano | ano |
| Příjem a výdej materiálu | ano | ne |
| Storno příjmu nebo výdeje | ano | ne |
| Přidávání materiálů, staveb, dělníků | ano | ne |
| Správa uživatelů | ano | ne |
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

## Kde jsou data a jak je zálohovat

- Všechna data jsou v souboru **`data/sklad.db`** (SQLite).
- Zálohu pořídíte zkopírováním celé složky `data/` při zastaveném serveru.
- Obnovení provedete nahrazením složky `data/` zálohou.
- Smazáním složky `data/` při zastaveném serveru vrátíte aplikaci do stavu
  s ukázkovými daty (pozor, nevratné).
- Aplikace je umístěná ve složce OneDrive. Pro ostrý provoz doporučuji složku
  mimo synchronizaci (nebo synchronizaci během práce pozastavit), aby sync
  nezasahoval do souborů SQLite.

## Struktura projektu

```
server.js          HTTP server, API, přihlašování a oprávnění
db.js              databáze SQLite, tabulky (včetně storna), ukázková data
public/
  index.html       vstupní stránka
  styles.css       vzhled aplikace
  app.js           přihlášení, navigace, sdílené komponenty
  pages-ops.js     přehled, příjem, výdej, historie pohybů
  pages-admin.js   materiály, stavby, dělníci, uživatelé
data/
  sklad.db         databáze (vytvoří se při prvním spuštění)
start.bat          pohodlné spuštění ve Windows
```

## Technické poznámky

- Server používá pouze vestavěné moduly Node.js (`node:http`, `node:sqlite`,
  `node:crypto`), proto nejsou potřeba žádné balíčky.
- Node.js 22 zobrazuje u SQLite hlášku `ExperimentalWarning`; na funkci
  aplikace to nemá vliv.
- Výchozí adresa je `127.0.0.1:3000` (přístup pouze z tohoto počítače).
  Port lze změnit proměnnou prostředí `PORT`, rozhraní proměnnou `HOST`
  (např. `HOST=0.0.0.0` pro přístup z jiných zařízení v síti).
- Přihlašovací relace je uložená v HttpOnly cookie a platí 7 dní.
- Hesla jsou v databázi uložená jako hash (scrypt), nikoli v otevřené podobě.

### Pro ostrý provoz

- Změňte výchozí hesla a vytvořte si vlastní uživatele.
- Pokud aplikace poběží mimo tento počítač, použijte HTTPS (např. reverzní
  proxy) a silná hesla.
- Zálohujte složku `data/` a udržujte Node.js aktuální.
