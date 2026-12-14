// Zahlen und Zeiten (03-design 4.8): drei gueltige Stellen, eigene Endungen EN/DE.
export type Lang = 'en' | 'de';

const SUFFIX: Record<Lang, string[]> = {
  en: ['', 'K', 'M', 'B', 'T', 'Qa', 'Qi', 'Sx', 'Sp', 'Oc', 'No'],
  de: ['', ' Tsd.', ' Mio.', ' Mrd.', ' Bio.', ' Brd.', ' Trio.', ' Trd.', ' Qua.', ' Qrd.', ' Qui.'],
};

function sep(lang: Lang, s: string): string {
  return lang === 'de' ? s.replace('.', ',') : s;
}

/** Ganze Zaehler mit Tausendertrennung. */
export function fmtInt(n: number, lang: Lang): string {
  const v = Math.round(n);
  const s = Math.abs(v).toString().replace(/\B(?=(\d{3})+(?!\d))/g, lang === 'de' ? '.' : ',');
  return (v < 0 ? '−' : '') + s;
}

/** Drei gueltige Stellen; ohne Endung entfallen Nullen nach dem Komma, mit Endung bleiben sie (1.00K). */
export function fmtNum(n: number, lang: Lang): string {
  if (!Number.isFinite(n)) return '—';
  const neg = n < 0;
  const a = Math.abs(n);
  if (a < 1e-9) return '0';
  let out: string;
  if (a >= 1e33) {
    const e = Math.floor(Math.log10(a));
    let m = a / 10 ** e, ex = e;
    if (Number(m.toFixed(1)) >= 10) { m /= 10; ex++; }
    out = sep(lang, m.toFixed(1)) + 'e' + ex;
  } else if (a < 999.5) {
    const d = a >= 100 ? 0 : a >= 10 ? 1 : 2;
    let s = a.toFixed(d);
    if (s.includes('.')) s = s.replace(/0+$/, '').replace(/\.$/, '');
    out = sep(lang, s);
  } else {
    let k = Math.floor(Math.log10(a) / 3);
    let m = a / 1000 ** k;
    // Rundung kann 1000 ergeben: dann naechste Endung
    const d = () => (m >= 100 ? 0 : m >= 10 ? 1 : 2);
    if (Number(m.toFixed(d())) >= 1000) { k++; m = a / 1000 ** k; }
    out = sep(lang, m.toFixed(d())) + SUFFIX[lang][k];
  }
  return (neg ? '−' : '') + out;
}

/** Zeitspanne: unter 1 h "4:30", darueber "1 h 12", ueber 24 h "> 1 day". */
export function fmtTime(sec: number, lang: Lang): string {
  if (!Number.isFinite(sec) || sec < 0) return '—';
  if (sec >= 86400) return lang === 'de' ? '> 1 Tag' : '> 1 day';
  const s = Math.ceil(sec);
  if (s < 3600) return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
  const m = Math.floor(s / 60);
  return `${Math.floor(m / 60)} h ${String(m % 60).padStart(2, '0')}`;
}

/** Ungefaehre Dauer in Minuten ("~9 min"). */
export function fmtMinutes(sec: number, lang: Lang): string {
  if (!Number.isFinite(sec) || sec < 0) return '—';
  if (sec >= 86400) return lang === 'de' ? '> 1 Tag' : '> 1 day';
  const m = Math.max(1, Math.ceil(sec / 60));
  if (m < 60) return `~${m} min`;
  return `~${Math.floor(m / 60)} h ${String(m % 60).padStart(2, '0')}`;
}

export function fmtPct(x: number, lang: Lang): string {
  const v = Math.round(x * 100);
  return lang === 'de' ? `${v} %` : `${v}%`;
}
