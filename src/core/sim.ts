// Spielkern: fester Schritt, Befehle, Kaeufe. Kein DOM, kein three.
import {
  AUTO_LAUNCH_DELAY, CHRISTEN, CLASSES, COAST_RULES, EVENTS, EXPORT, GOALS, KONTOR_COST, MOORING, ROUTES,
  TAP, TIERS, type FigureId, type StationId,
} from './balance';
import {
  assignFleet, berthCost, captainCost, cargoOf, chainRate, eventIncome, figureCost, hammerCost, isWinter, marketDrop,
  marketHalfLife, milestonesReached, minTime, mooringCost, pilotCost, planCost, revenueFactor, routeCost, routeParams,
  stationCost, stationMax, storageCap, tierCost, toolsCost,
} from './economy';
import { newSlip, rand, type GameState, type Ship } from './state';
import { checkAchievements } from './achievements';
import { runMaster, runShipowner } from './automation';

export type GameEvent =
  | { type: 'tap'; kind: 'material' | 'time' | 'none'; planks: number; slip: number }
  | { type: 'plank'; slip: number; n: number }
  | { type: 'ready'; slip: number }
  | { type: 'launched'; slip: number; cls: number; kept: boolean; value: number; perfect: boolean }
  | { type: 'sold'; cls: number; value: number }
  | { type: 'tripReturned'; route: number; cls: number; value: number; ship: number }
  | { type: 'departed'; route: number; ship: number }
  | { type: 'milestone'; station: StationId; n: number }
  | { type: 'goal'; id: string }
  | { type: 'unlock'; what: string }
  | { type: 'bought'; id: string; qty: number; auto: boolean }
  | { type: 'beachEmpty' }
  | { type: 'bottle' }
  | { type: 'bottleTaken'; value: number }
  | { type: 'orderOffered' }
  | { type: 'orderDone'; value: number }
  | { type: 'orderFailed' }
  | { type: 'achievement'; id: string }
  | { type: 'retired'; cls: number; value: number }
  | { type: 'coastReward'; coast: string };

export interface KeepDecider {
  (s: GameState, cls: number): { keep: boolean; retire?: number } | null;
}

export interface Ctx {
  /** sichtbar: Stapellauf wartet 5 s; verdeckt oder offline: sofort */
  visible: boolean;
  offline: boolean;
  events: GameEvent[];
  keepDecider?: KeepDecider;
  /** false: Werftmeister und Reeder ruhen (Testspieler steuert selbst) */
  autoFigures?: boolean;
  /** Helling, deren Taufe gerade laeuft: kein Auto-Stapellauf */
  holdSlip?: number;
}

export function makeCtx(p: Partial<Ctx> = {}): Ctx {
  return { visible: false, offline: false, events: [], autoFigures: true, ...p };
}

function emit(ctx: Ctx, e: GameEvent): void {
  if (ctx.events.length < 2000) ctx.events.push(e);
}

function logEvent(s: GameState, e: string): void {
  s.log.push({ t: s.t, e });
  if (s.log.length > 400) s.log.shift();
}

export function earn(s: GameState, amount: number, kind: 'sale' | 'freight' | 'export' | 'other'): void {
  if (!(amount > 0)) return;
  s.money += amount;
  s.lifetime += amount;
  s.lifetimeAll += amount;
  s.incAcc += amount;
  if (kind === 'sale') s.stats.earnedSale += amount;
  else if (kind === 'freight') s.stats.earnedFreight += amount;
  else if (kind === 'export') s.stats.earnedExport += amount;
}

function slipNeedsMaterial(s: GameState, i: number): boolean {
  const sl = s.slips[i];
  if (sl.ready) return false;
  const c = CLASSES[sl.cls];
  return sl.planks < c.planks - 1e-9 || sl.rig < c.rig - 1e-9;
}

