// Nur Entwicklung: Szene mit kuenstlichen Zustaenden. ?state=start|mid|late&night=1&coast=fjord&w=390&h=380&phone=1
import { createState, newSlip, type GameState } from '../core/state';
import { CLASSES, type CoastId } from '../core/balance';
import { createScene } from './scene';

const P = new URLSearchParams(location.search);
const which = P.get('state') ?? 'mid';
const night = P.get('night') === '1';
const coast = (P.get('coast') ?? 'home') as CoastId;

function hsl(h: number, s: number, l: number): string {
  s /= 100; l /= 100;
  const k = (n: number) => (n + h / 30) % 12;
  const a = s * Math.min(l, 1 - l);
  const f = (n: number) => l - a * Math.max(-1, Math.min(k(n) - 3, Math.min(9 - k(n), 1)));
  const x = (v: number) => Math.round(v * 255).toString(16).padStart(2, '0');
  return '#' + x(f(0)) + x(f(8)) + x(f(4));
}

function slip(cls: number, frac: number, rig = 0, ready = false) {
  const sl = newSlip(cls);
  sl.planks = CLASSES[cls].planks * frac;
  sl.rig = CLASSES[cls].rig * rig;
  sl.ready = ready;
  return sl;
}

function make(): GameState {
  const s = createState(3);
  s.coast = coast;
  if (which === 'start') {
    s.slips[0].planks = 9;
    s.driftwood = 240;
    return s;
  }
  if (which === 'two') {
    s.slips[0].planks = 60; s.slips[0].cls = 1;
    s.firstLaunchAt = 5; s.stations.carpenter = 2; s.driftwood = 120; s.berths = 2; s.plans = 1;
    s.slips.push(newSlip(0)); s.slips[1].planks = 12;
    return s;
  }
  s.driftwood = 0; s.gifted = true; s.firstLaunchAt = 5;
  if (which === 'ships') {
    s.tier = 3; s.berths = 7; s.plans = 6;
    s.slips = [0, 1, 2, 3, 4, 5, 6].map((k) => slip(k, 1, 1, false));
    s.slips[6].ready = true;
    return s;
  }
  if (which === 'mid') {
    s.tier = 1; s.berths = 4; s.plans = 3;
    s.stations = { carpenter: 22, woodcutter: 14, sawpit: 9, ropewalk: 6 };
    s.slips = [slip(3, 0.72), slip(2, 1, 1, true), slip(3, 0.3), slip(2, 1, 0.55)];
    s.kontor = true; s.routes = [0, 1]; s.moorings = 4;
    s.stockP = 2000; s.logs = 3000; s.stockR = 300;
    s.fleet = [0, 1, 2].map((i) => ({ id: i + 1, cls: 2, route: -1, target: 0, rem: 0, pay: 0, dur: 45 }));
    return s;
  }
  s.tier = 2; s.berths = 7; s.plans = 5;
  s.stations = { carpenter: 120, woodcutter: 110, sawpit: 105, ropewalk: 60 };
  s.slips = [slip(5, 0.92), slip(4, 0.35), slip(5, 1, 0.6), slip(3, 0.6), slip(4, 0.15), slip(5, 0.7), slip(4, 1, 1, true)];
  s.kontor = true; s.routes = [0, 1, 2, 3]; s.moorings = 20;
  s.goals = ['crane', 'lighthouse', 'market'];
  s.stockP = 150000; s.logs = 100000; s.stockR = 15000;
  s.fleet = Array.from({ length: 10 }, (_, i) => ({ id: i + 1, cls: [4, 3, 5, 4, 3, 2, 5, 4, 3, 4][i], route: -1, target: 1, rem: i < 6 ? 0 : 100, pay: 0, dur: 120 }));
  s.planksLaid = 900000;
  return s;
}

const canvas = document.getElementById('scene') as HTMLCanvasElement;
const w = +(P.get('w') ?? innerWidth), h = +(P.get('h') ?? innerHeight);
canvas.style.width = w + 'px';
canvas.style.height = h + 'px';
const api = createScene(canvas);
const s = make();
const H = 10;
if (api) {
  api.setTheme(night
    ? { paper: hsl(H, 40, 11), ink: hsl(H, 45, 88), accent: '#ee3a17', night: true }
    : { paper: hsl(H, 32, 93), ink: hsl(H, 40, 12), accent: '#e53311', night: false });
  api.setOptions({ reducedMotion: P.get('still') === '1', calm: false, phone: P.get('phone') === '1' });
  api.resize();
  if (P.get('zoom')) api.zoom(+(P.get('zoom')!) as 1 | -1);
  if (P.get('pan')) { api.frame(s, [], 0); api.pan(+(P.get('pan')!)); }
  (window as unknown as { __api: unknown; __s: unknown }).__api = api;
  (window as unknown as { __api: unknown; __s: unknown }).__s = s;
  if (P.get('q')) api.setOptions({ reducedMotion: false, calm: false, phone: P.get('phone') === '1', quality: P.get('q') as 'low' | 'mid' | 'high' });
  let frames = 0;
  const loop = (t: number) => {
    api.frame(s, [], t);
    if (++frames === 20) (window as unknown as { __done: boolean }).__done = true;
    requestAnimationFrame(loop);
  };
  requestAnimationFrame(loop);
  canvas.addEventListener('pointerdown', (e) => console.log(JSON.stringify(api.hitTest(e.clientX, e.clientY))));
} else {
  document.body.textContent = 'no webgl2';
}
