// Odložená sada: pravidla se podle ní NELADÍ, slouží jen k měření.
import { rc, acct, iban, card, ico } from './gen.mjs';
export default {
'najemni': `NÁJEMNÍ SMLOUVA
Pronajímatel: «OSOBA|Bohumil Křížek», r.č. «RC|${rc(1951,1,28,0,88)}», trvale bytem «ADRESA|Ke Hřišti 902, 251 64 Mnichovice»
Nájemce: «OSOBA|Tereza Wagnerová», dat. nar. «NAROZENI|09/11/1996», č. OP «DOKLAD|117 445 902»
Předmětem nájmu je byt 2+kk č. ‹17› na adrese «ADRESA|Jugoslávská 641/3, Praha 2 – Vinohrady». Nájemné činí ‹18 900 Kč› měsíčně, splatné k ‹15.› dni na č. ú. «UCET|${acct(1122334400,'5500')}».
Kauce ‹37 800 Kč›. Nájemce se zavazuje, že s «OSOBA|Křížkem» projedná každé podnájemní užívání.
V Praze dne ‹2. 1. 2025›`,
'psychologie': `Závěrečná zpráva z vyšetření
Klientka «OSOBA|Adéla Sedláčková» (*«NAROZENI|30.1.2004») byla odeslána praktickou lékařkou MUDr. «OSOBA|Danielou Říhovou».
Anamnéza: matka «OSOBA|Renata», otec «OSOBA|Luboš Sedláček» zemřel ‹2016›. Žije v obci «ADRESA|Bukovany 41».
IQ ‹112›. «OSOBA|Adéla» spolupracuje, afekt přiměřený. Doporučuji ‹8 sezení›. Kontakt: «EMAIL|adelka.s@mail.example».
PhDr. «OSOBA|Vít Kratochvíl»`,
'exekuce': `EXEKUČNÍ PŘÍKAZ č. j. ‹203 EX 1187/24-15›
Soudní exekutor JUDr. «OSOBA|Marcel Souček», Exekutorský úřad Přerov, pověřený Okresním soudem v Olomouci
povinný: «OSOBA|DUŠAN HORVÁTH», bytem «ADRESA|Tovární 1059/41, 779 00 Olomouc», nar. «NAROZENI|6.6.1981», RČ «RC|${rc(1981,6,6,0,915)}»
oprávněný: ‹Omega Finance SE›, IČ ‹${ico(9988776)}›
k vymožení ‹56 210,50 Kč›. Příkazem se postihuje účet «UCET|${acct(2107554433,'0600')}» vedený u ‹MONETA Money Bank, a.s.› Povinnému «OSOBA|Horváthovi» se zakazuje nakládat s vozidlem «SPZ|3M8 7741».`,
'zivotopis': `Ing. «OSOBA|Kristýna Vlčková»
«ADRESA|Mánesova 9, 370 01 České Budějovice» | «TELEFON|(+420) 724 010 203» | «EMAIL|kristyna@vlckova.example» | «PROFIL|linkedin.com/in/kristyna-vlckova»
Narozena: «NAROZENI|1990»
Praxe
‹2018–2024› projektová manažerka, ‹Sigma Development a.s.›
Reference: «OSOBA|Aleš Tichý», ředitel, «TELEFON|608 44 55 66»
Vzdělání: ‹VUT v Brně›, Fakulta stavební (‹2015›)
Jazyky: angličtina ‹C1›`,
'pojistna-udalost': `Hlášení škodní události
Pojistná smlouva: «ID|8071234567»
Pojištěný: «OSOBA|Gabriela Šimková»
Telefon: «TELEFON|775 001 002»
Popis: Dne ‹18.02.2025› v obci Telč řidič vozu «SPZ|7J4 0921» pan «OSOBA|Bartoš» couval a poškodil můj plot. Bydlím «ADRESA|Slavatovská 87, Telč». Škoda ‹32 000 Kč›.
Svědkyně «OSOBA|Hana Dušková», «TELEFON|00420 605 778 899».
Plnění zaslat: «UCET|${iban(512233449,'0800')}»`,
'obec-usneseni': `Usnesení č. ‹14/2025›
Zastupitelstvo obce schvaluje prodej pozemku p. č. ‹332/7› o výměře ‹412 m2› manželům «OSOBA|Josefu a Marii Vaňkovým», bytem «ADRESA|čp. 58, Horní Lomná», za cenu ‹206 000 Kč›.
Starosta: «OSOBA|Libor Machala» v. r.
Místostarostka «OSOBA|Machalová» se zdržela.
Hlasování: pro ‹7›, proti ‹1›, zdržel se ‹1›.`,
'zakaznicka-podpora': `Ticket #‹88213›
Od: «OSOBA|Filip Říčař» <«EMAIL|filip.ricar+eshop@domena.example»>
Předmět: Nedoručený balík
Dobrý den, balík na jméno «OSOBA|Říčař», «ADRESA|Bezručova 1200, 763 02 Zlín» nedorazil. Platil jsem kartou «KARTA|${card('545454001122334')}». Moje zákaznické číslo je «ID|C-7741902». Volejte «TELEFON|+420 739-111-222».
S pozdravem
«OSOBA|Filip»
--
Odesláno z ‹iPhone 15›`,
'tabulka': `Jméno | Narození | Telefon | Mzda
«OSOBA|Bláhová Simona» | «NAROZENI|12.3.1985» | «TELEFON|602 111 000» | ‹38 000›
«OSOBA|Urban Štěpán» | «NAROZENI|7.10.1979» | «TELEFON|777000111» | ‹45 500›
«OSOBA|Fiala Matěj» | «NAROZENI|28.2.2001» | «TELEFON|+420 720 500 600» | ‹31 200›
«OSOBA|Liška Emil» | «NAROZENI|3.3.1966» | «TELEFON|604 404 404» | ‹52 750›`,
'dedictvi': `Usnesení o dědictví po zemřelé «OSOBA|Boženě Pokorné», rozené «OSOBA|Tůmové», naposledy bytem «ADRESA|Sídliště Míru 1450, Česká Třebová», zemřelé dne ‹8. 10. 2024›.
Dědicové: 1. syn «OSOBA|Miroslav Pokorný», r. č. «RC|${rc(1964,9,19,0,12).replace('/',' / ')}», 2. dcera «OSOBA|Jitka Stránská», r. č. «RC|${rc(1968,2,27,1,45)}», 3. vnuk «OSOBA|Daniel Stránský».
Hodnota pozůstalosti ‹1 250 000 Kč›. Notářka Mgr. «OSOBA|Olga Žáková», sp. zn. ‹31 D 902/2024›.`,
'nemecky': `Mietvertrag zwischen Herrn «OSOBA|Klaus Obermeier», geboren am «NAROZENI|19.05.1970», wohnhaft in «ADRESA|Lindenstraße 14, 80331 München», und Frau «OSOBA|Sabine Vogt».
Telefon: «TELEFON|+49 89 1234567», E-Mail: «EMAIL|k.obermeier@beispiel.example»
IBAN: «UCET|DE89 3704 0044 0532 0130 00»
Miete: ‹950 EUR› monatlich.`,
};
