// Farbableitung (03-design 3.2): alle Flaechen aus dem Farbton der Akzentfarbe, Akzent-Varianten mit
// geprueftem Kontrast (Grafik >= 3,1 auf --paper und --paper-2, Text >= 4,6 auf der unguenstigeren Flaeche).
import type { CoastId } from '../core/balance';

export const ACCENTS: Record<string, string> = {
  cobalt: '#2424ff', violet: '#7a2cff', purple: '#b02be3', magenta: '#ff2e93', crimson: '#d6143c', vermilion: '#ee3a17',
  orange: '#ff7a00', gold: '#f2b200', lime: '#9bd400', green: '#1fb043', patina: '#10b08b', turquoise: '#00a8dc',
};
export const COAST_ACCENT: Record<CoastId, string> = {
  home: 'vermilion', fjord: 'cobalt', fog: 'patina', reef: 'magenta', ice: 'turquoise',
};

type RGB = [number, number, number];

export function hexToRgb(hex: string): RGB {
  const v = parseInt(hex.slice(1), 16);
  return [(v >> 16) & 255, (v >> 8) & 255, v & 255];
}
export function rgbToHex([r, g, b]: RGB): string {
  return '#' + [r, g, b].map((x) => Math.round(Math.max(0, Math.min(255, x))).toString(16).padStart(2, '0')).join('');
}

export function rgbToHsl([r, g, b]: RGB): [number, number, number] {
  r /= 255; g /= 255; b /= 255;
  const mx = Math.max(r, g, b), mn = Math.min(r, g, b);
  const l = (mx + mn) / 2;
  if (mx === mn) return [0, 0, l];
  const d = mx - mn;
  const s = l > 0.5 ? d / (2 - mx - mn) : d / (mx + mn);
  let h = mx === r ? (g - b) / d + (g < b ? 6 : 0) : mx === g ? (b - r) / d + 2 : (r - g) / d + 4;
  h *= 60;
  return [h, s, l];
}

export function hslToRgb(h: number, s: number, l: number): RGB {
  const k = (n: number) => (n + h / 30) % 12;
  const a = s * Math.min(l, 1 - l);
  const f = (n: number) => l - a * Math.max(-1, Math.min(k(n) - 3, Math.min(9 - k(n), 1)));
  return [Math.round(f(0) * 255), Math.round(f(8) * 255), Math.round(f(4) * 255)];
}

export function luminance([r, g, b]: RGB): number {
  const c = (x: number) => { x /= 255; return x <= 0.03928 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4; };
  return 0.2126 * c(r) + 0.7152 * c(g) + 0.0722 * c(b);
}
export function contrast(a: RGB, b: RGB): number {
  const la = luminance(a), lb = luminance(b);
  return (Math.max(la, lb) + 0.05) / (Math.min(la, lb) + 0.05);
}

/** Helligkeit im HSL-Raum verschieben, bis der Kontrast gegen alle Flaechen reicht. */
function fit(base: RGB, grounds: RGB[], min: number, night: boolean): RGB {
  const [h, s, l0] = rgbToHsl(base);
  const ok = (c: RGB) => grounds.every((g) => contrast(c, g) >= min);
  if (ok(base)) return base;
  for (let i = 1; i <= 100; i++) {
    const l = night ? l0 + i * 0.005 : l0 - i * 0.005;
    if (l < 0 || l > 1) break;
    const c = hslToRgb(h, s, l);
    if (ok(c)) return c;
  }
  return night ? [255, 255, 255] : [0, 0, 0];
}

export interface Palette {
  paper: string; paper2: string; ink: string; inkSoft: string; line: string; acc: string; accText: string; night: boolean;
}

export function palette(accentHex: string, night: boolean): Palette {
  const base = hexToRgb(accentHex);
  const [h] = rgbToHsl(base);
  const P = (s: number, l: number) => hslToRgb(h, s / 100, l / 100);
  const paper = night ? P(40, 11) : P(32, 93);
  const paper2 = night ? P(38, 15) : P(30, 88);
  const ink = night ? P(45, 88) : P(40, 12);
  const inkSoft = night ? P(22, 68) : P(22, 34);
  const line = night ? P(25, 32) : P(22, 62);
  const acc = fit(base, [paper, paper2], 3.1, night);
  const accText = fit(base, [paper, paper2], 4.6, night);
  return {
    paper: rgbToHex(paper), paper2: rgbToHex(paper2), ink: rgbToHex(ink), inkSoft: rgbToHex(inkSoft), line: rgbToHex(line),
    acc: rgbToHex(acc), accText: rgbToHex(accText), night,
  };
}
