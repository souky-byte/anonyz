/** Česká a slovenská jména: skloňování a slovníky. Slova se porovnávají bez diakritiky a bez koncovek. */

export const deaccent = (s: string) => s.normalize('NFD').replace(/\p{M}/gu, '');

const ENDING = /(?:eho|emu|ymi|ych|iho|imu|ovi|ami|ach|ech|ym|im|em|ou|um|a|e|i|o|u|y)$/;

/** Společný základ všech pádů: Marek, Marka, Markovi → mark; Eliška, Elišce → elisk; Dvořák, Dvořákové → dvorak. */
export function stem(word: string): string {
  let w = deaccent(word.toLowerCase());
  const cut = (re: RegExp) => {
    const c = w.replace(re, '');
    if (c.length >= 3) w = c;
  };
  if (/ov(?:a|e|ou|ych|ym|ymi)$/.test(w)) cut(/ov(?:a|e|ou|ych|ym|ymi)$/);
  else cut(ENDING);
  return w
    .replace(/([^aeiouy])e([kclrn])$/, '$1$2')
    .replace(/c$/, 'k')
    .replace(/[zg]$/, 'h');
}

/** Ženský tvar příjmení (Nováková, Novotné, Veselou) má jinou značku než mužský. */
export const isFeminine = (word: string) =>
  /(?:ov(?:a|e|ou)|[áé]|ou)$/.test(word.toLowerCase()) || /ova$/.test(deaccent(word.toLowerCase()));

const set = (s: string) => new Set(s.trim().split(/\s+/).map(stem));

export const FIRST_NAMES = set(`
Adam Adéla Adriana Agáta Albert Alena Aleš Alexandr Alexandra Alfréd Alice Alois Alžběta Amálie Anastázie Anděla Andrea Anežka Anna Antonie Antonín Aneta Anička Arnošt
Barbora Bára Bartoloměj Beáta Bedřich Blanka Blažena Bohdan Bohdana Bohumil Bohumila Bohumír Bohuslav Bohuslava Boris Božena Božidar Břetislav Brigita Bronislav Bronislava
Ctibor Ctirad Cecílie Cyril Čeněk Čestmír Dagmar Dalibor Dalibora Dana Daniel Daniela Danuše David Denis Denisa Diana Dita Dominik Dominika Dobromila Dorota Drahomír Drahomíra Drahoslava Dušan Dušana
Eduard Edita Ela Elena Eliška Ella Ema Emil Emílie Emma Erik Erika Ester Eugen Eva Evelína Evžen Evženie Ferdinand Filip Filoména Františka František Franta Gabriel Gabriela Gita Gustav
Hana Hanka Hedvika Helena Heda Hermína Honza Honzík Hubert Hugo Hynek Ida Ignác Igor Ilona Ingrid Irena Irma Iva Ivan Ivana Iveta Ivo Ivona Izabela
Jáchym Jakub Kuba Jan Jana Janka Jarmila Jaromír Jaromíra Jaroslav Jaroslava Jarda Jindra Jindřich Jindřiška Jiří Jirka Jiřina Jitka Johana Jolana Jonáš Josef Josefa Josefína Julie Julius Justýna
Kamil Kamila Karel Karla Karolína Kateřina Káťa Katka Klára Klaudie Kristián Kristina Kristýna Kryštof Květa Květoslava Květuše Ladislav Ladislava Láďa Lenka Leona Leoš Leopold Leona Libor Libuše Lída Lidmila Linda Lubomír Lubomíra Luboš Lucie Lucka Luděk Ludmila Ludvík Lukáš Lumír
Magda Magdaléna Marcel Marcela Marek Margita Marian Mariana Marie Maruška Markéta Marta Martin Martina Matěj Matouš Matyáš Maxmilián Michael Michaela Michal Míša Mikuláš Milada Milan Milena Miloslav Miloslava Miloš Mirek Miroslav Miroslava Mojmír Monika
Naděžda Natálie Nela Nikol Nikola Nina Norbert Oldřich Oldřiška Olga Oliver Ondřej Ondra Oskar Otakar Otto Pavel Pavla Pavlína Patricie Patrik Petr Petra Péťa Přemysl
Radek Radim Radka Radmila Radomír Radovan Rastislav Regina Renata René Richard Robert Roman Romana Rostislav Rozálie Rudolf Růžena Řehoř Sabina Samuel Sára Silvie Simona Slavomír Soňa Sofie Stanislav Stanislava Standa Stela Svatopluk Svatava Svatoslav
Šárka Šimon Štefan Štefanie Štěpán Štěpánka Tadeáš Taťána Teodor Tereza Terka Terezie Tibor Tobiáš Tomáš Tom Václav Vašek Valerie Vanda Vendula Vendelín Věra Veronika Verunka Vilém Vilma Viktor Viktorie Viola Vít Vítězslav Vladan Vladimír Vladimíra Vladislav Vlasta Vlastimil Vlastimila Vojtěch Vratislav
Xenie Zbyněk Zbyšek Zdeněk Zdeňka Zdena Zdenka Zikmund Zita Zlata Zora Zoe Zuzana Zuzka Žaneta Žofie Želmíra
Alan Alex Brian Kevin Vanesa Vanessa Sebastián Sebastian Jasmína Jessica Nicole Laura Sára Leontýna Melissa Mia Noemi Oleg Olena Oksana Svitlana Volodymyr Ivanka Natalia Tatiana Dmitrij Omar Mohamed Ali David John James Peter Thomas Klaus Sabine Hans
Andrej Anton Branislav Dušan Gejza Jozef Juraj Ján Katarína Ľubica Ľuboš Ľubomír Matej Mária Marián Michal Milota Ondrej Pavol Peter Štefánia Tomáš Viera Vojtech Zdenko Žofia`);

