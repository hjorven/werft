import {
  CLASSES, DRIFTWOOD, HEIRLOOM_THRESHOLDS, HEIRLOOMS, ROUTES, MOORING,
  type CoastId, type FigureId, type GoalId, type HeirloomId, type StationId,
} from './balance';

export interface Slip {
  cls: number;
  planks: number;
  rig: number;
  elapsed: number;
  ready: boolean;
  readyFor: number;
  /** null = Regel, sonst Wahl des Spielers fuer das fertige Schiff */
  choice: null | 'keep' | 'sell';
  /** naechste Klasse, gilt nach dem Stapellauf */
  next: number | null;
}

export interface Ship {
  id: number;
  cls: number;
  route: number; // Index in ROUTES, -1 = im Hafen
  /** Zielroute, gilt ab der naechsten Abfahrt */
  target: number;
  rem: number; // Restfahrzeit, 0 = im Hafen
  pay: number; // Anteil, der bei Rueckkehr ausgezahlt wird
  dur: number; // Dauer der laufenden Fahrt
}

export interface SpecialOrder {
  cls: number;
  count: number;
  done: number;
  until: number; // Spielzeit Ende (nur angenommen)
  offerUntil: number;
  reward: number;
  accepted: boolean;
}

export interface Stats {
  launched: number;
  sold: number;
  kept: number;
  perfect: number;
  taps: number;
  trips: number;
  perClass: number[];
  bottles: number;
  orders: number;
  earnedSale: number;
  earnedFreight: number;
  earnedExport: number;
  retired: number;
  maxIncome: number;
}

export interface GameState {
  version: 1;
  seed: number;
  rng: number;
  t: number; // Spielzeit dieses Laufs in s
  money: number;
  lifetime: number; // Erloese dieses Laufs
  lifetimeAll: number; // Erloese aller Laeufe (Seekarten)
  charts: number;
  coast: CoastId;
  coastIndex: number; // 0..4, >=5 Endlosmodus
  endless: boolean;
  runs: number;
  heirlooms: Partial<Record<number, HeirloomId>>;
  perks: { ropeX2: boolean; fogRoute: boolean; cargo: boolean; credits: boolean };
  coastClipper: boolean;

  driftwood: number;
  logs: number;
  stockP: number;
  stockR: number;
  stations: Record<StationId, number>;
  gifted: boolean;
  /** ungenutzte Zimmermann-Leistung, solange ein fertiges Schiff auf den Stapellauf wartet */
  carpIdle?: number;
  /** Erzaehlung: gesehene Zettel, erledigte Kapitel dieses Laufs, Zaehlerstand bei Laufbeginn */
  story?: { seen: string[]; ch: number[]; base: { launched: number; kept: number; trips: number; perClass: number[] } };
  tools: number;
  hammer: number;

  tier: number;
  berths: number;
  plans: number; // hoechster gekaufter Bauplan (Klassenindex)
  slips: Slip[];
  planksLaid: number;
  goals: GoalId[];

  market: number[];
  kontor: boolean;
  routes: number[]; // freigeschaltete Routen
  moorings: number;
  mooringsBought: number;
  fleet: Ship[];
  nextShipId: number;
  keepNew: boolean;
  figures: FigureId[];
  orderbook: { upgrade: boolean; keepEvery: number };
  masterOn: boolean;
  masterPayback: number;
  goal: string | null; // Sparziel (Kauf-Kennung)
  pilots: number;

  bottle: { at: number; until: number } | null;
  nextBottle: number;
  order: SpecialOrder | null;
  nextOrder: number;

  incHist: number[]; // Einnahmen je Sekunde, Ring ueber 600 s
  incIdx: number;
  incAcc: number;
  incSecT: number;
  incCount: number;

  tapLog: number[]; // Zeitpunkte gewerteter Tipps (letzte Sekunde)
  tailwindLog: number[]; // Zeitpunkte von Tipps mit Rueckenwind (10 s)
  stats: Stats;
  achievements: string[];
  firstLaunchAt: number | null;
  log: { t: number; e: string }[];
}

export function hasHeirloom(s: GameState, h: HeirloomId): boolean {
  return Object.values(s.heirlooms).includes(h);
}

export function newSlip(cls: number): Slip {
  return { cls, planks: 0, rig: 0, elapsed: 0, ready: false, readyFor: 0, choice: null, next: null };
}

export function emptyStats(): Stats {
  return {
    launched: 0, sold: 0, kept: 0, perfect: 0, taps: 0, trips: 0, perClass: CLASSES.map(() => 0),
    bottles: 0, orders: 0, earnedSale: 0, earnedFreight: 0, earnedExport: 0, retired: 0, maxIncome: 0,
  };
}

/** Neuer Spielstand (erster Lauf). */
export function createState(seed = 1): GameState {
  const s: GameState = {
    version: 1, seed, rng: seed >>> 0 || 1, t: 0, money: 0, lifetime: 0, lifetimeAll: 0, charts: 0,
    coast: 'home', coastIndex: 0, endless: false, runs: 0, heirlooms: {},
    perks: { ropeX2: false, fogRoute: false, cargo: false, credits: false }, coastClipper: false,
    driftwood: DRIFTWOOD, logs: 0, stockP: 0, stockR: 0,
    stations: { carpenter: 0, woodcutter: 0, sawpit: 0, ropewalk: 0 }, gifted: false, tools: 0, hammer: 0,
    tier: 0, berths: 1, plans: 0, slips: [newSlip(0)], planksLaid: 0, goals: [],
    market: CLASSES.map(() => 1), kontor: false, routes: [], moorings: 0, mooringsBought: 0, fleet: [], nextShipId: 1,
    keepNew: true, figures: [], orderbook: { upgrade: true, keepEvery: 1 }, masterOn: true, masterPayback: 1200,
    goal: null, pilots: 0,
    bottle: null, nextBottle: 360, order: null, nextOrder: 900,
    incHist: new Array(600).fill(0), incIdx: 0, incAcc: 0, incSecT: 0, incCount: 0,
    tapLog: [], tailwindLog: [], stats: emptyStats(), achievements: [], firstLaunchAt: null, log: [],
  };
  return s;
}

/** Startzustand eines neuen Laufs mit Erbstuecken (Neue Kueste). */
export function applyRunStart(s: GameState): void {
  if (hasHeirloom(s, 'toolbox')) s.tools = 1;
  if (hasHeirloom(s, 'flotsam')) s.money += 5000;
  if (hasHeirloom(s, 'oldcrew')) {
    s.stations.woodcutter = 10; s.stations.sawpit = 10; s.stations.carpenter = 10;
  }
  if (hasHeirloom(s, 'logbook')) s.plans = 3;
  if (hasHeirloom(s, 'yardsite')) {
    s.tier = 1; s.berths = 4;
    while (s.slips.length < 4) s.slips.push(newSlip(0));
  }
  if (hasHeirloom(s, 'tradingbook')) {
    s.kontor = true; s.routes = [0, 1, 2]; s.moorings = 10;
  }
  if (hasHeirloom(s, 'masterstart')) s.figures.push('master');
  if (s.kontor && s.moorings < MOORING.free) s.moorings = MOORING.free;
  void ROUTES; void HEIRLOOMS; void HEIRLOOM_THRESHOLDS;
}

// ---------- Zufall (mulberry32, Zustand im Spielstand) ----------
export function rand(s: GameState): number {
  let t = (s.rng = (s.rng + 0x6d2b79f5) >>> 0);
  t = Math.imul(t ^ (t >>> 15), t | 1);
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
}
