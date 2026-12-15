// Rumpf-Generator: Kiel, Spanten, Planke fuer Planke als Instanzen; Masten und Segel; fertiger Rumpf fuer die Flotte.
import * as THREE from 'three';
import { BOX, CYL, PLANE, Parts } from './geo';
import { LOOKS, T, type ClassLook } from './style';

/** Punkt der Aussenhaut. t: -1 Heck .. 1 Bug, k: Gang 0..S, side: -1/1. Lokal: x Laenge, y oben, z Seite. */
export function hullPoint(t: number, k: number, c: ClassLook, side: number, out = new THREE.Vector3()): THREE.Vector3 {
  const z = Math.min(1, Math.max(0, k / c.S));
  const a = Math.abs(t);
  const pp = t > 0 ? 1.35 : 2.4;
  const plan = Math.max(0, 1 - a ** pp);
  const sect = Math.sqrt(z) * (1 - 0.12 * z ** 6);
  let y = z * c.D + a * a * c.D * 0.5 * z + (t > 0 ? a ** 3 * c.D * 0.25 * z : 0);
  if (c.highStern && t < 0) y += a ** 3 * c.D * 0.9 * z;
  return out.set(t * c.L / 2, y, side * (c.B / 2) * plan * sect + side * 0.02);
}

export interface PlankSlot { k: number; f: number; side: number }

/** Feste Reihenfolge: Gang fuer Gang von unten, mittschiffs nach aussen, Seiten abwechselnd. */
export function plankOrder(c: ClassLook): PlankSlot[] {
  const list: (PlankSlot & { o: number })[] = [];
  for (let k = 0; k < c.S; k++) for (let f = 0; f < c.F; f++) for (const side of [1, -1]) {
    list.push({ k, f, side, o: k * 1000 + Math.abs(f - (c.F - 1) / 2) * 2 + (side > 0 ? 0 : 1) });
  }
  list.sort((a, b) => a.o - b.o);
  return list;
}

export function visibleCount(cls: number): number {
  const c = LOOKS[cls];
  return c.S * c.F * 2;
}

const vA = new THREE.Vector3(), vB = new THREE.Vector3(), vU0 = new THREE.Vector3(), vU1 = new THREE.Vector3();
const mX = new THREE.Vector3(), mY = new THREE.Vector3(), mZ = new THREE.Vector3();
const qq = new THREE.Quaternion(), rm = new THREE.Matrix4();

/** Matrizen aller Planken in Bau-Reihenfolge. */
export function plankMatrices(cls: number): THREE.Matrix4[] {
  const c = LOOKS[cls];
  const out: THREE.Matrix4[] = [];
  for (const { k, f, side } of plankOrder(c)) {
    const t0 = -1 + 2 * f / c.F, t1 = -1 + 2 * (f + 1) / c.F;
    hullPoint(t0, k + 0.5, c, side, vA);
    hullPoint(t1, k + 0.5, c, side, vB);
    hullPoint((t0 + t1) / 2, k, c, side, vU0);
    hullPoint((t0 + t1) / 2, k + 1, c, side, vU1);
    mX.copy(vB).sub(vA);
    const len = mX.length();
    mX.normalize();
    mY.copy(vU1).sub(vU0);
    const hgt = mY.length();
    mY.normalize();
    mZ.crossVectors(mX, mY).normalize();
    mY.crossVectors(mZ, mX).normalize();
    rm.makeBasis(mX, mY, mZ);
    qq.setFromRotationMatrix(rm);
    const m = new THREE.Matrix4();
    m.compose(vA.clone().add(vB).multiplyScalar(0.5), qq, new THREE.Vector3(len * 1.03, Math.max(hgt * 1.0, 0.05), 0.07));
    out.push(m);
  }
  return out;
}

