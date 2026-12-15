// Seekarte: 2D-Ansicht als gestochene Karte (03-design.md 4.5). Liest nur aus dem Kern.
//
// CSS-Regeln (in die Stylesheets uebernehmen):
//
// .chart-canvas { display: block; width: 100%; height: 100%; image-rendering: pixelated; image-rendering: crisp-edges; touch-action: none; }
// .chart-labels { position: absolute; inset: 0; pointer-events: none; overflow: hidden; }
// .chart-label {
//   position: absolute; transform: translate(-50%, -50%); white-space: nowrap;
//   background: var(--paper); color: var(--ink); border: 1px solid var(--ink);
//   padding: 1px 6px 2px; font: 500 12px/1.25 "Inter Tight", system-ui, sans-serif;
//   display: flex; gap: 6px; align-items: baseline; pointer-events: none;
// }
// .chart-label[hidden] { display: none; }
// .chart-label .num { font: 400 11px/1.25 "IBM Plex Mono", ui-monospace, monospace; font-variant-numeric: tabular-nums; color: var(--ink-soft); }
// .chart-label.is-low { border-color: var(--acc); border-width: 2px; }
// .chart-label.is-low .num { color: var(--acc-text); }
// .chart-label.is-sketch { border-style: dashed; color: var(--ink-soft); }
// .chart-label.is-home { font-family: "Instrument Serif", Georgia, serif; font-size: 15px; font-weight: 400; }
// .chart-label.is-title { font-family: "Instrument Serif", Georgia, serif; font-style: italic; font-size: 18px; font-weight: 400; padding: 2px 10px; border-width: 2px; border-style: double; border-width: 3px; }
// .chart-label.is-count { font: 400 11px/1.2 "IBM Plex Mono", ui-monospace, monospace; padding: 0 4px; }
// (Labels sind DOM ueber dem Canvas, nie gerastert; die Wellenstriche sparen ihre Flaeche aus.)
//
// Zusaetzlicher Sprachschluessel: 'chart.title' (EN "Sea chart", DE "Seekarte").

import { ROUTES } from '../core/balance';
import { cargoOf, routeOrder, routeParams, routeWantsShip } from '../core/economy';
import type { GameState } from '../core/state';

export interface ChartTheme { paper: string; ink: string; accent: string; night: boolean }

export interface ChartApi {
  resize(): void;
  draw(s: GameState, now: number): void;
  setTheme(t: ChartTheme): void;
  hitRoute(clientX: number, clientY: number): number | null;
  revealRoute(i: number): void;
  setPhone(phone: boolean): void;
  dispose(): void;
}

// Kartenpositionen (normiert 0..1). Heimathafen links.
const HOME = { x: 0.13, y: 0.56 };
interface Dest { x: number; y: number; r: number; seed: number; bend: number; lx: number; ly: number }
const DEST: Record<string, Dest> = {
  fish: { x: 0.3, y: 0.36, r: 0.045, seed: 11, bend: -0.04, lx: 0, ly: 1 },
  town: { x: 0.34, y: 0.78, r: 0.055, seed: 23, bend: 0.06, lx: 1.2, ly: 0 },
  islands: { x: 0.56, y: 0.2, r: 0.065, seed: 37, bend: -0.22, lx: 0, ly: 1 },
  fog: { x: 0.6, y: 0.5, r: 0.045, seed: 41, bend: -0.06, lx: 0, ly: -1 },
  mainland: { x: 0.68, y: 0.8, r: 0.08, seed: 53, bend: -0.1, lx: 0, ly: -1 },
  farcoast: { x: 0.87, y: 0.24, r: 0.07, seed: 67, bend: -0.12, lx: 0, ly: 1 },
  spice: { x: 0.9, y: 0.62, r: 0.055, seed: 79, bend: 0.06, lx: 0, ly: 1 },
};

const REVEAL_MS = 1500;
const FRAME_MS = 1000 / 12; // 12 Bilder/s wie die Szene-Animation

function rgb(c: string): [number, number, number] {
  const cv = document.createElement('canvas');
  cv.width = cv.height = 1;
  const g = cv.getContext('2d')!;
  g.fillStyle = '#000';
  g.fillStyle = c;
  g.fillRect(0, 0, 1, 1);
  const d = g.getImageData(0, 0, 1, 1).data;
  return [d[0], d[1], d[2]];
}

