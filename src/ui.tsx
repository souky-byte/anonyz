/** Drobné stavební prvky rozhraní. */
import { useState } from 'preact/hooks';
import type { PiiType } from './detect/index.ts';

const PATHS = {
  lock: 'M6 11V8a6 6 0 0 1 12 0v3M5 11h14v10H5z',
  upload: 'M12 16V4m0 0L7 9m5-5 5 5M4 16v4h16v-4',
  check: 'm5 13 4 4L19 7',
  key: 'm21 2-2 2m-7.6 7.6a5.5 5.5 0 1 1-7.8 7.8 5.5 5.5 0 0 1 7.8-7.8zm0 0 4.1-4.1m0 0 3 3L22 7l-3-3m-3.5 3.5L19 4',
  plus: 'M12 5v14M5 12h14',
  undo: 'M9 14 4 9l5-5M4 9h10a6 6 0 0 1 0 12h-3',
  save: 'M5 3h11l3 3v15H5zM8 3v6h7V3M8 21v-7h8v7',
  copy: 'M9 9h11v11H9zM5 15H4V4h11v1',
  reset: 'M4 12a8 8 0 1 0 3-6.2M4 4v4h4',
  file: 'M6 3h8l5 5v13H6zM14 3v5h5',
  eye: 'M2 12s4-7 10-7 10 7 10 7-4 7-10 7S2 12 2 12zM12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6z',
};
export const Icon = ({ n }: { n: keyof typeof PATHS }) => (
  <svg
    class="icon"
    viewBox="0 0 24 24"
    width="18"
    height="18"
    fill="none"
    stroke="currentColor"
    stroke-width="2"
    stroke-linecap="round"
    stroke-linejoin="round"
    aria-hidden="true"
  >
    <path d={PATHS[n]} />
  </svg>
);
export const Logo = () => (
  <svg viewBox="0 0 32 32" width="30" height="30" aria-hidden="true">
    <rect width="32" height="32" rx="8" fill="var(--accent)" />
    <rect x="7" y="8" width="18" height="4" rx="1" fill="#fff" opacity=".55" />
    <rect x="7" y="14" width="18" height="5" rx="1" fill="#fff" />
    <rect x="7" y="21" width="10" height="4" rx="1" fill="#fff" opacity=".55" />
  </svg>
);

/** Barva podle toho, co údaj prozrazuje: kdo, kde, kontakt, číslo, peníze. */
const HUE: Partial<Record<PiiType, string>> = {
  OSOBA: 'who',
  PROFIL: 'who',
  ADRESA: 'where',
  DS: 'where',
  TELEFON: 'contact',
  EMAIL: 'contact',
  SIT: 'contact',
  NAROZENI: 'number',
  RC: 'number',
  DOKLAD: 'number',
  ID: 'number',
  SPZ: 'number',
  DIC: 'number',
  UCET: 'money',
  KARTA: 'money',
  CASTKA: 'money',
  ICO: 'number',
  DATUM: 'number',
};
export const hue = (t: PiiType) => 'h-' + (HUE[t] ?? 'other');

export function Segments<T extends string>({
  label,
  value,
  options,
  onChange,
}: {
  label: string;
  value: T;
  options: [T, string][];
  onChange: (v: T) => void;
}) {
  return (
    <div class="seg" role="group" aria-label={label}>
      {options.map(([v, t]) => (
        <button key={v} type="button" aria-pressed={v === value} onClick={() => onChange(v)}>
          {t}
        </button>
      ))}
    </div>
  );
}
export const FileButton = ({
  id,
  accept,
  multiple,
  primary,
  folder,
  link,
  children,
  onFiles,
}: {
  id?: string;
  accept?: string;
  multiple?: boolean;
  primary?: boolean;
  folder?: boolean;
  link?: boolean;
  children: preact.ComponentChildren;
  onFiles: (f: FileList) => void;
}) => (
  <label class={link ? 'btn aslink' : primary ? 'btn primary' : 'btn'}>
    {children}
    <input
      id={id}
      class="sr"
      type="file"
      accept={accept}
      multiple={multiple}
      {...(folder && { webkitdirectory: true })}
      onChange={(e) => {
        if (e.currentTarget.files?.length) onFiles(e.currentTarget.files);
        e.currentTarget.value = '';
      }}
    />
  </label>
);

/** Pole na heslo. Není to formulář, protože bývá uvnitř jiného formuláře. */
export function Secret({
  label,
  action,
  onSubmit,
  optional,
  hint,
  error,
}: {
  label: string;
  action: string;
  onSubmit: (password: string) => void;
  optional?: boolean;
  hint?: string;
  error?: string;
}) {
  const [v, setV] = useState('');
  const go = () => {
    if (v || optional) onSubmit(v);
  };
  return (
    <div class="secret">
      <label>
        {label}
        <div class="row join">
          <input
            type="password"
            autocomplete="off"
            autofocus={!optional}
            value={v}
            onInput={(e) => setV(e.currentTarget.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.preventDefault();
                go();
              }
            }}
          />
          <button type="button" class={optional ? '' : 'primary'} disabled={!v && !optional} onClick={go}>
            {action}
          </button>
        </div>
      </label>
      {hint && <p class="soft">{hint}</p>}
      {error && (
        <p class="error" role="alert">
          {error}
        </p>
      )}
    </div>
  );
}
