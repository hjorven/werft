// Testspieler, portiert aus sim/stufe2/sim_stufe2.py (Bewertung nach Amortisation plus Wartezeit,
// Buendelkauf der Holzkette, Neugier bis 5 min Einkommen, Komfort bis 10 min). Spielt gegen den echten Kern.
import { CLASSES, ROUTES, TIERS, KONTOR_COST, type StationId, STATIONS } from '../src/core/balance';
import {
  avgIncome, berthCost, captainCost, chartsTotal, fleetIncome, milestonesReached, mooringCost, planCost, revenueFactor,
  routeCost, stationCost, stationRate, toolsCost, yardIncome,
} from '../src/core/economy';
import { createState, type GameState } from '../src/core/state';
import { buy, makeCtx, redistribute, setSlipClass, step, tap, type Ctx, type KeepDecider } from '../src/core/sim';
import { TICK } from '../src/core/balance';

export interface PlayerOpts {
  activeUntil: number; // s
  visit: number; // s zwischen Besuchen danach
  tapsPerSecond: number;
  hours: number;
  charts?: number;
  toolbox?: boolean;
  stopAtPrestige?: boolean;
}

export interface RunResult {
  log: { t: number; e: string }[];
  state: GameState;
  freightShareFrom2h: number;
  fleetAt5h: number;
  incomeByHour: Record<number, number>;
  chartsByHour: Record<number, number>;
}

type Key =
  | { k: 'st'; st: StationId } | { k: 'bundle'; list: StationId[] } | { k: 'berth' } | { k: 'tools' }
  | { k: 'plan'; cls: number; tier: boolean } | { k: 'tier' } | { k: 'kontor' } | { k: 'route' } | { k: 'mooring' };

interface Cand { key: Key; cost: number; gain: number }

const NEW_CONTENT = new Set(['plan', 'tier', 'kontor', 'route']);

export class Player {
  s: GameState;
  ctx: Ctx;
  log: { t: number; e: string }[] = [];
  curiosity = 300;
  comfort = 600;
  constructor(public o: PlayerOpts) {
    this.s = createState(7);
    if (o.charts) { this.s.charts = o.charts; this.s.lifetimeAll = o.charts ** 2 * 300000; }
    if (o.toolbox) { this.s.tools = 1; this.s.heirlooms[10] = 'toolbox'; }
    this.ctx = makeCtx({ visible: false, offline: false, keepDecider: this.keep, autoFigures: true });
  }

  ev(e: string) { this.log.push({ t: this.s.t, e }); }

  income(): number {
    const s = this.s;
    if (s.incCount > 1) return Math.max(avgIncome(s, 600), 0.5);
    return Math.max(yardIncome(s) + fleetIncome(s), 1);
  }

  classesBest(override: { plans?: number; tier?: number; n?: number; stations?: Partial<Record<StationId, number>>; tools?: number; goals?: GameState['goals'] } = {}): { v: number; cur: number[] } {
    const s = this.s;
    const plans = override.plans ?? s.plans, tier = override.tier ?? s.tier, n = override.n ?? s.slips.length;
    const allowed: number[] = [];
    for (let k = 0; k <= plans; k++) if (CLASSES[k].tier <= tier) allowed.push(k);
    const top = allowed[allowed.length - 1];
    const cur = s.slips.map((x) => x.cls).slice(0, n);
    while (cur.length < n) cur.push(top);
    for (let i = 0; i < cur.length; i++) if (!allowed.includes(cur[i])) cur[i] = top;
    const yo = { stations: override.stations, tools: override.tools, goals: override.goals };
    let best = yardIncome(s, { ...yo, classes: cur });
    for (let pass = 0; pass < 2; pass++) {
      for (let i = 0; i < n; i++) for (const k of allowed) {
        if (k === cur[i]) continue;
        const t = cur.slice(); t[i] = k;
        const v = yardIncome(s, { ...yo, classes: t });
        if (v > best * 1.0001) { best = v; cur.splice(0, cur.length, ...t); }
      }
    }
    return { v: best, cur };
  }

