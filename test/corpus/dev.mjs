import { rc, acct, iban, card, ico } from './gen.mjs';
export default {
'smlouva-kupni': `KUPNÍ SMLOUVA č. ‹2025/0147›
Prodávající: «OSOBA|Jiřina Dvořáková», nar. «NAROZENI|5. 3. 1980», r. č. «RC|${rc(1980,3,5,1,123)}», bytem «ADRESA|Horní 7, 518 01 Lhotka»
Kupující: ‹Alfa Stavby s.r.o.›, IČO ‹${ico(1234567)}›, se sídlem Průmyslová 12, 110 00 Praha 1, zastoupená jednatelem «OSOBA|Petrem Šťastným»
Kupní cena ‹85 000 Kč› bude uhrazena na účet č. «UCET|${acct(2000145399,'0800',19)}» do ‹30. 6. 2025›.
Kontakt na prodávající: «TELEFON|777 123 456», «EMAIL|jirina.dvorakova@example.cz». Předmětem je pozemek parc. č. ‹1024/3› v k. ú. Lhotka.
Paní «OSOBA|Dvořáková» prohlašuje, že je výlučnou vlastnicí. «OSOBA|Dvořákové» náleží smluvní pokuta ‹5 000 Kč›.`,
'zdravotni-zprava': `PROPOUŠTĚCÍ ZPRÁVA
Pacient: «OSOBA|KOVÁŘ MILOSLAV»   RČ: «RC|${rc(1957,11,2,0,44).replace('/','')}»   ZP: ‹111›
Bydliště: «ADRESA|Nádražní 1184/22, Vsetín 755 01»
Číslo pojištěnce: «RC|${rc(1957,11,2,0,44).replace('/','')}»
Pan «OSOBA|Kovář» byl přijat dne ‹12. 2. 2025› pro bolesti na hrudi. Medikace: ‹Anopyrin 100 mg› 1-0-0.
V doprovodu manželky «OSOBA|Aleny Kovářové» (tel. «TELEFON|+420 602 987 654»).
Ošetřující lékař: MUDr. «OSOBA|Tomáš Hrdlička», Ph.D.
Kontrola v ambulanci u MUDr. «OSOBA|Hrdličky» za ‹14 dní›. EKG: sin. rytmus, TF ‹72/min›, TK ‹135/85›.`,
'rozsudek': `ČESKÁ REPUBLIKA
ROZSUDEK JMÉNEM REPUBLIKY
Okresní soud v Kolíně rozhodl samosoudkyní Mgr. «OSOBA|Ivanou Procházkovou» ve věci žalobce: «OSOBA|Radek Zeman», narozený dne «NAROZENI|14.7.1975», bytem «ADRESA|Na Vyhlídce 455/8, 280 02 Kolín», zastoupený advokátem JUDr. «OSOBA|Karlem Bílkem», proti žalované: «OSOBA|Monika Zemanová», narozená «NAROZENI|2. září 1978», bytem tamtéž, o zaplacení ‹120 000 Kč› s příslušenstvím,
takto: Žalovaná je povinna zaplatit žalobci částku ‹120 000 Kč› do ‹tří dnů› od právní moci rozsudku.
Sp. zn. ‹12 C 345/2024›. Podle § ‹2991› občanského zákoníku.
Svědek «OSOBA|Zdeněk Vrána» uvedl, že «OSOBA|Zemanovi» půjčil auto RZ «SPZ|4S2 1234».`,
'hr-pracovni-smlouva': `PRACOVNÍ SMLOUVA
Zaměstnavatel: ‹Beta Logistik a.s.›, IČO: ‹${ico(2765432)}›, DIČ: ‹CZ${ico(2765432)}›
Zaměstnanec:
Jméno a příjmení: «OSOBA|Nguyen Thi Lan»
Datum narození: «NAROZENI|23.08.1991»
Rodné číslo: «RC|${rc(1991,8,23,1,501)}»
Trvalé bydliště: «ADRESA|Sokolovská 88, Praha 8, 186 00»
Číslo OP: «DOKLAD|204587123»
Osobní číslo: «ID|EMP-00482»
Číslo účtu pro výplatu mzdy: «UCET|${acct(1387452091,'2010')}»
E-mail: «EMAIL|lan.nguyen91@seznam.example»
Hrubá měsíční mzda činí ‹42 500 Kč›. Nástup do práce: ‹1. 4. 2025›. Zkušební doba ‹3 měsíce›.`,
'skola': `Rozhodnutí o přijetí k základnímu vzdělávání
Ředitelka ZŠ Komenského rozhodla o přijetí dítěte «OSOBA|Eliška Marková», nar. «NAROZENI|17. 5. 2019», do 1. ročníku od ‹1. 9. 2025›.
Zákonní zástupci: «OSOBA|Pavel Marek» a «OSOBA|Lucie Marková», oba bytem «ADRESA|U Školy 3, 394 01 Rynárec».
Telefon matky: «TELEFON|736555210», otec: «TELEFON|603/112233».
Doporučení vydala Mgr. «OSOBA|Šárka Benešová», speciální pedagog. «OSOBA|Elišce» byl doporučen asistent. Registrační číslo ‹ZŠ/45/2025›.
Datová schránka matky: «DS|k7m2p9x»`,
'chat-neformalni': `ahoj, tady «OSOBA|Honza Kučera», ten byt na «ADRESA|Slezské 14 v Ostravě» je ještě volnej? pis mi na «TELEFON|604998877» nebo «EMAIL|honza.kucera(at)post.example»
jj je, prohlídka v pátek v ‹17:00›. zvonek je «OSOBA|Malá», 3. patro. zálohu ‹15 000› pošli na «UCET|${acct(284510037,'0300')}»
oki díky, moje ig je «PROFIL|@honzik_kucera»
pozdravuj «OSOBA|Terku Novotnou»!`,
'it-log': `2025-03-14 08:22:17 INFO login user=«EMAIL|m.sykora@firma.example» ip=«IP|185.62.14.207» mac=«IP|3C:22:FB:9A:01:7E»
2025-03-14 08:22:19 WARN password reset pro uživatele «PROFIL|msykora» (Marek Sýkora)
2025-03-14 08:23:01 ERROR payment card=«KARTA|${card('411111222233334')}» exp ‹09/27› amount=‹1290.00 CZK›
2025-03-14 08:24:44 DEBUG api_key=«TAJNE|sk_live_9aF3kLm20PqXz7YtRw81» verze ‹2.14.3›
Server ‹srv-web-02› běží na portu ‹8443›.`.replace('(Marek Sýkora)', '(«OSOBA|Marek Sýkora»)'),
'faktura-osvc': `FAKTURA – DAŇOVÝ DOKLAD č. ‹2025010033›
Dodavatel: «OSOBA|Ondřej Pospíšil», «ADRESA|Lipová 211, 539 73 Skuteč»
DIČ: «DIC|CZ${rc(1988,6,30,0,310).replace('/','')}»
Bankovní spojení: IBAN «UCET|${iban(670100221,'6210',107)}», SWIFT ‹BREXCZPP›
Odběratel: ‹Gama Reality, spol. s r.o.›, Masarykovo náměstí 5, 586 01 Jihlava, IČO ‹${ico(4567890)}›
Variabilní symbol: ‹2025010033›
Celkem k úhradě: ‹24 200,00 Kč› vč. DPH ‹21 %›. Datum splatnosti ‹14.04.2025›.
Vystavil: «OSOBA|O. Pospíšil», mob. «TELEFON|+420777888999»`,
'adresa-ve-sloupcich': `Údaje o odběrném místě
Zákazník: «OSOBA|Vlastimil Černohorský»
Číslo zákazníka: «ID|5012283746»
Ulice: «ADRESA|Pod Kaštany»
Č. p.: «ADRESA|1329»
Obec: «ADRESA|Humpolec»
PSČ: «ADRESA|396 01»
EAN odběrného místa: «ID|859182400512345678»
Distributor: ‹EG.D, a.s.›
Sjednaná cena: ‹2 890 Kč/MWh›
Korespondenční adresa:
«ADRESA|Dolní Rychnov 14»
«ADRESA|356 04 Dolní Rychnov»`,
'policie-protokol': `ÚŘEDNÍ ZÁZNAM
Dne ‹3. 1. 2025› v ‹21:40› hod. hlídka zastavila vozidlo ‹Škoda Octavia›, RZ «SPZ|1AB 2345», VIN «SPZ|TMBJJ7NE8L0123456».
Řidič: «OSOBA|ROMAN HAVLÍČEK», nar. «NAROZENI|1969-12-24», trvale hlášen «ADRESA|Brno, Křenová 67», č. ŘP «DOKLAD|EK 482913».
Spolujezdkyně «OSOBA|Svitlana Kovalenko», státní příslušnost UA, č. pasu «DOKLAD|FA482913».
Dechová zkouška: ‹0,00 ‰›. Zpracoval: prap. «OSOBA|Hynek Doležal», sl. č. «ID|308841».`,
'slovensky': `Splnomocnenie
Ja, dolupodpísaný «OSOBA|Ján Kováčik», narodený «NAROZENI|11. 10. 1983», rodné číslo «RC|${rc(1983,10,11,0,700)}», trvale bytom «ADRESA|Štúrova 15, 811 02 Bratislava», splnomocňujem pani «OSOBA|Zuzanu Hudákovú», aby ma zastupovala pri prevzatí zásielky.
Telefón: «TELEFON|+421 905 123 456», e-mail: «EMAIL|jan.kovacik@example.sk»
IBAN: «UCET|SK31 1200 0000 1987 4263 7541»`,
'anglicky': `To whom it may concern,
This is to confirm that Ms. «OSOBA|Catherine O'Neill», born «NAROZENI|4 April 1986», residing at «ADRESA|27 Rosewood Avenue, Leeds LS8 2PF», passport no. «DOKLAD|533401872», has been employed by ‹Delta Consulting Ltd.› since ‹1 May 2019›.
Her manager «OSOBA|James Whitfield» can be reached at «TELEFON|+44 113 496 0182» or «EMAIL|j.whitfield@delta.example».
Annual salary: ‹£48,000›.`,
'ztizena-jmena': `Zápis ze schůze SVJ
Přítomni: «OSOBA|Vrba», «OSOBA|Svoboda», «OSOBA|Veselá», «OSOBA|Král», «OSOBA|Horák» st., «OSOBA|Horák» ml.
Předseda «OSOBA|Vrba» zahájil schůzi v ‹18:00›. Paní «OSOBA|Veselá» upozornila na dluh pana «OSOBA|Krále» ve výši ‹18 400 Kč›.
Do bytu č. ‹12› zatéká. U domu bude pokácena vrba a nový chodník.
Hlasování: «OSOBA|Svoboda» pro, «OSOBA|Horák» proti. Zapsala Bc. «OSOBA|Květoslava Jarošová-Nezvalová».`,
'bez-diakritiky': `Dobry den, jmenuji se «OSOBA|Jaroslav Vesely», bydlim na adrese «ADRESA|Hlavni trida 45, 708 00 Ostrava» a chci reklamovat boty z objednavky ‹20250388›.
Rodne cislo «RC|${rc(1972,4,9,0,222)}» uvadim kvuli smlouve. Volejte prosim na «TELEFON|731 222 333» nebo pani «OSOBA|Vesele» na «TELEFON|731222334».
Penize vratte na ucet «UCET|${acct(43516078,'0100')}». Dekuji, «OSOBA|J. Vesely»`,
'chat': `[9:14] «OSOBA|Terka»: ahoj, volal ti ten «OSOBA|Bořek» z ‹pojišťovny›?
[9:15] «OSOBA|Míša»: jo, mám mu poslat smlouvu a číslo OP «DOKLAD|214587963»
[9:16] «OSOBA|Terka»: pošli to na «EMAIL|borek.sykora@pojistovna-xy.cz» nebo whatsapp «TELEFON|777-222-333»
[9:20] «OSOBA|Míša»: heslo k tomu zipu je «TAJNE|Slunce2024!»`,
'program-dne': `Program školení
9:00 ‹Zahájení›: přivítání hostů
10:30 ‹Přestávka›: káva v přízemí
12:00 ‹Oběd›: jídelna ve druhém patře`,
'zivnostnik': `Dodavatel: «OSOBA|Tomáš Rybníček», «ADRESA|Lipová 23, 466 01 Jablonec nad Nisou», ‹IČO 73918264›, DIČ «DIC|CZ8204113321»
Skupina DIČ ‹CZ699001234›, odběratel DIČ ‹CZ27654321›
‹Montáž› kotle ‹12 500 Kč›, materiál ‹3 420 Kč›, VS ‹20250447›
Pasové číslo: «DOKLAD|41298833»`,
'zalomeni': `Napište na «EMAIL|jan.maly@firma.cz». Děkuji předem. Nebo «EMAIL|info@firma.co.uk», případně «EMAIL|jana @ firma . cz».
Telefonní číslo «TELEFON|776
410 552», druhé «TELEFON|+420 603
111 222», karta «KARTA|4111 1111 1111
1111», účet IBAN «UCET|SK31 1200 0000
1987 4263 7541».
Počty kusů: ‹612
340 ks›`,
'deleni-slov': `Nájemkyně «OSOBA|Radoslava Přího‐
dová» uzavírá smlouvu. ‹Smlu‐
vní strany› potvrzují podmínky. ‹Smluvní strany› se dohodly.
S paní «OSOBA|Příhodovou» jednal pan «OSOBA|Cha-
loupka». Kauci převzal «OSOBA|Chaloupka», zbytek zaplatila «OSOBA|Přího‐
dová» v hotovosti. ‹Pro-
najímatel› souhlasí.`,
};
