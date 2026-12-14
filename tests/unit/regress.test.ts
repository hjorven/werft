// Regressionstests zu Befunden der unabhaengigen Pruefung.
import { describe, expect, it } from 'vitest';
import { createState, type GameState } from '../../src/core/state';
import { makeCtx, step, tap, balanceChain } from '../../src/core/sim';
import { simulateAway } from '../../src/core/offline';
import { stationRate } from '../../src/core/economy';

const slip = (cls: number) => ({ cls, planks: 0, rig: 0, elapsed: 0, ready: false, readyFor: 0, choice: null, next: null });

describe('Rueckenwind', () => {
  it('Tippen laesst keine Fahrt verfallen und bringt mehr Fracht', () => {
    const run = (tps: number) => {
      const s = createState(5);
      Object.assign(s, { driftwood: 0, gifted: true, firstLaunchAt: 0, kontor: true, routes: [0], moorings: 10 });
      s.slips = [slip(0)];
      for (let i = 0; i < 4; i++) s.fleet.push({ id: i + 1, cls: 2, route: -1, target: 0, rem: 0, pay: 0, dur: 0 });
      const ctx = makeCtx({ visible: true });
      let next = 0;
      for (let k = 0; k < 36000; k++) {
        if (tps) while (next <= s.t + 1e-9) { tap(s, ctx); next += 1 / tps; }
        step(s, ctx, 0.1); ctx.events.length = 0;
      }
      return s.stats.trips;
    };
    expect(run(3)).toBeGreaterThan(run(0));
  });
});

describe('Offline-Automatik', () => {
  it('Werftmeister/Reeder laufen offline unabhaengig von der Startphase', () => {
    const mk = (t0: number): GameState => {
      const s = createState(7);
      Object.assign(s, { driftwood: 0, gifted: true, tier: 2, berths: 4, plans: 3, kontor: true, routes: [0, 1, 2], moorings: 6, money: 0, t: t0 });
      s.stations = { carpenter: 5, woodcutter: 5, sawpit: 5, ropewalk: 3 };
      s.slips = [0, 1, 2, 3].map(() => slip(3));
      s.figures = ['master', 'shipowner'];
      return s;
    };
    const H = 2 * 3600;
    for (const t0 of [0, 3.7, 7.9]) {
      const a = mk(t0); simulateAway(a, H);
      const b = mk(t0); const ctx = makeCtx({ visible: false });
      for (let i = 0; i < H * 10; i++) { step(b, ctx, 0.1); ctx.events.length = 0; }
      expect(Math.abs(a.lifetime / b.lifetime - 1), `t0 ${t0}`).toBeLessThan(0.01);
      expect(a.stations.ropewalk).toBe(b.stations.ropewalk);
    }
  }, 120000);
});

describe('Vorarbeiter', () => {
  it('gleicht auf der Fjordkueste nach echter Rate aus', () => {
    const s = createState(3);
    Object.assign(s, { coast: 'fjord', driftwood: 0, gifted: true, firstLaunchAt: 0, money: 1e9 });
    s.stats.launched = 1;
    s.figures = ['foreman'];
    balanceChain(s, makeCtx(), 120);
    const r = ['woodcutter', 'sawpit', 'carpenter'].map((x) => stationRate(s, x as 'carpenter'));
    expect(Math.max(...r) / Math.min(...r)).toBeLessThan(2.01);
  });
});

describe('Zuschauen kostet nichts', () => {
  it('sichtbares Spiel mit Auto-Stapellauf baut fast so viel wie verdecktes', () => {
    const run = (visible: boolean) => {
      const s = createState(9);
      Object.assign(s, { driftwood: 0, gifted: true, firstLaunchAt: 0 });
      s.stations = { carpenter: 8, woodcutter: 8, sawpit: 8, ropewalk: 0 };
      s.slips = [slip(1)]; s.plans = 1;
      const ctx = makeCtx({ visible });
      for (let k = 0; k < 6000; k++) { step(s, ctx, 0.1); ctx.events.length = 0; }
      return s.stats.launched;
    };
    expect(run(true)).toBeGreaterThanOrEqual(run(false) * 0.95);
  });
});
