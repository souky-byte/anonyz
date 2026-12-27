// Vyrobí zákeřné soubory do test/files (vše smyšlené).
import { fileURLToPath } from 'node:url'; import fs from 'node:fs'; import JSZip from 'jszip'; import { PDFDocument, rgb, degrees, PDFName, PDFString, PDFHexString } from '@cantoo/pdf-lib'; import fontkit from '@cantoo/fontkit';
const out = fileURLToPath(new URL('./files/', import.meta.url)); fs.mkdirSync(out, { recursive: true });
const W = 'xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" xmlns:wps="http://schemas.microsoft.com/office/word/2010/wordprocessingShape" xmlns:wp="http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:mc="http://schemas.openxmlformats.org/markup-compatibility/2006" xmlns:v="urn:schemas-microsoft-com:vml"';
const r = (t, p = '') => `<w:r>${p && `<w:rPr>${p}</w:rPr>`}<w:t xml:space="preserve">${t}</w:t></w:r>`; const p = (...x) => `<w:p>${x.join('')}</w:p>`;
const rel = (id, type, target, mode = '') => `<Relationship Id="${id}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/${type}" Target="${target}" ${mode}/>`;
const X = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>';
{
  const z = new JSZip();
  z.file('[Content_Types].xml', `${X}<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/><Override PartName="/word/header1.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.header+xml"/><Override PartName="/word/comments.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.comments+xml"/><Override PartName="/word/footnotes.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.footnotes+xml"/><Override PartName="/docProps/core.xml" ContentType="application/vnd.openxmlformats-package.core-properties+xml"/></Types>`);
  z.file('_rels/.rels', `${X}<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${rel('rId1', 'officeDocument', 'word/document.xml')}<Relationship Id="rId2" Type="http://schemas.openxmlformats.org/package/2006/relationships/metadata/core-properties" Target="docProps/core.xml"/></Relationships>`);
  z.file('docProps/core.xml', `${X}<cp:coreProperties xmlns:cp="http://schemas.openxmlformats.org/package/2006/metadata/core-properties" xmlns:dc="http://purl.org/dc/elements/1.1/"><dc:creator>Metadata Autorová</dc:creator><dc:title>Smlouva Titulková</dc:title><cp:lastModifiedBy>Upravil Poslední</cp:lastModifiedBy></cp:coreProperties>`);
  z.file('word/_rels/document.xml.rels', `${X}<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${rel('rId1', 'header', 'header1.xml')}${rel('rId2', 'comments', 'comments.xml')}${rel('rId3', 'footnotes', 'footnotes.xml')}${rel('rId4', 'hyperlink', 'mailto:odkaz.skryty@example.cz', 'TargetMode="External"')}</Relationships>`);
  z.file('word/header1.xml', `${X}<w:hdr ${W}>${p(r('Klient: Ing. Hedvika Záhlavová, tel. 606 111 222'))}</w:hdr>`);
  z.file('word/comments.xml', `${X}<w:comments ${W}><w:comment w:id="0" w:author="Komentátor Kamil" w:initials="KK" w:date="2025-01-01T00:00:00Z">${p(r('Ověřit u pana Zbyňka Poznámky, 607 333 444'))}</w:comment></w:comments>`);
  z.file('word/footnotes.xml', `${X}<w:footnotes ${W}><w:footnote w:id="2">${p(r('Podle sdělení Mgr. Oldřicha Čárového ze dne 1. 2. 2025.'))}</w:footnote></w:footnotes>`);
  const box = `<w:r><mc:AlternateContent><mc:Choice Requires="wps"><w:drawing><wp:inline><wp:extent cx="2000000" cy="500000"/><wp:docPr id="1" name="Box" descr="Fotka: Alt Popisková"/><a:graphic><a:graphicData uri="http://schemas.microsoft.com/office/word/2010/wordprocessingShape"><wps:wsp><wps:cNvSpPr/><wps:spPr/><wps:txbx><w:txbxContent>${p(r('Vyřizuje: Leona Rámečková'))}</w:txbxContent></wps:txbx><wps:bodyPr/></wps:wsp></a:graphicData></a:graphic></wp:inline></w:drawing></mc:Choice></mc:AlternateContent></w:r>`;
  const row = (a, b) => `<w:tr><w:tc>${p(r(a))}</w:tc><w:tc>${p(r(b))}</w:tc></w:tr>`;
  z.file('word/document.xml', `${X}<w:document ${W}><w:body>
${p(r('Smlouva o dílo', '<w:b/>'))}
${p(r('Objednatel: '), r('Bar'), r('toloměj ', '<w:b/>'), r('Roz'), r('dělený', '<w:i/>'), r(', bytem Dlouhá 12, 110 00 Praha 1.'))}
${p(r('Cena činí 45 000 Kč. '), '<w:del w:id="5" w:author="Komentátor Kamil" w:date="2025-01-01T00:00:00Z"><w:r><w:delText>Původně Jarmila Smazaná, r. č. 805305/1239.</w:delText></w:r></w:del>')}
${p(r('Skrytý text: Vladimír Neviditelný', '<w:vanish/>'))}
${p('<w:hyperlink r:id="rId4">' + r('napište nám') + '</w:hyperlink>', '<w:r><w:footnoteReference w:id="2"/></w:r>', '<w:commentRangeStart w:id="0"/>', r(' podmínky'), '<w:commentRangeEnd w:id="0"/><w:r><w:commentReference w:id="0"/></w:r>')}
${p(box)}
<w:tbl>${row('Jméno', 'Radovan Tabulka')}${row('Ulice', 'Zahradní 77')}${row('PSČ a obec', '537 01 Chrudim')}${row('Rodné číslo', '750714/0009')}</w:tbl>
${p(r('Bartoloměji Rozdělenému bude zaslána faktura.'))}
<w:sectPr><w:headerReference w:type="default" r:id="rId1"/></w:sectPr></w:body></w:document>`);
  fs.writeFileSync(out + 'zakerny.docx', await z.generateAsync({ type: 'nodebuffer', compression: 'DEFLATE' }));
}
const FD = fileURLToPath(new URL('../node_modules/@doccloak/core/fonts/liberation/', import.meta.url));
const newPdf = async () => { const d = await PDFDocument.create(); d.registerFontkit(fontkit); return [d, await d.embedFont(fs.readFileSync(FD + 'LiberationSerif-Regular.ttf'), { subset: true })]; };
{
  const [d, f] = await newPdf(); d.setAuthor('Pdf Autorka'); d.setTitle('Tajný Název Novák'); d.setKeywords(['Klíčová Slovanová']);
  let pg = d.addPage([595, 842]); const L = (t, y, x = 60, o = {}) => pg.drawText(t, { x, y, size: 12, font: f, ...o });
  L('DAROVACÍ SMLOUVA', 780); L('Dárce: Květuše Pedefová, nar. 4. 4. 1949, bytem Krátká 8,', 750); L('602 00 Brno, r. č. 495404/123, tel. 608 222 333.', 734);
  L('Obdarovaný: Hugo Druhý, účet 19-2000145399/0800.', 710); L('Hodnota daru je 60 000 Kč.', 690);
  L('Bílý text: Ludmila Neviditelná', 660, 60, { color: rgb(1, 1, 1) }); L('Otočený: Mojmír Svislý, 609 444 555', 200, 540, { rotate: degrees(90) });
  L('T', 630, 60); L('e', 630, 67); L('l', 630, 72); L('.: 601 555 666', 630, 76);
  L('pod obdélníkem: Radana Začerněná', 600); pg.drawRectangle({ x: 140, y: 596, width: 130, height: 14, color: rgb(0, 0, 0) });
  const form = d.getForm(); const tf = form.createTextField('jmeno'); tf.setText('Formular Vyplneny'); tf.addToPage(pg, { x: 60, y: 540, width: 200, height: 20 });
  pg.node.addAnnot(d.context.register(d.context.obj({ Type: 'Annot', Subtype: 'Text', Rect: [300, 700, 320, 720], Contents: PDFHexString.fromText('Poznámka: volat Anotace Nováčková'), T: PDFString.of('Autor Anotace') })));
  await d.attach(Buffer.from('Priloha Tajna'), 'priloha.txt', { mimeType: 'text/plain' });
  pg = d.addPage([595, 842]); L('Příloha: předala Květuše Pedefová, převzal Hugo Druhý dne 5. 5. 2025.', 780); L('Květuši Pedefové byla vrácena kauce.', 760);
  fs.writeFileSync(out + 'zakerny.pdf', await d.save());
}

