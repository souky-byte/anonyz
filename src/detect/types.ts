export type PiiType = 'OSOBA' | 'ADRESA' | 'NAROZENI' | 'RC' | 'TELEFON' | 'EMAIL' | 'UCET' | 'KARTA' | 'DIC' | 'DOKLAD' | 'ID' | 'DS' | 'SPZ' | 'SIT' | 'PROFIL' | 'TAJNE' | 'FIRMA' | 'JINE';
export interface Finding { type: PiiType; start: number; end: number; /** false = nejisté, člověk má posoudit */ sure: boolean; by: 'pravidlo' | 'model' | 'výskyt' | 'ručně'; }
/** Úsek, který vydal model (@newmean-ai/pii). */
export interface ModelSpan { start: number; end: number; label: string }
