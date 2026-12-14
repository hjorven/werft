// Balance-Lauf: Testspieler A, B, C gegen den echten Kern, Ausgabe wie sim/stufe2/ergebnis_lauf.txt.
import { Player, when, biggestGap, fmt, type PlayerOpts } from './player';

const args = process.argv.slice(2);
const only = args.find((a) => /^[ABC]$/.test(a));
const visits = [600, 900];
const players: Record<string, Omit<PlayerOpts, 'visit'>> = {
  A: { activeUntil: 1800, tapsPerSecond: 3, hours: 5 },
  B: { activeUntil: 300, tapsPerSecond: 3, hours: 5 },
  C: { activeUntil: 7200, tapsPerSecond: 3, hours: 5 },
};
const cols = ['firstLaunch', 'beachEmpty', 'tier:timber', 'kontor', 'plan:schooner', 'plan:brig', 'plan:fluyt', 'master', 'tier:greatdock', 'prestige'];
console.log('| Lauf | ' + cols.join(' | ') + ' | Luecke ab 1:30 | Fracht ab 2 h | Flotte 5 h | Seekarten 4/5 h |');
console.log('|' + '---|'.repeat(cols.length + 5));
for (const [name, o] of Object.entries(players)) {
  if (only && name !== only) continue;
  for (const v of visits) {
    const t0 = Date.now();
    const r = new Player({ ...o, visit: v }).run();
    const row = cols.map((c) => fmt(when(r, c)));
    console.log(`| ${name} ${v / 60} min | ${row.join(' | ')} | ${(biggestGap(r) / 60).toFixed(0)} min | ${(r.freightShareFrom2h * 100).toFixed(0)} % | ${r.fleetAt5h} | ${r.chartsByHour[4] ?? '-'} / ${r.chartsByHour[5] ?? '-'} | (${((Date.now() - t0) / 1000).toFixed(1)} s)`);
    if (args.includes('--log')) for (const l of r.log) console.log('   ', fmt(l.t), l.e);
  }
}
if (!only || args.includes('--run2')) {
  for (const name of ['A', 'B']) {
    const r = new Player({ ...players[name], visit: 600, hours: 4, charts: 10, toolbox: true }).run();
    console.log(`Lauf 2 ${name}: Grossdock ${fmt(when(r, 'tier:greatdock'))}, Bauplan Grosssegler ${fmt(when(r, 'plan:clipper'))}`);
  }
}
