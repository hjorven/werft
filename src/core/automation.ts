// Werftmeister (kauft nur, was sich schnell bezahlt macht) und Reeder (verteilt die Flotte).
import { CLASSES, type StationId } from './balance';
import { berthCost, stationCost, yardIncome } from './economy';
import type { GameState } from './state';
import type { Ctx } from './sim';
import { bestClass, buy, isAllowed, redistribute } from './sim';

export interface Candidate { id: 'berth' | `st:${StationId}`; cost: number; gain: number }

/** Kauf-Kandidaten der Werft mit geschaetztem Mehr-Einkommen je s. */
export function yardCandidates(s: GameState): Candidate[] {
  const base = yardIncome(s);
  const out: Candidate[] = [];
  const sts: StationId[] = ['carpenter'];
  if (s.gifted) sts.push('woodcutter', 'sawpit');
  if (s.plans >= 2) sts.push('ropewalk');
  for (const st of sts) {
    const g = yardIncome(s, { stations: { [st]: s.stations[st] + 1 } }) - base;
    out.push({ id: `st:${st}`, cost: stationCost(s, st), gain: g });
  }
  const bc = berthCost(s);
  if (bc !== null) {
    const classes = s.slips.map((x) => x.cls).concat([bestClass(s)]);
    out.push({ id: 'berth', cost: bc, gain: yardIncome(s, { classes }) - base });
  }
  return out;
}

/** Amortisation in s (Infinity, wenn kein Nutzen). */
export function payback(c: Candidate): number {
  return c.gain > 1e-9 ? c.cost / c.gain : Infinity;
}

export function runMaster(s: GameState, ctx: Ctx): number {
  if (s.goal) return 0;
  let n = 0;
  for (let k = 0; k < 40; k++) {
    let best: Candidate | null = null, bp = Infinity;
    for (const c of yardCandidates(s)) {
      const p = payback(c);
      if (p <= s.masterPayback && p < bp && isAllowed(s, c.id)) { bp = p; best = c; }
    }
    if (!best || best.cost > s.money) break;
    if (!buy(s, ctx, best.id, 1, true)) break;
    n++;
  }
  return n;
}

export function runShipowner(s: GameState): void {
  redistribute(s);
}

export { CLASSES };
