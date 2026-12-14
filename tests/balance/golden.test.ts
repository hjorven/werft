// Golden-Tests: der Testspieler spielt gegen den echten Kern. Toleranz +-20 % um die Stufe-2/Bau-Zielzeiten.
// Schlaegt ein Test fehl, hat eine Zahl die Balance verschoben: bewusst pruefen, dann Werte hier und in 01-gameplay.md nachziehen.
import { describe, expect, it } from 'vitest';
import { Player, when, biggestGap } from '../../tools/player';

const h = (x: string) => { const [a, b] = x.split(':').map(Number); return a * 3600 + b * 60; };
const near = (v: number | null, target: string, tol = 0.2) => {
  expect(v).not.toBeNull();
  expect(v!).toBeGreaterThanOrEqual(h(target) * (1 - tol));
  expect(v!).toBeLessThanOrEqual(h(target) * (1 + tol));
};

describe('Balance erster Lauf', () => {
  it('A: 30 min aktiv, alle 10 min Besuch', () => {
    const r = new Player({ activeUntil: 1800, tapsPerSecond: 3, hours: 5, visit: 600 }).run();
    expect(when(r, 'firstLaunch')!).toBeLessThan(15);
    near(when(r, 'kontor'), '0:22');
    near(when(r, 'plan:brig'), '1:30');
    near(when(r, 'tier:greatdock'), '3:20');
    near(when(r, 'prestige'), '3:18', 0.12);
    expect(biggestGap(r) / 60).toBeLessThanOrEqual(25);
    expect(r.freightShareFrom2h).toBeGreaterThan(0.6);
  });
  it('B: 5 min aktiv, alle 10 min Besuch', () => {
    const r = new Player({ activeUntil: 300, tapsPerSecond: 3, hours: 5, visit: 600 }).run();
    near(when(r, 'plan:brig'), '1:45');
    near(when(r, 'prestige'), '3:33', 0.12);
    expect(biggestGap(r) / 60).toBeLessThanOrEqual(25);
  });
  it('C: 2 h aktiv', () => {
    const r = new Player({ activeUntil: 7200, tapsPerSecond: 3, hours: 5, visit: 600 }).run();
    near(when(r, 'prestige'), '2:37', 0.15);
  });
  it('Lauf 2 mit 10 Seekarten und Werkzeugkiste', () => {
    const r = new Player({ activeUntil: 1800, tapsPerSecond: 3, hours: 4, visit: 600, charts: 10, toolbox: true }).run();
    near(when(r, 'plan:clipper'), '2:00', 0.25);
  });
});