function hash(n: number): number {
  const x = Math.sin(n * 127.1 + 311.7) * 43758.5453;
  return x - Math.floor(x);
}

export function createChart(canvas: HTMLCanvasElement, labelLayer: HTMLElement, t: (key: string) => string): ChartApi {
  canvas.classList.add('chart-canvas');
  labelLayer.classList.add('chart-labels');
  const ctx = canvas.getContext('2d')!;
  const low = document.createElement('canvas');
  const lctx = low.getContext('2d')!;
  let phone = false;
  let p = 2; // Stichpixel in Geraetepixeln
  let dpr = 1;
  let W = 1, H = 1; // Stichpixel
  let cssW = 1, cssH = 1;
  let idx = new Uint8Array(1); // 0 Papier, 1 Tinte, 2 Akzent
  let mask = new Uint8Array(1); // 1 = keine Wellenstriche
  let img: ImageData | null = null;
  let pal: [number, number, number][] = [[240, 232, 226], [40, 22, 18], [229, 51, 17]];
  let night = false;
  let lastDraw = -1e9;
  let dirty = true;
  const reveals = new Map<number, number>(); // Route -> Start (ms)
  const labels = new Map<string, HTMLElement>();
  let routeHits: { i: number; pts: [number, number][]; rect?: DOMRect }[] = [];

  // ---------- Pixel-Zeichnen ----------
  function put(x: number, y: number, c: number): void {
    x = Math.round(x); y = Math.round(y);
    if (x < 0 || y < 0 || x >= W || y >= H) return;
    idx[y * W + x] = c;
  }

  /** Linie (Bresenham) mit Strichmuster [an, aus], Phase laeuft ueber Aufrufe weiter. */
  function line(x0: number, y0: number, x1: number, y1: number, c: number, dash?: [number, number], state = { n: 0 }, width = 1): void {
    x0 = Math.round(x0); y0 = Math.round(y0); x1 = Math.round(x1); y1 = Math.round(y1);
    const dx = Math.abs(x1 - x0), dy = -Math.abs(y1 - y0);
    const sx = x0 < x1 ? 1 : -1, sy = y0 < y1 ? 1 : -1;
    let err = dx + dy;
    for (;;) {
      const on = !dash || state.n % (dash[0] + dash[1]) < dash[0];
      if (on) {
        put(x0, y0, c);
        if (width > 1) { put(x0 + 1, y0, c); put(x0, y0 + 1, c); }
      }
      state.n++;
      if (x0 === x1 && y0 === y1) break;
      const e2 = 2 * err;
      if (e2 >= dy) { err += dy; x0 += sx; }
      if (e2 <= dx) { err += dx; y0 += sy; }
    }
  }

  function poly(pts: [number, number][], c: number, dash?: [number, number], closed = true, upto = 1, width = 1): void {
    const st = { n: 0 };
    const n = closed ? pts.length : pts.length - 1;
    const lim = Math.floor(n * upto);
    for (let i = 0; i < lim; i++) {
      const a = pts[i], b = pts[(i + 1) % pts.length];
      line(a[0], a[1], b[0], b[1], c, dash, st, width);
    }
  }

  function inside(pts: [number, number][], x: number, y: number): boolean {
    let r = false;
    for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
      const [xi, yi] = pts[i], [xj, yj] = pts[j];
      if ((yi > y) !== (yj > y) && x < (xj - xi) * (y - yi) / (yj - yi) + xi) r = !r;
    }
    return r;
  }

  // ---------- Geometrie ----------
  const S = () => Math.min(W, H * 1.6); // Massstab fuer Radien
  const px = (nx: number) => nx * W;
  const py = (ny: number) => ny * H;

  function islandPts(d: Dest, off = 0): [number, number][] {
    const n = 28;
    const pts: [number, number][] = [];
    const R = d.r * S();
    for (let k = 0; k < n; k++) {
      const a = (k / n) * Math.PI * 2;
      const wob = 0.72 + 0.28 * hash(d.seed + k) + 0.12 * Math.sin(a * 3 + d.seed);
      const r = R * wob + off;
      pts.push([px(d.x) + Math.cos(a) * r * 1.25, py(d.y) + Math.sin(a) * r * 0.85]);
    }
    return pts;
  }

  /** Heimatkueste: Land links, Kuestenlinie als Polylinie von oben nach unten. */
  function homeCoast(off = 0): [number, number][] {
    const pts: [number, number][] = [];
    const n = 40;
    for (let k = 0; k <= n; k++) {
      const ny = k / n;
      let nx = 0.07 + 0.025 * Math.sin(ny * 9.0) + 0.018 * (hash(k * 3.3) - 0.5);
      // Bucht um den Heimathafen
      const dy = ny - HOME.y;
      nx -= 0.05 * Math.exp(-(dy * dy) / 0.004);
      nx += 0.06 * Math.exp(-((ny - HOME.y + 0.09) ** 2) / 0.002) + 0.06 * Math.exp(-((ny - HOME.y - 0.09) ** 2) / 0.002);
      pts.push([px(nx) + off, py(ny) - 1 + k * 0]);
    }
    pts[0][1] = -2; pts[n][1] = H + 2;
    return pts;
  }

  function homePt(): [number, number] { return [px(HOME.x), py(HOME.y)]; }

  /** Routenkurve (quadratische Bezier) als Punkte. */
  function routeCurve(d: Dest): [number, number][] {
    const [x0, y0] = homePt();
    const R = d.r * S();
    const dx = px(d.x) - x0, dy = py(d.y) - y0;
    const len = Math.hypot(dx, dy) || 1;
    const x1 = px(d.x) - dx / len * R * 1.25, y1 = py(d.y) - dy / len * R * 0.9;
    const cx = (x0 + x1) / 2 - dy * d.bend * 1.5, cy = (y0 + y1) / 2 + dx * d.bend * 1.5;
    const pts: [number, number][] = [];
    const n = Math.max(12, Math.floor(len / 3));
    for (let k = 0; k <= n; k++) {
      const u = k / n;
      pts.push([(1 - u) ** 2 * x0 + 2 * (1 - u) * u * cx + u * u * x1, (1 - u) ** 2 * y0 + 2 * (1 - u) * u * cy + u * u * y1]);
    }
    return pts;
  }

  function along(pts: [number, number][], u: number): [number, number, number] {
    const f = Math.min(Math.max(u, 0), 1) * (pts.length - 1);
    const i = Math.min(Math.floor(f), pts.length - 2);
    const a = pts[i], b = pts[i + 1], r = f - i;
    return [a[0] + (b[0] - a[0]) * r, a[1] + (b[1] - a[1]) * r, Math.atan2(b[1] - a[1], b[0] - a[0])];
  }

  // ---------- Bausteine ----------
  function compass(cx: number, cy: number, r: number): void {
    const st = { n: 0 };
    // Ring
    const ring: [number, number][] = [];
    for (let k = 0; k < 36; k++) { const a = k / 36 * Math.PI * 2; ring.push([cx + Math.cos(a) * r, cy + Math.sin(a) * r]); }
    poly(ring, 1);
    const ring2: [number, number][] = ring.map(([x, y]) => [cx + (x - cx) * 0.82, cy + (y - cy) * 0.82]);
    poly(ring2, 1, [1, 1]);
    for (let k = 0; k < 8; k++) {
      const a = k / 8 * Math.PI * 2 - Math.PI / 2;
      const long = k % 2 === 0;
      const rr = long ? r * 1.25 : r * 0.7;
      const ex = cx + Math.cos(a) * rr, ey = cy + Math.sin(a) * rr;
      const pa = a + Math.PI / 2, w = long ? r * 0.18 : r * 0.12;
      line(cx + Math.cos(pa) * w, cy + Math.sin(pa) * w, ex, ey, 1, undefined, st);
      line(cx - Math.cos(pa) * w, cy - Math.sin(pa) * w, ex, ey, 1, undefined, st);
      if (long && k === 0) {
        // Nordspitze schraffiert
        for (let s2 = 0; s2 < r * 1.2; s2 += 2) {
          const f = s2 / (r * 1.25);
          line(cx + Math.cos(pa) * w * (1 - f) + Math.cos(a) * s2, cy + Math.sin(pa) * w * (1 - f) + Math.sin(a) * s2, cx + Math.cos(a) * s2, cy + Math.sin(a) * s2, 1);
        }
      }
    }
    // N
    const nx = cx, ny = cy - r * 1.25 - 5;
    line(nx - 2, ny + 2, nx - 2, ny - 2, 1); line(nx - 2, ny - 2, nx + 2, ny + 2, 1); line(nx + 2, ny + 2, nx + 2, ny - 2, 1);
  }

  function shipIcon(x: number, y: number, c: number, flutter: boolean, frame: number, dir: number): void {
    const f = dir >= 0 ? 1 : -1;
    // Rumpf
    for (let k = -3; k <= 3; k++) put(x + k, y, c);
    for (let k = -2; k <= 2; k++) put(x + k, y + 1, c);
    // Mast
    for (let k = 1; k <= 5; k++) put(x, y - k, c);
    // Segel
    for (let k = 1; k <= 3; k++) put(x - f, y - k, c);
    for (let k = 2; k <= 3; k++) put(x - 2 * f, y - k, c);
    // Wimpel
    if (flutter) {
      const w = frame % 2;
      put(x + f, y - 5 - w, c); put(x + 2 * f, y - 5, c); put(x + 3 * f, y - 5 + w, c);
    } else {
      put(x + f, y - 5, c); put(x + 1 * f, y - 4, c);
    }
  }

  function arrow(x: number, y: number, ang: number, c: number): void {
    const len = 7;
    const ex = x + Math.cos(ang) * len, ey = y + Math.sin(ang) * len;
    line(x, y, ex, ey, c, undefined, { n: 0 }, 2);
    for (const s2 of [-1, 1]) {
      const a = ang + Math.PI + s2 * 0.6;
      line(ex, ey, ex + Math.cos(a) * 4, ey + Math.sin(a) * 4, c, undefined, { n: 0 }, 2);
    }
  }

  // ---------- Beschriftungen ----------
  function label(key: string, text: string, num: string | null, x: number, y: number, cls: string): HTMLElement {
    let el = labels.get(key);
    if (!el) {
      el = document.createElement('div');
      el.className = 'chart-label';
      el.dataset.key = key;
      const a = document.createElement('span');
      a.className = 'name';
      el.appendChild(a);
      const b = document.createElement('span');
      b.className = 'num';
      el.appendChild(b);
      labelLayer.appendChild(el);
      labels.set(key, el);
    }
    el.hidden = false;
    el.className = 'chart-label ' + cls;
    (el.firstChild as HTMLElement).textContent = text;
    const nb = el.lastChild as HTMLElement;
    nb.textContent = num ?? '';
    nb.hidden = num === null;
    // Position in CSS-Pixeln, auf ganze Pixel gerundet, innerhalb der Flaeche
    const cxp = Math.round(x * p / dpr), cyp = Math.round(y * p / dpr);
    el.style.left = cxp + 'px';
    el.style.top = cyp + 'px';
    el.dataset.used = '1';
    return el;
  }

  /** Flaeche eines Labels in Stichpixeln fuer die Wellen-Aussparung. */
  function maskLabel(el: HTMLElement): void {
    const w = el.offsetWidth || 60, h = el.offsetHeight || 18;
    const cx = parseFloat(el.style.left), cy = parseFloat(el.style.top);
    const x0 = Math.floor((cx - w / 2 - 4) * dpr / p), x1 = Math.ceil((cx + w / 2 + 4) * dpr / p);
    const y0 = Math.floor((cy - h / 2 - 3) * dpr / p), y1 = Math.ceil((cy + h / 2 + 3) * dpr / p);
    for (let y = Math.max(0, y0); y < Math.min(H, y1); y++) for (let x = Math.max(0, x0); x < Math.min(W, x1); x++) mask[y * W + x] = 1;
  }

  function clampLabel(x: number, y: number): [number, number] {
    const m = 30 * dpr / p, mv = 12 * dpr / p;
    return [Math.min(Math.max(x, m), W - m), Math.min(Math.max(y, mv), H - mv)];
  }

  // ---------- Hauptzeichnung ----------
  function render(s: GameState, now: number): void {
    idx.fill(0);
    mask.fill(0);
    for (const el of labels.values()) el.dataset.used = '';
    const frame = Math.floor(now / FRAME_MS);
    const routes = routeOrder(s);
    const unlocked = s.routes.filter((i) => ROUTES[i]);
    const nextRoute = s.kontor ? routes.find((i) => !s.routes.includes(i)) : undefined;
    routeHits = [];

    // Land: Heimatkueste
    const coast = homeCoast();
    const landPoly: [number, number][] = [[-2, -2], ...coast, [-2, H + 2]];
    // Landflaeche: feine diagonale Schraffur am Ufer, sonst Papier
    for (let y = 0; y < H; y++) {
      for (let x = 0; x < Math.min(W, px(0.14)); x++) {
        if (!inside(landPoly, x + 0.5, y + 0.5)) continue;
        mask[y * W + x] = 1;
        if ((x + y) % 5 === 0 && hash(x * 7.1 + y * 3.7) > 0.35) idx[y * W + x] = 1;
      }
    }
    poly(coast, 1, undefined, false, 1, 1);
    poly(homeCoast(3), 1, [2, 2], false);
    poly(homeCoast(6), 1, [1, 3], false);

    // Inseln / Zielkuesten
    const islands: { i: number; pts: [number, number][] }[] = [];
    for (const i of routes) {
      const id = ROUTES[i].id;
      const d = DEST[id];
      if (!d) continue;
      const isUnlocked = unlocked.includes(i);
      const isNext = i === nextRoute;
      if (!isUnlocked && !isNext) continue;
      const pts = islandPts(d);
      let upto = 1;
      const rs = reveals.get(i);
      if (rs !== undefined) {
        upto = Math.min(1, (now - rs) / REVEAL_MS);
        if (upto >= 1) reveals.delete(i);
      }
      if (isUnlocked) {
        islands.push({ i, pts });
        // Maske innen
        const R = d.r * S() * 1.6;
        for (let y = Math.max(0, Math.floor(py(d.y) - R)); y < Math.min(H, py(d.y) + R); y++) {
          for (let x = Math.max(0, Math.floor(px(d.x) - R * 1.3)); x < Math.min(W, px(d.x) + R * 1.3); x++) {
            if (inside(pts, x + 0.5, y + 0.5)) {
              mask[y * W + x] = 1;
              if (upto >= 1 && (x - y) % 4 === 0 && hash(x * 1.3 + y * 9.1) > 0.55) idx[y * W + x] = 1;
            }
          }
        }
        poly(pts, 1, undefined, true, upto);
        if (upto >= 1) {
          poly(islandPts(d, 3), 1, [2, 2]);
          poly(islandPts(d, 6), 1, [1, 3]);
        }
      } else {
        // Vorzeichnung: gestrichelt, ohne Schraffur
        poly(pts, 1, [3, 2], true, 1, 1);
      }
    }

    // Wellenstriche (sparsam, 12 Bilder/s, Labelflaechen ausgespart -> nach Labels)
    // Routen
    const loads = new Map<number, number>();
    for (const sh of s.fleet) if (sh.target >= 0) loads.set(sh.target, (loads.get(sh.target) ?? 0) + cargoOf(s, sh.cls));
    const tailwind = s.tailwindLog.length > 0 && s.tailwindLog[s.tailwindLog.length - 1] > s.t - 2;
    const labelEls: HTMLElement[] = [];

    for (const i of routes) {
      const id = ROUTES[i].id;
      const d = DEST[id];
      if (!d) continue;
      const isUnlocked = unlocked.includes(i);
      const isNext = i === nextRoute;
      if (!isUnlocked && !isNext) continue;
      const curve = routeCurve(d);
      let upto = 1;
      const rs = reveals.get(i);
      if (rs !== undefined) upto = Math.min(1, (now - rs) / REVEAL_MS);
      const { N } = routeParams(s, i);
      const L = loads.get(i) ?? 0;
      const fill = 1 - Math.exp(-L / N);
      const low = isUnlocked && routeWantsShip(s, i);
      const col = low ? 2 : 1;
      if (isUnlocked) {
        poly(curve, col, [4, 3], false, upto, low ? 2 : 1);
        if (low && upto >= 1) {
          const [ax, ay, ang] = along(curve, 0.78);
          arrow(ax - Math.cos(ang) * 4, ay - Math.sin(ang) * 4, ang, 2);
        }
        routeHits.push({ i, pts: curve });
      } else {
        poly(curve, 1, [1, 4], false);
      }
      // Beschriftung am Ziel
      const R = d.r * S();
      let lx = px(d.x) + d.lx * R * 1.1, ly = py(d.y) + d.ly * (R * 0.85 + 10 * dpr / p);
      [lx, ly] = clampLabel(lx, ly);
      const pct = fill >= 0.995 ? t('chart.full') : `${Math.floor(fill * 100)} %`;
      const el = label('r' + i, t('route.' + id), isUnlocked ? pct : null, lx, ly, isUnlocked ? (low ? 'is-low' : '') : 'is-sketch');
      el.dataset.route = String(i);
      labelEls.push(el);
      const hit = routeHits.find((h) => h.i === i);
      if (hit) hit.rect = undefined;

      // Schiffe auf der Route
      if (isUnlocked && upto >= 1) {
        const ships = s.fleet.filter((sh) => sh.route === i && sh.rem > 0 && sh.dur > 0);
        if (ships.length > 0 && ships.length <= 3) {
          for (const sh of ships) {
            const prog = 1 - sh.rem / sh.dur;
            const u = prog < 0.5 ? prog * 2 : 2 - prog * 2;
            const [x, y, ang] = along(curve, 0.08 + u * 0.84);
            shipIcon(Math.round(x), Math.round(y) - 2, 1, tailwind, frame, prog < 0.5 ? Math.cos(ang) : -Math.cos(ang));
          }
        } else if (ships.length > 3) {
          const [x, y, ang] = along(curve, 0.5);
          shipIcon(Math.round(x), Math.round(y) - 2, 1, tailwind, frame, Math.cos(ang));
          const nl = label('c' + i, '×' + ships.length, null, x + 8 * dpr / p + 6, y - 3, 'is-count');
          labelEls.push(nl);
        }
      }
    }

    // Heimathafen
    const [hx, hy] = homePt();
    for (let k = -3; k <= 3; k++) { put(hx + k, hy - 3, 1); put(hx + k, hy + 3, 1); put(hx - 3, hy + k, 1); put(hx + 3, hy + k, 1); }
    put(hx, hy, 1);
    const [hlx, hly] = clampLabel(hx + 4 * dpr / p, hy + 16 * dpr / p);
    labelEls.push(label('home', t('chart.home'), null, hlx + 34 * dpr / p, hly + 4 * dpr / p, 'is-home'));

    // Titel-Kartusche und Kompassrose
    const [tx, ty] = clampLabel(W * 0.5, 16 * dpr / p);
    labelEls.push(label('title', t('chart.title'), null, tx, ty, 'is-title'));
    const cr = Math.max(8, Math.round(Math.min(W, H) * 0.07));
    const ccx = Math.round(W * 0.24), ccy = Math.round(Math.max(cr * 2.2, H * 0.14));
    compass(ccx, ccy, cr);
    for (let y = ccy - cr * 2; y < ccy + cr * 2; y++) for (let x = ccx - cr * 2; x < ccx + cr * 2; x++) if (x >= 0 && y >= 0 && x < W && y < H) mask[y * W + x] = 1;

    // ungenutzte Labels verstecken, genutzte aussparen
    for (const el of labels.values()) if (!el.dataset.used) el.hidden = true;
    for (const el of labelEls) maskLabel(el);
    // Routenlinien als Maske, damit Wellen sie nicht kreuzen
    for (const h of routeHits) for (const [x, y] of h.pts) {
      for (let dy = -2; dy <= 2; dy++) for (let dx = -2; dx <= 2; dx++) {
        const X = Math.round(x) + dx, Y = Math.round(y) + dy;
        if (X >= 0 && Y >= 0 && X < W && Y < H) mask[Y * W + X] = 1;
      }
    }
    for (const isl of islands) for (const [x, y] of islandPts(DEST[ROUTES[isl.i].id], 8)) {
      for (let dy = -2; dy <= 2; dy++) for (let dx = -2; dx <= 2; dx++) {
        const X = Math.round(x) + dx, Y = Math.round(y) + dy;
        if (X >= 0 && Y >= 0 && X < W && Y < H) mask[Y * W + X] = 1;
      }
    }

    // Wellenstriche: kurze gebrochene Striche auf grobem Raster
    const sp = phone ? 7 : 9;
    const drift = frame % 48;
    for (let gy = sp; gy < H - 2; gy += sp) {
      const row = gy / sp;
      for (let gx = 0; gx < W; gx += sp * 2) {
        const hsh = hash(row * 31.7 + gx * 0.91);
        if (hsh < 0.72) continue;
        const len = 3 + Math.floor(hash(row + gx) * 4);
        const x0 = gx + Math.floor(hash(gx * 3 + row) * sp) + ((drift + row * 5) % 12 < 6 ? 0 : 1);
        let ok = true;
        for (let k = -1; k <= len + 1; k++) {
          const X = x0 + k;
          for (let dy = -1; dy <= 2; dy++) {
            const Y = gy + dy;
            if (X < 0 || X >= W || Y < 0 || Y >= H || mask[Y * W + X]) { ok = false; break; }
          }
          if (!ok) break;
        }
        if (!ok) continue;
        for (let k = 0; k < len; k++) put(x0 + k, gy + (k === 0 || k === len - 1 ? 1 : 0), 1);
      }
    }

    // Rahmen der Karte (doppelte Linie)
    for (let x = 0; x < W; x++) { put(x, 0, 1); put(x, H - 1, 1); if (x > 2 && x < W - 3) { put(x, 2, 1); put(x, H - 3, 1); } }
    for (let y = 0; y < H; y++) { put(0, y, 1); put(W - 1, y, 1); if (y > 2 && y < H - 3) { put(2, y, 1); put(W - 3, y, 1); } }

    // Ausgabe
    if (!img || img.width !== W || img.height !== H) img = lctx.createImageData(W, H);
    const data = img.data;
    for (let k = 0; k < W * H; k++) {
      const c = pal[idx[k]];
      data[k * 4] = c[0]; data[k * 4 + 1] = c[1]; data[k * 4 + 2] = c[2]; data[k * 4 + 3] = 255;
    }
    lctx.putImageData(img, 0, 0);
    ctx.imageSmoothingEnabled = false;
    ctx.fillStyle = `rgb(${pal[0].join(',')})`;
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.drawImage(low, 0, 0, W, H, 0, 0, W * p, H * p);
  }

  const api: ChartApi = {
    resize() {
      dpr = window.devicePixelRatio || 1;
      const r = canvas.getBoundingClientRect();
      cssW = Math.max(1, r.width); cssH = Math.max(1, r.height);
      const devW = Math.max(1, Math.round(cssW * dpr)), devH = Math.max(1, Math.round(cssH * dpr));
      const k = phone || cssW < 600 ? 1.5 : 2;
      p = Math.max(1, Math.round(k * dpr));
      canvas.width = devW;
      canvas.height = devH;
      W = Math.max(1, Math.floor(devW / p));
      H = Math.max(1, Math.floor(devH / p));
      low.width = W; low.height = H;
      idx = new Uint8Array(W * H);
      mask = new Uint8Array(W * H);
      img = null;
      dirty = true;
    },
    draw(s, now) {
      if (W <= 1 || H <= 1) api.resize();
      if (!dirty && now - lastDraw < FRAME_MS && reveals.size === 0) return;
      lastDraw = now;
      dirty = false;
      render(s, now);
    },
    setTheme(th) {
      night = th.night;
      pal = [rgb(th.paper), rgb(th.ink), rgb(th.accent)];
      dirty = true;
      void night;
    },
    hitRoute(clientX, clientY) {
      // zuerst Beschriftungen (grosse Ziele), dann Naehe zur Linie
      for (const el of labels.values()) {
        if (el.hidden || !el.dataset.route) continue;
        const r = el.getBoundingClientRect();
        if (clientX >= r.left - 6 && clientX <= r.right + 6 && clientY >= r.top - 6 && clientY <= r.bottom + 6) {
          if (!el.classList.contains('is-sketch')) return Number(el.dataset.route);
        }
      }
      const b = canvas.getBoundingClientRect();
      const x = (clientX - b.left) * dpr / p, y = (clientY - b.top) * dpr / p;
      const thr = 14 * dpr / p;
      let best: number | null = null, bd = thr;
      for (const h of routeHits) {
        for (const [qx, qy] of h.pts) {
          const d = Math.hypot(qx - x, qy - y);
          if (d < bd) { bd = d; best = h.i; }
        }
        const d = DEST[ROUTES[h.i].id];
        if (d) {
          const dd = Math.hypot(px(d.x) - x, py(d.y) - y) - d.r * S();
          if (dd < bd) { bd = Math.max(0, dd); best = h.i; }
        }
      }
      return best;
    },
    revealRoute(i) {
      reveals.set(i, typeof performance !== 'undefined' ? performance.now() : Date.now());
      dirty = true;
    },
    setPhone(ph) {
      if (ph !== phone) { phone = ph; api.resize(); }
    },
    dispose() {
      for (const el of labels.values()) el.remove();
      labels.clear();
      canvas.classList.remove('chart-canvas');
    },
  };
  api.resize();
  return api;
}
