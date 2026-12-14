// Raten, Kosten, Faktoren und Schaetzungen (stationaeres Einkommen) fuer Anzeige, Werftmeister und Testspieler.
import {
  BERTH_COST, CAPTAIN_SHARE, CHARTS, CLASSES, COAST_REWARD_CARGO, COAST_RULES, EXPORT, FIGURES, GOAL_FX, HAMMER,
  KONTOR_COST, MARKET, MILESTONES, MOORING, ROUTES, STATIONS, TIERS, TOOLS,
  type FigureId, type StationId,
} from './balance';
import { hasHeirloom, type GameState } from './state';

export const LN2 = Math.log(2);

export function revenueFactor(s: GameState): number {
  return 1 + CHARTS.bonus * s.charts;
}

export function isWinter(s: GameState): boolean {
  if (s.coast !== 'ice') return false;
  const c = COAST_RULES.ice;
  return s.t % c.cycle >= c.cycle - c.winter;
}

export function milestonesReached(n: number): number {
  let m = 0;
  for (const x of MILESTONES) if (n >= x) m++;
  return m;
}

export function nextMilestone(n: number): number | null {
  for (const x of MILESTONES) if (n < x) return x;
  return null;
}

export function stationRate(s: GameState, st: StationId, n = s.stations[st], tools = s.tools, goals = s.goals): number {
  let r = n * STATIONS[st].rate * 2 ** milestonesReached(n) * 2 ** tools;
  if (st === 'ropewalk') {
    if (goals.includes('sailloft')) r *= GOAL_FX.sailloftRope;
    if (s.perks.ropeX2) r *= 2;
    if (s.coast === 'fjord') r *= COAST_RULES.fjord.rope;
  }
  if ((st === 'woodcutter' || st === 'sawpit') && s.coast === 'fjord') r *= COAST_RULES.fjord.wood;
  if (isWinter(s)) r *= COAST_RULES.ice.yard;
  return r;
}

/** Durchsatz der Holzkette in Planken/s. */
export function chainRate(s: GameState): number {
  if (s.driftwood > 0) return stationRate(s, 'carpenter');
  return Math.min(stationRate(s, 'woodcutter'), stationRate(s, 'sawpit'), stationRate(s, 'carpenter'));
}

/** Engpass der Holzkette (null solange Treibholz da ist). */
export function bottleneck(s: GameState): StationId | null {
  if (s.driftwood > 0) return null;
  const ids: StationId[] = ['woodcutter', 'sawpit', 'carpenter'];
  let best: StationId = 'woodcutter';
  for (const id of ids) if (stationRate(s, id) < stationRate(s, best) - 1e-9) best = id;
  const rates = ids.map((i) => stationRate(s, i));
  if (Math.max(...rates) - Math.min(...rates) < 1e-9) return null;
  return best;
}

export function minTime(s: GameState, cls: number): number {
  return CLASSES[cls].minTime * (s.goals.includes('crane') ? GOAL_FX.craneTime : 1);
}

export function cargoOf(s: GameState, cls: number): number {
  return CLASSES[cls].cargo * (s.perks.cargo ? COAST_REWARD_CARGO : 1);
}

export function routeParams(s: GameState, i: number): { d: number; p: number; N: number } {
  const r = ROUTES[i];
  let d = r.duration, p = r.price, N = r.demand;
  if (s.goals.includes('lighthouse')) d /= GOAL_FX.lighthouseSpeed;
  if (hasHeirloom(s, 'pilot')) d /= 1.25;
  if (s.goals.includes('quay')) N *= GOAL_FX.quayDemand;
  if (s.goals.includes('customs')) p *= GOAL_FX.customsPrice;
  if (s.coast === 'fog') { d *= COAST_RULES.fog.duration; p *= COAST_RULES.fog.price; }
  return { d, p, N };
}

export function storageCap(s: GameState): { p: number; r: number } {
  const top = CLASSES[s.plans];
  return { p: EXPORT.capFactor * top.planks, r: Math.max(EXPORT.capFactor * top.rig, EXPORT.rigMinCap) };
}

export function marketHalfLife(s: GameState): number {
  return s.goals.includes('market') ? GOAL_FX.marketHalfLife : MARKET.halfLife;
}

export function marketDrop(s: GameState): number {
  return hasHeirloom(s, 'calmmarket') ? 0.98 : MARKET.drop;
}

// ---------- Kosten ----------
export function stationCount(s: GameState, st: StationId): number {
  const n = s.stations[st];
  return (st === 'woodcutter' || st === 'sawpit') && s.gifted ? n - 1 : n;
}

export function bulkCost(base: number, g: number, n: number, k: number): number {
  return base * g ** n * (g ** k - 1) / (g - 1);
}

