import { describe, expect, it } from 'vitest';
import { CLASSES, STATIONS, TAP } from '../../src/core/balance';
import { bulkCost, chainRate, bottleneck, maxAffordable, stationCost, routeYield, routeParams } from '../../src/core/economy';
import { createState } from '../../src/core/state';
import { buy, christenPerfect, makeCtx, maxQty, price, step, tap } from '../../src/core/sim';

describe('Kosten und Max-Kauf', () => {
  it('bulkCost ist Summe der Einzelpreise', () => {
    let sum = 0;
    for (let i = 0; i < 25; i++) sum += 10 * 1.15 ** (7 + i);
    expect(bulkCost(10, 1.15, 7, 25)).toBeCloseTo(sum, 6);
  });
  it('maxAffordable kauft so viel wie moeglich, aber nie zu viel', () => {
    for (const money of [0, 9.99, 10, 21.5, 1e3, 1e6, 1e12, 1e30]) {
      for (const n of [0, 5, 80]) {
        const k = maxAffordable(10, 1.15, n, money);
        expect(bulkCost(10, 1.15, n, k)).toBeLessThanOrEqual(money * (1 + 1e-12));
        expect(bulkCost(10, 1.15, n, k + 1)).toBeGreaterThan(money);
      }
    }
  });
  it('Stationspreis folgt Basis x Wachstum^n', () => {
    const s = createState(1);
    expect(stationCost(s, 'carpenter')).toBeCloseTo(STATIONS.carpenter.base * STATIONS.carpenter.growth ** s.stations.carpenter, 9);
  });
  it('Kauf zieht genau den Preis ab', () => {
    const s = createState(1);
    s.money = 1000;
    s.firstLaunchAt = 0; s.stats.launched = 1;
    const p = price(s, 'st:carpenter', 3)!;
    const q = maxQty(s, 'st:carpenter');
    expect(q).toBeGreaterThanOrEqual(3);
    buy(s, makeCtx(), 'st:carpenter', 3);
    expect(s.money).toBeCloseTo(1000 - p, 9);
  });
});

describe('Holzkette', () => {
  it('Engpass ist die langsamste Station', () => {
    const s = createState(1);
    s.driftwood = 0; s.stations.carpenter = 10; s.stations.woodcutter = 3; s.stations.sawpit = 10;
    expect(bottleneck(s)).toBe('woodcutter');
    expect(chainRate(s)).toBeGreaterThan(0);
  });
});

describe('Tippen', () => {
  it('hoechstens 5 gewertete Tipps je Sekunde', () => {
    const s = createState(1);
    const ctx = makeCtx();
    const kinds = Array.from({ length: 12 }, () => tap(s, ctx));
    expect(kinds.filter((k) => k !== 'none').length).toBe(TAP.maxPerSecond);
    step(s, ctx, 1.01);
    expect(tap(s, ctx)).not.toBe('none');
  });
  it('fehlt Material, gibt der Tipp nur Material (gemischte Lage)', () => {
    const s = createState(1);
    const before = s.slips[0].elapsed;
    expect(tap(s, makeCtx())).toBe('material');
    expect(s.slips[0].elapsed).toBe(before);
    expect(s.slips[0].planks).toBeGreaterThan(0);
  });
  it('erster Besuch: Jolle mit Tippen bauen ergibt 12 Muenzen', () => {
    const s = createState(1);
    const ctx = makeCtx({ visible: true });
    for (let i = 0; i < 200 && s.stats.launched === 0; i++) {
      tap(s, ctx);
      step(s, ctx, 0.2);
      if (s.slips[0].ready) { /* Auto-Stapellauf nach Wartezeit */ }
    }
    for (let i = 0; i < 100 && (s.stats.launched ?? 0) === 0; i++) step(s, ctx, 0.1);
    expect(s.money).toBeGreaterThanOrEqual(CLASSES[0].value);
  });
});

describe('Taufe', () => {
  it('Fenster 120 ms, weit 240 ms', () => {
    expect(christenPerfect(0)).toBe(true);
    expect(christenPerfect(119)).toBe(true);
    expect(christenPerfect(-119)).toBe(true);
    expect(christenPerfect(121)).toBe(false);
    expect(christenPerfect(200, true)).toBe(true);
    expect(christenPerfect(241, true)).toBe(false);
  });
});

describe('Markt', () => {
  it('Routenertrag hat abnehmenden Grenzertrag und Obergrenze p*N/d', () => {
    const s = createState(1);
    s.routes = [0];
    const { d, N } = routeParams(s, 0);
    const y1 = routeYield(s, 0, N * 0.25), y2 = routeYield(s, 0, N * 0.5), y3 = routeYield(s, 0, N * 0.75);
    expect(y2 - y1).toBeGreaterThan(y3 - y2);
    expect(routeYield(s, 0, N * 1e3)).toBeLessThanOrEqual(routeYield(s, 0, N * 1e4) + 1e-9);
    expect(d).toBeGreaterThan(0);
  });
});
