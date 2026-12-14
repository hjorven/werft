import en from './en.json';
import de from './de.json';
import type { Lang } from '../ui/format';

const DICTS: Record<Lang, Record<string, string>> = { en, de };
let lang: Lang = 'en';
let pseudo = false;
const plurals: Record<Lang, Intl.PluralRules> = { en: new Intl.PluralRules('en'), de: new Intl.PluralRules('de') };

export function setLang(l: Lang): void {
  lang = l;
  if (typeof document !== 'undefined') document.documentElement.lang = l;
}
export function getLang(): Lang { return lang; }
/** Pseudo-Sprache fuer Tests: +40 % Laenge, Umlaute. */
export function setPseudo(on: boolean): void { pseudo = on; }

export function detectLang(langs: readonly string[] | undefined): Lang {
  const first = langs && langs[0] ? langs[0].toLowerCase() : 'en';
  return first.startsWith('de') ? 'de' : 'en';
}

function fill(s: string, p?: Record<string, string | number>): string {
  if (!p) return s;
  return s.replace(/\{(\w+)\}/g, (_, k) => (p[k] !== undefined ? String(p[k]) : `{${k}}`));
}

function pseudoize(s: string): string {
  const map: Record<string, string> = { a: 'ä', o: 'ö', u: 'ü', e: 'é', A: 'Ä', O: 'Ö', U: 'Ü' };
  const body = s.replace(/[aouAOUe](?![^{]*\})/g, (c) => map[c] ?? c);
  const pad = Math.ceil(s.length * 0.4);
  return body + '·'.repeat(pad > 0 ? Math.min(pad, 24) : 0);
}

export function t(key: string, p?: Record<string, string | number>): string {
  const s = DICTS[lang][key] ?? DICTS.en[key] ?? key;
  const out = fill(s, p);
  return pseudo ? pseudoize(out) : out;
}

/** Mehrzahl: key.one / key.other mit {n}. */
export function tn(key: string, n: number, p: Record<string, string | number> = {}): string {
  const form = plurals[lang].select(n) === 'one' ? 'one' : 'other';
  return t(`${key}.${form}`, { n, ...p });
}

export function keys(l: Lang): string[] { return Object.keys(DICTS[l]); }
