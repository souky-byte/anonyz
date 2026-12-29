// Popis API. Při sestavení se uloží jako openapi.json, server ho vydává na /api/v1/openapi.json.
const s = (type, description, extra = {}) => ({ type, description, ...extra });
const list = (description, items = { type: 'string' }) => s('array', description, { items });
const TYPES = {
  OSOBA: 'jméno',
  ADRESA: 'adresa',
  NAROZENI: 'datum narození',
  RC: 'rodné číslo',
  TELEFON: 'telefon',
  EMAIL: 'e-mail',
  UCET: 'bankovní účet',
  KARTA: 'platební karta',
  DIC: 'DIČ živnostníka',
  DOKLAD: 'číslo dokladu',
  ID: 'zákaznické nebo osobní číslo',
  DS: 'datová schránka',
  SPZ: 'SPZ a VIN',
  SIT: 'IP a MAC adresa',
  PROFIL: 'profil a přezdívka',
  TAJNE: 'heslo nebo klíč',
  FIRMA: 'název firmy',
  ICO: 'IČO a DIČ firmy',
  CASTKA: 'částka',
  DATUM: 'ostatní data',
  JINE: 'text z options.hide, options.patterns nebo ze slovníku správce',
};
const type = s(
  'string',
  Object.entries(TYPES)
    .map(([k, v]) => `${k}: ${v}`)
    .join('; '),
  { enum: Object.keys(TYPES) },
);
const ref = (n) => ({ $ref: '#/components/schemas/' + n });
const json = (schema, example) => ({ 'application/json': { schema, ...(example && { example }) } });
const upload = (required) => ({
  'multipart/form-data': {
    schema: {
      type: 'object',
      required,
      properties: { file: s('string', 'Dokument', { format: 'binary' }), options: ref('Options') },
    },
    encoding: { options: { contentType: 'application/json' } },
  },
});
const errors = Object.fromEntries(
  Object.entries({
    400: 'Chybný požadavek',
    401: 'Chybí platný klíč',
    403: 'API je vypnuté (api-disabled) nebo volba odporuje zamčenému nastavení (locked)',
    413: 'Příliš velký požadavek',
    415: 'Nepodporovaný typ obsahu',
    422: 'Dokument nejde bezpečně zpracovat, nic nevydáváme',
    429: 'Plná fronta, zkuste to znovu za dobu z hlavičky Retry-After',
    503: 'Server se vypíná, zkuste to znovu za dobu z hlavičky Retry-After',
    504: 'Vypršel časový limit',
  }).map(([k, description]) => [k, { description, content: json(ref('Error')) }]),
);
const file = {
  type: 'object',
  properties: {
    name: s('string', 'Název souboru podle options.fileName'),
    mediaType: { type: 'string' },
    base64: s('string', 'Obsah souboru', { contentEncoding: 'base64' }),
  },
};
const download = {
  name: 'download',
  in: 'query',
  description:
    '1 vrátí místo JSON přímo soubor. Při anonymizaci jen se stylem bar nebo label, protože převodní klíč by se ztratil.',
  schema: { enum: ['1'] },
};
const downloadHeaders = {
  'X-Anonyz-Uncertain': { description: 'Jen s download=1: počet nejistých údajů', schema: { type: 'integer' } },
  'X-Anonyz-Warnings': { description: 'Jen s download=1: počet upozornění', schema: { type: 'integer' } },
};
export default (version) => ({
  openapi: '3.1.0',
  info: {
    title: 'Anonyz API',
    version,
    license: { name: 'Apache-2.0', identifier: 'Apache-2.0' },
    description:
      'Anonymizace českých a slovenských dokumentů na vlastním serveru. Dokumenty zůstávají jen v paměti po dobu zpracování. Program může něco přehlédnout: nejisté nálezy mají certain=false a výstup určený ke zveřejnění má projít člověk.',
  },
  security: [{ klic: [] }],
  paths: {
    '/api/v1/anonymize': {
      post: {
        summary: 'Skryje osobní údaje v textu nebo v souboru',
        description:
          'Text pošlete jako JSON, soubor (PDF, DOCX, XLSX, PPTX, ODT, ODS, DOC, RTF, EML, HTML, text, obrázek, nejvýš 50 MB) jako formulář.',
        parameters: [download],
        requestBody: {
          required: true,
          content: {
            ...json(
              { type: 'object', required: ['text'], properties: { text: { type: 'string' }, options: ref('Options') } },
              { text: 'Smlouvu podepsala Jana Nováková, tel. 777 123 456.' },
            ),
            ...upload(['file']),
          },
        },
        responses: {
          200: {
            description: 'Hotovo',
            content: json({
              type: 'object',
              properties: {
                text: s('string', 'Výsledek, když přišel text'),
                file: { ...file, description: 'Výsledek, když přišel soubor' },
                findings: list('Co se skrylo', ref('Finding')),
                key: {
                  description: 'Převodní klíč se skutečnými údaji. Uložte ho odděleně od výstupu. U stylu bar je null.',
                  anyOf: [ref('Key'), { type: 'null' }],
                },
                warnings: list('Na co se má podívat člověk'),
                readable: s('integer', 'Kolik nalezených údajů zůstalo čitelných kvůli options.keep'),
              },
            }),
            headers: downloadHeaders,
          },
          ...errors,
        },
      },
    },
    '/api/v1/detect': {
      post: {
        summary: 'Jen najde osobní údaje, nic nenahrazuje',
        description: 'Vrátí přečtený text a místa nálezů. Hodí se pro vlastní obrazovku ke kontrole.',
        requestBody: {
          required: true,
          content: {
            ...json({
              type: 'object',
              required: ['text'],
              properties: { text: { type: 'string' }, options: ref('Options') },
            }),
            ...upload(['file']),
          },
        },
        responses: {
          200: {
            description: 'Hotovo',
            content: json({
              type: 'object',
              properties: {
                text: s('string', 'Text, ke kterému se vztahují pozice'),
                findings: list('Nálezy v pořadí textu', ref('Span')),
                warnings: list('Na co se má podívat člověk'),
              },
            }),
          },
          ...errors,
        },
      },
    },
    '/api/v1/restore': {
      post: {
        summary: 'Vrátí skutečné údaje na místo značek',
        description: 'Text jako JSON, nebo soubor .docx jako formulář. Převodní klíč patří do options.key.',
        parameters: [download],
        requestBody: {
          required: true,
          content: {
            ...json({
              type: 'object',
              required: ['text', 'options'],
              properties: { text: { type: 'string' }, options: ref('Options') },
            }),
            ...upload(['file', 'options']),
          },
        },
        responses: {
          200: {
            description: 'Hotovo',
            content: json({
              type: 'object',
              properties: {
                text: { type: 'string' },
                file,
                restored: s('integer', 'Počet doplněných míst'),
                unknown: list('Značky, které v klíči nejsou'),
              },
            }),
          },
          ...errors,
        },
      },
    },
    '/health': {
      get: {
        summary: 'Stav serveru',
        security: [],
        responses: {
          200: {
            description: 'Server běží',
            content: json({
              type: 'object',
              properties: { status: { type: 'string' }, api: s('boolean', 'Je API zapnuté?') },
            }),
          },
        },
      },
    },
    '/ready': {
      get: {
        summary: 'Je model načtený a server přijímá práci?',
        security: [],
        responses: { 200: { description: 'Ano' }, 503: { description: 'Ještě ne, nebo se server vypíná' } },
      },
    },
    '/metrics': {
      get: {
        summary: 'Metriky pro Prometheus',
        description: 'Jen s ANONYZ_METRICS=1. Bez klíče, proto adresu nepouštějte ven.',
        security: [],
        responses: {
          200: { description: 'Metriky', content: { 'text/plain': { schema: { type: 'string' } } } },
          404: { description: 'Metriky jsou vypnuté' },
        },
      },
    },
  },
  components: {
    securitySchemes: { klic: { type: 'http', scheme: 'bearer' } },
    schemas: {
      Options: {
        type: 'object',
        additionalProperties: false,
        properties: {
          style: s(
            'string',
            'token nahradí údaj značkou [OSOBA_4829], label popiskem [jméno], bar černým pruhem. Výchozí určuje nastavení serveru, jinak token.',
            { enum: ['token', 'label', 'bar'] },
          ),
          types: list(
            'Které druhy skrýt. Výchozí určuje nastavení serveru, jinak všechny kromě FIRMA, ICO, CASTKA a DATUM.',
            type,
          ),
          hide: list(
            'Výrazy, které se skryjí vždy, navíc ke slovníku serveru. Jména i v jiných pádech, hvězdička zastoupí zbytek slova.',
          ),
          keep: list('Výrazy, které mají zůstat čitelné'),
          patterns: {
            ...list('Vlastní vzory: # je číslice, ? písmeno, * libovolný konec, nebo /regulární výraz/', {
              type: 'object',
              required: ['name', 'pattern'],
              properties: { name: { type: 'string' }, pattern: { type: 'string' } },
            }),
            examples: [[{ name: 'Číslo zaměstnance', pattern: 'ZAM-#####' }]],
          },
          key: { ...ref('Key'), description: 'Klíč z dřívější odpovědi: stejné údaje pak dostanou stejné značky' },
          output: s('string', 'same zachová formát, text vrátí jen text', { enum: ['same', 'text'], default: 'same' }),
          keyPassword: s('string', 'Heslo, když je options.key zašifrovaný'),
          removeNumbers: s('boolean', 'Odstranit z XLSX a ODS všechna čísla, data a vzorce'),
          fileName: s('string', 'generic: dokument-anonymni.pdf, original: podle původního názvu bez jmen', {
            enum: ['generic', 'original'],
          }),
          keepImages: s('boolean', 'Ponechat obrázky v kancelářských souborech. Jejich obsah se neprohledává.'),
          password: s('string', 'Heslo k PDF'),
        },
      },
      Finding: {
        type: 'object',
        properties: {
          type,
          replacement: { type: 'string' },
          count: s('integer', 'Počet míst'),
          certain: s('boolean', 'false znamená, že si program není jistý'),
        },
      },
      Span: {
        type: 'object',
        properties: {
          type,
          start: s('integer', 'Začátek v textu (jednotky UTF-16)'),
          end: s('integer', 'Konec'),
          value: { type: 'string' },
          certain: { type: 'boolean' },
          hidden: s('boolean', 'Skryl by se s tímto nastavením?'),
        },
      },
      Key: {
        type: 'object',
        required: ['format', 'verze'],
        properties: {
          format: { const: 'anonyz-klic' },
          verze: { const: 1 },
          znacky: s('object', 'Značka a skutečný údaj', { additionalProperties: { type: 'string' } }),
          sifra: s('string', 'Místo pole znacky u klíče uloženého z aplikace s heslem'),
        },
      },
      Error: {
        type: 'object',
        properties: {
          error: { type: 'object', properties: { code: { type: 'string' }, message: { type: 'string' } } },
        },
      },
    },
  },
});