export function maxAffordable(base: number, g: number, n: number, money: number): number {
  if (money <= 0) return 0;
  const k = Math.floor(Math.log(money * (g - 1) / (base * g ** n) + 1) / Math.log(g));
  // Rundung absichern
  let r = Math.max(0, k);
  while (r > 0 && bulkCost(base, g, n, r) > money * (1 + 1e-12)) r--;
  while (bulkCost(base, g, n, r + 1) <= money * (1 + 1e-12)) r++;
  return r;
}

export function stationCost(s: GameState, st: StationId, k = 1): number {
  const d = STATIONS[st];
  return bulkCost(d.base, d.growth, stationCount(s, st), k);
}

export function stationMax(s: GameState, st: StationId, money = s.money): number {
  const d = STATIONS[st];
  return maxAffordable(d.base, d.growth, stationCount(s, st), money);
}

export function mooringCost(s: GameState, k = 1): number {
  let f = 1;
  if (s.coast === 'reef') f *= COAST_RULES.reef.mooring;
  if (hasHeirloom(s, 'captainschool')) f *= 0.5;
  return bulkCost(MOORING.base * f, MOORING.growth, s.mooringsBought, k);
}

export function captainCost(s: GameState, cls: number): number {
  return hasHeirloom(s, 'captainschool') ? 0 : CAPTAIN_SHARE * CLASSES[cls].value;
}

export function berthCost(s: GameState): number | null {
  const n = s.berths + 1;
  if (n > TIERS[s.tier].maxBerths) return null;
  let c = BERTH_COST[n];
  if (n >= 8 && hasHeirloom(s, 'greatplans')) c *= 0.1;
  return c;
}

export function tierCost(s: GameState): number | null {
  if (s.tier >= TIERS.length - 1) return null;
  let c = TIERS[s.tier + 1].cost;
  if (s.tier + 1 === 3 && hasHeirloom(s, 'greatplans')) c *= 0.1;
  return c;
}

export function toolsCost(s: GameState): number | null {
  return s.tools >= TOOLS.max ? null : TOOLS.base * TOOLS.factor ** s.tools;
}

export function hammerCost(s: GameState): number | null {
  return s.hammer >= HAMMER.length ? null : HAMMER[s.hammer];
}

export function planCost(s: GameState): number | null {
  const k = s.plans + 1;
  if (k >= CLASSES.length) return null;
  return CLASSES[k].plan;
}

export function routeCost(s: GameState): { i: number; cost: number } | null {
  if (!s.kontor) return null;
  const order = routeOrder(s);
  for (const i of order) if (!s.routes.includes(i)) return { i, cost: ROUTES[i].cost };
  return null;
}

export function routeOrder(s: GameState): number[] {
  const o = [0, 1, 2, 3, 4];
  if (s.perks.fogRoute) o.push(6);
  o.push(5);
  return o;
}

export function pilotCost(s: GameState): number {
  const r = COAST_RULES.reef;
  return r.pilotBase * r.pilotGrowth ** s.pilots;
}

export function figureCost(_s: GameState, f: FigureId): number {
  return FIGURES[f].cost;
}

export { KONTOR_COST };

// ---------- Schaetzungen (stationaer, wie das Stufe-2-Modell) ----------

export interface YardOverrides {
  stations?: Partial<Record<StationId, number>>;
  classes?: number[];
  tools?: number;
  goals?: GameState['goals'];
}

/** Stationaeres Werft-Einkommen (Verkauf und Export) je s. */
export function yardIncome(s: GameState, o: YardOverrides = {}): number {
  const st = { ...s.stations, ...(o.stations ?? {}) };
  const tools = o.tools ?? s.tools;
  const goals = o.goals ?? s.goals;
  const r = (id: StationId) => stationRate(s, id, st[id], tools, goals);
  const F = s.driftwood > 0 ? r('carpenter') : Math.min(r('woodcutter'), r('sawpit'), r('carpenter'));
  const Rr = r('ropewalk');
  const classes = o.classes ?? s.slips.map((x) => x.cls);
  const tf = goals.includes('crane') ? GOAL_FX.craneTime : 1;
  let dp = 0, dr = 0;
  for (const k of classes) { dp += CLASSES[k].planks / (CLASSES[k].minTime * tf); dr += CLASSES[k].rig / (CLASSES[k].minTime * tf); }
  let sc = 1;
  if (dp > 0) sc = Math.min(sc, F / dp);
  if (dr > 0) sc = Math.min(sc, Rr / dr);
  const lam = new Map<number, number>();
  for (const k of classes) lam.set(k, (lam.get(k) ?? 0) + sc / (CLASSES[k].minTime * tf));
  const hl = goals.includes('market') ? GOAL_FX.marketHalfLife : MARKET.halfLife;
  const a = (1 - marketDrop(s)) * hl / LN2;
  let inc = 0;
  for (const [k, l] of lam) inc += CLASSES[k].value * l / (1 + a * l);
  if (s.driftwood <= 0) {
    inc += Math.max(0, Math.min(r('woodcutter'), r('sawpit')) - dp * sc) * EXPORT.plank;
    inc += Math.max(0, Rr - dr * sc) * EXPORT.rig;
  }
  return inc * revenueFactor(s);
}

