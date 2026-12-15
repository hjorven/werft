// Alle Zahlen des Gameplays (01-gameplay.md Fassung 4, Abschnitt 15). Nur hier aendern.

export interface ShipClass {
  id: ClassId;
  planks: number;
  rig: number;
  value: number;
  cargo: number;
  minTime: number;
  tier: number;
  plan: number;
}

export type ClassId = 'dinghy' | 'fishing' | 'cutter' | 'schooner' | 'brig' | 'fluyt' | 'clipper';

export const CLASSES: readonly ShipClass[] = [
  { id: 'dinghy', planks: 20, rig: 0, value: 12, cargo: 0, minTime: 3, tier: 0, plan: 0 },
  { id: 'fishing', planks: 80, rig: 0, value: 60, cargo: 4, minTime: 6, tier: 0, plan: 100 },
  { id: 'cutter', planks: 300, rig: 20, value: 300, cargo: 15, minTime: 15, tier: 1, plan: 4000 },
  { id: 'schooner', planks: 1200, rig: 100, value: 1500, cargo: 60, minTime: 30, tier: 1, plan: 40000 },
  { id: 'brig', planks: 5000, rig: 450, value: 8000, cargo: 250, minTime: 60, tier: 2, plan: 300000 },
  { id: 'fluyt', planks: 20000, rig: 2000, value: 40000, cargo: 1000, minTime: 120, tier: 2, plan: 2e6 },
  { id: 'clipper', planks: 80000, rig: 9000, value: 200000, cargo: 4000, minTime: 240, tier: 3, plan: 8e6 },
];

export type TierId = 'beach' | 'timber' | 'drydock' | 'greatdock';
export const TIERS: readonly { id: TierId; cost: number; maxBerths: number }[] = [
  { id: 'beach', cost: 0, maxBerths: 2 },
  { id: 'timber', cost: 3000, maxBerths: 4 },
  { id: 'drydock', cost: 120000, maxBerths: 7 },
  { id: 'greatdock', cost: 4e6, maxBerths: 10 },
];

/** Kosten des Bauplatzes Nummer n (2 bis 10). */
export const BERTH_COST: Record<number, number> = {
  2: 300, 3: 8000, 4: 30000, 5: 4e5, 6: 1.5e6, 7: 5e6, 8: 60e6, 9: 150e6, 10: 400e6,
};

export type StationId = 'carpenter' | 'woodcutter' | 'sawpit' | 'ropewalk';
export const STATION_IDS: readonly StationId[] = ['woodcutter', 'sawpit', 'carpenter', 'ropewalk'];
export const STATIONS: Record<StationId, { base: number; growth: number; rate: number }> = {
  carpenter: { base: 10, growth: 1.15, rate: 1 },
  woodcutter: { base: 12, growth: 1.15, rate: 1 }, // 0,5 Staemme/s = 1 Planke/s
  sawpit: { base: 15, growth: 1.15, rate: 1 },
  ropewalk: { base: 60, growth: 1.16, rate: 0.5 },
};
export const MILESTONES = [10, 25, 50, 100, 150, 200, 250, 300, 400, 500];

export const TOOLS = { base: 1000, factor: 25, max: 5 };
export const HAMMER = [50, 200];
export const DRIFTWOOD = 300;

export interface Route { id: RouteId; duration: number; price: number; demand: number; cost: number }
export type RouteId = 'fish' | 'town' | 'islands' | 'mainland' | 'farcoast' | 'spice' | 'fog';
export const ROUTES: readonly Route[] = [
  { id: 'fish', duration: 45, price: 4, demand: 80, cost: 0 },
  { id: 'town', duration: 120, price: 16, demand: 400, cost: 2000 },
  { id: 'islands', duration: 300, price: 60, demand: 2000, cost: 25000 },
  { id: 'mainland', duration: 600, price: 180, demand: 10000, cost: 4e5 },
  { id: 'farcoast', duration: 1800, price: 800, demand: 50000, cost: 4e6 },
  { id: 'spice', duration: 3600, price: 2200, demand: 250000, cost: 8e8 },
  // Belohnung der Nebelkueste (12.3), steht ab Lauf 3 zur Verfuegung
  { id: 'fog', duration: 900, price: 500, demand: 30000, cost: 1e6 },
];

