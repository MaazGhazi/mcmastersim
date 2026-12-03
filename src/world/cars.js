import * as THREE from 'three';
import { distToSeg, flatOBB, mulberry32, pointInFlatRing } from '../util/math.js';
import { Grid2D } from '../util/spatial.js';

// Parked cars filling the parking lots: rows of stalls laid out along each lot, kept off the mapped aisles and
// driveways. Each car is one cheap instanced mesh; the body colour comes from the instance.
const CHUNK = 420;
const PAINT = [
  ['#e9e9e6', 22], ['#151618', 18], ['#5a5d61', 14], ['#a9adb1', 14], ['#1d2c48', 8], ['#8c1d24', 7],
  ['#2b4a36', 3], ['#c9b99a', 3], ['#5c3b2a', 2], ['#3d6d9e', 4], ['#d8d0c0', 3], ['#7a7f84', 2],
];
const PAINT_TOTAL = PAINT.reduce((s, p) => s + p[1], 0);

/** Tiny mesh writer: polygons wound to face their normal, one colour each. */
class Mesher {
  constructor() {
    this.pos = [];
    this.nor = [];
    this.col = [];
  }
  poly(P, n, hex) {
    const c = new THREE.Color(hex);
    const ab = [P[1][0] - P[0][0], P[1][1] - P[0][1], P[1][2] - P[0][2]], ac = [P[2][0] - P[0][0], P[2][1] - P[0][1], P[2][2] - P[0][2]];
    const g = [ab[1] * ac[2] - ab[2] * ac[1], ab[2] * ac[0] - ab[0] * ac[2], ab[0] * ac[1] - ab[1] * ac[0]];
    const flip = g[0] * n[0] + g[1] * n[1] + g[2] * n[2] < 0;
    for (let i = 1; i + 1 < P.length; i++) {
      const tri = flip ? [P[0], P[i + 1], P[i]] : [P[0], P[i], P[i + 1]];
      for (const p of tri) this.pos.push(...p), this.nor.push(...n), this.col.push(c.r, c.g, c.b);
    }
  }
  /** A side profile [[z, y], …] (counter-clockwise, front at +z) extruded across x0…x1, coloured per edge. */
  prism(profile, x0, x1, edgeCol, capCol) {
    const v2 = profile.map(([z, y]) => new THREE.Vector2(z, y));
    for (const f of THREE.ShapeUtils.triangulateShape(v2, [])) {
      for (const [x, n] of [[x0, -1], [x1, 1]]) this.poly(f.map((i) => [x, profile[i][1], profile[i][0]]), [n, 0, 0], capCol);
    }
    for (let i = 0; i < profile.length; i++) {
      const [za, ya] = profile[i], [zb, yb] = profile[(i + 1) % profile.length];
      const l = Math.hypot(zb - za, yb - ya) || 1;
      this.poly([[x0, ya, za], [x1, ya, za], [x1, yb, zb], [x0, yb, zb]], [0, -(zb - za) / l, (yb - ya) / l], edgeCol(i));
    }
  }
  wheel(x, y, z, r, w, side) {
    const n = 8;
    const ring = (xx) => Array.from({ length: n }, (_, k) => [xx, y + Math.cos((k / n) * Math.PI * 2) * r, z + Math.sin((k / n) * Math.PI * 2) * r]);
    const a = ring(x - (w / 2) * side), b = ring(x + (w / 2) * side);
    for (let k = 0; k < n; k++) {
      const k1 = (k + 1) % n, m = ((k + 0.5) / n) * Math.PI * 2;
      this.poly([a[k], a[k1], b[k1], b[k]], [0, Math.cos(m), Math.sin(m)], '#151515');
    }
    this.poly(b, [side, 0, 0], '#8f9398'); // hubcap / rim
  }
  build() {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.pos, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(this.nor, 3));
    g.setAttribute('color', new THREE.Float32BufferAttribute(this.col, 3));
    return g;
  }
}

