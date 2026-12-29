/** Kopie této aplikace s nastavením uvnitř: správce ji rozdá lidem a nikdo nemusí nic nastavovat. */
import { settingsFile, type Settings } from './settings.ts';

export function ownCopy(s: Settings): Blob {
  // Skládá se jen z prvků označených při sestavení, takže se do kopie nedostane nic z rozšíření prohlížeče ani z otevřených dokumentů.
  const part = (root: Element) =>
    [...root.querySelectorAll(':scope > [data-a]')].map(
      (e) =>
        (e.id === 'nastaveni'
          ? `<script type="text/plain" id="nastaveni" data-a>${settingsFile(s).replace(/</g, '\\u003c')}</script>`
          : e.outerHTML) + '\n',
    );
  return new Blob(
    [
      `<!doctype html>\n<html lang="cs" data-verze="${document.documentElement.dataset.verze}"><head>`,
      ...part(document.head),
      '</head>\n<body><div id="app"></div><noscript>Zapněte v prohlížeči JavaScript.</noscript>\n',
      ...part(document.body),
      '</body></html>',
    ],
    { type: 'text/html' },
  );
}