/** Spant-Abschnitte, oberster Gang zuerst (count = nicht beplankte Gaenge x Abschnitte je Gang). */
export function frameMatrices(cls: number): { list: THREE.Matrix4[]; perStrake: number } {
  const c = LOOKS[cls];
  const out: THREE.Matrix4[] = [];
  let perStrake = 0;
  for (let k = c.S - 1; k >= 0; k--) {
    let n = 0;
    for (let f = 1; f < c.F; f++) for (const side of [-1, 1]) {
      const t = -1 + 2 * f / c.F;
      hullPoint(t, k, c, side, vA); vA.z *= 0.94;
      hullPoint(t, k + 1, c, side, vB); vB.z *= 0.94;
      const len = vA.distanceTo(vB);
      if (len < 0.01) continue;
      qq.setFromUnitVectors(new THREE.Vector3(0, 1, 0), vB.clone().sub(vA).normalize());
      const m = new THREE.Matrix4().compose(vA.clone().add(vB).multiplyScalar(0.5), qq, new THREE.Vector3(0.08, len, 0.08));
      out.push(m);
      n++;
    }
    perStrake = Math.max(perStrake, n);
  }
  return { list: out, perStrake };
}

export interface RigLayout {
  spars: THREE.Matrix4[]; // Masten, Rahen, Bugspriet (Zylinder)
  sails: { m: THREE.Matrix4; top: number; h: number; x: number; z: number; w: number; ry: number }[];
}

/** Masten und Segel einer Klasse (lokal zum Rumpf). */
export function rigLayout(cls: number): RigLayout {
  const c = LOOKS[cls];
  const spars: THREE.Matrix4[] = [];
  const sails: RigLayout['sails'] = [];
  const deckY = c.D * 1.02;
  const cyl = (x: number, y: number, z: number, len: number, r: number, rx: number, rz: number) => {
    const m = new THREE.Matrix4().compose(new THREE.Vector3(x, y, z), new THREE.Quaternion().setFromEuler(new THREE.Euler(rx, 0, rz)), new THREE.Vector3(r, len, r));
    spars.push(m);
  };
  for (let i = 0; i < c.masts; i++) {
    const mx = c.masts === 1 ? c.L * 0.08 : (i - (c.masts - 1) / 2) * c.L / (c.masts + 0.5) + c.L * 0.04;
    const mh = c.D * (c.rig === 'square' ? 3.4 : 3.1) * (1 - Math.abs(mx) / c.L * 0.6) * (c.bowsprit ? 1.15 : 1);
    cyl(mx, deckY + mh / 2, 0, mh, 0.16, 0, 0);
    const top = deckY + mh - mh * 0.12; // Mast ragt ueber das oberste Segel hinaus
    if (c.rig === 'gaff') {
      const w = c.L / (c.masts + 1.3);
      const h = mh * 0.78;
      // Gaffel und Baum als Tintenlinien
      cyl(mx - w / 2, top - 0.15, 0, w, 0.07, 0, Math.PI / 2);
      cyl(mx - w / 2, top - 0.15 - h, 0, w, 0.07, 0, Math.PI / 2);
      sails.push({ m: new THREE.Matrix4(), top: top - 0.15, h, x: mx - w / 2, z: 0.04, w, ry: 0 });
    } else {
      const n = c.bowsprit ? 3 : 2;
      let y = top - 0.1;
      for (let j = 0; j < n; j++) {
        const g = j + (3 - n); // 0 oben (klein) .. 2 unten (gross)
        const w = c.B * (0.85 + 0.22 * g);
        const h = mh * (0.19 + 0.06 * g);
        cyl(mx, y, 0, w, 0.08, Math.PI / 2, 0);
        sails.push({ m: new THREE.Matrix4(), top: y, h: h * 0.95, x: mx + 0.06, z: 0, w, ry: Math.PI / 2 });
        y -= h;
      }
    }
  }
  if (c.bowsprit) {
    const len = c.L * 0.28;
    const x0 = c.L / 2 - 0.2, y0 = c.D * 1.5;
    cyl(x0 + len * 0.45, y0 + len * 0.15, 0, len, 0.12, 0, -Math.PI / 2 + 0.33);
    // Klueversegel (dreieckig wirkend: schmal und hoch)
    sails.push({ m: new THREE.Matrix4(), top: y0 + c.D * 2.4, h: c.D * 2.0, x: x0 + len * 0.25, z: 0, w: len * 0.7, ry: 0 });
  }
  if (c.highStern) {
    // hohes Heck: Achterkastell als Kasten
    // (wird im festen Teil gezeichnet, hier nichts)
  }
  return { spars, sails };
}

