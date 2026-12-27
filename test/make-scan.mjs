// Vyrobí „sken“: vykreslí smlouvu, natočí ji o 0,6° a přidá šum.
import { fileURLToPath } from 'node:url'; import { chromium } from 'playwright'; import fs from 'node:fs';
const out = fileURLToPath(new URL('./files/', import.meta.url)); fs.mkdirSync(out, { recursive: true });
const b = await chromium.launch(); const pg = await b.newPage({ viewport: { width: 1240, height: 1754 } });
await pg.setContent(`<body style="margin:0;background:#f4f2ec"><div style="font:25px/1.7 serif;padding:120px 110px;transform:rotate(.6deg);color:#222">
<h2>Smlouva o zápůjčce</h2><p>Věřitel: Blanka Skenová, nar. 7. 8. 1962, bytem Polní 33, 543 01 Vrchlabí</p>
<p>Dlužník: Rostislav Fotka, r. č. 840229/0018, tel. 723 456 789</p><p>Věřitel půjčuje dlužníkovi částku 25 000 Kč, kterou dlužník vrátí na účet 2000145399/0800 do 31. 12. 2025.</p>
<p>Paní Skenová potvrzuje, že peníze předala v hotovosti panu Fotkovi.</p><p style="font:italic 46px cursive;margin-top:80px">B. Skenová</p></div></body>`);
fs.writeFileSync(out + 'sken.png', await pg.screenshot()); await b.close();
