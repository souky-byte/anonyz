<img src="assets/logo.svg" width="64" height="64" alt="">

# Anonyz

[![Testy](https://github.com/souky-byte/anonyz/actions/workflows/test.yml/badge.svg)](https://github.com/souky-byte/anonyz/actions/workflows/test.yml)

*Offline anonymization of Czech and Slovak documents. [English summary](#english) below.*

Najde v dokumentu osobní údaje, nechá vás je zkontrolovat a uloží kopii bez nich. Běží jen u vás: v prohlížeči bez internetu, z flashky, nebo na firemním serveru s API.

![Kontrola smlouvy: nalezené údaje jsou barevně vyznačené](docs/kontrola.png)

- **Formáty:** PDF, Word (.docx), Excel (.xlsx), text, sken a fotka. Nejvýš 50 MB na soubor.
- **Co hledá:** jména i skloňovaná, adresy, rodná čísla, data narození, telefony, e-maily, účty, karty, doklady, SPZ, datové schránky, hesla a další. Zaměřuje se na češtinu a slovenštinu.
- **Čím údaje nahradí:** značkou jako `[OSOBA_4829]`, kterou jde později vrátit zpět, nebo černým pruhem.
- **Licence:** Apache 2.0. Použít ho může kdokoli, i komerčně.

> Žádný program nenajde všechno. Dokument před zveřejněním vždy projděte. Anonyz nenahrazuje právní posouzení podle GDPR.

**Obsah:** [Jak se používá](#jak-se-používá) · [Počítač a flashka](#na-počítači-nebo-z-flashky) · [Docker](#ve-firmě-přes-docker) · [API](#api) · [Bezpečnost](#proč-data-neodejdou) · [Omezení](#co-neumí) · [Vývoj](#vývoj)

## Jak se používá

1. Vyberte dokumenty nebo je přetáhněte do okna. Můžete také vložit text.
2. Projděte, co se skryje. Každý druh údaje má svou barvu, žlutou má to, čím si program není jistý. Na nejisté údaje se vás zeptá jeden po druhém.
3. Co chybí, označte myší. Na stránce PDF přetáhněte přes podpis nebo razítko.
4. Podívejte se na záložku Výsledek a uložte kopii. Původní soubor se nemění.

Text se značkami můžete poslat třeba do ChatGPT. Když si uložíte i převodní klíč, záložka **Vrátit údaje** doplní do odpovědi skutečná jména.

![Aplikace se ptá na nejisté údaje](docs/nejiste.png)

## Na počítači nebo z flashky

Přenosný balíček `anonyz-0.1.0.zip` vytvoří příkazy z části [Vývoj](#vývoj). Rozbalte ho na flashku nebo do počítače a otevřete `anonyz.html`. Nic víc není potřeba ve Windows, macOS ani Linuxu. Stačí aktuální Chrome, Edge, Firefox nebo Safari.

Skript `instalovat-windows.cmd` nebo `instalovat-linux-macos.sh` zkopíruje aplikaci do počítače. Ve Windows a Linuxu přidá i položku do nabídky. Práva správce nepotřebuje.

## Ve firmě přes Docker

```sh
git clone https://github.com/souky-byte/anonyz.git && cd anonyz
docker compose up -d --build
```

Aplikace poběží na http://127.0.0.1:8080. Internet potřebuje jen sestavení. Na server bez internetu obraz přenesete přes `docker save anonyz:0.1.0` a `docker load`.

Ostatním ve firmě ho zpřístupníte proměnnou `ANONYZ_ADRESA` s adresou serveru ve vnitřní síti. Před něj patří firemní reverzní proxy s HTTPS, případně s přihlášením. Anonyz sám uživatele nepřihlašuje.

| Proměnná | Výchozí | Význam |
| --- | --- | --- |
| `ANONYZ_ADRESA`, `ANONYZ_PORT` | `127.0.0.1`, `8080` | Kde je aplikace dostupná (compose) |
| `ANONYZ_API_KEY` | prázdná | Klíč k API, aspoň 24 znaků. Víc klíčů oddělte čárkou. |
| `ANONYZ_API_KEY_FILE` | | Totéž ze souboru, třeba z Docker secrets |
| `ANONYZ_JOBS` | `2` | Kolik dokumentů se přes API zpracuje najednou |
| `ANONYZ_THREADS` | až 4 | Vlákna modelu |
| `ANONYZ_TIMEOUT` | `300` | Limit na dokument ve vteřinách |

`ANONYZ_API_KEY_FILE`, `ANONYZ_THREADS` a `ANONYZ_TIMEOUT` doplňte do `environment` v `compose.yaml`.

## API

API se zapne nastavením klíče:

```sh
export ANONYZ_API_KEY=$(openssl rand -hex 24)
docker compose up -d
```

Text:

```sh
curl http://127.0.0.1:8080/api/v1/anonymize \
  -H "Authorization: Bearer $ANONYZ_API_KEY" -H "Content-Type: application/json" \
  -d '{"text": "Smlouvu podepsala Jana Nováková, tel. 777 123 456."}'
```

```json
{
  "text": "Smlouvu podepsala [OSOBA_9349], tel. [TELEFON_2536].",
  "findings": [
    { "type": "OSOBA", "replacement": "[OSOBA_9349]", "count": 1, "certain": true },
    { "type": "TELEFON", "replacement": "[TELEFON_2536]", "count": 1, "certain": true }
  ],
  "key": { "format": "anonyz-klic", "verze": 1, "znacky": { "[OSOBA_9349]": "Jana Nováková", "[TELEFON_2536]": "777 123 456" } },
  "warnings": []
}
```

Soubor vrátí ve stejném formátu:

```sh
curl http://127.0.0.1:8080/api/v1/anonymize -H "Authorization: Bearer $ANONYZ_API_KEY" \
  -F file=@smlouva.pdf -F 'options={"style": "bar", "hide": ["Projekt Leden"]}' \
  | jq -r .file.base64 | base64 -d > smlouva-anonymni.pdf
```

`POST /api/v1/restore` vrátí údaje na místo značek: pošlete `text` (nebo soubor .docx) a dřívější `key` v `options.key`. Úplný popis pro generátory klientů je na `/api/v1/openapi.json`.

- `certain: false` znamená nejistý nález. Skryje se také, ale stojí za kontrolu člověkem.
- `key` obsahuje skutečné údaje. Ukládejte ho odděleně od výstupu a nikam ho neposílejte.
- Když dokument nejde spolehlivě vyčistit, API vrátí chybu 422 a žádný soubor.

## Proč data neodejdou

- **Aplikace v prohlížeči** má model, OCR i písma uvnitř jediného souboru. Hlavička Content-Security-Policy zakazuje prohlížeči jakékoli spojení, i s vlastním serverem. Dokument se tedy na server neposílá ani při nasazení v Dockeru.
- **Přes API** se dokument posílá na váš server. Ten ho drží jen v paměti, každý zpracuje v samostatném vlákně a do logu píše jen čas a výsledek.
- **Kontejner** se nedostane do internetu, běží bez práv správce a se souborovým systémem jen pro čtení. Zákaz cesty ven zajišťuje síť `bez-internetu` v `compose.yaml`. Při nasazení jinak, třeba v Kubernetes, ho nastavte znovu.
- **Hotový soubor** se před vydáním znovu přečte. Když v něm zůstal skrytý údaj, soubor se nevydá.

Ověříte to sami: odpojte internet, nebo sledujte záložku Síť v nástrojích prohlížeče. Rozšíření prohlížeče ale mohou číst každou stránku, na citlivé dokumenty proto použijte anonymní okno.

## Co neumí

- Nepozná podpisy, razítka, obličeje ani ručně psaný text. V PDF a skenu je zakryjte tažením myši. Přes API to nejde.
- Obrázky ve Wordu a Excelu neprohledává, ve výchozím nastavení je proto odstraní.
- V Excelu neprohledává krátká čísla v buňkách. Zůstanou čitelná.
- Nečte .doc, .xls, .odt ani .rtf. Uložte je jako .docx nebo .xlsx.
- Dlouhý dokument chvíli trvá: 100 tisíc znaků (asi 40 stran) zhruba půl minuty na 12 jádrech.

## Vývoj

Potřebujete Node.js 22 nebo novější.

```sh
npm ci --ignore-scripts
npm run vendor      # stáhne model a češtinu pro OCR, ověří otisky
npm run package     # dist/anonyz.html, dist/server a zip na flashku
npm run test:files  # vyrobí zkušební dokumenty (potřebuje: npx playwright install chromium)
npm test            # úspěšnost detekce
npm run test:api
node test/e2e.mjs firefox
```

Stejný zdroj dá vždy stejný `anonyz.html`, takže otisk vydání si může kdokoli ověřit.

Anonyz stojí na modelu [newmean-pii-large](https://huggingface.co/newmean-ai/pii-large), knihovně DocCloak.Core, PDF.js a Tesseractu. Inspirací byl nástroj na [rozpoctovaskladba.cz/anonymizace](https://rozpoctovaskladba.cz/anonymizace/), jeho kód tu ale není.

## Licence

[Apache License 2.0](LICENSE). Licence použitých součástí jsou v [THIRD_PARTY_LICENSES.txt](THIRD_PARTY_LICENSES.txt).

## English

Anonyz finds personal data in Czech and Slovak documents, lets you review it, and saves a copy without it. It reads PDF, DOCX, XLSX, plain text, scans and photos.

- **Desktop or USB stick:** one HTML file with the model, OCR and fonts inside. It opens from disk in a current browser, and its Content-Security-Policy blocks all network access.
- **Company server:** `docker compose up -d --build` serves the same page. Set `ANONYZ_API_KEY` to enable the REST API, described at `/api/v1/openapi.json`. Documents stay in memory and the container has no route to the internet.
- **Output:** reversible tokens such as `[OSOBA_4829]`, or black bars.

The interface is in Czech. No tool finds everything, so always review a document before you publish it.