{ // XLSX: sdílené texty, telefon jako číslo, komentář s autorem, jméno v názvu listu
  const z = new JSZip(); const NS = 'xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"'; const CT = 'application/vnd.openxmlformats-officedocument.spreadsheetml.';
  const S = ['Jméno', 'Telefon', 'Adresa', 'Mzda', 'Dobromila Sešitová', 'Lesní 45, 460 01 Liberec', 'Ctirad Buňka', 'Větrná 3, Jičín', 'Schválila Dobromila Sešitová'];
  z.file('[Content_Types].xml', `${X}<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="${CT}sheet.main+xml"/><Override PartName="/xl/worksheets/sheet1.xml" ContentType="${CT}worksheet+xml"/><Override PartName="/xl/sharedStrings.xml" ContentType="${CT}sharedStrings+xml"/><Override PartName="/xl/comments1.xml" ContentType="${CT}comments+xml"/></Types>`);
  z.file('_rels/.rels', `${X}<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${rel('rId1', 'officeDocument', 'xl/workbook.xml')}</Relationships>`);
  z.file('xl/workbook.xml', `${X}<workbook ${NS} xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets><sheet name="Dobromila Sešitová" sheetId="1" r:id="rId1"/></sheets></workbook>`);
  z.file('xl/_rels/workbook.xml.rels', `${X}<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${rel('rId1', 'worksheet', 'worksheets/sheet1.xml')}${rel('rId2', 'sharedStrings', 'sharedStrings.xml')}</Relationships>`);
  z.file('xl/worksheets/_rels/sheet1.xml.rels', `${X}<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${rel('rId1', 'comments', '../comments1.xml')}</Relationships>`);
  z.file('xl/sharedStrings.xml', `${X}<sst ${NS}>${S.map((s) => `<si><t>${s}</t></si>`).join('')}</sst>`);
  const c = (ref, v, t = 's') => `<c r="${ref}"${t ? ` t="${t}"` : ''}><v>${v}</v></c>`;
  z.file('xl/worksheets/sheet1.xml', `${X}<worksheet ${NS}><sheetData><row r="1">${c('A1', 0)}${c('B1', 1)}${c('C1', 2)}${c('D1', 3)}</row><row r="2">${c('A2', 4)}${c('B2', 777321654, '')}${c('C2', 5)}${c('D2', 42000, '')}</row><row r="3">${c('A3', 6)}${c('B3', 602111999, '')}${c('C3', 7)}${c('D3', 39500, '')}</row><row r="5">${c('A5', 8)}</row></sheetData></worksheet>`);
  z.file('xl/comments1.xml', `${X}<comments ${NS}><authors><author>Autor Sešitu</author></authors><commentList><comment ref="A2" authorId="0"><text><r><t>Volat pana Vavřince Komentáře 608 777 666</t></r></text></comment></commentList></comments>`);
  fs.writeFileSync(out + 'zakerny.xlsx', await z.generateAsync({ type: 'nodebuffer' }));
}
