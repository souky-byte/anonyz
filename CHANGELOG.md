# Změny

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
