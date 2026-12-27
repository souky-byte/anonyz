// Závěrečná sada: napsaná až po pravidlech, neladí se podle ní.
import { rc, acct, iban, ico } from './gen.mjs';
export default {
'plna-moc': `PLNÁ MOC
Já, níže podepsaná «OSOBA|Markéta Zahradníčková», rodné číslo «RC|${rc(1977,8,16,1,330)}», bytem «ADRESA|Růžová 1522/6, 460 01 Liberec»,
zmocňuji pana «OSOBA|Ladislava Kubelku», nar. «NAROZENI|1. ledna 1960», č. OP «DOKLAD|208877123»,
k převzetí všech písemností u ‹České pošty, s.p.› Platnost do ‹31. 12. 2026›.
Zmocnitelka: «OSOBA|M. Zahradníčková»`,
'uradni-zprava-osp': `Sociální šetření v rodině
Rodina «OSOBA|Demeterových», «ADRESA|Cihelní 7, Bruntál». Matka «OSOBA|Žaneta Demeterová», nar. «NAROZENI|8.8.1993», pobírá dávky ‹14 300 Kč›.
Děti: «OSOBA|Kevin», «OSOBA|Vanesa» a «OSOBA|Sebastián». Starší syn «OSOBA|Kevin» dochází do ‹4. třídy›.
«OSOBA|Demeterová» uvedla, že bývalý partner «OSOBA|Rudolf Gábor» je ve výkonu trestu.
Kontaktní pracovnice: Bc. «OSOBA|Ilona Plháková», «TELEFON|554 700 100».`,
'email-vlakno': `Od: «OSOBA|Nikola Štěrbová» <«EMAIL|n.sterbova@stavby.example»>
Komu: «EMAIL|info@reality.example»
Datum: ‹12. února 2025 9:14›
Ahoj Davide, posílám údaje k převodu: majitel je «OSOBA|Vojta Skála», «TELEFON|+420 776 543 210», bydlí «ADRESA|Školní 18, Kuřim».
Peníze (‹250 000 Kč›) půjdou z «UCET|${acct(300412288,'0300')}».
Díky, Nikola`.replace('Ahoj Davide', 'Ahoj «OSOBA|Davide»').replace('Díky, Nikola', 'Díky, «OSOBA|Nikola»'),
'smlouva-urad': `Smlouva o poskytnutí dotace č. ‹D/118/2025›
‹Statutární město Havířov›, IČO ‹${ico(297488)}›, se sídlem Svornosti 86/2, 736 01 Havířov, zastoupené primátorem Ing. «OSOBA|Ondřejem Baranem»
a
‹Sportovní klub Slavoj, z. s.›, IČO ‹${ico(2283947)}›, zastoupený předsedkyní «OSOBA|Ivetou Kolmanovou», «EMAIL|slavoj@klub.example»
Dotace ve výši ‹75 000 Kč› bude zaslána na účet ‹2801234567/2010› do ‹30 dnů›.`.replace('‹2801234567/2010›', '«UCET|' + acct(280123450,'2010') + '»'),
'lekarsky-seznam': `Příjmení;Jméno;Rodné číslo;Pojišťovna;Diagnóza
«OSOBA|Zíková»;«OSOBA|Alžběta»;«RC|${rc(1949,3,3,1,10)}»;‹205›;‹I10›
«OSOBA|Pešl»;«OSOBA|Hubert»;«RC|${rc(1985,12,1,0,77)}»;‹111›;‹J45›
«OSOBA|Al-Hassan»;«OSOBA|Omar»;«RC|${rc(1990,5,5,0,400)}»;‹207›;‹E11›`,
'pracovni-hodnoceni': `Hodnocení zaměstnance
Zaměstnanec: «OSOBA|Vránová Petra», os. č. «ID|10442»
Nadřízený: «OSOBA|Michal Oubrecht»
«OSOBA|Vránová» splnila cíle na ‹94 %›. Kolega «OSOBA|Oubrecht» navrhuje odměnu ‹12 000 Kč›. S paní «OSOBA|Vránovou» proběhl pohovor ‹5. 2. 2025›.
Mobil: «TELEFON|722-334-455»`,
'faktura-firma': `Faktura č. ‹20250099›
Dodavatel: ‹Kovo Plus s.r.o.›, Dělnická 30, 170 00 Praha 7, IČO: ‹${ico(5544332)}›, DIČ: ‹CZ${ico(5544332)}›
Odběratel: «OSOBA|Zbyněk Fojtík», «ADRESA|Úvoz 12, 602 00 Brno»
IBAN: «UCET|${iban(901234567,'0100')}» VS: ‹20250099›
K úhradě ‹8 470 Kč›, splatnost ‹1. 3. 2025›. Fakturu vystavila «OSOBA|Drahomíra Nosková», tel. «TELEFON|545 111 222».`,
'svedectvi': `Protokol o výslechu svědka
Svědek: «OSOBA|Igor Mlčoch», nar. «NAROZENI|23. 11. 1971» v Přerově, bytem «ADRESA|Tyršova 5, Přerov I-Město, PSČ 750 02»
K věci uvádí: „Viděl jsem «OSOBA|Mlčocha» staršího a «OSOBA|Lenku Hájkovou», jak nastupují do vozu «SPZ|2M5 9087».“
Protokol sepsala pprap. «OSOBA|Kamila Řeháková».`,
};