  candidates(): Cand[] {
    const s = this.s;
    const K: Cand[] = [];
    const base = yardIncome(s);
    if (s.firstLaunchAt !== null) {
      const sts: StationId[] = ['carpenter'];
      if (s.driftwood <= 0) sts.push('woodcutter', 'sawpit');
      if (s.plans >= 2) sts.push('ropewalk');
      for (const st of sts) {
        K.push({ key: { k: 'st', st }, cost: stationCost(s, st), gain: yardIncome(s, { stations: { [st]: s.stations[st] + 1 } }) - base });
      }
      // Buendel
      const n2 = { ...s.stations };
      let cost = 0;
      const list: StationId[] = [];
      const cls = s.slips.map((x) => x.cls);
      let dp = 0, dr = 0;
      for (const k of cls) { dp += CLASSES[k].planks / CLASSES[k].minTime; dr += CLASSES[k].rig / CLASSES[k].minTime; }
      dp = dp || 1;
      for (let i = 0; i < 5; i++) {
        const rr = (st: StationId) => {
          let v = stationRate(s, st, n2[st]);
          if (st === 'ropewalk') v = dr > 0 ? v / dr * dp : 1e18;
          return v;
        };
        let st = sts[0];
        for (const x of sts) if (rr(x) < rr(st)) st = x;
        const d = STATIONS[st];
        const nn = n2[st] - ((st === 'woodcutter' || st === 'sawpit') && s.gifted ? 1 : 0);
        cost += d.base * d.growth ** nn;
        n2[st]++;
        list.push(st);
        const g = yardIncome(s, { stations: n2 }) - base;
        if (g > 1e-9 && list.length > 1) { K.push({ key: { k: 'bundle', list: list.slice() }, cost, gain: g }); break; }
      }
    }
    const bc = berthCost(s);
    if (bc !== null && s.firstLaunchAt !== null) K.push({ key: { k: 'berth' }, cost: bc, gain: this.classesBest({ n: s.slips.length + 1 }).v - base });
    const tc = toolsCost(s);
    if (tc !== null && s.firstLaunchAt !== null) K.push({ key: { k: 'tools' }, cost: tc, gain: this.classesBest({ tools: s.tools + 1 }).v - base });
    const pc = planCost(s);
    if (pc !== null && s.firstLaunchAt !== null) {
      const k = s.plans + 1;
      if (CLASSES[k].tier <= s.tier + 1) {
        const tierUp = CLASSES[k].tier > s.tier;
        const tier = Math.max(s.tier, CLASSES[k].tier);
        const st = k === 2 && s.stations.ropewalk === 0 ? { ropewalk: 1 } : undefined;
        let v = this.classesBest({ plans: k, tier, stations: st }).v;
        if (s.kontor && s.fleet.length) {
          const f = s.fleet.map((x) => x.cls).sort((a, b) => CLASSES[a].cargo - CLASSES[b].cargo);
          const f2 = f.slice();
          for (let i = 0; i < Math.min(10, f2.length); i++) f2[i] = k;
          v += 0.5 * Math.max(0, fleetIncome(s, f2) - fleetIncome(s, f));
        }
        const cost = pc + (tierUp ? TIERS[tier].cost : 0) + (k === 2 ? STATIONS.ropewalk.base : 0);
        K.push({ key: { k: 'plan', cls: k, tier: tierUp }, cost, gain: v - base });
      }
    }
    if (s.tier < 3) K.push({ key: { k: 'tier' }, cost: TIERS[s.tier + 1].cost, gain: this.classesBest({ tier: s.tier + 1 }).v - base });
    const fe = fleetIncome(s);
    if (!s.kontor && s.tier >= 1) {
      const k = Math.max(1, s.plans);
      const g = fleetIncome(s, [k, k, k, k, k, k], [0]);
      K.push({ key: { k: 'kontor' }, cost: KONTOR_COST + 6 * 1.25 * CLASSES[k].value + 1000, gain: g });
    }
    if (s.kontor) {
      const rc = routeCost(s);
      if (rc) {
        const routes = s.routes.concat([rc.i]);
        const g = fleetIncome(s, undefined, routes) - fe;
        const top = Math.max(...s.slips.map((x) => x.cls));
        const fl = s.fleet.map((x) => x.cls).concat([top, top, top, top]);
        const zuk = fleetIncome(s, fl, routes) - fleetIncome(s, fl);
        K.push({ key: { k: 'route' }, cost: rc.cost, gain: Math.max(g, zuk * 0.5) });
      }
      const top = Math.max(...s.slips.map((x) => x.cls));
      if (CLASSES[top].cargo > 0) {
        const g = fleetIncome(s, s.fleet.map((x) => x.cls).concat([top])) - fe;
        const cost = mooringCost(s) + CLASSES[top].value * s.market[top] * revenueFactor(s) + captainCost(s, top);
        K.push({ key: { k: 'mooring' }, cost, gain: g });
      }
    }
    return K;
  }

