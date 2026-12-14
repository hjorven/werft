// Geometrie-Bausteine: Teile mit Tonwert (aMat) zu einer Geometrie verschmelzen, ein Zeichenaufruf je Gebaeude.
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { Tone } from './style';

export class Parts {
  list: THREE.BufferGeometry[] = [];
  private m = new THREE.Matrix4();
  private q = new THREE.Quaternion();
  private e = new THREE.Euler();
  add(geo: THREE.BufferGeometry, tone: Tone, x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0, sx = 1, sy = 1, sz = 1): this {
    this.e.set(rx, ry, rz);
    this.q.setFromEuler(this.e);
    this.m.compose(new THREE.Vector3(x, y, z), this.q, new THREE.Vector3(sx, sy, sz));
    return this.addM(geo, tone, this.m);
  }
  addM(geo: THREE.BufferGeometry, tone: Tone, m: THREE.Matrix4): this {
    const g = geo.index ? geo.toNonIndexed() : geo.clone();
    g.applyMatrix4(m);
    for (const k of Object.keys(g.attributes)) if (k !== 'position' && k !== 'normal') g.deleteAttribute(k);
    if (!g.attributes.normal) g.computeVertexNormals();
    const n = g.attributes.position.count;
    const a = new Float32Array(n * 4);
    for (let i = 0; i < n; i++) a.set(tone, i * 4);
    g.setAttribute('aMat', new THREE.BufferAttribute(a, 4));
    this.list.push(g);
    return this;
  }
  merge(): THREE.BufferGeometry {
    if (!this.list.length) return new THREE.BufferGeometry();
    const g = mergeGeometries(this.list, false)!;
    for (const x of this.list) x.dispose();
    this.list = [];
    g.computeBoundingBox();
    g.computeBoundingSphere();
    return g;
  }
}

export const BOX = new THREE.BoxGeometry(1, 1, 1);
export const CYL = new THREE.CylinderGeometry(0.5, 0.5, 1, 7);
export const CYL_T = new THREE.CylinderGeometry(0.35, 0.5, 1, 8);
export const CONE = new THREE.ConeGeometry(0.5, 1, 7);
export const SPHERE = new THREE.SphereGeometry(0.5, 8, 6);
export const PLANE = new THREE.PlaneGeometry(1, 1, 4, 3);

/** Satteldach als Prisma: Breite w (x), Tiefe d (z), Hoehe h, Ueberstand o. */
export function gable(w: number, d: number, h: number, o = 0.15): THREE.BufferGeometry {
  const x = w / 2 + o, z = d / 2 + o;
  const v = [
    // linke Dachflaeche
    -x, 0, -z, x, 0, -z, x, h, 0, -x, 0, -z, x, h, 0, -x, h, 0,
    // rechte Dachflaeche
    -x, 0, z, -x, h, 0, x, h, 0, -x, 0, z, x, h, 0, x, 0, z,
    // Giebel
    -x, 0, -z, -x, h, 0, -x, 0, z,
    x, 0, -z, x, 0, z, x, h, 0,
  ];
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(v, 3));
  g.computeVertexNormals();
  return g;
}

/** Einfaches Haus: Waende + Satteldach. */
export function house(p: Parts, x: number, z: number, w: number, d: number, h: number, wall: Tone, roof: Tone, ry = 0): void {
  const m = new THREE.Matrix4().makeRotationY(ry).setPosition(x, h / 2, z);
  m.scale(new THREE.Vector3(w, h, d));
  p.addM(BOX, wall, m);
  const r = gable(w, d, h * 0.6);
  const m2 = new THREE.Matrix4().makeRotationY(ry).setPosition(x, h, z);
  p.addM(r, roof, m2);
  r.dispose();
}
