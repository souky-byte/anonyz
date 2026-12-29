<img src="assets/logo.svg" width="64" height="64" alt="">

# Anonyz

[![Testy](https://github.com/souky-byte/anonyz/actions/workflows/test.yml/badge.svg)](https://github.com/souky-byte/anonyz/actions/workflows/test.yml)

*Offline anonymization of Czech and Slovak documents. [English summary](#english) below.*

Najde v dokumentu osobní údaje, nechá vás je zkontrolovat a uloží kopii bez nich. Běží jen u vás: v prohlížeči bez internetu, z flashky, nebo na firemním serveru s API.

![Kontrola smlouvy: nalezené údaje jsou barevně vyznačené](docs/kontrola.png)

- **Formáty:** PDF, Word (.docx, .doc, .rtf), Excel (.xlsx), PowerPoint (.pptx), OpenDocument (.odt, .ods), e-mail (.eml), HTML, text, CSV, sken a fotka. Nejvýš 50 MB na soubor.
- **Co hledá:** jména i skloňovaná, adresy, rodná čísla, data narození, telefony, e-maily, účty, karty, doklady, SPZ, datové schránky, hesla a další. Zaměřuje se na češtinu a slovenštinu.
- **Čím údaje nahradí:** značkou jako `[OSOBA_4829]`, kterou jde později vrátit zpět, popiskem `[jméno]`, nebo černým pruhem.
- **Licence:** Apache 2.0. Použít ho může kdokoli, i komerčně.

> Žádný program nenajde všechno. Dokument před zveřejněním vždy projděte. Anonyz nenahrazuje právní posouzení podle GDPR.

**Obsah:** [Jak se používá](#jak-se-používá) · [Nastavení](#nastavení) · [Počítač a flashka](#na-počítači-nebo-z-flashky) · [Firma](#ve-firmě) · [API](#api) · [Bezpečnost](#proč-data-neodejdou) · [Omezení](#co-neumí) · [Vývoj](#vývoj)

## Jak se používá

1. Vyberte dokumenty nebo je přetáhněte do okna. Můžete také vložit text.
2. Projděte, co se skryje. Každý druh údaje má svou barvu, žlutou má to, čím si program není jistý. Na nejisté údaje se vás zeptá jeden po druhém.
3. Co chybí, označte myší. Na stránce PDF přetáhněte přes podpis nebo razítko. Celou stranu jde zakrýt nebo vynechat.
4. Podívejte se na záložku Výsledek a uložte kopii. Původní soubor se nemění.

Velký dokument nemusíte dokončit najednou. Rozdělanou práci uložíte do souboru, i s heslem, a později ho zase otevřete.

Text se značkami můžete poslat třeba do ChatGPT. Když si uložíte i převodní klíč (nejlépe s heslem), záložka **Vrátit údaje** doplní do odpovědi skutečná jména.

![Aplikace se ptá na nejisté údaje](docs/nejiste.png)

## Nastavení

V záložce **Nastavení** si aplikaci přizpůsobíte:

- slova, která se skryjí vždy, a slova, která zůstanou čitelná
- vlastní vzory, třeba `ZAM-#####` pro osobní číslo zaměstnance
- druhy údajů, včetně částek, dat, firem a IČO, které se jinak neskrývají
- výchozí způsob nahrazení a názvy souborů

Nastavení uložíte do souboru, do prohlížeče, nebo přímo do nové kopie aplikace pro kolegy.

![Nastavení aplikace](docs/nastaveni.png)

## Na počítači nebo z flashky

**[Stáhněte poslední verzi](https://github.com/souky-byte/anonyz/releases/latest)** (soubor `anonyz-0.2.0.zip`), rozbalte ho na flashku nebo do počítače a otevřete `anonyz.html`. Nic víc není potřeba ve Windows, macOS ani Linuxu. Stačí aktuální Chrome, Edge, Firefox nebo Safari.

Skript `instalovat-windows.cmd` nebo `instalovat-linux-macos.sh` zkopíruje aplikaci do počítače. Ve Windows a Linuxu přidá i položku do nabídky. Práva správce nepotřebuje.

## Ve firmě

```sh
git clone https://github.com/souky-byte/anonyz.git && cd anonyz
docker compose up -d --build
```

Aplikace poběží na http://127.0.0.1:8080. Internet potřebuje jen sestavení. Hotový obraz bez sestavování je u [poslední verze](https://github.com/souky-byte/anonyz/releases/latest): stáhněte `anonyz-0.2.0-docker.tar.gz`, pusťte `docker load < anonyz-0.2.0-docker.tar.gz` a `docker compose up -d --no-build`. Návody:

- **[Nasazení](docs/nasazeni.md):** společné nastavení, HTTPS s přihlášením, Kubernetes, Linux bez Dockeru, server bez internetu, provoz
- **[API](docs/api.md):** příklady pro curl, Python, JavaScript a C#
- **[Podklady k ochraně osobních údajů](docs/gdpr.md):** kde data jsou, co je v logu, doporučený postup

### Stovky souborů najednou

Příkazová řádka projde celou složku:

```sh
docker run --rm --network none -v "$PWD:/data" --user "$(id -u):$(id -g)" anonyz:0.2.0 \
  anonyz /data/spisy --vystup /data/anonymni --ke-kontrole /data/ke-kontrole
```

Nebo nechte běžet [hlídanou složku](docs/nasazeni.md#hlídaná-složka). Co do ní uložíte, to se zpracuje samo.

## API

```sh
echo "ANONYZ_API_KEY=$(openssl rand -hex 24)" >> .env && . ./.env
docker compose up -d
curl http://127.0.0.1:8080/api/v1/anonymize \
  -H "Authorization: Bearer $ANONYZ_API_KEY" -H "Content-Type: application/json" \
  -d '{"text": "Smlouvu podepsala Jana Nováková, tel. 777 123 456."}'
```

Soubor vrátí ve stejném formátu:

```sh
curl "http://127.0.0.1:8080/api/v1/anonymize?download=1" -H "Authorization: Bearer $ANONYZ_API_KEY" \
  -F file=@smlouva.pdf -F 'options={"style": "bar"}' -o smlouva-anonymni.pdf
```

API umí údaje také jen najít nebo je vrátit na místo značek. Všechny volby a chyby popisuje [dokumentace API](docs/api.md).

## Proč data neodejdou

- **Aplikace v prohlížeči** má model, OCR i písma uvnitř jediného souboru. Hlavička Content-Security-Policy zakazuje prohlížeči jakékoli spojení, i s vlastním serverem. Dokument se tedy na server neposílá ani při nasazení v Dockeru.
- **Přes API** se dokument posílá na váš server. Ten ho drží jen v paměti, každý zpracuje v samostatném vlákně a do logu píše jen čas, výsledek, jméno klíče, typ a velikost souboru a počty nálezů.
- **Kontejner** se nedostane do internetu, běží bez práv správce a se souborovým systémem jen pro čtení. Zákaz cesty ven zajišťuje síť `bez-internetu` v `compose.yaml`. Při nasazení jinak, třeba v Kubernetes, ho nastavte znovu.
- **Hotový soubor** se před vydáním znovu přečte. Když v něm zůstal skrytý údaj, soubor se nevydá.

Ověříte to sami: odpojte internet, nebo sledujte záložku Síť v nástrojích prohlížeče. Rozšíření prohlížeče ale mohou číst každou stránku, na citlivé dokumenty proto použijte anonymní okno.

## Co neumí

- Nepozná podpisy, razítka, obličeje ani ručně psaný text. V PDF a skenu je zakryjte tažením myši. Přes API to nejde.
- Obrázky v kancelářských souborech neprohledává, ve výchozím nastavení je proto odstraní.
- V tabulkách neprohledává krátká čísla v buňkách. Skryjete je volbou, která odstraní všechna čísla.
- Soubory .doc a .rtf uloží jako .docx bez obrázků a složitějšího formátování.
- Čísla smluv a faktur a většinu spisových značek nechá čitelné. Když mají zmizet, přidejte pro ně v nastavení vlastní vzor.
- Nečte .xls, .ppt ani .msg. Uložte je v novějším formátu.
- Dlouhý dokument chvíli trvá: 100 tisíc znaků (asi 40 stran) zhruba půl minuty na 12 jádrech.

## Vývoj

Potřebujete Node.js 22 nebo novější.

```sh
npm ci --ignore-scripts
npm run vendor      # stáhne model a češtinu pro OCR, ověří otisky
npm run package     # dist/anonyz.html, dist/server a zip na flashku
npm run test:files  # vyrobí zkušební dokumenty (potřebuje: npx playwright install chromium)
npm test            # úspěšnost detekce
npm run test:api    # také test:cli, test:office a test:e2e
```

Jak přispět, popisuje [CONTRIBUTING](CONTRIBUTING.md), bezpečnostní chyby [SECURITY](SECURITY.md) a novinky [CHANGELOG](CHANGELOG.md).

Stejný zdroj dá vždy stejný `anonyz.html`, takže otisk vydání si může kdokoli ověřit.

Anonyz stojí na modelu [newmean-pii-large](https://huggingface.co/newmean-ai/pii-large), knihovně DocCloak.Core, PDF.js a Tesseractu. Inspirací byl nástroj na [rozpoctovaskladba.cz/anonymizace](https://rozpoctovaskladba.cz/anonymizace/), jeho kód tu ale není.

## Licence

[Apache License 2.0](LICENSE). Licence použitých součástí jsou v [THIRD_PARTY_LICENSES.txt](THIRD_PARTY_LICENSES.txt).

## English

Anonyz finds personal data in Czech and Slovak documents, lets you review it, and saves a copy without it. It reads PDF, DOCX, DOC, RTF, XLSX, PPTX, ODT, ODS, EML, HTML, plain text, scans and photos.

- **Desktop or USB stick:** [download the latest release](https://github.com/souky-byte/anonyz/releases/latest), one HTML file with the model, OCR and fonts inside. It opens from disk in a current browser, and its Content-Security-Policy blocks all network access.
- **Company server:** `docker compose up -d --build` serves the same page. Set `ANONYZ_API_KEY` to enable the REST API, described at `/api/v1/openapi.json`. Documents stay in memory and the container has no route to the internet.
- **Batch work:** a command line tool and a watched folder, both in the same Docker image.
- **Your own rules:** word lists, patterns and data types, shared across the company by one settings file.
- **Output:** reversible tokens such as `[OSOBA_4829]`, plain labels, or black bars.

The interface is in Czech. No tool finds everything, so always review a document before you publish it.