  decide(): void {
    const s = this.s;
    const active = s.t < this.o.activeUntil;
    redistribute(s);
    for (let it = 0; it < 400; it++) {
      const inc = Math.max(this.income(), 0.5);
      const K = this.candidates();
      let best: Cand | null = null, bs = Infinity;
      for (const c of K) {
        if (c.gain <= 1e-9) continue;
        let score = c.cost / c.gain + Math.max(0, c.cost - s.money) / inc;
        if (NEW_CONTENT.has(c.key.k) && c.cost <= this.curiosity * inc) score = -1;
        if (score < bs) { bs = score; best = c; }
      }
      // Komfort-Figuren
      for (const [f, cost, ok] of [
        ['foreman', 5000, s.tier >= 1], ['shipowner', 150000, s.kontor], ['orderbook', 1e6, s.kontor && s.plans >= 3], ['master', 3e6, s.tier >= 2],
      ] as const) {
        if (!s.figures.includes(f) && ok && cost <= this.comfort * inc && s.money >= cost) {
          if (buy(s, this.ctx, `fig:${f}`)) this.ev(f);
        }
      }
      if (s.hammer < 2 && active && s.firstLaunchAt !== null && s.stations.carpenter >= 1) {
        const hk = [50, 200][s.hammer];
        if (s.money >= hk) { buy(s, this.ctx, 'hammer'); this.ev('hammer' + s.hammer); }
      }
      if (!best || s.money < best.cost) return;
      this.apply(best);
    }
  }

  apply(c: Cand): void {
    const s = this.s, ctx = this.ctx, key = c.key;
    switch (key.k) {
      case 'st': buy(s, ctx, `st:${key.st}`); break;
      case 'bundle': for (const st of key.list) buy(s, ctx, `st:${st}`); break;
      case 'berth': buy(s, ctx, 'berth'); this.ev('berth' + s.berths); break;
      case 'tools': buy(s, ctx, 'tools'); this.ev('tools' + s.tools); break;
      case 'plan':
        if (key.tier) { buy(s, ctx, 'tier'); this.ev('tier:' + TIERS[s.tier].id); }
        buy(s, ctx, 'plan');
        this.ev('plan:' + CLASSES[s.plans].id);
        break;
      case 'tier': buy(s, ctx, 'tier'); this.ev('tier:' + TIERS[s.tier].id); break;
      case 'kontor': buy(s, ctx, 'kontor'); this.ev('kontor'); break;
      case 'route': buy(s, ctx, 'route'); this.ev('route:' + ROUTES[s.routes[s.routes.length - 1]].id); break;
      case 'mooring': buy(s, ctx, 'mooring'); break;
    }
    this.reclass();
  }

  reclass(): void {
    const s = this.s;
    const { cur } = this.classesBest();
    s.slips.forEach((sl, i) => {
      if (sl.cls !== cur[i] && !sl.ready && sl.planks < CLASSES[sl.cls].planks * 0.5) setSlipClass(s, i, cur[i], true);
    });
  }

  keep: KeepDecider = (s, cls) => {
    const c = CLASSES[cls];
    if (!s.kontor || c.cargo <= 0) return { keep: false };
    const fe = fleetIncome(s);
    const sale = c.value * s.market[cls] * revenueFactor(s);
    const fl = s.fleet.map((x) => x.cls);
    if (s.fleet.length < s.moorings) {
      const g = fleetIncome(s, fl.concat([cls])) - fe;
      return { keep: g > 0 && (sale + 0.25 * c.value) / g < 600 };
    }
    if (s.fleet.length) {
      let small = 0;
      for (let j = 1; j < s.fleet.length; j++) if (CLASSES[s.fleet[j].cls].cargo < CLASSES[s.fleet[small].cls].cargo) small = j;
      if (CLASSES[s.fleet[small].cls].cargo * 2 <= c.cargo) {
        const f2 = fl.slice(); f2.splice(small, 1); f2.push(cls);
        const g = fleetIncome(s, f2) - fe;
        if (g > 0 && (sale + 0.25 * c.value - 0.5 * CLASSES[s.fleet[small].cls].value) / g < 600) return { keep: true, retire: small };
      }
    }
    return { keep: false };
  };

