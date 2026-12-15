// Nur Entwicklung: Seekarte mit kuenstlichem Zustand.
import { createChart } from './chart';
import { createState } from '../core/state';

const q = new URLSearchParams(location.search);
const night = q.get('theme') === 'night';
if (night) document.documentElement.classList.add('night');
const s = createState(3);
s.kontor = true;
s.routes = [0, 1, 2, 3];
s.t = 100;
s.tailwindLog = q.get('wind') ? [99.5] : [];
let id = 1;
const add = (cls: number, r: number, prog: number, dur: number) => {
  s.fleet.push({ id: id++, cls, route: r, target: r, rem: dur * (1 - prog), pay: 0, dur });
};
add(2, 0, 0.2, 45); add(2, 0, 0.7, 45); add(3, 0, 0.4, 45);
for (let k = 0; k < 6; k++) add(3, 1, k / 6, 120);
add(4, 2, 0.3, 300); add(4, 2, 0.8, 300);
add(4, 3, 0.5, 600);
const T: Record<string, string> = {
  'route.fish': 'Fish market', 'route.town': 'Next town', 'route.islands': 'Island chain', 'route.mainland': 'Mainland',
  'route.farcoast': 'Far coast', 'route.spice': 'Spice islands', 'route.fog': 'Fog passage', 'chart.home': 'Home bay',
  'chart.full': 'full', 'chart.title': 'Sea chart',
};
const css = getComputedStyle(document.documentElement);
const chart = createChart(document.getElementById('c') as HTMLCanvasElement, document.getElementById('l')!, (k) => T[k] ?? k);
chart.setTheme({ paper: css.getPropertyValue('--paper'), ink: css.getPropertyValue('--ink'), accent: css.getPropertyValue('--acc'), night });
chart.setPhone(innerWidth < 600);
document.fonts.ready.then(() => {
  chart.draw(s, performance.now());
  chart.draw(s, performance.now() + 1000); // zweiter Durchgang mit gemessenen Labelgroessen
  (window as unknown as { __done: boolean }).__done = true;
});
addEventListener('click', (e) => { (window as unknown as { __hit: unknown }).__hit = chart.hitRoute(e.clientX, e.clientY); });
