// Alle Stilzahlen der Szene: Tonwerte, Richtungen, Abstaende, Klassen-Abmessungen.

/** [Grundton, Lichtgewicht, Schraffurwinkel, Modus] */
export type Tone = [number, number, number, number];

const H = 0, V = Math.PI / 2, D1 = 0.9, D2 = 1.2;
export const T: Record<string, Tone> = {
  ground: [0, 0, 0, 4],
  wall: [0.08, 0.6, V, 0],
  wallDark: [0.3, 0.45, V, 0],
  roof: [0.36, 0.35, H, 0],
  roofDark: [0.5, 0.3, H, 0],
  wood: [0.35, 0.3, H, 0],
  ramp: [0.12, 0.25, H, 0],
  woodDark: [0.55, 0.25, H, 0],
  post: [0.55, 0.2, V, 0],
  stone: [0.25, 0.45, D2, 0],
  rock: [0.45, 0.4, D1, 0],
  crown: [0.25, 0.55, D1, 0],
  crownDark: [0.4, 0.45, D1, 0],
  trunk: [0.5, 0.3, V, 0],
  plank: [0.26, 0.42, H, 1],
  fill: [0.8, 0, H, 0],
  keel: [0.6, 0.3, H, 0],
  frame: [0.45, 0.3, V, 0],
  hull: [0.26, 0.42, H, 3],
  deck: [0.08, 0.3, H, 0],
  mast: [0.55, 0.2, V, 0],
  sail: [0.0, 0.1, V, 2],
  sailFar: [0.0, 0.1, V, 0],
  log: [0.2, 0.5, D2, 0],
  rope: [0.3, 0.4, D1, 0],
  figure: [0.5, 0.3, 0.4, 0],
  head: [0.05, 0.4, 0.4, 0],
  paper: [0.0, 0.08, H, 0],
  water: [0, 0, 0, 5],
  reed: [0.4, 0.2, V, 0],
  hill: [0, 0, D1, 7],
  sky: [0, 0, H, 6],
  cloud: [0.0, 0.42, H, 0],
  smoke: [0.0, 0.3, H, 0],
  shirt: [0.02, 0.3, 0.4, 0],
  legs: [0.62, 0.2, V, 0],
  cap: [0.5, 0.2, H, 0],
};

export interface ClassLook { L: number; B: number; D: number; S: number; F: number; masts: number; rig: 'none' | 'gaff' | 'square'; highStern: boolean; bowsprit: boolean }

// Abmessungen in Welt-Einheiten. S (Gaenge) wie 03-design 3.5: 2, 4, 5, 6, 8, 10, 12.
export const LOOKS: ClassLook[] = [
  { L: 3.4, B: 1.3, D: 0.6, S: 2, F: 5, masts: 0, rig: 'none', highStern: false, bowsprit: false },
  { L: 4.6, B: 1.7, D: 0.85, S: 4, F: 5, masts: 0, rig: 'none', highStern: false, bowsprit: false },
  { L: 6.4, B: 2.1, D: 1.1, S: 5, F: 7, masts: 1, rig: 'gaff', highStern: false, bowsprit: false },
  { L: 9.0, B: 2.6, D: 1.4, S: 6, F: 9, masts: 2, rig: 'gaff', highStern: false, bowsprit: false },
  { L: 11.5, B: 3.2, D: 1.8, S: 8, F: 9, masts: 2, rig: 'square', highStern: false, bowsprit: false },
  { L: 13.5, B: 3.8, D: 2.1, S: 10, F: 9, masts: 3, rig: 'square', highStern: true, bowsprit: false },
  { L: 16.5, B: 4.1, D: 2.4, S: 12, F: 10, masts: 3, rig: 'square', highStern: false, bowsprit: true },
];

export const SLIP_GAP = [5.6, 5.6, 8.6, 11];
export const SLIP_X0 = -4;
export const SLIP_Z = 0.4;
export const SHORE_Z = 3.2;
export const WATER_Y = -0.35;

/** Linienabstand in Stichpixeln (1 Stichpixel = 1 CSS-px bei Qualitaet high/mid) */
export function spacing(phone: boolean, calm: boolean): number {
  return 3 + (calm ? 1 : 0) + (phone ? 0 : 0);
}

export type Quality = 'low' | 'mid' | 'high';

/** Geraetepixel je Stichpixel. high/mid: 1 Stichpixel = 1 CSS-px (dpr hoechstens 3), low: 1,5 CSS-px. */
export function stitchPx(dpr: number, q: Quality): number {
  const d = Math.min(dpr, 3);
  return Math.max(1, Math.round(q === 'low' ? d * 1.5 : d));
}

/**
 * Zoomstufen nah / Werft / Uebersicht: [Mindesthoehe, Mindestbreite] in Welt-Einheiten.
 * Hochkant bestimmt die Breite die Hoehe, quer die Hoehe.
 */
export function zoomView(phone: boolean, tablet: boolean): [number, number][] {
  if (phone) return [[9, 15], [13, 22], [20, 34]];
  if (tablet) return [[11, 17], [18, 27], [30, 44]];
  return [[14, 12], [22, 15], [40, 0]];
}

/** Anteil des Meeres am unteren Bildrand */
export function seaShare(phone: boolean, portrait: boolean): number {
  return phone && portrait ? 0.16 : portrait ? 0.2 : 0.26;
}

/** Hang hinter der Werft: Hoehe y an Tiefe z (Fuss bei z = -10, Kuppe bei z = -14, Hoehe 2,4) */
export function hillY(z: number): number {
  const t = Math.min(1, Math.max(0, (-z - 10) / 4));
  return 2.4 * t * t * (3 - 2 * t);
}

export const CAMERA = { yaw: -29 * Math.PI / 180, pitch: 31 * Math.PI / 180, dist: 80 };
export const ANIM_FPS = 12;
