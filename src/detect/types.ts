export const TYPES = [
  'OSOBA',
  'ADRESA',
  'NAROZENI',
  'RC',
  'TELEFON',
  'EMAIL',
  'UCET',
  'KARTA',
  'DIC',
  'DOKLAD',
  'ID',
  'DS',
  'SPZ',
  'SIT',
  'PROFIL',
  'TAJNE',
  'JINE',
  'FIRMA',
  'ICO',
  'CASTKA',
  'DATUM',
] as const;
export type PiiType = (typeof TYPES)[number];
/** Druhy, které samy osobu neprozradí. Skryjí se, jen když si to člověk nebo firma zapne. */
export const OFF: readonly PiiType[] = ['FIRMA', 'ICO', 'CASTKA', 'DATUM'];
/** [skupina, jeden údaj]. Druhý tvar je i popisek ve výstupu: [jméno]. */
export const LABELS: Record<PiiType, [string, string]> = {
  OSOBA: ['Jména osob', 'jméno'],
  ADRESA: ['Adresy', 'adresa'],
  NAROZENI: ['Data narození', 'datum narození'],
  RC: ['Rodná čísla', 'rodné číslo'],
  TELEFON: ['Telefony', 'telefon'],
  EMAIL: ['E-maily', 'e-mail'],
  UCET: ['Bankovní účty', 'účet'],
  KARTA: ['Platební karty', 'karta'],
  DIC: ['DIČ živnostníků', 'DIČ'],
  DOKLAD: ['Čísla dokladů', 'doklad'],
  ID: ['Zákaznická a osobní čísla', 'osobní nebo zákaznické číslo'],
  DS: ['Datové schránky', 'datová schránka'],
  SPZ: ['SPZ a VIN', 'vozidlo'],
  SIT: ['IP a MAC adresy', 'síťová adresa'],
  PROFIL: ['Profily a přezdívky', 'profil'],
  TAJNE: ['Hesla a klíče', 'heslo'],
  JINE: ['Vlastní výrazy', 'skryto'],
  FIRMA: ['Názvy firem', 'firma'],
  ICO: ['IČO a DIČ firem', 'IČO'],
  CASTKA: ['Částky', 'částka'],
  DATUM: ['Ostatní data', 'datum'],
};
export interface Finding {
  type: PiiType;
  start: number;
  end: number;
  /** false = nejisté, člověk má posoudit */ sure: boolean;
  by: 'pravidlo' | 'model' | 'výskyt' | 'ručně';
  /** určil člověk nebo slovník: skryje se i s vypnutým druhem */ forced?: boolean;
}
/** Úsek, který vydal model (@newmean-ai/pii). */
export interface ModelSpan {
  start: number;
  end: number;
  label: string;
}
