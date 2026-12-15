// Neue Kueste: Seekarten, Erbstuecke an Schwellen, naechste Kueste.
import { COASTS, HEIRLOOM_THRESHOLDS, HEIRLOOMS, type CoastId, type HeirloomId } from './balance';
import { canPrestige, chartsTotal } from './economy';
import { applyRunStart, createState, type GameState } from './state';

/** Schwellen, an denen mit dem naechsten Neustart ein Erbstueck gewaehlt wird. */
export function pendingThresholds(s: GameState): number[] {
  const total = chartsTotal(s.lifetimeAll);
  return HEIRLOOM_THRESHOLDS.filter((t) => t <= total && s.heirlooms[t] === undefined);
}

export function heirloomOptions(threshold: number): [HeirloomId, HeirloomId] {
  return HEIRLOOMS[HEIRLOOM_THRESHOLDS.indexOf(threshold)];
}

export function nextCoast(s: GameState): { coast: CoastId; index: number; endless: boolean } {
  const i = s.coastIndex + 1;
  if (i < COASTS.length) return { coast: COASTS[i], index: i, endless: false };
  return { coast: s.coast, index: i, endless: true };
}

/**
 * Neue Kueste starten. picks: gewaehltes Erbstueck je offener Schwelle (sonst Wahl A).
 * endlessCoast: im Endlosmodus frei waehlbare Kueste.
 */
export function newCoast(s: GameState, picks: Record<number, HeirloomId> = {}, endlessCoast?: CoastId): GameState {
  if (!canPrestige(s)) return s;
  const total = chartsTotal(s.lifetimeAll);
  const heir = { ...s.heirlooms };
  for (const t of pendingThresholds(s)) {
    const opts = heirloomOptions(t);
    heir[t] = picks[t] && opts.includes(picks[t]) ? picks[t] : opts[0];
  }
  const nc = nextCoast(s);
  const n = createState(s.seed);
  n.rng = s.rng;
  n.lifetimeAll = s.lifetimeAll;
  n.charts = total;
  n.heirlooms = heir;
  n.perks = { ...s.perks };
  n.runs = s.runs + 1;
  n.coastIndex = nc.index;
  n.endless = nc.endless;
  n.coast = nc.endless ? (endlessCoast ?? s.coast) : nc.coast;
  n.stats = s.stats;
  n.achievements = s.achievements;
  n.keepNew = s.keepNew;
  n.masterPayback = s.masterPayback;
  n.log = [{ t: 0, e: 'coast:' + n.coast }];
  n.story = { seen: s.story?.seen ?? [], ch: [], base: { launched: s.stats.launched, kept: s.stats.kept, trips: s.stats.trips, perClass: [...s.stats.perClass] } };
  applyRunStart(n);
  return n;
}