/** Matrix eines Segels mit Wachstumsanteil 0..1 (waechst von oben nach unten). */
export function sailMatrix(sl: RigLayout['sails'][number], f: number, out: THREE.Matrix4): THREE.Matrix4 {
  const h = Math.max(0.001, sl.h * f);
  return out.compose(
    new THREE.Vector3(sl.x, sl.top - h / 2, sl.z),
    new THREE.Quaternion().setFromEuler(new THREE.Euler(0, sl.ry, 0)),
    new THREE.Vector3(sl.w, h, 1),
  );
}

/** Fester Teil am Rumpf: Kiel, Steven, bei der Fleute das hohe Heck (gehoert in die Helling-Geometrie). */
export function keelParts(p: Parts, cls: number, y0: number): void {
  const c = LOOKS[cls];
  p.add(BOX, T.keel, 0, y0 + 0.06, 0, 0, 0, 0, c.L * 1.02, 0.16, 0.16);
  // Vor- und Achtersteven
  const bow = hullPoint(1, c.S, c, 1);
  const stern = hullPoint(-1, c.S, c, 1);
  p.add(BOX, T.keel, c.L / 2, y0 + bow.y / 2, 0, 0, 0, -0.18, 0.14, bow.y + 0.1, 0.14);
  p.add(BOX, T.keel, -c.L / 2, y0 + stern.y / 2, 0, 0, 0, 0.1, 0.14, stern.y + 0.1, 0.14);
}

/** Fertiger Rumpf als eine Geometrie (Flotte, Stapellauf). Gaenge als Hoehenlinien (Modus 3, uStrake). */
export function finishedShipGeometry(cls: number): THREE.BufferGeometry {
  const c = LOOKS[cls];
  const nt = 18;
  const pos: number[] = [];
  const P = (t: number, k: number, side: number) => hullPoint(t, k, c, side).toArray();
  for (const side of [-1, 1]) {
    for (let i = 0; i < nt; i++) for (let k = 0; k < c.S; k++) {
      const t0 = -1 + 2 * i / nt, t1 = -1 + 2 * (i + 1) / nt;
      const a = P(t0, k, side), b = P(t1, k, side), cc = P(t1, k + 1, side), d = P(t0, k + 1, side);
      if (side > 0) pos.push(...a, ...b, ...cc, ...a, ...cc, ...d);
      else pos.push(...a, ...cc, ...b, ...a, ...d, ...cc);
    }
  }
  // Deck
  for (let i = 0; i < nt; i++) {
    const t0 = -1 + 2 * i / nt, t1 = -1 + 2 * (i + 1) / nt;
    const a = P(t0, c.S, -1), b = P(t1, c.S, -1), cc = P(t1, c.S, 1), d = P(t0, c.S, 1);
    a[1] -= 0.08; b[1] -= 0.08; cc[1] -= 0.08; d[1] -= 0.08;
    pos.push(...a, ...cc, ...b, ...a, ...d, ...cc);
  }
  const hullGeo = new THREE.BufferGeometry();
  hullGeo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  hullGeo.computeVertexNormals();
  const p = new Parts();
  p.add(hullGeo, [T.hull[0], T.hull[1], T.hull[2], 3]);
  hullGeo.dispose();
  if (c.highStern) {
    const st = hullPoint(-0.85, c.S, c, 1);
    p.add(BOX, T.wall, -c.L * 0.4, st.y + 0.35, 0, 0, 0, 0, c.L * 0.16, 0.7, c.B * 0.55);
  }
  const rig = rigLayout(cls);
  for (const m of rig.spars) p.addM(CYL, T.mast, m);
  const tmp = new THREE.Matrix4();
  for (const s of rig.sails) p.addM(PLANE, T.sailFar, sailMatrix(s, 1, tmp));
  return p.merge();
}

export { LOOKS };