/** Reihenfolge: Helling, die als naechste fertig wird, zuerst (wenigste fehlende Planken). */
function slipOrder(s: GameState): number[] {
  const o: number[] = [];
  for (let i = 0; i < s.slips.length; i++) if (!s.slips[i].ready) o.push(i);
  o.sort((a, b) => (CLASSES[s.slips[a].cls].planks - s.slips[a].planks) - (CLASSES[s.slips[b].cls].planks - s.slips[b].planks) || a - b);
  return o;
}

function layPlanks(s: GameState, ctx: Ctx, i: number, n: number): void {
  if (n <= 0) return;
  s.slips[i].planks += n;
  if (!ctx.offline) emit(ctx, { type: 'plank', slip: i, n });
}

// ---------- Tippen ----------

/**
 * Ein Tipp in die Szene. Gibt zurueck, wie er gewirkt hat.
 * `at`: Zeitpunkt des Tipps in Spielzeit (darf zwischen zwei Takten liegen; Standard s.t).
 */
export function tap(s: GameState, ctx: Ctx, at = s.t): 'material' | 'time' | 'none' {
  s.stats.taps++;
  // gleitendes Fenster 1 s, hoechstens 5 gewertete Tipps
  while (s.tapLog.length && s.tapLog[0] <= at - 1 + 1e-9) s.tapLog.shift();
  if (s.tapLog.length >= TAP.maxPerSecond) {
    emit(ctx, { type: 'tap', kind: 'none', planks: 0, slip: -1 });
    return 'none';
  }
  s.tapLog.push(at);
  if (s.kontor) {
    for (const sh of s.fleet) if (sh.rem > 0) sh.rem = Math.max(1e-6, sh.rem - TAP.tailwind);
    s.tailwindLog.push(s.t);
  }
  const order = slipOrder(s);
  const lacking = order.filter((i) => slipNeedsMaterial(s, i));
  if (lacking.length) {
    let plus = 2 ** s.hammer + TAP.chainShare * chainRate(s);
    const first = lacking[0];
    let given = 0;
    for (const i of lacking) {
      const sl = s.slips[i], c = CLASSES[sl.cls];
      const g = Math.min(c.planks - sl.planks, plus);
      layPlanks(s, ctx, i, g);
      given += g;
      if (c.rig > 0) sl.rig = Math.min(c.rig, sl.rig + plus * c.rig / c.planks);
      plus -= g;
      if (plus <= 1e-12) break;
    }
    emit(ctx, { type: 'tap', kind: 'material', planks: given, slip: first });
    return 'material';
  }
  let any = false;
  for (const sl of s.slips) if (!sl.ready) { sl.elapsed += TAP.timeCut; any = true; }
  emit(ctx, { type: 'tap', kind: any ? 'time' : 'none', planks: 0, slip: -1 });
  return any ? 'time' : 'none';
}

// ---------- Stapellauf ----------

/** Taufe werten: Abstand des Tipps zum Scheitel in ms. */
export function christenPerfect(offsetMs: number, wide = false): boolean {
  return Math.abs(offsetMs) <= (wide ? CHRISTEN.wideWindowMs : CHRISTEN.windowMs);
}

function decideKeep(s: GameState, ctx: Ctx, i: number): { keep: boolean; retire?: number } {
  const sl = s.slips[i];
  const cls = sl.cls;
  const c = CLASSES[cls];
  if (!s.kontor || c.cargo <= 0) return { keep: false };
  if (s.fleet.length >= s.moorings && !(s.figures.includes('orderbook') && s.orderbook.upgrade) && sl.choice !== 'keep') return { keep: false };
  if (s.money < captainCost(s, cls)) return { keep: false };
  if (sl.choice === 'sell') return { keep: false };
  if (sl.choice !== 'keep' && ctx.keepDecider) {
    const d = ctx.keepDecider(s, cls);
    if (d) return d;
  }
  if (s.fleet.length < s.moorings) {
    if (sl.choice === 'keep') return { keep: true };
    if (!s.keepNew) return { keep: false };
    if (s.figures.includes('orderbook') && s.orderbook.keepEvery > 1) {
      if ((s.stats.perClass[cls] + 1) % s.orderbook.keepEvery !== 0) return { keep: false };
    }
    return { keep: true };
  }
  // Liegeplaetze voll: Auftragsbuch mustert kleinere Schiffe aus
  if ((s.figures.includes('orderbook') && s.orderbook.upgrade) || sl.choice === 'keep') {
    let small = -1;
    for (let j = 0; j < s.fleet.length; j++) if (small < 0 || cargoOf(s, s.fleet[j].cls) < cargoOf(s, s.fleet[small].cls)) small = j;
    if (small >= 0 && cargoOf(s, s.fleet[small].cls) * 2 <= cargoOf(s, cls)) return { keep: true, retire: small };
  }
  return { keep: false };
}

