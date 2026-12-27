# Podklady k ochraně osobních údajů

Fakta o tom, jak Anonyz s daty zachází. Můžete je převzít do záznamů o činnostech nebo do posouzení vlivu. Nejde o právní radu.

## Je výstup anonymní?

Podle toho, jak údaje nahradíte:

| Způsob | Co to je podle GDPR |
| --- | --- |
| **Značka** `[OSOBA_4829]` | Pseudonymizace (čl. 4 bod 5). Kdo má převodní klíč, údaje vrátí. Výstup je dál osobní údaj, dokud klíč existuje. |
| **Popisek nebo pruh** | Údaj v souboru není a vrátit nejde. Anonymní je dokument jen tehdy, když člověka neurčí ani zbytek textu. |

Program hledá jména, čísla a adresy. Nepozná, že „starosta obce s 80 obyvateli“ nebo popis neobvyklého úrazu ukazuje na jednoho člověka. To musí posoudit ten, kdo dokument zveřejňuje.

## Kde data jsou

| | Aplikace v prohlížeči | API a hlídaná složka |
| --- | --- | --- |
| Kde se zpracují | V počítači uživatele | Na vašem serveru |
| Komu se předávají | Nikomu | Nikomu |
| Přenos mimo EU | Žádný | Žádný |
| Co zůstane uložené | Jen soubory, které si uživatel uloží | API nic. Hlídaná složka výstupy a originály ve vašich složkách. |
| Co je v logu | Nic | Čas, výsledek, jméno klíče, typ a velikost souboru, počty nálezů |

Autoři Anonyzu nemají k datům přístup a nejsou zpracovatelem. Aplikace nic nehlásí, nestahuje a nemá statistiky používání.

Slovník v nastavení může obsahovat jména. Do prohlížeče se uloží, jen když to uživatel zapne.

## Technická opatření

- Stránka má v hlavičce i v sobě zákaz všech spojení (Content-Security-Policy). Vynucuje ho prohlížeč.
- Každý hotový soubor se znovu přečte. Když v něm zůstal skrytý údaj, nevydá se.
- Odstraňují se i místa, která nejsou vidět: autor, komentáře, sledované změny, skryté vrstvy, vložené soubory, poloha z fotek.
- Převodní klíč a rozdělanou práci jde zašifrovat heslem (AES-256-GCM, PBKDF2).
- Kontejner běží bez práv správce, s diskem jen pro čtení a bez cesty do internetu.

## Doporučený postup

1. Určete, kdo výstup kontroluje. Program může něco přehlédnout, bez člověka nic nezveřejňujte.
2. Ke zveřejnění použijte pruh nebo popisek, ne značky.
3. Převodní klíč ukládejte odděleně od výstupu, s heslem, a smažte ho, jakmile není potřeba.
4. K dokumentu založte protokol. Říká, kdy, čím a kolik údajů se skrylo, a neobsahuje je.
5. Nastavte lhůtu pro smazání originálů ve složce `hotovo`.
