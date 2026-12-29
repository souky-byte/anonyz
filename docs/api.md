# API

Zapne se nastavením klíče (`openssl rand -hex 24`) v `ANONYZ_API_KEY`. Klíče můžete pojmenovat, například `ucetni:KLIC1,spisovka:KLIC2`. Jméno pak uvidíte v logu.

Úplný popis pro generátory klientů vydává server na `/api/v1/openapi.json`.

| Adresa | Co dělá |
| --- | --- |
| `POST /api/v1/anonymize` | Skryje údaje v textu nebo v souboru |
| `POST /api/v1/detect` | Jen je najde a vrátí jejich pozice |
| `POST /api/v1/restore` | Vrátí skutečné údaje na místo značek |

## Text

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
  "warnings": [],
  "readable": 0
}
```

- `certain: false` je nejistý nález. Skryje se také, ale má ho vidět člověk.
- `key` obsahuje skutečné údaje. Ukládejte ho odděleně od výstupu.
- `readable` je počet údajů, které zůstaly čitelné kvůli výjimce.

## Soubor

S `download=1` přijde rovnou soubor. Jde to jen se stylem `bar` nebo `label`, protože převodní klíč by se ztratil.

```sh
curl "http://127.0.0.1:8080/api/v1/anonymize?download=1" -H "Authorization: Bearer $ANONYZ_API_KEY" \
  -F file=@smlouva.pdf -F 'options={"style": "bar", "hide": ["Projekt Leden"]}' -o smlouva-anonymni.pdf
```

Hlavička `X-Anonyz-Uncertain` říká, kolik nálezů bylo nejistých. Bez `download` je soubor v JSON v poli `file.base64`.

**Python**

```python
import base64, json, requests

with open("smlouva.docx", "rb") as f:
    r = requests.post(
        "http://127.0.0.1:8080/api/v1/anonymize",
        headers={"Authorization": f"Bearer {KLIC}"},
        files={"file": f},
        data={"options": json.dumps({"style": "token"})},
        timeout=310,
    )
r.raise_for_status()
vysledek = r.json()
with open(vysledek["file"]["name"], "wb") as f:
    f.write(base64.b64decode(vysledek["file"]["base64"]))
nejiste = [n for n in vysledek["findings"] if not n["certain"]]
```

**JavaScript**

```js
const form = new FormData();
form.set('file', soubor, 'smlouva.docx');
form.set('options', JSON.stringify({ style: 'label' }));
const r = await fetch('http://127.0.0.1:8080/api/v1/anonymize?download=1', {
  method: 'POST', headers: { Authorization: `Bearer ${klic}` }, body: form,
});
if (!r.ok) throw new Error((await r.json()).error.message);
const hotovo = await r.blob();
```

**C#**

```csharp
using var form = new MultipartFormDataContent();
form.Add(new StreamContent(File.OpenRead("smlouva.docx")), "file", "smlouva.docx");
form.Add(new StringContent("{\"style\":\"bar\"}"), "options");
http.DefaultRequestHeaders.Authorization = new("Bearer", klic);
var r = await http.PostAsync("http://127.0.0.1:8080/api/v1/anonymize?download=1", form);
r.EnsureSuccessStatusCode();
await File.WriteAllBytesAsync("smlouva-anonymni.docx", await r.Content.ReadAsByteArrayAsync());
```

API nevolejte přímo z prohlížeče. Server záměrně nepovoluje cizí stránky a klíč by v nich byl vidět.

## Volby

| Pole v `options` | Hodnota |
| --- | --- |
| `style` | `token` značka, `label` popisek jako `[jméno]`, `bar` černý pruh |
| `types` | druhy údajů, které se mají skrýt, viz níž |
| `hide`, `keep` | výrazy, které se skryjí vždy, a které nikdy |
| `patterns` | vlastní vzory: `[{"name": "Zaměstnanec", "pattern": "ZAM-#####"}]` |
| `output` | `same` stejný formát, `text` jen text |
| `keepImages` | ponechat obrázky v kancelářských souborech |
| `removeNumbers` | odstranit z tabulek všechna čísla, data a vzorce |
| `fileName` | `generic` nebo `original` (původní název bez jmen) |
| `key`, `keyPassword` | dřívější klíč: stejný člověk dostane stejnou značku |
| `password` | heslo k PDF |

Co neuvedete, to se vezme ze [společného nastavení serveru](nasazeni.md#společné-nastavení). Výrazy a vzory se s ním sčítají. Když ho správce zamkl, server odmítne `types`, `keep`, `style`, `keepImages`, `removeNumbers` i `fileName` s kódem `locked`.

Druhy: `OSOBA`, `ADRESA`, `NAROZENI`, `RC`, `TELEFON`, `EMAIL`, `UCET`, `KARTA`, `DIC`, `DOKLAD`, `ID`, `DS`, `SPZ`, `SIT`, `PROFIL`, `TAJNE`, `JINE`. Jen na vyžádání `FIRMA`, `ICO`, `CASTKA`, `DATUM`.

## Dokument pro ChatGPT a zpět

1. `anonymize` se stylem `token`. Uložte si `key`, ven pošlete jen text.
2. Odpověď od AI pošlete do `restore` a klíč přidejte do `options.key`.

```sh
curl http://127.0.0.1:8080/api/v1/restore -H "Authorization: Bearer $ANONYZ_API_KEY" -H "Content-Type: application/json" \
  -d '{"text": "Napište paní [OSOBA_9349].", "options": {"key": {"format": "anonyz-klic", "verze": 1, "znacky": {"[OSOBA_9349]": "Jana Nováková"}}}}'
```

Vrátí i pole `unknown` se značkami, které v klíči nejsou. Umí text a soubory `.docx`.

## Chyby

`{"error": {"code": "…", "message": "…"}}`

| Stav | Kód | Co s tím |
| --- | --- | --- |
| 400 | `bad-request` | Opravte požadavek. Neznámou volbu server neignoruje, aby se neskrylo míň, než čekáte. |
| 401 | `unauthorized` | Chybí platný klíč |
| 403 | `api-disabled`, `locked` | API je vypnuté, nebo volbu zakázal správce |
| 413 | `too-large` | Soubor je větší než 50 MB |
| 422 | `password`, `unprocessable` | Dokument je zamčený, poškozený, nebo ho nejde bezpečně vyčistit. Žádný soubor se nevydá. |
| 429 | `busy` | Plná fronta. Zkuste to znovu za dobu z hlavičky `Retry-After`. |
| 503 | `stopping` | Server se právě vypíná. Zkuste to znovu za dobu z hlavičky `Retry-After`. |
| 504 | `timeout` | Dokument se nestihl. Zvyšte `ANONYZ_TIMEOUT`, nebo ho rozdělte. |