export function retireShip(s: GameState, ctx: Ctx, j: number): void {
  const sh = s.fleet[j];
  if (!sh) return;
  const v = 0.5 * CLASSES[sh.cls].value;
  s.fleet.splice(j, 1);
  s.money += v; // Ausmustern ist kein Erloes (kein Seekarten-Faktor)
  s.stats.retired++;
  emit(ctx, { type: 'retired', cls: sh.cls, value: v });
}

export function launch(s: GameState, ctx: Ctx, i: number, perfect = false): boolean {
  const sl = s.slips[i];
  if (!sl || !sl.ready) return false;
  const cls = sl.cls;
  const c = CLASSES[cls];
  const d = decideKeep(s, ctx, i);
  let value = 0;
  if (d.keep) {
    if (d.retire !== undefined) retireShip(s, ctx, d.retire);
    s.money -= captainCost(s, cls);
    const sh: Ship = { id: s.nextShipId++, cls, route: -1, target: -1, rem: 0, pay: 0, dur: 0 };
    s.fleet.push(sh);
    placeShip(s, sh);
    s.stats.kept++;
  } else {
    value = c.value * s.market[cls] * revenueFactor(s) * (perfect ? CHRISTEN.bonus : 1);
    earn(s, value, 'sale');
    s.market[cls] *= marketDrop(s);
    s.stats.sold++;
    emit(ctx, { type: 'sold', cls, value });
  }
  if (perfect) s.stats.perfect++;
  s.stats.launched++;
  s.stats.perClass[cls]++;
  if (s.firstLaunchAt === null) {
    s.firstLaunchAt = s.t;
    logEvent(s, 'firstLaunch');
    emit(ctx, { type: 'unlock', what: 'stations' });
  }
  if (s.order && s.order.accepted && s.order.cls === cls) s.order.done++;
  if (cls === 6 && !s.coastClipper) giveCoastReward(s, ctx);
  emit(ctx, { type: 'launched', slip: i, cls, kept: d.keep, value, perfect });
  // naechstes Schiff: Wartezeit am Stapel zaehlt fuer die neue Bauzeit
  const credit = Math.min(sl.readyFor, AUTO_LAUNCH_DELAY);
  const nextCls = sl.next !== null ? sl.next : cls;
  s.slips[i] = newSlip(Math.min(nextCls, s.plans));
  s.slips[i].elapsed = credit;
  // ... und die Zimmerleute haben in der Wartezeit vorgearbeitet (sonst verliert, wer zuschaut)
  const avail = s.driftwood > 0 ? s.driftwood - 1e-6 : s.stockP;
  const pre = Math.min(CLASSES[s.slips[i].cls].planks, s.carpIdle ?? 0, Math.max(0, avail));
  if (pre > 0) {
    layPlanks(s, ctx, i, pre);
    if (s.driftwood > 0) s.driftwood -= pre; else s.stockP -= pre;
    s.carpIdle = (s.carpIdle ?? 0) - pre;
  }
  return true;
}

