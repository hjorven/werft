// Abwesenheit: ereignisgenaues Nachrechnen in Schritten bis 5 s, in Haeppchen teilbar.
import { CLASSES, OFFLINE, TICK } from './balance';
import { chainRate, minTime } from './economy';
import { hasHeirloom, type GameState } from './state';
import { makeCtx, step, type Ctx } from './sim';

export interface AwayReport {
  seconds: number;
  launched: number;
  trips: number;
  earned: number;
  goals: string[];
  planks: number;
}

export function maxAway(s: GameState): number {
  return (hasHeirloom(s, 'foresight') ? OFFLINE.foresightHours : OFFLINE.maxHours) * 3600;
}

/** Zeit bis zum naechsten Ereignis (Schiff fertig, Ankunft), hoechstens maxStep. */
export function nextEventIn(s: GameState, maxStep = OFFLINE.maxStep): number {
  let dt = maxStep;
  const cr = Math.max(chainRate(s), 1e-9);
  for (const sl of s.slips) {
    if (sl.ready) return TICK;
    const c = CLASSES[sl.cls];
    const tMin = minTime(s, sl.cls) - sl.elapsed;
    const tMat = (c.planks - sl.planks) / cr;
    const t = Math.max(tMin, tMat);
    if (t > 0) dt = Math.min(dt, t);
  }
  for (const sh of s.fleet) if (sh.rem > 0) dt = Math.min(dt, sh.rem);
  // naechste ganze Sekunde einhalten (Einkommen je Sekunde)
  return Math.max(TICK, dt);
}

export class OfflineRun {
  remaining: number;
  report: AwayReport;
  private ctx: Ctx;
  private start: { launched: number; trips: number; life: number; goals: number; planks: number };
  constructor(public s: GameState, seconds: number) {
    this.remaining = Math.max(0, Math.min(seconds, maxAway(s)));
    this.ctx = makeCtx({ visible: false, offline: true });
    this.start = { launched: s.stats.launched, trips: s.stats.trips, life: s.lifetime, goals: s.goals.length, planks: s.planksLaid };
    this.report = { seconds: this.remaining, launched: 0, trips: 0, earned: 0, goals: [], planks: 0 };
  }
  /** Rechnet bis zu budgetMs Millisekunden. Gibt true zurueck, wenn fertig. */
  run(budgetMs = 8): boolean {
    const t0 = performance.now();
    let n = 0;
    while (this.remaining > 1e-6) {
      const dt = Math.min(this.remaining, nextEventIn(this.s));
      step(this.s, this.ctx, dt);
      this.ctx.events.length = 0;
      this.remaining -= dt;
      if (++n % 32 === 0 && performance.now() - t0 > budgetMs) break;
    }
    const s = this.s;
    this.report.launched = s.stats.launched - this.start.launched;
    this.report.trips = s.stats.trips - this.start.trips;
    this.report.earned = s.lifetime - this.start.life;
    this.report.goals = s.goals.slice(this.start.goals);
    this.report.planks = s.planksLaid - this.start.planks;
    return this.remaining <= 1e-6;
  }
  get progress(): number {
    return 1 - this.remaining / Math.max(1e-9, this.report.seconds);
  }
}

/** Ganze Abwesenheit am Stueck (Tests, Node). */
export function simulateAway(s: GameState, seconds: number): AwayReport {
  const r = new OfflineRun(s, seconds);
  while (!r.run(1e9));
  return r.report;
}