export const KONTOR_COST = 8000;
export const MOORING = { base: 200, growth: 1.18, free: 2 };
export const CAPTAIN_SHARE = 0.25;
export const RETIRE_SHARE = 0.5;

export type FigureId = 'foreman' | 'shipowner' | 'orderbook' | 'master';
export const FIGURES: Record<FigureId, { cost: number }> = {
  foreman: { cost: 5000 },
  shipowner: { cost: 150000 },
  orderbook: { cost: 1e6 },
  master: { cost: 3e6 },
};
export const MASTER_PAYBACK = { def: 20 * 60, min: 5 * 60, max: 60 * 60 };

export type GoalId = 'crane' | 'lighthouse' | 'market' | 'sailloft' | 'quay' | 'customs';
export const GOALS: readonly { id: GoalId; planks: number }[] = [
  { id: 'crane', planks: 250000 },
  { id: 'lighthouse', planks: 500000 },
  { id: 'market', planks: 800000 },
  { id: 'sailloft', planks: 1.2e6 },
  { id: 'quay', planks: 1.7e6 },
  { id: 'customs', planks: 2.7e6 },
];
export const GOAL_FX = {
  craneTime: 0.8,
  lighthouseSpeed: 1.15,
  marketHalfLife: 30,
  sailloftRope: 2,
  quayDemand: 1.3,
  customsPrice: 1.2,
};

export const MARKET = { drop: 0.97, halfLife: 60 };
export const EXPORT = { plank: 0.1, rig: 0.25, rigMinCap: 50, capFactor: 10 };

export const TAP = {
  timeCut: 0.2,
  tailwind: 0.05,
  maxPerSecond: 5,
  chainShare: 0.15,
  holdRate: 2,
};
export const CHRISTEN = { bonus: 1.25, windowMs: 120, wideWindowMs: 240, periodMs: 1200 };
export const AUTO_LAUNCH_DELAY = 5;

export const CHARTS = { divisor: 300000, bonus: 0.1, minGain: 10 };
export const HEIRLOOM_THRESHOLDS = [10, 20, 35, 50, 75, 100];
export type HeirloomId =
  | 'toolbox' | 'flotsam' | 'oldcrew' | 'logbook' | 'captainschool' | 'pilot'
  | 'yardsite' | 'tradingbook' | 'foresight' | 'calmmarket' | 'masterstart' | 'greatplans';
export const HEIRLOOMS: readonly [HeirloomId, HeirloomId][] = [
  ['toolbox', 'flotsam'],
  ['oldcrew', 'logbook'],
  ['captainschool', 'pilot'],
  ['yardsite', 'tradingbook'],
  ['foresight', 'calmmarket'],
  ['masterstart', 'greatplans'],
];

export type CoastId = 'home' | 'fjord' | 'fog' | 'reef' | 'ice';
export const COASTS: readonly CoastId[] = ['home', 'fjord', 'fog', 'reef', 'ice'];
export const COAST_RULES = {
  fjord: { wood: 2, rope: 0.5 },
  fog: { duration: 1.5, price: 2 },
  reef: { mooring: 0.5, pilotFrom: 4, pilotBase: 5000, pilotGrowth: 1.2, pilotServes: 3 },
  ice: { cycle: 600, winter: 180, yard: 0.5, trade: 2 },
};
export const COAST_REWARD_CARGO = 1.2;

export const EVENTS = {
  bottleMin: 300, bottleMax: 600, bottleLife: 20, bottleIncome: 120,
  orderEvery: 900, orderJitter: 180, orderWindow: 600, orderIncome: 300, orderOfferLife: 120,
};

export const OFFLINE = { maxHours: 24, foresightHours: 48, maxStep: 5, autoEvery: 10 };
export const TICK = 0.1;