function giveCoastReward(s: GameState, ctx: Ctx): void {
  s.coastClipper = true;
  if (s.coast === 'fjord') s.perks.ropeX2 = true;
  if (s.coast === 'fog') s.perks.fogRoute = true;
  if (s.coast === 'reef') s.perks.cargo = true;
  if (s.coast === 'ice') s.perks.credits = true;
  if (s.coast !== 'home') emit(ctx, { type: 'coastReward', coast: s.coast });
  logEvent(s, 'firstClipper');
}

/** Neues Schiff auf die Route mit dem groessten Grenzertrag setzen. */
function placeShip(s: GameState, sh: Ship): void {
  if (!s.routes.length) return;
  const c = cargoOf(s, sh.cls);
  let best = s.routes[0], bg = -1;
  for (const r of s.routes) {
    const { d, p, N } = routeParams(s, r);
    let L = 0;
    for (const o of s.fleet) if (o !== sh && o.target === r) L += cargoOf(s, o.cls);
    const g = p * N * (Math.exp(-L / N) - Math.exp(-(L + c) / N)) / d;
    if (g > bg) { bg = g; best = r; }
  }
  sh.target = best;
}

export function assignShip(s: GameState, id: number, route: number): void {
  const sh = s.fleet.find((x) => x.id === id);
  if (sh && (route === -1 || s.routes.includes(route))) sh.target = route;
}

/** Ganze Flotte neu verteilen (Reeder oder Knopf). Wirkt ab der naechsten Abfahrt. */
export function redistribute(s: GameState): void {
  const a = assignFleet(s, s.fleet.map((x) => x.cls));
  for (const [r, list] of a) for (const i of list) s.fleet[i].target = r;
}

function pilotsFree(s: GameState): number {
  if (s.coast !== 'reef') return Infinity;
  const r = COAST_RULES.reef;
  let busy = 0;
  for (const sh of s.fleet) if (sh.cls >= r.pilotFrom && sh.rem > 0) busy++;
  return s.pilots * r.pilotServes - busy;
}

function depart(s: GameState, ctx: Ctx, sh: Ship): void {
  if (sh.target < 0 || !s.routes.includes(sh.target)) { sh.route = -1; return; }
  if (s.coast === 'reef' && sh.cls >= COAST_RULES.reef.pilotFrom && pilotsFree(s) <= 0) { sh.route = -1; return; }
  const r = sh.target;
  const { d, p, N } = routeParams(s, r);
  const L = Math.max(1e-9, routeLoad(s, r));
  const total = p * N * (1 - Math.exp(-L / N));
  sh.route = r;
  sh.pay = total * cargoOf(s, sh.cls) / L;
  sh.rem = d;
  sh.dur = d;
  if (!ctx.offline) emit(ctx, { type: 'departed', route: r, ship: sh.id });
}

function routeLoad(s: GameState, r: number): number {
  let L = 0;
  for (const sh of s.fleet) if (sh.target === r) L += cargoOf(s, sh.cls);
  return L;
}

// ---------- Kaeufe ----------

export type BuyId =
  | `st:${StationId}` | 'berth' | 'tier' | 'plan' | 'tools' | 'hammer' | 'kontor' | 'route' | 'mooring'
  | `fig:${FigureId}` | 'pilot';

export function isVisible(s: GameState, id: BuyId): boolean {
  switch (id) {
    case 'st:carpenter': return s.firstLaunchAt !== null;
    case 'st:woodcutter': case 'st:sawpit': return s.gifted || s.driftwood <= 0;
    case 'st:ropewalk': return s.plans >= 2;
    case 'berth': return s.firstLaunchAt !== null && berthCost(s) !== null;
    case 'tier': return s.firstLaunchAt !== null && tierCost(s) !== null && (s.tier > 0 || s.berths >= 2 || s.plans >= 1);
    case 'plan': return s.firstLaunchAt !== null && planCost(s) !== null;
    case 'tools': return s.firstLaunchAt !== null && toolsCost(s) !== null && (s.tools > 0 || s.gifted);
    case 'hammer': return s.firstLaunchAt !== null && hammerCost(s) !== null;
    case 'kontor': return !s.kontor && s.tier >= 1;
    case 'route': return s.kontor && routeCost(s) !== null;
    case 'mooring': return s.kontor;
    case 'pilot': return s.coast === 'reef' && s.kontor && s.plans >= 4;
    case 'fig:foreman': return !s.figures.includes('foreman') && s.tier >= 1;
    case 'fig:shipowner': return !s.figures.includes('shipowner') && s.kontor;
    case 'fig:orderbook': return !s.figures.includes('orderbook') && s.kontor && s.plans >= 3;
    case 'fig:master': return !s.figures.includes('master') && s.tier >= 2;
  }
  return false;
}

