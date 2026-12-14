// Logbuch: Erfolge. Namen und Texte stehen in den Sprachdateien (ach.<id>).
import { CLASSES, GOALS, ROUTES } from './balance';
import type { GameState } from './state';
import type { Ctx } from './sim';

type Check = (s: GameState) => boolean;
export const ACHIEVEMENTS: { id: string; check: Check }[] = [];

const add = (id: string, check: Check) => ACHIEVEMENTS.push({ id, check });

for (const n of [1, 10, 100, 500, 1000, 5000, 10000]) add(`launch${n}`, (s) => s.stats.launched >= n);
CLASSES.forEach((c, i) => add(`class_${c.id}`, (s) => s.stats.perClass[i] >= 1));
for (const n of [1, 10, 50, 200]) add(`perfect${n}`, (s) => s.stats.perfect >= n);
for (const n of [100, 1000, 10000]) add(`taps${n}`, (s) => s.stats.taps >= n);
for (const n of [1, 10, 30, 60]) add(`fleet${n}`, (s) => s.fleet.length >= n);
for (const n of [1, 100, 1000]) add(`trips${n}`, (s) => s.stats.trips >= n);
add('allroutes', (s) => s.routes.length >= 5);
GOALS.forEach((g) => add(`goal_${g.id}`, (s) => s.goals.includes(g.id)));
add('tier1', (s) => s.tier >= 1);
add('tier2', (s) => s.tier >= 2);
add('tier3', (s) => s.tier >= 3);
add('berths10', (s) => s.berths >= 10);
for (const n of [100, 500]) add(`stations${n}`, (s) => s.stations.carpenter + s.stations.woodcutter + s.stations.sawpit + s.stations.ropewalk >= n);
for (const [n, id] of [[1e3, 'k'], [1e6, 'm'], [1e9, 'b'], [1e12, 't']] as const) add(`money_${id}`, (s) => s.lifetime >= n);
add('bottle1', (s) => s.stats.bottles >= 1);
add('bottle10', (s) => s.stats.bottles >= 10);
add('order1', (s) => s.stats.orders >= 1);
add('order10', (s) => s.stats.orders >= 10);
add('master', (s) => s.figures.includes('master'));
add('newcoast', (s) => s.runs >= 1);
add('coast5', (s) => s.coastIndex >= 4);
add('circumnav', (s) => s.perks.credits);
add('charts100', (s) => s.charts >= 100);
add('freight90', (s) => s.stats.earnedFreight > 0.9 * (s.stats.earnedFreight + s.stats.earnedSale + s.stats.earnedExport) && s.t > 3600);
void ROUTES;

export function checkAchievements(s: GameState, ctx: Ctx): void {
  for (const a of ACHIEVEMENTS) {
    if (!s.achievements.includes(a.id) && a.check(s)) {
      s.achievements.push(a.id);
      if (!ctx.offline) ctx.events.push({ type: 'achievement', id: a.id });
    }
  }
}