export const SURNAMES = set(`
Novák Svoboda Novotný Dvořák Černý Procházka Kučera Veselý Horák Němec Pokorný Pospíšil Marek Hájek Jelínek Král Růžička Beneš Fiala Sedláček Doležal Zeman Nguyen Kolář Krejčí Navrátil Čermák Vaněk Urban Blažek Kříž Kopecký Kratochvíl Bartoš Vlček Polák Musil Kovář Šimek Konečný Malý
Holub Čech Kadlec Štěpánek Staněk Dostál Soukup Šťastný Mareš Moravec Sýkora Tichý Valenta Vávra Matoušek Říha Ševčík Bláha Bureš Mašek Pavlík Dušek Hrubý Havlíček Janda Mach Müller Liška Tůma Havelka Beran Řezníček Hruška Kovařík Hanák Strnad Žák Vrba Kubát Bednář Šmíd Zelenka Bouška
Beránek Tomášek Vlk Zima Vondráček Slavík Adámek Pešek Macháček Machala Zach Bílek Bílý Rybář Jirásek Hanuš Křížek Kaňka Šustr Holý Janoušek Mrázek Kubíček Hromádka Stránský Šimůnek Kašpar Hudec Hlaváč Hlaváček Hrdlička Trnka Vacek Jaroš Žižka Karásek Cibulka Souček Lacina Dohnal Vaculík Kvapil Přibyl Brabec Smetana Suchánek Klíma Klement Koudelka Kolman
Kovács Horváth Tóth Varga Nagy Baláž Molnár Szabó Balog Lukáč Kováč Kováčik Hudák Šimko`);

/** Slova s velkým písmenem, která sama nejsou jménem člověka. */
export const NOT_NAME = new Set(
  `
montaz demontaz oprava opravy servis revize doprava material instalace dodavka prace smlouva smlouvy kupni najemni pracovni darovaci prodavajici kupujici pronajimatel najemce zamestnavatel zamestnanec objednatel zhotovitel dodavatel odberatel darce obdarovany veritel dluznik
jmeno prijmeni adresa telefon tel mobil email e-mail narozeni narozen narozena datum rodne cislo bydliste ulice obec mesto psc stat okres kraj pacient klient klientka zakaznik uzivatel vec predmet popis cena mzda mzdy mezd platy odmena odmeny osloveni celkem soucet souhrn prehled mesic tyden rok hodiny uvazek smena oddeleni pozice funkce dluh projekt akce spis zakazka hotel budova klinika kod nazev skupina tym plat
ceska republika praha brno ostrava plzen olomouc liberec okresni krajsky mestsky soud urad ministerstvo policie rozsudek usneseni zakon obcansky zakonik notar exekutor
dobry den dekuji prosim zdravim ahoj ano ne dne za ve na do od po pri podle pokud kdyz jak co kde kontakt poznamka priloha strana clanek cast svedek svedkyne ridic ridicka starosta mistostarosta mistostarostka reditel reditelka predseda jednatel zapsala zapsal vystavil vystavila vyrizuje vyridil vyridila schvalil schvalila podepsal podepsala overil overila zpracoval zpracovala kontroloval kontrolovala prevzal prevzala predal predala
leden unor brezen duben kveten cerven cervenec srpen zari rijen listopad prosinec pondeli utery streda ctvrtek patek sobota nedele hlasovani pritomni skoda skoda-auto zs ms info warn error debug server
pan pani pane slecna panu pana panem panove manzel manzelka manzelum manzele syn dcera otec matka vnuk vnucka bratr sestra doc prof mgr ing mudr judr phdr bc rndr mvdr paeddr phd csc dis mba dr`
    .trim()
    .split(/\s+/),
);

/** Víceslovné názvy, ve kterých příjmení není příjmení. */
export const PLACE_PHRASE =
  /(?:Hradec|Dvůr|Městec) Králové|Mal(?:á|é|ou) Stran[aěuy]|Čern(?:ý|ém|ého) Most\p{L}*|Nov(?:á|é|ý|ém|ou) (?:Pak|Měst|Jičín|Bor|Ves)\p{L}*|Svoboda nad Úpou|Karlov[aoyě]\p{L}* (?:Var|Most|náměstí)\p{L}*/gu;