/** Ist der Kauf erlaubt (unabhaengig vom Geld)? */
export function isAllowed(s: GameState, id: BuyId): boolean {
  if (!isVisible(s, id)) return false;
  if (id === 'plan') {
    const k = s.plans + 1;
    return CLASSES[k].tier <= s.tier;
  }
  return true;
}

export function price(s: GameState, id: BuyId, qty = 1): number | null {
  if (id.startsWith('st:')) return stationCost(s, id.slice(3) as StationId, qty);
  switch (id) {
    case 'berth': return berthCost(s);
    case 'tier': return tierCost(s);
    case 'plan': return planCost(s);
    case 'tools': return toolsCost(s);
    case 'hammer': return hammerCost(s);
    case 'kontor': return KONTOR_COST;
    case 'route': return routeCost(s)?.cost ?? null;
    case 'mooring': return mooringCost(s, qty);
    case 'pilot': return pilotCost(s);
  }
  if (id.startsWith('fig:')) return figureCost(s, id.slice(4) as FigureId);
  return null;
}

export function maxQty(s: GameState, id: BuyId, money = s.money): number {
  if (id.startsWith('st:')) return stationMax(s, id.slice(3) as StationId, money);
  if (id === 'mooring') {
    let k = 0;
    while (k < 1000 && mooringCost(s, k + 1) <= money) k++;
    return k;
  }
  const p = price(s, id);
  return p !== null && p <= money ? 1 : 0;
}

export function buy(s: GameState, ctx: Ctx, id: BuyId, qty = 1, auto = false): boolean {
  if (!isAllowed(s, id) || qty < 1) return false;
  const p = price(s, id, qty);
  if (p === null || p > s.money + 1e-9) return false;
  s.money -= p;
  if (id.startsWith('st:')) {
    const st = id.slice(3) as StationId;
    const before = milestonesReached(s.stations[st]);
    s.stations[st] += qty;
    const after = milestonesReached(s.stations[st]);
    if (after > before) emit(ctx, { type: 'milestone', station: st, n: s.stations[st] });
  } else {
    switch (id) {
      case 'berth':
        s.berths++;
        s.slips.push(newSlip(bestClass(s)));
        break;
      case 'tier':
        s.tier++;
        logEvent(s, 'tier' + s.tier);
        emit(ctx, { type: 'unlock', what: 'tier' });
        break;
      case 'plan': {
        const prev = s.plans;
        s.plans++;
        if (s.plans === 2 && s.stations.ropewalk === 0) s.stations.ropewalk = 1;
        for (const sl of s.slips) if (sl.cls === prev) {
          if (sl.planks === 0 && !sl.ready) { sl.cls = s.plans; sl.rig = 0; } else sl.next = s.plans;
        }
        logEvent(s, 'plan' + s.plans);
        emit(ctx, { type: 'unlock', what: 'plan' });
        break;
      }
      case 'tools': s.tools++; break;
      case 'hammer': s.hammer++; break;
      case 'kontor':
        s.kontor = true;
        if (!s.routes.includes(0)) s.routes.push(0);
        s.moorings = Math.max(s.moorings, MOORING.free);
        logEvent(s, 'kontor');
        emit(ctx, { type: 'unlock', what: 'kontor' });
        break;
      case 'route': {
        const r = routeCost(s)!;
        s.routes.push(r.i);
        logEvent(s, 'route' + r.i);
        emit(ctx, { type: 'unlock', what: 'route' });
        break;
      }
      case 'mooring': s.moorings += qty; s.mooringsBought += qty; break;
      case 'pilot': s.pilots++; break;
      default: {
        const f = id.slice(4) as FigureId;
        s.figures.push(f);
        logEvent(s, 'fig:' + f);
        emit(ctx, { type: 'unlock', what: f });
      }
    }
  }
  if (s.goal === id) s.goal = null;
  emit(ctx, { type: 'bought', id, qty, auto });
  return true;
}