/** A car facing +z (sedan, or a taller SUV): body white so the instance colour paints it, glass dark. */
function carGeometry(kind) {
  const suv = kind === 1;
  const BODY = '#ffffff', GLASS = '#182027', UNDER = '#222222';
  const W = suv ? 0.95 : 0.9, Wg = suv ? 0.84 : 0.79;
  const lower = suv
    ? [[-2.3, 0.36], [2.3, 0.36], [2.36, 0.62], [2.26, 0.9], [1.2, 1.03], [-2.0, 1.06], [-2.3, 1.0], [-2.36, 0.62]]
    : [[-2.25, 0.3], [2.25, 0.3], [2.32, 0.52], [2.22, 0.74], [1.05, 0.9], [-1.65, 0.93], [-2.22, 0.88], [-2.32, 0.55]];
  const glass = suv ? [[-2.15, 1.05], [1.2, 1.03], [0.42, 1.68], [-1.98, 1.72]] : [[-1.65, 0.93], [1.05, 0.9], [0.18, 1.4], [-1.0, 1.42]];
  const M = new Mesher();
  M.prism(lower, -W, W, (i) => (i === 0 ? UNDER : BODY), BODY);
  // greenhouse: windscreen and rear window glass, roof in body colour, side glass
  M.prism(glass, -Wg, Wg, (i) => (i === 2 ? BODY : i === 0 ? BODY : GLASS), GLASS);
  // B-pillars breaking up the side glass
  const [r0, r1] = [glass[2], glass[3]];
  const pz = suv ? -0.55 : -0.35, roofY = (z) => r0[1] + ((r1[1] - r0[1]) * (z - r0[0])) / (r1[0] - r0[0]);
  for (const s of [-1, 1]) {
    const x = s * (Wg + 0.004);
    M.poly([[x, glass[0][1], pz - 0.07], [x, glass[0][1], pz + 0.07], [x, roofY(pz + 0.07), pz + 0.07], [x, roofY(pz - 0.07), pz - 0.07]], [s, 0, 0], BODY);
  }
  // lights
  const fz = lower[2][0] + 0.005, rz = lower[7][0] - 0.005, ly = suv ? 0.78 : 0.63;
  for (const s of [-1, 1]) {
    M.poly([[s * (W - 0.08), ly - 0.06, fz], [s * (W - 0.4), ly - 0.06, fz], [s * (W - 0.4), ly + 0.07, fz], [s * (W - 0.08), ly + 0.07, fz]], [0, 0, 1], '#e6e2d6');
    M.poly([[s * (W - 0.08), ly - 0.05, rz], [s * (W - 0.36), ly - 0.05, rz], [s * (W - 0.36), ly + 0.08, rz], [s * (W - 0.08), ly + 0.08, rz]], [0, 0, -1], '#a1161e');
  }
  const wb = suv ? 1.45 : 1.38, wr = suv ? 0.37 : 0.33;
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) M.wheel(sx * (W - 0.12), wr, sz * wb, wr, 0.24, sx);
  return M.build();
}

