# Změny

## 0.3.0

**Opravené úniky.** Kdo používá 0.2.0, ať přejde na novou verzi:
- Uložená práce otevřená v kopii se zamčeným nastavením dřív obešla nový slovník a zůstala označená jako zkontrolovaná. Teď platí nynější nastavení a dokument se kontroluje znovu.
- „Odstranit všechna čísla“ nechávalo v Excelu a OpenDocument data, vzorce a buňky schované pod sloučenými. Volba teď platí i pro uložení jako text.
- Příkazová řádka s `--nazvy puvodni` nechávala v názvu složky jméno, které se v dokumentu skrylo.
- Když se v PDF nepodaří přečíst text z obrázku na straně, kde je i obyčejný text, Anonyz na to teď upozorní.

**Opravené chyby**
- Podobné, ale různé údaje (`a.1@firma.cz` a `a1@firma.cz`, 1.11. a 11.1., 1,50 a 150 Kč) dostaly stejnou značku a po vrácení se spletly.
- Dokument s více než 9 000 různými údaji jednoho druhu se zasekl.
- Anonymizovaný JSON zůstane platným JSON.
- Slovník si poradí i se 150 tisíci výskyty.
- Po „Začít znovu“ se rozdělané hledání zastaví a nový dokument nečeká.
- Kdo z fronty serveru odejde, uvolní místo dalším. Plná fronta odmítne dokument dřív, než ho celý přijme.
- `download=1` se značkami server odmítne hned, ne až po zpracování dokumentu. Při vypínání nepřijímá nové dokumenty.

**Rychlost**
- Krátký text přes API je hotový asi pětkrát rychleji (1,4 s → 0,25 s), vrácení údajů přes desetkrát.
- Hledání v dokumentu o 400 stranách trvá mimo model třetinu času. Dlouhé řádky mezer nebo znaků už ho nezdrží.
- Panel nálezů reaguje hned i u tabulek s tisíci údaji.
- Word a Excel s tisíci údaji se uloží o vteřiny dřív, závěrečná kontrola je projde najednou.
- Náhled PDF drží v paměti jen strany poblízku. Sto stran zabere kolem 0,5 GB místo 1,5 GB a víc.

Práci uloženou ve verzi 0.2.0 jde otevřít, dokumenty se v ní znovu prohledají. Opačně to nejde.

## 0.2.0

**Pro každého**
- Nastavení: slovník „vždy skrýt“ a „nikdy neskrývat“, vlastní vzory jako `ZAM-#####`, výchozí druhy údajů a způsob uložení.
- Nové formáty: PowerPoint, OpenDocument (.odt, .ods), .doc, .rtf, e-mail .eml a HTML. Text i ve starém kódování.
- Údaje jde nahradit popiskem `[jméno]`. Volitelně se skryjí částky, data, IČO a všechna čísla v tabulkách.
- PDF: zakrytí celé strany, vynechání strany, stejná plocha na všech stranách.
- Rozdělanou práci jde uložit a později v ní pokračovat. Krok zpět (Ctrl+Z).
- Převodní klíč s heslem a navázání na dřívější klíč.
- Protokol o anonymizaci, kopírování textu do schránky, názvy souborů podle původních, vkládání celé složky.

**Pro firmy**
- Společné nastavení serveru pro web i API, případně zamčené. Kopie aplikace s nastavením uvnitř.
- Příkazová řádka pro hromadné zpracování a hlídaná složka.
- API: hledání bez nahrazení, přímé stažení souboru, vlastní vzory, pojmenované klíče.
- HTTPS přímo v serveru, `/ready`, metriky, log ve formátu JSON.
- Vzory nasazení: HTTPS s přihlášením, Kubernetes, Linux bez Dockeru.

**Opravené úniky.** Kdo používá 0.1.0, ať přejde na novou verzi:
- Jména v názvech listů, pojmenovaných oblastí a tabulek Excelu se dřív nekontrolovala.
- Soubory .eml a .html se braly jako prostý text, takže zakódovaná jména zůstala čitelná.
- Text v kódování UTF-16 a windows-1250 se četl špatně.
- Číslo nalezené jednou se teď skryje i tam, kde u něj chybí popisek.
- Sešity bez adres buněk (z některých exportů) mají správně poznané sloupce, takže jména v nich dostanou správný popisek.
- Samotné ženské příjmení uvnitř věty („s Krupičkovou jednal“) se už najde.
- Přezdívky v přepisu chatu („[9:15] Míša: …“) se najdou, číslo občanského průkazu se už neoznačí jako telefon.
- Najde se i „Pasové číslo“ a DIČ živnostníka s překlepem.
- Jména rozdělená na konci řádku („Přího-/dová“), hlavně v PDF sázeném do sloupců, se skryjí celá.
- Telefon, karta a IBAN zalomené na konci řádku se skryjí celé. E-mail na konci věty už s sebou nebere další slovo.

## 0.1.0

První verze: aplikace v jednom souboru, Docker a API pro PDF, Word, Excel, text a skeny.