/** Groesste Klasse, die die Hellingstufe erlaubt. */
export function bestClass(s: GameState): number {
  let k = 0;
  for (let i = 0; i <= s.plans; i++) if (CLASSES[i].tier <= s.tier) k = i;
  return k;
}

export function setSlipClass(s: GameState, i: number, cls: number, immediate = false): void {
  const sl = s.slips[i];
  if (!sl || cls > s.plans || CLASSES[cls].tier > s.tier) return;
  if (sl.cls === cls) { sl.next = null; return; }
  if (!sl.ready && (sl.planks === 0 || immediate)) s.slips[i] = { ...newSlip(cls), elapsed: 0 };
  else sl.next = cls;
}

/** Vorarbeiter: Holzkette im Gleichgewicht kaufen (bis zu n Kaeufe). */
export function balanceChain(s: GameState, ctx: Ctx, n = 1000): number {
  if (!s.figures.includes('foreman')) return 0;
  let bought = 0;
  const ids: StationId[] = ['woodcutter', 'sawpit', 'carpenter'];
  for (let k = 0; k < n; k++) {
    let st: StationId = ids[0];
    for (const id of ids) if (stationRate(s, id) < stationRate(s, st) - 1e-9 || (Math.abs(stationRate(s, id) - stationRate(s, st)) < 1e-9 && stationCost(s, id) < stationCost(s, st))) st = id;
    if (!buy(s, ctx, `st:${st}`, 1, true)) break;
    bought++;
  }
  return bought;
}


// ---------- Ereignisse ----------

export function takeBottle(s: GameState, ctx: Ctx): number {
  if (!s.bottle) return 0;
  const v = EVENTS.bottleIncome * eventIncome(s);
  s.bottle = null;
  earn(s, v, 'other');
  s.stats.bottles++;
  emit(ctx, { type: 'bottleTaken', value: v });
  return v;
}

export function answerOrder(s: GameState, accept: boolean): void {
  if (!s.order || s.order.accepted) return;
  if (!accept) { s.order = null; return; }
  s.order.accepted = true;
  s.order.until = s.t + EVENTS.orderWindow;
}

function offerOrder(s: GameState, ctx: Ctx): void {
  const cls = bestClass(s);
  const mt = minTime(s, cls);
  const slipsOf = Math.max(1, s.slips.length);
  // machbar in 10 min mit der Haelfte der Hellinge
  const cap = Math.floor(EVENTS.orderWindow / (mt * 1.6)) * Math.max(1, Math.floor(slipsOf / 2));
  const count = Math.max(2, Math.min(5, cap));
  s.order = { cls, count, done: 0, until: 0, offerUntil: s.t + EVENTS.orderOfferLife, reward: EVENTS.orderIncome * eventIncome(s), accepted: false };
  emit(ctx, { type: 'orderOffered' });
}

// ---------- Fester Schritt ----------