export function buildCars(data, hf, world) {
  const group = new THREE.Group();
  group.name = 'cars';
  const colliders = new Grid2D(16);
  const rnd = mulberry32(4507);
  // roads and driveways cars mustn't sit on
  const lanes = new Grid2D(24);
  for (const r of data.roads) {
    if (r.c < 3 && r.t !== 'service') continue;
    for (let i = 0; i + 3 < r.p.length; i += 2) {
      const s = { ax: r.p[i], az: r.p[i + 1], bx: r.p[i + 2], bz: r.p[i + 3], hw: r.w / 2 };
      lanes.insert(s, Math.min(s.ax, s.bx) - s.hw, Math.min(s.az, s.bz) - s.hw, Math.max(s.ax, s.bx) + s.hw, Math.max(s.az, s.bz) + s.hw);
    }
  }
  const onLane = (x, z) => {
    let hit = false;
    lanes.query(x - 4, z - 4, x + 4, z + 4, (s) => {
      if (distToSeg(x, z, s.ax, s.az, s.bx, s.bz) < s.hw + 1.4) {
        hit = true;
        return false;
      }
    });
    return hit;
  };
  const chunks = new Map();
  const put = (kind, x, z, yaw) => {
    const key = `${Math.floor(x / CHUNK)},${Math.floor(z / CHUNK)}`;
    let c = chunks.get(key);
    if (!c) chunks.set(key, (c = [[], []]));
    let r = rnd() * PAINT_TOTAL, paint = PAINT[0][0];
    for (const [hex, w] of PAINT) if ((r -= w) < 0) {
      paint = hex;
      break;
    }
    c[kind].push({ x, z, y: hf.sample(x, z), yaw, paint });
  };
  let total = 0;
  for (const a of data.areas) {
    if (a.k !== 'parking') continue;
    const ob = flatOBB(a.o);
    if (!ob || ob.hw < 2.6 || ob.hl < 3) continue;
    // stalls 2.6 m wide; across the lot: two rows nose to nose, then a 6.4 m aisle
    const fill = 0.42 + rnd() * 0.3;
    const period = 5.2 * 2 + 6.4;
    for (let v = -ob.hw + 2.6; v < ob.hw - 2.4; v += period) {
      for (const [row, face] of [[v, 1], [v + 5.2, -1]]) {
        if (row > ob.hw - 2.4) continue;
        for (let u = -ob.hl + 1.4; u < ob.hl - 1.3; u += 2.6) {
          if (rnd() > fill) continue;
          const x = ob.cx + u * ob.ux - row * ob.uz, z = ob.cz + u * ob.uz + row * ob.ux;
          if (!pointInFlatRing(x, z, a.o) || (a.h && a.h.some((h) => pointInFlatRing(x, z, h)))) continue;
          // the whole car must fit in the lot
          const fx = -ob.uz * 2.3 * face, fz = ob.ux * 2.3 * face;
          if (!pointInFlatRing(x + fx, z + fz, a.o) || !pointInFlatRing(x - fx, z - fz, a.o)) continue;
          if (onLane(x, z) || world.buildingAt(x, z, 1.5)) continue;
          const yaw = Math.atan2(-ob.uz * face, ob.ux * face) + (rnd() - 0.5) * 0.06;
          put(rnd() < 0.3 ? 1 : 0, x, z, yaw);
          // a box to bump into (not used for the camera)
          const cx = Math.cos(yaw), sz = Math.sin(yaw);
          const corner = (p, q) => [x + p * cx + q * sz, z - p * sz + q * cx];
          const c = [corner(-0.95, -2.3), corner(0.95, -2.3), corner(0.95, 2.3), corner(-0.95, 2.3)];
          const y = hf.sample(x, z);
          for (let k = 0; k < 4; k++) {
            const s = { ax: c[k][0], az: c[k][1], bx: c[(k + 1) % 4][0], bz: c[(k + 1) % 4][1], y0: y - 1, y1: y + 1.35 };
            colliders.insert(s, Math.min(s.ax, s.bx), Math.min(s.az, s.bz), Math.max(s.ax, s.bx), Math.max(s.az, s.bz));
          }
          total++;
        }
      }
    }
  }
  const geos = [carGeometry(0), carGeometry(1)];
  const mat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.38, metalness: 0.25 });
  const m = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler(), one = new THREE.Vector3(1, 1, 1), col = new THREE.Color();
  for (const lists of chunks.values()) {
    lists.forEach((list, kind) => {
      if (!list.length) return;
      const im = new THREE.InstancedMesh(geos[kind], mat, list.length);
      list.forEach((c, i) => {
        m.compose(new THREE.Vector3(c.x, c.y, c.z), q.setFromEuler(e.set(0, c.yaw, 0)), one);
        im.setMatrixAt(i, m);
        im.setColorAt(i, col.set(c.paint));
      });
      im.castShadow = true;
      im.receiveShadow = true;
      im.computeBoundingSphere();
      group.add(im);
    });
  }
  return { group, colliders, count: total };
}