/** Bestmoegliche Verteilung einer Flotte (Klassenliste) auf Routen, greedy nach Grenzertrag. */
export function assignFleet(s: GameState, fleet: number[], routes: number[] = s.routes): Map<number, number[]> {
  const L = new Map<number, number>();
  const out = new Map<number, number[]>();
  for (const r of routes) { L.set(r, 0); out.set(r, []); }
  if (!routes.length) return out;
  const idx = fleet.map((k, i) => ({ k, i })).sort((a, b) => cargoOf(s, b.k) - cargoOf(s, a.k));
  for (const { k, i } of idx) {
    const c = cargoOf(s, k);
    if (c <= 0) continue;
    let best = routes[0], bg = -1;
    for (const r of routes) {
      const { d, p, N } = routeParams(s, r);
      const l = L.get(r)!;
      const g = p * N * (Math.exp(-l / N) - Math.exp(-(l + c) / N)) / d;
      if (g > bg) { bg = g; best = r; }
    }
    L.set(best, L.get(best)! + c);
    out.get(best)!.push(i);
  }
  return out;
}

/** Stationaeres Fracht-Einkommen je s fuer eine Flotte (optimal verteilt). */
export function fleetIncome(s: GameState, fleet: number[] = s.fleet.map((x) => x.cls), routes: number[] = s.routes): number {
  if (!routes.length || !fleet.length) return 0;
  const a = assignFleet(s, fleet, routes);
  let tot = 0;
  for (const [r, list] of a) {
    const { d, p, N } = routeParams(s, r);
    let L = 0;
    for (const i of list) L += cargoOf(s, fleet[i]);
    tot += p * N * (1 - Math.exp(-L / N)) / d;
  }
  return tot * revenueFactor(s);
}

/** Ertrag je s einer Route mit gegebenem Laderaum (ohne Erloesfaktor). */
export function routeYield(s: GameState, r: number, L: number): number {
  const { d, p, N } = routeParams(s, r);
  return p * N * (1 - Math.exp(-L / N)) / d;
}

/** Laderaum, der einer Route gerade zugeteilt ist. */
export function routeLoad(s: GameState, r: number): number {
  let L = 0;
  for (const sh of s.fleet) if (sh.target === r) L += cargoOf(s, sh.cls);
  return L;
}

/** Mittleres Einkommen der letzten n Sekunden. */
export function avgIncome(s: GameState, n: number): number {
  const m = Math.min(n, s.incCount);
  if (m <= 0) return 0;
  let sum = 0;
  for (let k = 1; k <= m; k++) sum += s.incHist[(s.incIdx - k + 600) % 600];
  return sum / m;
}

/** Einkommen fuer Anzeigen: Mittel ueber 60 s, am Anfang Schaetzung. */
export function displayIncome(s: GameState): number {
  if (s.incCount >= 10) return avgIncome(s, 60);
  return yardIncome(s) + fleetIncome(s);
}

/** Einkommen fuer Ereignisse (Flaschenpost, Sonderauftrag): Mittel ueber 10 min. */
export function eventIncome(s: GameState): number {
  return Math.max(avgIncome(s, 600), 0.5);
}

/** Seekarten, die ein Lauf jetzt insgesamt ergaebe. */
export function chartsTotal(lifetimeAll: number): number {
  return Math.floor(Math.sqrt(lifetimeAll / CHARTS.divisor));
}

export function chartsGain(s: GameState): number {
  return Math.max(0, chartsTotal(s.lifetimeAll) - s.charts);
}

export function canPrestige(s: GameState): boolean {
  return chartsGain(s) >= CHARTS.minGain;
}

/**
 * Route in Akzent ("hier lohnt ein Schiff"): Nachfrage wenig gedeckt (L/N < 0,5) und ein weiteres Schiff der
 * groessten Klasse bringt dort mindestens halb so viel wie auf der besten Route.
 */
export function routeWantsShip(s: GameState, r: number): boolean {
  const { N } = routeParams(s, r);
  const L = routeLoad(s, r);
  if (L / N >= 0.5) return false;
  let top = -1;
  for (const sl of s.slips) if (CLASSES[sl.cls].cargo > 0) top = Math.max(top, sl.cls);
  if (top < 0) return true;
  const c = cargoOf(s, top);
  const gain = (i: number) => { const l = routeLoad(s, i); return routeYield(s, i, l + c) - routeYield(s, i, l); };
  let best = 0;
  for (const i of s.routes) best = Math.max(best, gain(i));
  return gain(r) >= 0.5 * best;
}