export function step(s: GameState, ctx: Ctx, dt: number): void {
  // 1. Stationen
  let budget: number;
  const C = s.stations.carpenter > 0 ? stationRateFast(s, 'carpenter') * dt : 0;
  if (s.driftwood > 0) {
    budget = Math.min(C, s.driftwood);
  } else {
    const cap = storageCap(s);
    s.logs = Math.min(cap.p, s.logs + stationRateFast(s, 'woodcutter') * dt);
    const saw = Math.min(stationRateFast(s, 'sawpit') * dt, s.logs);
    s.logs -= saw;
    s.stockP += saw;
    budget = Math.min(C, s.stockP);
  }
  s.stockR += stationRateFast(s, 'ropewalk') * dt;

  // 2. Verteilen: naechste fertige Helling zuerst
  const order = slipOrder(s);
  let used = 0;
  for (const i of order) {
    const sl = s.slips[i], c = CLASSES[sl.cls];
    const need = c.planks - sl.planks;
    if (need > 0 && budget > 0) {
      const g = Math.min(need, budget);
      layPlanks(s, ctx, i, g);
      budget -= g; used += g;
    }
    const needR = c.rig - sl.rig;
    if (needR > 0 && s.stockR > 0) {
      const g = Math.min(needR, s.stockR);
      sl.rig += g; s.stockR -= g;
    }
  }
  if (s.slips.some((x) => x.ready)) s.carpIdle = (s.carpIdle ?? 0) + Math.max(0, C - used);
  else s.carpIdle = 0;
  if (s.driftwood > 0) {
    s.driftwood = Math.max(0, s.driftwood - used);
    if (s.driftwood <= 1e-9) {
      s.driftwood = 0;
      if (!s.gifted) {
        s.gifted = true;
        s.stations.woodcutter++;
        s.stations.sawpit++;
        logEvent(s, 'beachEmpty');
        emit(ctx, { type: 'beachEmpty' });
      }
    }
  } else {
    s.stockP = Math.max(0, s.stockP - used);
  }

  // 3. Bauzeit und fertige Schiffe
  for (let i = 0; i < s.slips.length; i++) {
    const sl = s.slips[i];
    if (sl.ready) {
      sl.readyFor += dt;
      if (!ctx.visible || ctx.offline || (sl.readyFor >= AUTO_LAUNCH_DELAY && ctx.holdSlip !== i)) launch(s, ctx, i, false);
      continue;
    }
    sl.elapsed += dt;
    const c = CLASSES[sl.cls];
    if (sl.planks >= c.planks - 1e-9 && sl.rig >= c.rig - 1e-9 && sl.elapsed >= minTime(s, sl.cls) - 1e-9) {
      sl.planks = c.planks; sl.rig = c.rig;
      sl.ready = true; sl.readyFor = 0;
      s.planksLaid += c.planks; // Werftziele zaehlen fertige Schiffe (wie Stufe-2-Modell)
      emit(ctx, { type: 'ready', slip: i });
      if (!ctx.visible || ctx.offline) launch(s, ctx, i, false);
    }
  }

  // 4. Lager und Export
  if (s.driftwood <= 0) {
    const cap = storageCap(s);
    const f = revenueFactor(s);
    let e = 0;
    if (s.stockP > cap.p) { e += (s.stockP - cap.p) * EXPORT.plank; s.stockP = cap.p; }
    if (s.stockR > cap.r) { e += (s.stockR - cap.r) * EXPORT.rig; s.stockR = cap.r; }
    if (e > 0) earn(s, e * f, 'export');
  } else {
    const cap = storageCap(s);
    if (s.stockR > cap.r) s.stockR = cap.r;
  }

  // 5. Fahrten
  if (s.fleet.length) {
    const f = revenueFactor(s) * (isWinter(s) ? COAST_RULES.ice.trade : 1);
    for (const sh of s.fleet) {
      if (sh.rem > 0) {
        sh.rem -= dt;
        if (sh.rem <= 1e-9) {
          sh.rem = 0;
          const v = sh.pay * f;
          earn(s, v, 'freight');
          s.stats.trips++;
          if (!ctx.offline) emit(ctx, { type: 'tripReturned', route: sh.route, cls: sh.cls, value: v, ship: sh.id });
          sh.route = -1;
        }
      }
    }
    for (const sh of s.fleet) if (sh.rem <= 0) depart(s, ctx, sh);
  }

  // 6. Markt erholt sich (geschlossene Formel)
  const fak = 0.5 ** (dt / marketHalfLife(s));
  for (let k = 0; k < s.market.length; k++) s.market[k] = 1 - (1 - s.market[k]) * fak;

  // 7. Werftziele
  for (const g of GOALS) {
    if (!s.goals.includes(g.id) && s.planksLaid >= g.planks) {
      s.goals.push(g.id);
      logEvent(s, 'goal:' + g.id);
      emit(ctx, { type: 'goal', id: g.id });
    }
  }

  // 8. Ereignisse (nur im Spiel, nicht offline)
  if (!ctx.offline) {
    if (s.bottle && s.t >= s.bottle.until) s.bottle = null;
    if (!s.bottle && s.firstLaunchAt !== null && s.t >= s.nextBottle && s.gifted) {
      s.bottle = { at: s.t, until: s.t + EVENTS.bottleLife };
      s.nextBottle = s.t + EVENTS.bottleMin + rand(s) * (EVENTS.bottleMax - EVENTS.bottleMin);
      emit(ctx, { type: 'bottle' });
    }
    if (s.order) {
      if (!s.order.accepted && s.t >= s.order.offerUntil) s.order = null;
      else if (s.order.accepted && s.order.done >= s.order.count) {
        const v = s.order.reward;
        earn(s, v, 'other');
        s.stats.orders++;
        s.order = null;
        emit(ctx, { type: 'orderDone', value: v });
      } else if (s.order.accepted && s.t >= s.order.until) {
        s.order = null;
        emit(ctx, { type: 'orderFailed' });
      }
    }
    if (!s.order && s.kontor && s.t >= s.nextOrder) {
      offerOrder(s, ctx);
      s.nextOrder = s.t + EVENTS.orderEvery + (rand(s) * 2 - 1) * EVENTS.orderJitter;
    }
  }

  // 9. Zeit, Einkommen, Automatisierung
  const before = Math.floor(s.t + 1e-9);
  s.t += dt;
  const after = Math.floor(s.t + 1e-9);
  s.incSecT += dt;
  if (after > before) {
    // ganze Sekunden abschliessen (bei grossen Schritten gleichmaessig verteilen)
    const secs = after - before;
    const per = s.incAcc / Math.max(secs, s.incSecT);
    for (let k = 0; k < Math.min(secs, 600); k++) {
      s.incHist[s.incIdx] = per;
      s.incIdx = (s.incIdx + 1) % 600;
      s.incCount = Math.min(600, s.incCount + 1);
    }
    s.incAcc = 0; s.incSecT = 0;
    const every = ctx.offline ? 10 : 1;
    // Vielfache von every/10 ueberschritten? (offline sind Schritte bis 5 s lang)
    const crossed = (n: number) => Math.floor(after / n) > Math.floor(before / n);
    if (ctx.autoFigures !== false && crossed(every)) {
      if (s.figures.includes('master') && s.masterOn) runMaster(s, ctx);
      if (s.figures.includes('shipowner') && crossed(10)) runShipowner(s);
    }
    while (s.tailwindLog.length && s.tailwindLog[0] < s.t - 10) s.tailwindLog.shift();
    if (Math.floor(after / 5) > Math.floor(before / 5)) checkAchievements(s, ctx);
  }
}

// Kleine Abkuerzung, damit der Schritt die Faktorfunktion nicht ueber den ganzen Pfad sucht
import { stationRate } from './economy';
function stationRateFast(s: GameState, st: StationId): number {
  return stationRate(s, st);
}

export { TIERS, ROUTES };

/** Vorschau fuer die Taufe: wird das fertige Schiff auf Helling i behalten? */
export function willKeep(s: GameState, ctx: Ctx, i: number): boolean {
  if (!s.slips[i]) return false;
  return decideKeep(s, ctx, i).keep;
}
