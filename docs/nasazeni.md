# Nasazení

[Počítač a flashka](#počítač-a-flashka) · [Rozdání lidem ve firmě](#rozdání-lidem-ve-firmě) · [Server přes Docker](#server-přes-docker) · [HTTPS a přihlášení](#https-a-přihlášení) · [Hlídaná složka](#hlídaná-složka) · [Kubernetes](#kubernetes) · [Linux bez Dockeru](#linux-bez-dockeru) · [Server bez internetu](#server-bez-internetu) · [Provoz](#provoz)

## Co si vybrat

| Potřebuji | Řešení |
| --- | --- |
| Anonymizovat občas, na svém počítači | [Soubor anonyz.html](#počítač-a-flashka) |
| Stejné nastavení pro desítky lidí bez serveru | [Kopie aplikace s nastavením](#rozdání-lidem-ve-firmě) |
| Jednu adresu pro celou firmu | [Docker](#server-přes-docker) s [HTTPS](#https-a-přihlášení) |
| Zapojit anonymizaci do spisovky nebo jiného systému | [API](api.md) |
| Zpracovat najednou stovky souborů | [Příkazová řádka](#hromadné-zpracování) nebo [hlídaná složka](#hlídaná-složka) |

V prvních třech případech dokument neopustí prohlížeč. Na váš server se posílá jen přes API.

## Počítač a flashka

Stáhněte `anonyz-0.3.0.zip` z [poslední verze](https://github.com/souky-byte/anonyz/releases/latest), rozbalte ho a otevřete `anonyz.html`. Skript `instalovat-windows.cmd` nebo `instalovat-linux-macos.sh` ho zkopíruje do počítače, práva správce nepotřebuje.

Stačí Chrome, Edge, Firefox nebo Safari z posledních dvou let. Na dokumenty o stovkách stran počítejte s 8 GB paměti.

## Rozdání lidem ve firmě

1. V aplikaci otevřete **Nastavení**. Doplňte slovník, vlastní vzory a to, co se má skrývat.
2. V části **Pro správce ve firmě** napište název organizace a pokyny. Když lidé nemají nastavení měnit, zamkněte ho.
3. Zvolte **Vytvořit kopii aplikace s nastavením**.

Vznikne nový `anonyz.html`, který se otevře rovnou s vaším nastavením. Rozešlete ho, dejte na sdílený disk nebo přes správu počítačů (Intune, GPO) nakopírujte na plochu.

Slovník je v souboru čitelný. Když obsahuje jména klientů, zacházejte s kopií jako s důvěrným dokumentem. Zámek brání změně omylem, ne člověku, který soubor sám upraví.

## Server přes Docker

```sh
git clone https://github.com/souky-byte/anonyz.git && cd anonyz
cp .env.vzor .env
docker compose up -d --build
```

Aplikace běží na http://127.0.0.1:8080. Potřebuje 2 jádra a 2 GB paměti, pohodlně 4 a 4. Internet je nutný jen při sestavení.

### Společné nastavení

Nastavte si aplikaci v prohlížeči, zvolte **Uložit do souboru** a soubor dejte na server do složky `nastaveni`. Do `.env` přidejte:

```sh
ANONYZ_SETTINGS=/nastaveni/anonyz-nastaveni.json
```

Po `docker compose up -d` platí pro všechny, kdo aplikaci otevřou, pro API i pro hlídanou složku. Příklad souboru je v [nasazeni/anonyz-nastaveni.json](../nasazeni/anonyz-nastaveni.json). Překlep v něm server nepustí dál a při startu ho vypíše.

### Proměnné

| Proměnná | Výchozí | Význam |
| --- | --- | --- |
| `ANONYZ_ADRESA`, `ANONYZ_PORT` | `127.0.0.1`, `8080` | Kde je aplikace dostupná |
| `ANONYZ_API_KEY` | prázdná | Klíč k API, aspoň 24 znaků. Bez něj je API vypnuté. |
| `ANONYZ_API_KEY_FILE` | | Totéž ze souboru, co řádek, to klíč |
| `ANONYZ_SETTINGS` | | Soubor se společným nastavením |
| `ANONYZ_TLS_CERT`, `ANONYZ_TLS_KEY` | | Certifikát a klíč, zapnou HTTPS |
| `ANONYZ_JOBS` | `2` | Kolik dokumentů se přes API zpracuje najednou. Na každý počítejte 1 GB paměti. |
| `ANONYZ_THREADS` | až 4 | Vlákna modelu. V kontejneru s omezeným procesorem nastavte ručně. |
| `ANONYZ_QUEUE` | `20` | Kolik dalších dokumentů smí čekat |
| `ANONYZ_TIMEOUT` | `300` | Limit na dokument ve vteřinách |
| `ANONYZ_LOG` | | `json` zapne strojově čitelný log |
| `ANONYZ_METRICS` | | `1` zapne metriky na `/metrics` |

Cesty jsou uvnitř kontejneru, kde se složka `nastaveni` jmenuje `/nastaveni`.

## HTTPS a přihlášení

Anonyz sám uživatele nepřihlašuje. Ve vnitřní síti ho dejte za proxy, kterou už máte, nebo použijte připravené Caddy:

```sh
docker run --rm caddy:2-alpine caddy hash-password --plaintext 'vaše heslo'
```

```sh
# .env
ANONYZ_ADRESA=192.168.1.10
ANONYZ_DOMENA=anonyz.firma.local
ANONYZ_JMENO=urad
ANONYZ_HESLO_OTISK='$2a$14$…'
```

```sh
docker compose -f compose.yaml -f nasazeni/https/compose.yaml up -d
```

Apostrofy kolem otisku nechte, jinak Docker znaky `$` změní. Caddy si vydá vlastní certifikát, proto do počítačů rozdejte jeho kořen (`docker compose cp proxy:/data/caddy/pki/authorities/local/root.crt .`). S firemním certifikátem dejte soubory do složky `nastaveni` a do `.env` napište `ANONYZ_CERTIFIKAT="/nastaveni/server.crt /nastaveni/server.key"`.

Přihlášení jednou firemní identitou (Entra ID, Keycloak) dodá vaše proxy, třeba oauth2-proxy. Cestu `/api/` z něj vyjměte, má vlastní klíče.

**HTTPS bez proxy:** nastavte `ANONYZ_TLS_CERT` a `ANONYZ_TLS_KEY`. Klíč musí umět přečíst uživatel 1000.

Bez HTTPS funguje všechno kromě ochrany heslem. Prohlížeč šifruje jen na zabezpečené stránce.

## Hromadné zpracování

```sh
docker run --rm --network none -v "$PWD/spisy:/data" --user "$(id -u):$(id -g)" anonyz:0.3.0 \
  anonyz /data/vstup --vystup /data/vystup --ke-kontrole /data/ke-kontrole --protokol /data/protokol.csv
```

Projde i podsložky, originály nemění. Dokumenty s nejistými nálezy uloží zvlášť do `ke-kontrole`. Výchozí je černý pruh, volby vypíše `anonyz --napoveda`. Pro společné nastavení přidejte `--nastaveni /data/anonyz-nastaveni.json`.

Protokol obsahuje původní názvy souborů, nezveřejňujte ho. S volbou `--nazvy puvodni` zmizí z názvu souboru a složky jen jména, která se skryla v daném dokumentu. Když jméno ze složky v některém dokumentu není, složka u něj zůstane čitelná. Pro zveřejnění proto nechte výchozí obecné názvy.

## Hlídaná složka

Co do ní kdo uloží, to se zpracuje. Hodí se pro skener nebo sdílený disk.

```sh
mkdir -p data/vstup
docker compose --profile slozka up -d slozka
```

| Složka | Obsah |
| --- | --- |
| `data/vstup` | sem se ukládají dokumenty |
| `data/vystup` | hotové kopie |
| `data/ke-kontrole` | kopie s nejistými nálezy, má je projít člověk |
| `data/hotovo` | zpracované originály, chybné v podsložce `nezpracovane` |

Údaje se zakryjí černým pruhem, nebo popiskem, když ho určuje společné nastavení.

Jinou složku nastaví `ANONYZ_SLOZKA`, uživatele `ANONYZ_UZIVATEL` (zjistíte příkazem `id`, u rootless Dockeru `0:0`). Originály ve složce `hotovo` mažte podle svých lhůt, Anonyz to nedělá.

## Kubernetes

Vzor je v [nasazeni/kubernetes.yaml](../nasazeni/kubernetes.yaml): dvě kopie, klíče v Secret, nastavení v ConfigMap a zákaz spojení ven. Doplňte adresu obrazu, klíč a jméno serveru. Zákaz spojení platí jen se síťovým doplňkem, který umí NetworkPolicy.

## Linux bez Dockeru

Potřebujete Node.js 22 nebo novější a systemd 250 nebo novější.

```sh
git clone https://github.com/souky-byte/anonyz.git && cd anonyz
npm ci --ignore-scripts && npm run vendor && npm run build && npm prune --omit=dev --ignore-scripts
sudo mkdir -p /opt/anonyz /etc/anonyz
sudo cp -r dist node_modules package.json LICENSE NOTICE THIRD_PARTY_LICENSES.txt /opt/anonyz/
echo "spisovka:$(openssl rand -hex 24)" | sudo tee /etc/anonyz/klice && sudo chmod 600 /etc/anonyz/klice
sudo cp nasazeni/anonyz.service /etc/systemd/system/
sudo systemctl enable --now anonyz
```

Další proměnné patří do `/etc/anonyz/anonyz.env`. Příkazová řádka je `node /opt/anonyz/dist/server/cli.js`.

## Server bez internetu

Stáhněte `anonyz-0.3.0-docker.tar.gz` z [poslední verze](https://github.com/souky-byte/anonyz/releases/latest), nebo ho sestavte na počítači s internetem:

```sh
docker compose build && docker save anonyz:0.3.0 | gzip > anonyz-0.3.0-docker.tar.gz
```

Na server přeneste tento soubor, `compose.yaml`, `.env` a složku `nastaveni`:

```sh
docker load < anonyz-0.3.0-docker.tar.gz && docker compose up -d --no-build
```

## Provoz

- **Stav:** `/health` říká, že server běží, `/ready`, že má načtený model a přijímá práci.
- **Log:** čas, operace, výsledek, jméno klíče, typ a velikost souboru, počty nálezů. Nikdy obsah, název souboru ani adresu klienta.
- **Metriky:** `/metrics` ve formátu Prometheus. Nemají heslo, ven je nepouštějte.
- **Zálohy:** server nic neukládá. Zálohujte jen `.env` a `nastaveni`. Převodní klíče má ten, kdo si je stáhl.
- **Aktualizace:** `git pull && docker compose up -d --build`. Rozdělané dokumenty server před vypnutím dokončí. Změny popisuje [CHANGELOG](../CHANGELOG.md).
- **Výměna klíče k API:** přidejte nový vedle starého, přepněte systémy a starý smažte.
- **Výkon:** strana textu trvá kolem vteřiny, sken 5 až 10 vteřin. Víc zvládne větší `ANONYZ_THREADS`, nebo další kopie serveru za proxy.
