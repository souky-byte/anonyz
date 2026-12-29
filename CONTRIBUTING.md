# Jak pomoct

**Nikdy nevkládejte skutečné dokumenty ani údaje.** Platí to pro hlášení, testy i snímky obrazovky. Větu přepište se smyšleným jménem.

## Nejvíc pomůže

- věta, ve které program něco nenašel nebo skryl zbytečně
- soubor se smyšleným obsahem, který nejde otevřít nebo se po uložení rozbije

## Úprava kódu

Příprava je v [README](README.md#vývoj). Před odesláním pusťte:

```sh
npm run format                 # jednotná úprava kódu, CI ji kontroluje
npm run check && npm run build && npm run test:files
npm test                       # jádro a úspěšnost hledání, nesmí klesnout
npm run test:api && npm run test:cli
node test/e2e.mjs chromium     # také firefox a webkit
npm run test:office            # potřebuje LibreOffice a pdftotext
```

- Pravidlo pro hledání patří do `src/detect/`. Přidejte k němu smyšlený příklad do `test/corpus/dev.mjs`. Do `holdout.mjs` a `final.mjs` příklady kvůli pravidlu nepřidávejte, měří se jimi, jestli pravidla platí i jinde.
- Nový formát musí mít test, že z něj nezmizel jen viditelný text, ale i metadata a skryté části.
- Aplikace nesmí nic stahovat. Nové součásti musí jít vložit do jednoho souboru.

Příspěvky přijímáme pod licencí Apache 2.0.