  run(): RunResult {
    const s = this.s;
    const end = this.o.hours * 3600;
    let nextDecision = 0;
    let lastTapSlot = -1;
    const incomeByHour: Record<number, number> = {}, chartsByHour: Record<number, number> = {};
    let f2 = { fr: 0, all: 0 };
    let at2: { fr: number; all: number } | null = null;
    let prestigeLogged = false;
    const seen = new Set<string>();
    while (s.t < end) {
      const active = s.t < this.o.activeUntil;
      if (s.t >= nextDecision - 1e-9) {
        this.decide();
        nextDecision = s.t + (active ? 2 : this.o.visit);
      }
      if (active) {
        const rate = s.t > 15 ? this.o.tapsPerSecond : 3;
        const slot = Math.floor(s.t * rate + 1e-9);
        const taps = slot - lastTapSlot;
        for (let i = 0; i < Math.min(taps, 10); i++) tap(s, this.ctx);
        lastTapSlot = slot;
      }
      step(s, this.ctx, TICK);
      this.ctx.events.length = 0;
      for (const l of s.log) {
        const k = l.t + l.e;
        if (!seen.has(k)) { seen.add(k); if (['firstLaunch', 'beachEmpty'].includes(l.e) || l.e.startsWith('goal:')) this.log.push({ t: l.t, e: l.e }); }
      }
      const h = Math.floor(s.t / 3600 + 1e-9);
      if (h >= 1 && incomeByHour[h] === undefined) { incomeByHour[h] = avgIncome(s, 600); chartsByHour[h] = chartsTotal(s.lifetimeAll) - (this.o.charts ?? 0); }
      if (!at2 && s.t >= 7200) at2 = { fr: s.stats.earnedFreight, all: s.stats.earnedFreight + s.stats.earnedSale + s.stats.earnedExport };
      if (!prestigeLogged && chartsTotal(s.lifetimeAll) - s.charts >= 10) {
        prestigeLogged = true; this.ev('prestige');
        if (this.o.stopAtPrestige) break;
      }
    }
    f2 = { fr: s.stats.earnedFreight, all: s.stats.earnedFreight + s.stats.earnedSale + s.stats.earnedExport };
    const share = at2 ? (f2.fr - at2.fr) / Math.max(1, f2.all - at2.all) : 0;
    this.log.sort((a, b) => a.t - b.t);
    return { log: this.log, state: s, freightShareFrom2h: share, fleetAt5h: s.fleet.length, incomeByHour, chartsByHour };
  }
}

export function when(r: RunResult, e: string): number | null {
  return r.log.find((x) => x.e === e)?.t ?? null;
}

const BIG = (e: string) => e.startsWith('plan:') || e.startsWith('tier:') || e === 'kontor' || e === 'prestige' || e.startsWith('route:') || e.startsWith('goal:') || ['foreman', 'shipowner', 'orderbook', 'master'].includes(e);

/** Groesste Luecke ohne grosse Freischaltung ab 1:30 h bis zum Bauplan Grosssegler. */
export function biggestGap(r: RunResult, from = 5400): number {
  const endT = when(r, 'plan:clipper') ?? r.state.t;
  const ts = [from, ...r.log.filter((x) => x.t >= from && x.t <= endT && BIG(x.e)).map((x) => x.t)];
  let g = 0;
  for (let i = 1; i < ts.length; i++) g = Math.max(g, ts[i] - ts[i - 1]);
  return g;
}

export function fmt(t: number | null): string {
  if (t === null) return '-';
  if (t < 600) return `${t.toFixed(0)} s`;
  const m = Math.floor(t / 60);
  return `${Math.floor(m / 60)}:${String(m % 60).padStart(2, '0')} h`;
}

export { milestonesReached };
