import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { patch } from '../render/shaders.js';
import { clamp, damp, lerp, smoothstep } from '../util/math.js';

export const SKIN = ['#f3d2b8', '#e8b994', '#d29a6e', '#b07650', '#8a5636', '#5e3a23'];
export const HAIR_COL = ['#1d1a18', '#3b2a1e', '#6b4a2b', '#a8783e', '#d9b56a', '#9b3b23', '#7d7f86', '#e8e2d6', '#3f5c9e', '#c64b8c'];
export const CLOTH = ['#7a003c', '#fdbf57', '#2e3338', '#ece8df', '#1f3b70', '#2f6b4f', '#b3262d', '#5b4a8a', '#d9772b', '#8fb3c9', '#1b1b1d', '#c7a98a'];
export const HAIR_STYLES = ['short', 'buzz', 'long', 'bun', 'curly', 'ponytail', 'none'];
export const TOPS = ['hoodie', 'tee', 'jacket', 'coveralls'];
/** The concert's tempo, and its clock: seconds off the wall clock, so every player's crowd bounces on the same beat. */
export const BPM = 124;
export const beatClock = () => (Date.now() % 3.6e6) / 1000;
export const DANCES = 5; // how many dance styles there are

export const DEFAULT_LOOK = {
  name: 'Mac Student',
  faculty: 'Science',
  skin: 1,
  hair: 'short',
  hairCol: 1,
  top: 'hoodie',
  topCol: '#7a003c',
  pants: '#2e3338',
  shoes: '#ece8df',
  backpack: true,
  backpackCol: '#2e3338',
  glasses: false,
  toque: false,
  toqueCol: '#fdbf57',
  headphones: false,
};

// ------------------------------------------------------------------------------------------------ skeleton
// Rest pose: facing +z, feet at y = 0, arms hanging. The character's left is +x.
const BONES = [
  ['hips', null, [0, 0.98, 0]],
  ['spine', 'hips', [0, 0.1, 0]],
  ['chest', 'spine', [0, 0.18, 0]],
  ['neck', 'chest', [0, 0.2, 0]],
  ['head', 'neck', [0, 0.09, 0]],
  ['shoulderL', 'chest', [0.08, 0.14, 0]],
  ['armL', 'shoulderL', [0.105, 0, 0]],
  ['foreL', 'armL', [0, -0.29, 0]],
  ['handL', 'foreL', [0, -0.25, 0]],
  ['shoulderR', 'chest', [-0.08, 0.14, 0]],
  ['armR', 'shoulderR', [-0.105, 0, 0]],
  ['foreR', 'armR', [0, -0.29, 0]],
  ['handR', 'foreR', [0, -0.25, 0]],
  ['thighL', 'hips', [0.095, -0.04, 0]],
  ['shinL', 'thighL', [0, -0.44, 0]],
  ['footL', 'shinL', [0, -0.42, 0]],
  ['thighR', 'hips', [-0.095, -0.04, 0]],
  ['shinR', 'thighR', [0, -0.44, 0]],
  ['footR', 'shinR', [0, -0.42, 0]],
];
const BI = Object.fromEntries(BONES.map((b, i) => [b[0], i]));

// ------------------------------------------------------------------------------------------------ mesh builder
class SkinBuilder {
  constructor(detail = 1) {
    this.detail = detail;
    this.pos = [];
    this.nor = [];
    this.col = [];
    this.si = [];
    this.sw = [];
    this.idx = [];
  }
  /** Segment count scaled by the level of detail. */
  S(n) {
    return Math.max(6, Math.round(n * this.detail));
  }
  vert(p, n, c, bones) {
    this.pos.push(p[0], p[1], p[2]);
    this.nor.push(n[0], n[1], n[2]);
    this.col.push(c.r, c.g, c.b);
    const b = bones.concat([[0, 0], [0, 0], [0, 0]]).slice(0, 4);
    const tot = b.reduce((s, x) => s + x[1], 0) || 1;
    for (const [i, w] of b) this.si.push(i), this.sw.push(w / tot);
    return this.pos.length / 3 - 1;
  }

  /**
   * A smooth tube through rings {c:[x,y,z], rx, ry, ryf?, ryb?, sq?, bones:[[bone,w],..], col, colFn?}, with rounded ends.
   * rx runs along the ring's first axis (x for vertical tubes); ry along the second (z for vertical tubes), where
   * ryf/ryb give the front (+z) and back (−z) halves their own depth. sq > 2 squares the section off (superellipse).
   */
  tube(rings, seg = 12, caps = [true, true]) {
    seg = this.S(seg);
    const n = rings.length;
    const T = rings.map((r, i) => {
      const a = rings[Math.max(0, i - 1)].c, b = rings[Math.min(n - 1, i + 1)].c;
      return norm([b[0] - a[0], b[1] - a[1], b[2] - a[2]]);
    });
    const frame = (t) => {
      const ref = Math.abs(t[1]) > 0.9 ? [0, 0, 1] : [0, 1, 0];
      const u = norm(cross(t, ref));
      return [u, cross(t, u)];
    };
    const ringVerts = (r, c, t, k = 1, tilt = 0) => {
      const [u, v] = frame(t);
      const ids = [];
      const e = 2 / (r.sq || 2), en = (2 * ((r.sq || 2) - 1)) / (r.sq || 2);
      for (let q = 0; q < seg; q++) {
        const a = (q / seg) * Math.PI * 2, ca = Math.cos(a), sa = Math.sin(a);
        const pc = Math.sign(ca) * Math.abs(ca) ** e, ps = Math.sign(sa) * Math.abs(sa) ** e;
        const rx = r.rx * k, ry = (sa < 0 ? r.ryf ?? r.ry : r.ryb ?? r.ry) * k;
        const p = [0, 1, 2].map((d) => c[d] + u[d] * pc * rx + v[d] * ps * ry);
        const gx = (Math.sign(ca) * Math.abs(ca) ** en) / rx, gy = (Math.sign(sa) * Math.abs(sa) ** en) / ry;
        let nn = norm([0, 1, 2].map((d) => u[d] * gx + v[d] * gy));
        if (tilt) nn = norm([0, 1, 2].map((d) => nn[d] * Math.cos(tilt) + t[d] * Math.sin(tilt)));
        ids.push(this.vert(p, nn, r.colFn ? r.colFn(p) : r.col, r.bones));
      }
      return ids;
    };
    const cap = (r, t, sign) => {
      const out = [];
      const r0 = r.capH ?? Math.min(r.rx, r.ry ?? r.ryf);
      for (const [off, sc, tilt] of [[0.5, 0.85, 0.5], [0.82, 0.55, 0.95], [0.96, 0.25, 1.35]]) {
        const c = [0, 1, 2].map((d) => r.c[d] + t[d] * sign * off * r0);
        out.push(ringVerts(r, c, t, sc, tilt * sign));
      }
      const tip = this.vert([0, 1, 2].map((d) => r.c[d] + t[d] * sign * r0), [t[0] * sign, t[1] * sign, t[2] * sign], r.colFn ? r.colFn(r.c) : r.col, r.bones);
      return { rings: out, tip };
    };
    const startCap = caps[0] ? cap(rings[0], T[0], -1) : null;
    const all = rings.map((r, i) => ringVerts(r, r.c, T[i]));
    const endCap = caps[1] ? cap(rings[n - 1], T[n - 1], 1) : null;
    const seq = [];
    if (startCap) seq.push(...startCap.rings.slice().reverse());
    seq.push(...all);
    if (endCap) seq.push(...endCap.rings);
    for (let i = 0; i < seq.length - 1; i++) {
      const A = seq[i], B = seq[i + 1];
      for (let q = 0; q < seg; q++) {
        const q1 = (q + 1) % seg;
        this.idx.push(A[q], A[q1], B[q], A[q1], B[q1], B[q]);
      }
    }
    if (startCap) for (let q = 0; q < seg; q++) this.idx.push(startCap.tip, seq[0][(q + 1) % seg], seq[0][q]);
    if (endCap) {
      const R = seq[seq.length - 1];
      for (let q = 0; q < seg; q++) this.idx.push(R[q], R[(q + 1) % seg], endCap.tip);
    }
  }

  /** Adds a piece of geometry bound to one bone (or a weighted list of bones). */
  geo(g, matrix, bone, col) {
    g = g.clone().applyMatrix4(matrix);
    if (!g.index) g = mergeVerts(g);
    const bones = Array.isArray(bone) ? bone : [[bone, 1]];
    const base = this.pos.length / 3;
    const p = g.attributes.position, nn = g.attributes.normal;
    for (let i = 0; i < p.count; i++) this.vert([p.getX(i), p.getY(i), p.getZ(i)], [nn.getX(i), nn.getY(i), nn.getZ(i)], col, bones);
    const ix = g.index.array;
    for (let i = 0; i < ix.length; i++) this.idx.push(base + ix[i]);
  }

  /** An ellipsoid (optionally rotated). */
  blob(c, r, bone, col, seg = 10, rot = [0, 0, 0]) {
    const s = this.S(seg);
    this.geo(new THREE.SphereGeometry(1, s, Math.max(4, Math.round(s * 0.7))), M(c[0], c[1], c[2], r[0], r[1], r[2], ...rot), bone, col);
  }

  /** A soft, rounded box ("pillow" superellipsoid): e < 1 squares it off. */
  pillow(c, half, e, bone, col, rot = [0, 0, 0]) {
    const s = this.S(14);
    const g = new THREE.SphereGeometry(1, s, Math.round(s * 0.75));
    const p = g.attributes.position;
    for (let i = 0; i < p.count; i++) {
      const v = [p.getX(i), p.getY(i), p.getZ(i)].map((x) => Math.sign(x) * Math.abs(x) ** e);
      p.setXYZ(i, v[0], v[1], v[2]);
    }
    g.computeVertexNormals();
    this.geo(g, M(c[0], c[1], c[2], half[0], half[1], half[2], ...rot), bone, col);
  }

  /**
   * A shell over an ellipsoid (hair, hats): for each angle phi around the vertical axis (0 = facing +z) it covers
   * polar angles th0(phi)…th1(phi) from the top, thick(phi, th) metres proud of the surface, with a lip back down
   * to the surface along its edges so it has visible thickness.
   */
  shell({ c, r, th0 = () => 0, th1, thick, col, bones, seg = 30, rings = 10, lift = () => 0 }) {
    const su = this.S(seg), sv = Math.max(5, Math.round(rings * this.detail));
    const P = (phi, th, t) => {
      const st = Math.sin(th), ct = Math.cos(th), sp = Math.sin(phi), cp = Math.cos(phi);
      const a = r[0] + t, b = r[1] + t + lift(phi, th), d = r[2] + t;
      return { p: [c[0] + st * sp * a, c[1] + ct * b, c[2] + st * cp * d], n: norm([(st * sp) / a, ct / b, (st * cp) / d]) };
    };
    const hasTop = th0(0) <= 1e-4;
    const grid = [];
    for (let i = 0; i < su; i++) {
      const phi = -Math.PI + (i / su) * Math.PI * 2;
      const a0 = th0(phi), a1 = th1(phi);
      const col0 = [];
      if (!hasTop) {
        const q = P(phi, a0, 0);
        col0.push(this.vert(q.p, q.n, col, bones));
      }
      for (let j = hasTop ? 1 : 0; j <= sv; j++) {
        const th = a0 + ((a1 - a0) * j) / sv;
        const q = P(phi, th, thick(phi, th));
        col0.push(this.vert(q.p, q.n, col, bones));
      }
      const e = P(phi, a1, 0.002);
      col0.push(this.vert(e.p, e.n, col, bones));
      grid.push(col0);
    }
    let top = -1;
    if (hasTop) {
      const q = P(0, 0, thick(0, 0));
      top = this.vert(q.p, [0, 1, 0], col, bones);
    }
    const H = grid[0].length;
    for (let i = 0; i < su; i++) {
      const A = grid[i], B = grid[(i + 1) % su];
      if (hasTop) this.idx.push(top, A[0], B[0]);
      for (let j = 0; j < H - 1; j++) this.idx.push(A[j], A[j + 1], B[j], B[j], A[j + 1], B[j + 1]);
    }
  }

  build() {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.pos, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(this.nor, 3));
    g.setAttribute('color', new THREE.Float32BufferAttribute(this.col, 3));
    g.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(this.si, 4));
    g.setAttribute('skinWeight', new THREE.Float32BufferAttribute(this.sw, 4));
    g.setIndex(this.idx);
    g.computeBoundingSphere();
    g.boundingSphere.radius = 1.4;
    g.boundingSphere.center.set(0, 0.9, 0);
    return g;
  }
}

const norm = (v) => {
  const l = Math.hypot(v[0], v[1], v[2]) || 1;
  return [v[0] / l, v[1] / l, v[2] / l];
};
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const M = (x, y, z, sx = 1, sy = 1, sz = 1, rx = 0, ry = 0, rz = 0) =>
  new THREE.Matrix4().compose(new THREE.Vector3(x, y, z), new THREE.Quaternion().setFromEuler(new THREE.Euler(rx, ry, rz)), new THREE.Vector3(sx, sy, sz));
function mergeVerts(g) {
  const idx = [];
  for (let i = 0; i < g.attributes.position.count; i++) idx.push(i);
  g.setIndex(idx);
  return g;
}
// cheap smooth wobble for hair clumps
const wob = (a, b, k = 1) => Math.sin(a * 5 * k + b * 7) * 0.5 + Math.sin(a * 11 * k - b * 4 + 1.3) * 0.3 + Math.sin(a * 3 + b * 13 * k + 2.1) * 0.2;

// the head, as an ellipsoid for hair and hats (centre and radii)
const HEAD_C = [0, 1.668, 0.006];
const HEAD_R = [0.111, 0.124, 0.117];

/** Builds the body geometry for a look: one skinned mesh, coloured per region with vertex colours. */
/** coat: 0 none, 1 a white lab coat and goggles, 2 the same after an accident. */
function buildBody(look, detail = 1, coat = 0) {
  const B = new SkinBuilder(detail);
  if (coat) look = { ...look, top: 'jacket', topCol: coat === 2 ? '#ee6fae' : '#eef0ee', pants: look.top === 'coveralls' ? look.topCol : look.pants, backpack: false, glasses: false };
  const C = (hex) => new THREE.Color(hex);
  const skin = C(SKIN[look.skin] ?? SKIN[1]);
  const top = C(look.topCol);
  const pants = C(look.top === 'coveralls' ? look.topCol : look.pants);
  const shoes = C(look.shoes);
  const hair = C(HAIR_COL[look.hairCol] ?? HAIR_COL[0]);
  const dark = C('#1a1a1c');
  const sole = C(shoes.r + shoes.g + shoes.b > 2.0 ? '#a9a59e' : '#e9e5dc');
  const tee = look.top === 'tee';
  const hoodie = look.top === 'hoodie';
  const jacket = look.top === 'jacket';
  const coveralls = look.top === 'coveralls';
  const b2 = (a, wa, b, wb) => [[BI[a], wa], [BI[b], wb]];
  const b1 = (a) => [[BI[a], 1]];
  const shade = (c, k) => c.clone().multiplyScalar(k);
  const rib = shade(top, 0.86);
  const lip = skin.clone().lerp(C('#b0605a'), 0.45);
  const blush = skin.clone().lerp(C('#d9776b'), 0.22);

  // ---------------------------------------------------------------- torso (pelvis → collar), squarer in section
  const T = (y, rx, ryf, ryb, z, bones, col) => ({ c: [0, y, z], rx, ryf, ryb, ry: ryf, sq: 2.35, bones, col });
  const hem = hoodie ? rib : top;
  B.tube([
    T(0.855, 0.12, 0.075, 0.08, 0, b1('hips'), pants),
    T(0.9, 0.158, 0.098, 0.118, -0.004, b1('hips'), pants),
    T(0.945, 0.163, 0.1, 0.122, -0.004, b1('hips'), pants),
    T(0.975, 0.16, 0.098, 0.11, 0, b2('hips', 0.85, 'spine', 0.15), coveralls ? top : hem),
    T(1.0, 0.166, 0.104, 0.112, 0.002, b2('hips', 0.7, 'spine', 0.3), hem),
    T(1.03, 0.163, 0.104, 0.108, 0.004, b2('hips', 0.5, 'spine', 0.5), top),
    T(1.1, 0.153, 0.102, 0.1, 0.008, b2('hips', 0.15, 'spine', 0.85), top),
    T(1.18, 0.16, 0.11, 0.1, 0.01, b2('spine', 0.6, 'chest', 0.4), top),
    T(1.26, 0.172, 0.12, 0.105, 0.012, b2('spine', 0.15, 'chest', 0.85), top),
    T(1.33, 0.183, 0.122, 0.106, 0.01, b1('chest'), top),
    T(1.39, 0.188, 0.11, 0.102, 0.004, b1('chest'), top),
    T(1.432, 0.179, 0.094, 0.094, -0.002, b1('chest'), top),
    T(1.458, 0.145, 0.08, 0.084, -0.006, b1('chest'), top),
    T(1.476, 0.1, 0.066, 0.07, -0.006, b2('chest', 0.8, 'neck', 0.2), top),
    T(1.49, 0.064, 0.056, 0.058, -0.004, b2('chest', 0.5, 'neck', 0.5), top),
  ], 22, [true, false]);
  // neck
  B.tube([
    { c: [0, 1.46, -0.004], rx: 0.052, ry: 0.05, bones: b2('chest', 0.6, 'neck', 0.4), col: skin },
    { c: [0, 1.52, 0.004], rx: 0.047, ry: 0.047, bones: b1('neck'), col: skin },
    { c: [0, 1.565, 0.01], rx: 0.05, ry: 0.052, bones: b2('neck', 0.3, 'head', 0.7), col: skin },
  ], 12, [false, false]);
  // collar: crew neck on a tee, ribbed edge on a hoodie, stand-up collar on a jacket
  if (tee || hoodie) B.geo(new THREE.TorusGeometry(0.058, 0.011, 6, B.S(18)), M(0, 1.478, 0.002, 1.12, 1, 1.05, Math.PI / 2 + 0.12), BI.chest, tee ? shade(top, 0.9) : rib);

  // ---------------------------------------------------------------- head
  const H = (y, rx, ryf, ryb, z) => ({ c: [0, y, z], rx, ryf, ryb, ry: ryf, bones: b1('head'), col: skin, colFn: headCol });
  function headCol(p) {
    // a touch of colour on the cheeks
    const d = Math.min(Math.hypot(p[0] - 0.06, p[1] - 1.64), Math.hypot(p[0] + 0.06, p[1] - 1.64));
    return p[2] > 0.06 && d < 0.04 ? skin.clone().lerp(blush, 1 - d / 0.04) : skin;
  }
  B.tube([
    { ...H(1.566, 0.032, 0.03, 0.022, 0.048), capH: 0.011 },
    H(1.578, 0.056, 0.058, 0.046, 0.04),
    H(1.596, 0.078, 0.082, 0.07, 0.028),
    H(1.618, 0.092, 0.096, 0.088, 0.02),
    H(1.642, 0.1, 0.104, 0.1, 0.015),
    H(1.668, 0.106, 0.108, 0.111, 0.01),
    H(1.7, 0.103, 0.104, 0.111, 0.006),
    H(1.73, 0.092, 0.094, 0.098, 0.004),
    H(1.755, 0.076, 0.077, 0.081, 0.004),
    { ...H(1.775, 0.054, 0.056, 0.058, 0.004), capH: 0.013 },
  ], 22, [true, true]);
  // face: eyes with lids and a catch-light, brows, nose, lips, ears
  const white = C('#f6f3ee');
  const iris = C(['#3b2a1e', '#2d4a6b', '#4a5a2e', '#2a1d16'][(look.skin + look.hairCol) % 4]);
  for (const s of [-1, 1]) {
    const ex = 0.041 * s;
    B.blob([ex, 1.688, 0.108], [0.018, 0.0135, 0.013], BI.head, white, 10);
    B.blob([ex, 1.687, 0.1185], [0.0095, 0.0102, 0.0042], BI.head, iris, 10);
    B.blob([ex, 1.687, 0.1218], [0.005, 0.0055, 0.0019], BI.head, C('#0b0b0c'), 8);
    B.blob([ex + 0.0035 * s, 1.6905, 0.1234], [0.0022, 0.0022, 0.0011], BI.head, white, 6);
    // upper lid (skin) resting over the top of the eye
    B.blob([ex, 1.7025, 0.106], [0.0205, 0.0072, 0.0165], BI.head, shade(skin, 0.94), 10, [0.2, 0, 0]);
    // brow: a soft arched stroke
    B.tube([
      { c: [0.016 * s, 1.719, 0.109], rx: 0.0055, ry: 0.004, bones: b1('head'), col: hair },
      { c: [0.04 * s, 1.7225, 0.105], rx: 0.0062, ry: 0.0043, bones: b1('head'), col: hair },
      { c: [0.064 * s, 1.716, 0.093], rx: 0.0042, ry: 0.0033, bones: b1('head'), col: hair },
    ], 6, [true, true]);
    // ear: shell with a darker hollow
    B.blob([0.106 * s, 1.668, 0.0], [0.014, 0.03, 0.022], BI.head, shade(skin, 0.97), 10, [0, 0.35 * s, 0]);
    B.blob([0.112 * s, 1.668, 0.003], [0.008, 0.019, 0.013], BI.head, shade(skin, 0.78), 8, [0, 0.35 * s, 0]);
    // nostril wings
    B.blob([0.011 * s, 1.642, 0.122], [0.0088, 0.0068, 0.008], BI.head, shade(skin, 0.97), 8);
  }
  // nose: bridge to tip
  B.tube([
    { c: [0, 1.684, 0.117], rx: 0.006, ry: 0.006, bones: b1('head'), col: skin },
    { c: [0, 1.662, 0.126], rx: 0.0085, ry: 0.009, bones: b1('head'), col: skin },
    { c: [0, 1.646, 0.134], rx: 0.011, ry: 0.0105, bones: b1('head'), col: skin },
  ], 8, [false, true]);
  // lips
  B.tube([
    { c: [-0.021, 1.617, 0.112], rx: 0.003, ry: 0.003, bones: b1('head'), col: lip },
    { c: [-0.009, 1.619, 0.118], rx: 0.0046, ry: 0.0043, bones: b1('head'), col: lip },
    { c: [0.009, 1.619, 0.118], rx: 0.0046, ry: 0.0043, bones: b1('head'), col: lip },
    { c: [0.021, 1.617, 0.112], rx: 0.003, ry: 0.003, bones: b1('head'), col: lip },
  ], 6, [true, true]);
  B.tube([
    { c: [-0.016, 1.609, 0.11], rx: 0.003, ry: 0.003, bones: b1('head'), col: lip },
    { c: [0, 1.607, 0.115], rx: 0.0052, ry: 0.0046, bones: b1('head'), col: lip },
    { c: [0.016, 1.609, 0.11], rx: 0.003, ry: 0.003, bones: b1('head'), col: lip },
  ], 6, [true, true]);

  // ---------------------------------------------------------------- arms: deltoid, sleeves (skin forearms in a tee), hands
  for (const s of [1, -1]) {
    const L = s > 0 ? 'L' : 'R';
    const x = 0.19 * s;
    const arm = 'arm' + L, fore = 'fore' + L, hand = 'hand' + L;
    const sleeveEnd = tee ? 1.235 : 0.955;
    const A = (y, r, dz, bones) => {
      const onSleeve = y >= sleeveEnd;
      return { c: [x + (1.43 - y) * 0.012 * s, y, dz], rx: r, ry: r * 1.04, bones, col: onSleeve ? top : skin };
    };
    const rings = [
      A(1.4, 0.06, -0.004, b2('chest', 0.45, arm, 0.55)),
      A(1.365, 0.063, 0, b2('chest', 0.15, arm, 0.85)),
      A(1.31, 0.058, 0.002, b1(arm)),
      A(1.255, 0.053, 0.004, b1(arm)),
      A(1.2, 0.049, 0.004, b2(arm, 0.85, fore, 0.15)),
      A(1.15, 0.046, 0.002, b2(arm, 0.5, fore, 0.5)),
      A(1.1, 0.047, 0.006, b2(arm, 0.15, fore, 0.85)),
      A(1.03, 0.044, 0.008, b1(fore)),
      A(0.96, 0.037, 0.008, b2(fore, 0.9, hand, 0.1)),
      A(0.905, 0.031, 0.008, b2(fore, 0.5, hand, 0.5)),
    ];
    if (tee) {
      // short sleeve with a hem, then bare arm
      rings.splice(4, 0, { ...A(1.235, 0.056, 0.004, b1(arm)), col: shade(top, 0.92) });
      rings.splice(5, 0, { ...A(1.228, 0.05, 0.004, b1(arm)), col: skin });
    } else {
      // ribbed cuff over the wrist
      rings.splice(8, 1, { ...A(0.965, 0.043, 0.008, b2(fore, 0.85, hand, 0.15)), col: hoodie ? rib : top }, { ...A(0.935, 0.041, 0.008, b2(fore, 0.7, hand, 0.3)), col: hoodie ? rib : top }, { ...A(0.928, 0.032, 0.008, b2(fore, 0.6, hand, 0.4)), col: skin });
    }
    B.tube(rings, 14, [true, false]);
    // hand: palm and fingers in a relaxed curl, plus a thumb
    B.tube([
      { c: [x + 0.004 * s, 0.9, 0.008], rx: 0.02, ry: 0.033, bones: b1(hand), col: skin },
      { c: [x + 0.005 * s, 0.862, 0.01], rx: 0.022, ry: 0.041, bones: b1(hand), col: skin },
      { c: [x + 0.003 * s, 0.826, 0.016], rx: 0.02, ry: 0.039, bones: b1(hand), col: skin },
      { c: [x - 0.002 * s, 0.796, 0.024], rx: 0.017, ry: 0.033, bones: b1(hand), col: skin },
    ], 10, [false, true]);
    B.tube([
      { c: [x - 0.006 * s, 0.892, 0.028], rx: 0.012, ry: 0.012, bones: b1(hand), col: skin },
      { c: [x - 0.012 * s, 0.862, 0.046], rx: 0.0105, ry: 0.0105, bones: b1(hand), col: skin },
      { c: [x - 0.014 * s, 0.842, 0.053], rx: 0.0085, ry: 0.0085, bones: b1(hand), col: skin },
    ], 8, [true, true]);
  }

  // ---------------------------------------------------------------- legs, then sneakers
  for (const s of [1, -1]) {
    const L = s > 0 ? 'L' : 'R';
    const x = 0.094 * s;
    const thigh = 'thigh' + L, shin = 'shin' + L, foot = 'foot' + L;
    const G = (y, rx, ry, dz, bones, col = pants) => ({ c: [x + (0.96 - y) * 0.01 * s, y, dz], rx, ry, bones, col });
    B.tube([
      G(0.965, 0.088, 0.096, -0.004, b2('hips', 0.5, thigh, 0.5)),
      G(0.89, 0.088, 0.094, 0.002, b2('hips', 0.15, thigh, 0.85)),
      G(0.78, 0.08, 0.084, 0.006, b1(thigh)),
      G(0.66, 0.069, 0.072, 0.006, b1(thigh)),
      G(0.565, 0.062, 0.064, 0.008, b2(thigh, 0.75, shin, 0.25)),
      G(0.51, 0.06, 0.062, 0.01, b2(thigh, 0.5, shin, 0.5)),
      G(0.455, 0.058, 0.062, 0.004, b2(thigh, 0.2, shin, 0.8)),
      G(0.37, 0.058, 0.064, -0.006, b1(shin)),
      G(0.26, 0.05, 0.053, -0.002, b1(shin)),
      G(0.17, 0.046, 0.048, 0, b2(shin, 0.85, foot, 0.15)),
      G(0.125, 0.05, 0.052, 0, b2(shin, 0.6, foot, 0.4)),
      G(0.088, 0.053, 0.056, -0.004, b2(shin, 0.35, foot, 0.65), shade(pants, 0.9)),
    ], 14, [false, false]);
    // sneaker upper, heel to toe
    B.tube([
      { c: [x, 0.058, -0.075], rx: 0.036, ry: 0.03, bones: b1(foot), col: shoes },
      { c: [x, 0.064, -0.035], rx: 0.043, ry: 0.038, bones: b1(foot), col: shoes },
      { c: [x, 0.058, 0.03], rx: 0.046, ry: 0.036, bones: b1(foot), col: shoes },
      { c: [x, 0.047, 0.095], rx: 0.044, ry: 0.026, bones: b1(foot), col: shoes },
      { c: [x, 0.04, 0.138], rx: 0.036, ry: 0.018, bones: b1(foot), col: shoes },
    ], 14, [true, true]);
    // midsole
    B.tube([
      { c: [x, 0.016, -0.084], rx: 0.036, ry: 0.015, bones: b1(foot), col: sole },
      { c: [x, 0.015, -0.03], rx: 0.047, ry: 0.015, bones: b1(foot), col: sole },
      { c: [x, 0.015, 0.06], rx: 0.049, ry: 0.015, bones: b1(foot), col: sole },
      { c: [x, 0.016, 0.134], rx: 0.039, ry: 0.014, bones: b1(foot), col: sole },
    ], 12, [true, true]);
    // laces
    B.blob([x, 0.094, 0.03], [0.02, 0.005, 0.04], BI[foot], shade(shoes, 0.78), 8, [0.26, 0, 0]);
  }

  // ---------------------------------------------------------------- clothing details
  if (hoodie) {
    // hood bunched on the upper back, its rim round the neck, a kangaroo pocket and drawstrings
    if (look.backpack) B.pillow([0, 1.452, -0.1], [0.11, 0.055, 0.04], 0.75, BI.chest, shade(top, 0.95), [0.35, 0, 0]);
    else B.pillow([0, 1.405, -0.118], [0.125, 0.085, 0.045], 0.75, BI.chest, shade(top, 0.95), [0.25, 0, 0]);
    B.geo(new THREE.TorusGeometry(0.085, 0.024, 8, B.S(20), Math.PI * 1.3), M(0, 1.465, -0.03, 1.15, 1, 1.05, -0.55, 0, Math.PI * 0.85 + Math.PI / 2), BI.chest, shade(top, 0.92));
    B.pillow([0, 1.055, 0.103], [0.115, 0.065, 0.016], 0.6, BI.spine, shade(top, 0.9), [-0.06, 0, 0]);
    for (const s of [-1, 1]) {
      B.tube([
        { c: [0.028 * s, 1.455, 0.075], rx: 0.0045, ry: 0.0045, bones: b1('chest'), col: C('#ece8df') },
        { c: [0.032 * s, 1.4, 0.104], rx: 0.0045, ry: 0.0045, bones: b1('chest'), col: C('#ece8df') },
        { c: [0.034 * s, 1.33, 0.12], rx: 0.006, ry: 0.006, bones: b1('chest'), col: C('#d9d4ca') },
      ], 5, [false, true]);
    }
  }
  if (jacket || coveralls) {
    // zip, a stand-up collar and chest pockets
    B.tube([
      { c: [0, 1.46, 0.078], rx: 0.006, ry: 0.004, bones: b1('chest'), col: shade(top, 0.55) },
      { c: [0, 1.33, 0.134], rx: 0.006, ry: 0.004, bones: b1('chest'), col: shade(top, 0.55) },
      { c: [0, 1.2, 0.125], rx: 0.006, ry: 0.004, bones: b2('spine', 0.5, 'chest', 0.5), col: shade(top, 0.55) },
      { c: [0, 1.05, 0.11], rx: 0.006, ry: 0.004, bones: b1('spine'), col: shade(top, 0.55) },
    ], 5, [false, false]);
    B.geo(new THREE.CylinderGeometry(0.072, 0.066, 0.05, B.S(18), 1, true), M(0, 1.488, -0.004, 1.15, 1, 1.1, -0.1), BI.chest, shade(top, 0.88));
    for (const s of [-1, 1]) B.pillow([0.075 * s, 1.31, 0.128], [0.04, 0.035, 0.008], 0.5, BI.chest, shade(top, 0.9), [-0.2, 0.3 * s, 0]);
    if (coveralls) B.tube([
      { c: [0, 0.985, 0], rx: 0.172, ry: 0.118, sq: 2.35, bones: b1('hips'), col: dark },
      { c: [0, 1.015, 0.002], rx: 0.172, ry: 0.118, sq: 2.35, bones: b2('hips', 0.7, 'spine', 0.3), col: dark },
    ], 22, [false, false]);
  }
  if (coat) {
    // the skirt of the coat (hung half from each thigh, so it swings with a step and lies over the lap), and goggles
    const K = (y, rx, ry, bones) => ({ c: [0, y, 0], rx, ry, sq: 2.3, bones, col: top });
    B.tube([
      K(1.04, 0.168, 0.112, b2('hips', 0.5, 'spine', 0.5)),
      K(0.96, 0.182, 0.13, b1('hips')),
      K(0.84, 0.196, 0.142, [[BI.hips, 0.5], [BI.thighL, 0.25], [BI.thighR, 0.25]]),
      K(0.7, 0.204, 0.15, b2('thighL', 0.5, 'thighR', 0.5)),
      K(0.58, 0.208, 0.154, b2('thighL', 0.5, 'thighR', 0.5)),
    ], 22, [false, false]);
    B.geo(new THREE.TorusGeometry(0.113, 0.008, 6, B.S(24)), M(0, 1.69, 0.004, 1, 1.02, 1, Math.PI / 2), BI.head, C('#2f4a5c'));
    for (const s of [-1, 1]) B.geo(new THREE.TorusGeometry(0.03, 0.0075, 6, B.S(18)), M(0.039 * s, 1.688, 0.13, 1.15, 0.9, 1), BI.head, C('#6fa3bd'));
  }
  if (look.backpack) {
    // a soft pack: body, front pocket, top handle and two straps over the shoulders
    const pc = C(look.backpackCol || '#2e3338');
    B.pillow([0, 1.215, -0.172], [0.145, 0.19, 0.075], 0.62, BI.chest, pc);
    B.pillow([0, 1.11, -0.252], [0.11, 0.075, 0.03], 0.55, BI.chest, shade(pc, 0.82));
    B.geo(new THREE.TorusGeometry(0.035, 0.008, 6, 12, Math.PI), M(0, 1.41, -0.172, 1, 1, 1), BI.chest, shade(pc, 0.7));
    for (const s of [-1, 1]) {
      const sc = shade(pc, 0.72);
      B.tube([
        { c: [0.085 * s, 1.39, -0.15], rx: 0.016, ry: 0.016, bones: b1('chest'), col: sc },
        { c: [0.1 * s, 1.482, -0.055], rx: 0.016, ry: 0.016, bones: b1('chest'), col: sc },
        { c: [0.108 * s, 1.47, 0.035], rx: 0.016, ry: 0.016, bones: b1('chest'), col: sc },
        { c: [0.112 * s, 1.385, 0.108], rx: 0.016, ry: 0.016, bones: b1('chest'), col: sc },
        { c: [0.12 * s, 1.26, 0.116], rx: 0.016, ry: 0.016, bones: b1('chest'), col: sc },
        { c: [0.158 * s, 1.14, 0.06], rx: 0.014, ry: 0.014, bones: b1('chest'), col: sc },
        { c: [0.15 * s, 1.1, -0.1], rx: 0.014, ry: 0.014, bones: b1('chest'), col: sc },
      ], 6, [false, false]);
    }
  }

  // ---------------------------------------------------------------- hair and headwear (rigid on the head)
  const hb = b1('head');
  const style = look.toque ? (look.hair === 'none' || look.hair === 'buzz' ? 'none' : 'toque') : look.hair;
  // hairline: polar angle from the crown, by direction (0 = forehead, ±π = nape); notches over the ears
  const ear = (phi) => Math.exp(-(((Math.abs(phi) - 1.6) / 0.2) ** 2));
  const burns = (phi) => Math.exp(-(((Math.abs(phi) - 1.24) / 0.1) ** 2));
  const backTo = (phi, front, back) => front + (back - front) * ((1 - Math.cos(phi)) / 2);
  const cap = (th1, thick, lift) => B.shell({ c: HEAD_C, r: HEAD_R, th1, thick, col: hair, bones: hb, lift });
  if (style === 'short') {
    cap((phi) => backTo(phi, 0.86, 1.95) - 0.38 * ear(phi) + 0.3 * burns(phi) + 0.1 * Math.exp(-((phi / 0.45) ** 2)), (phi, th) => 0.012 + 0.009 * wob(phi, th) * Math.min(1, th * 2) + 0.014 * Math.max(0, 1 - th) * Math.exp(-((phi / 0.9) ** 2)));
  } else if (style === 'buzz') {
    cap((phi) => backTo(phi, 0.9, 1.92) - 0.35 * ear(phi) + 0.28 * burns(phi), () => 0.0045);
  } else if (style === 'long' || style === 'bun' || style === 'ponytail') {
    const long = style === 'long';
    cap(
      (phi) => (long ? backTo(phi, 0.9, 2.15) + 0.24 * ear(phi) : backTo(phi, 0.9, 1.95) - 0.3 * ear(phi) + 0.2 * burns(phi)),
      (phi, th) => (long ? 0.015 : 0.009) + 0.005 * wob(phi, th, 0.7) + (long ? 0.006 * Math.max(0, Math.cos(phi + 0.5)) : 0),
    );
    if (long) {
      // the length falling down the back, wider and flatter as it goes
      B.tube([
        { c: [0, 1.67, -0.085], rx: 0.1, ryf: 0.03, ryb: 0.045, ry: 0.03, bones: hb, col: hair },
        { c: [0, 1.58, -0.11], rx: 0.112, ryf: 0.022, ryb: 0.04, ry: 0.022, bones: hb, col: hair },
        { c: [0, 1.48, -0.125], rx: 0.118, ryf: 0.018, ryb: 0.036, ry: 0.018, bones: b2('head', 0.6, 'chest', 0.4), col: hair },
        { c: [0, 1.38, -0.138], rx: 0.11, ryf: 0.014, ryb: 0.028, ry: 0.014, bones: b2('head', 0.3, 'chest', 0.7), col: hair },
      ], 16, [false, true]);
      for (const s of [-1, 1]) B.tube([
        { c: [0.1 * s, 1.66, 0.028], rx: 0.026, ry: 0.034, bones: hb, col: hair },
        { c: [0.108 * s, 1.58, 0.01], rx: 0.029, ry: 0.038, bones: hb, col: hair },
        { c: [0.112 * s, 1.5, -0.006], rx: 0.024, ry: 0.032, bones: b2('head', 0.6, 'chest', 0.4), col: hair },
      ], 8, [false, true]);
    }
    if (style === 'bun') B.blob([0, 1.79, -0.075], [0.052, 0.046, 0.05], BI.head, hair, 10);
    if (style === 'ponytail') {
      B.geo(new THREE.TorusGeometry(0.022, 0.007, 6, 12), M(0, 1.705, -0.118, 1, 1, 1, 0.6), BI.head, dark);
      B.tube([
        { c: [0, 1.71, -0.125], rx: 0.026, ry: 0.024, bones: hb, col: hair },
        { c: [0, 1.66, -0.16], rx: 0.03, ry: 0.026, bones: hb, col: hair },
        { c: [0, 1.58, -0.172], rx: 0.026, ry: 0.022, bones: b2('head', 0.7, 'neck', 0.3), col: hair },
        { c: [0, 1.5, -0.165], rx: 0.016, ry: 0.014, bones: b2('head', 0.4, 'neck', 0.6), col: hair },
      ], 8, [true, true]);
    }
  } else if (style === 'curly') {
    cap((phi) => backTo(phi, 0.88, 1.9) - 0.25 * ear(phi), (phi, th) => 0.032 + 0.01 * wob(phi * 1.6, th * 1.8, 1.3) + 0.007 * Math.sin(phi * 23) * Math.sin(th * 21) - 0.012 * Math.max(0, th - 1.4));
  }
  if (look.toque) {
    // beanie: a knitted shell with a slight peak, a folded cuff and a pompom
    const tc = C(look.toqueCol || '#fdbf57');
    B.shell({ c: HEAD_C, r: HEAD_R, th1: (phi) => backTo(phi, 0.94, 1.5) - 0.1 * ear(phi), thick: (phi, th) => 0.02 + 0.002 * Math.sin(phi * 26), col: tc, bones: hb, lift: (phi, th) => 0.035 * Math.max(0, 1 - th * 1.4) });
    B.shell({ c: HEAD_C, r: HEAD_R, th0: (phi) => backTo(phi, 0.72, 1.28) - 0.1 * ear(phi), th1: (phi) => backTo(phi, 0.96, 1.52) - 0.1 * ear(phi), thick: () => 0.032, col: shade(tc, 0.85), bones: hb, rings: 3 });
    B.blob([0, 1.84, -0.01], [0.038, 0.036, 0.038], BI.head, C('#f4f1ea'), 10);
  }
  if (look.glasses) {
    for (const s of [-1, 1]) {
      B.geo(new THREE.TorusGeometry(0.024, 0.0035, 5, B.S(16)), M(0.041 * s, 1.688, 0.132, 1.15, 0.9, 1), BI.head, dark);
      B.tube([
        { c: [0.068 * s, 1.692, 0.126], rx: 0.003, ry: 0.003, bones: hb, col: dark },
        { c: [0.104 * s, 1.692, 0.06], rx: 0.003, ry: 0.003, bones: hb, col: dark },
        { c: [0.108 * s, 1.68, 0.005], rx: 0.003, ry: 0.003, bones: hb, col: dark },
      ], 4, [false, false]);
    }
    B.geo(new THREE.TorusGeometry(0.012, 0.003, 4, 8, Math.PI), M(0, 1.692, 0.132), BI.head, dark);
  }
  if (look.phone) {
    B.geo(new THREE.BoxGeometry(1, 1, 1), M(-0.205, 0.8, 0.045, 0.075, 0.15, 0.012, 0.2, 0, 0), BI.handR, C('#16181b'));
    B.geo(new THREE.BoxGeometry(1, 1, 1), M(-0.205, 0.8, 0.052, 0.065, 0.13, 0.004, 0.2, 0, 0), BI.handR, C('#5b7da0'));
  }
  if (look.headphones && !look.toque) {
    B.geo(new THREE.TorusGeometry(0.128, 0.011, 6, B.S(22), Math.PI), M(0, 1.668, -0.004, 1, 1.05, 1), BI.head, dark);
    for (const s of [-1, 1]) B.geo(new THREE.CylinderGeometry(0.04, 0.042, 0.032, B.S(14)), M(0.122 * s, 1.668, 0, 1, 1, 1, 0, 0, Math.PI / 2), BI.head, dark);
  }
  return B.build();
}

// ------------------------------------------------------------------------------------------------ character
const wrapPi = (a) => {
  a = (a + Math.PI) % (Math.PI * 2);
  if (a < 0) a += Math.PI * 2;
  return a - Math.PI;
};
const bump = (x, c, w) => {
  const d = wrapPi(x - c) / w;
  return Math.exp(-d * d);
};

/** Cloth-and-skin material: soft, with a little light wrapping round the silhouette so people don't look like plastic. */
let sharedMaterial = null;
function characterMaterial() {
  if (sharedMaterial) return sharedMaterial; // one program for everyone
  const mat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.8, metalness: 0, envMapIntensity: 0.7 });
  return (sharedMaterial = patch(mat, {
    key: 'person',
    fragEmissive: /* glsl */ `
      float facing = clamp(dot(normalize(vViewPosition), normal), 0.0, 1.0);
      float rim = pow(1.0 - facing, 3.0);
      totalEmissiveRadiance += diffuseColor.rgb * (uSkyTint * 0.5 + 0.1) * rim * 0.22 * (1.0 - uNight * 0.75);`,
  }));
}

/** A smooth, skinned student with a procedural gait (walk/run/idle/air/sit/bike/swim). */
export class Character {
  constructor(look = DEFAULT_LOOK, { bike = true, detail = 1 } = {}) {
    this.root = new THREE.Group();
    this.root.name = 'character';
    this.body = new THREE.Group();
    this.root.add(this.body);
    this.detail = detail;
    this.material = characterMaterial();
    this.bones = BONES.map(([name]) => {
      const b = new THREE.Bone();
      b.name = name;
      return b;
    });
    BONES.forEach(([, parent, p], i) => {
      this.bones[i].position.set(...p);
      if (parent) this.bones[BI[parent]].add(this.bones[i]);
    });
    this.B = Object.fromEntries(BONES.map(([n], i) => [n, this.bones[i]]));
    this.rest = this.bones.map((b) => b.position.clone());
    this.bike = null;
    if (bike) {
      this.bike = makeBike();
      this.bike.visible = false;
      this.root.add(this.bike);
    }
    this.phase = Math.random() * 6.28;
    this.t = Math.random() * 100;
    this.land = 0;
    this.lean = 0;
    this.speedS = 0;
    this.setLook(look);
  }

  /** Put a lab coat on over whatever they're wearing (their look stays the same underneath). */
  setCoat(coat) {
    if (coat === (this.coat || 0)) return;
    this.coat = coat;
    this.setLook(this.look);
  }

  setLook(look) {
    this.look = { ...DEFAULT_LOOK, ...look };
    if (this.mesh) {
      this.body.remove(this.mesh);
      this.mesh.geometry.dispose();
    }
    const geo = buildBody(this.look, this.detail, this.coat);
    this.mesh = new THREE.SkinnedMesh(geo, this.material);
    this.mesh.castShadow = true;
    // a fixed sphere around the whole body (cheaper than measuring the skinned pose)
    this.mesh.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, 0.95, 0), 1.35);
    this.mesh.add(this.bones[0]);
    // bind in the rest pose
    const saved = this.bones.map((b) => b.quaternion.clone());
    this.bones.forEach((b, i) => {
      b.quaternion.identity();
      b.position.copy(this.rest[i]);
    });
    this.mesh.updateMatrixWorld(true);
    this.mesh.bind(new THREE.Skeleton(this.bones), new THREE.Matrix4());
    this.bones.forEach((b, i) => b.quaternion.copy(saved[i]));
    this.body.add(this.mesh);
  }

  setVisible(v) {
    this.root.visible = v;
  }

  /** state: { speed (m/s), mode ('walk'|'bike'|'swim'|'sit'|'air'), turn (-1..1), vy (vertical speed) } */
  animate(dt, state) {
    const B = this.B;
    const mode = state.mode || 'walk';
    const speed = state.speed || 0;
    this.t += dt;
    if (this.bike) this.bike.visible = mode === 'bike';
    this.speedS = damp(this.speedS, speed, 10, dt);
    const sp = this.speedS;
    const k = 1 - Math.exp(-16 * dt); // pose smoothing
    const R = (bone, x, y, z) => {
      const b = B[bone];
      b.rotation.x += (x - b.rotation.x) * k;
      b.rotation.y += (y - b.rotation.y) * k;
      b.rotation.z += (z - b.rotation.z) * k;
    };
    let hipY = 0, hipX = 0, tilt = 0;
    if (state.landed) this.land = Math.min(1, state.landed / 12);
    this.land = damp(this.land, 0, 6, dt);

    if (mode === 'bike') {
      this.phase += dt * (sp * 1.25 + 0.15);
      const p = this.phase;
      hipY = -0.03;
      R('hips', 0, 0, 0);
      R('spine', 0.42, 0, 0);
      R('chest', 0.16, 0, 0);
      R('neck', -0.38, 0, 0);
      R('head', -0.1, 0, 0);
      for (const [s, side] of [[1, 'L'], [-1, 'R']]) {
        const c = p + (s > 0 ? 0 : Math.PI);
        R('thigh' + side, -1.15 + Math.sin(c) * 0.42, 0, 0.04 * s);
        R('shin' + side, 1.25 + Math.cos(c) * 0.38, 0, 0);
        R('foot' + side, -0.15 + Math.sin(c + 0.6) * 0.2, 0, 0);
        R('arm' + side, -1.3, 0, 0.12 * s);
        R('fore' + side, -0.2, 0, 0);
        R('hand' + side, 0, 0, 0);
        R('shoulder' + side, 0, 0, 0);
      }
      const wheels = this.bike.children;
      wheels[0].rotation.x -= dt * sp * 3;
      wheels[1].rotation.x -= dt * sp * 3;
      tilt = -(state.turn || 0) * 0.3 * clamp(sp / 8, 0, 1);
    } else if (mode === 'sit') {
      hipY = -0.47;
      const br = Math.sin(this.t * 1.6) * 0.015;
      R('hips', 0, 0, 0);
      // studying: leaning in over a laptop, hands on the keys, now and then a look up
      const st = state.study ? 1 : 0;
      const up = st ? Math.max(0, Math.sin(this.t * 0.17 + this.phase) - 0.9) * 4 : 0;
      R('spine', st ? 0.13 + br : -0.08 + br, 0, 0);
      R('chest', st ? 0.07 : 0.04, 0, 0);
      R('neck', st ? 0.24 - up * 0.3 : 0.05, Math.sin(this.t * 0.25) * (st ? 0.06 + up * 0.5 : 0.4), 0);
      R('head', st ? 0.1 - up * 0.1 : 0, 0, 0);
      for (const [s, side] of [[1, 'L'], [-1, 'R']]) {
        R('thigh' + side, -1.52, 0, 0.06 * s);
        R('shin' + side, 1.5, 0, 0);
        R('foot' + side, 0, 0, 0);
        R('arm' + side, st ? -0.52 : -0.4, 0, (st ? 0.05 : 0.12) * s);
        R('fore' + side, st ? -1.2 + Math.sin(this.t * 9 + s * 1.7) * 0.025 : -0.95, st ? 0.22 * s : 0, 0);
        R('hand' + side, st ? 0.12 : 0, 0, 0);
        R('shoulder' + side, 0, 0, 0);
      }
    } else if (mode === 'swim') {
      this.phase += dt * 3.4;
      const p = this.phase;
      hipY = -0.4;
      R('hips', 0, Math.sin(p) * 0.25, 0);
      R('spine', 0.05, 0, 0);
      R('chest', 0, -Math.sin(p) * 0.2, 0);
      R('neck', -0.9, 0, 0);
      R('head', -0.3, Math.sin(p) * 0.4, 0);
      for (const [s, side] of [[1, 'L'], [-1, 'R']]) {
        const c = p + (s > 0 ? 0 : Math.PI);
        R('thigh' + side, Math.sin(c * 2) * 0.3, 0, 0.05 * s);
        R('shin' + side, 0.2 + Math.max(0, Math.sin(c * 2)) * 0.3, 0, 0);
        R('foot' + side, 0.6, 0, 0);
        // freestyle: a full arm circle
        const a = c % (Math.PI * 2);
        B['arm' + side].rotation.set(-Math.PI + a, 0, 0.25 * s);
        R('fore' + side, -0.3 - Math.max(0, Math.sin(a)) * 0.6, 0, 0);
        R('hand' + side, 0, 0, 0);
      }
      tilt = 0;
    } else if (mode === 'dance' || mode === 'dj') {
      // on the beat: a dip of the knees every beat, the head nodding along (state.beat: beatClock(), state.style: which moves)
      const b = (state.beat ?? this.t) * (BPM / 60) * Math.PI * 2 + (state.lag || 0);
      const d = (1 - Math.cos(b)) / 2, half = Math.sin(b / 2), st = state.style || 0;
      let lift = 0;
      if (mode === 'dj') {
        // behind the decks: one hand on the headphones now and then, the other on the mixer, nodding hard
        const cue = Math.sin(this.t * 0.45) > 0.2, hype = Math.sin(this.t * 0.21 + 1) > 0.75;
        R('hips', 0, 0, 0);
        R('spine', 0.18, Math.sin(b / 4) * 0.08, 0);
        R('chest', 0.08, 0, 0);
        R('neck', 0.22 + Math.sin(b) * 0.16, 0, 0);
        R('head', 0.05, Math.sin(this.t * 0.3) * 0.1, 0);
        R('armR', hype ? -2.7 + Math.sin(b) * 0.25 : -0.85, 0, hype ? -0.25 : -0.05);
        R('foreR', hype ? -0.3 : -0.9 + Math.sin(this.t * 3) * 0.08, hype ? 0 : -0.3, 0);
        R('armL', cue ? -0.2 : -0.8, 0, cue ? 1.25 : 0.05);
        R('foreL', cue ? -2.1 : -0.85 + Math.cos(this.t * 2.4) * 0.1, cue ? -0.5 : 0.3, 0);
        for (const side of ['L', 'R']) R('hand' + side, 0, 0, 0), R('shoulder' + side, 0, 0, 0);
      } else {
        R('hips', 0, st === 2 ? half * 0.32 : 0, st === 1 ? half * 0.09 : 0);
        R('spine', 0.06 + d * 0.06, st === 2 ? -half * 0.2 : 0, st === 1 ? -half * 0.06 : 0);
        R('chest', 0.03, st === 2 ? -half * 0.15 : 0, 0);
        R('neck', 0.06 + Math.sin(b) * 0.13, 0, 0);
        R('head', -0.04, st === 4 ? 0.15 : 0, 0);
        for (const [s, side] of [[1, 'L'], [-1, 'R']]) {
          let ax = -0.1, az = 0.12 * s, fx = -0.35;
          if (st === 0 && s < 0) (ax = -2.55 + Math.sin(b) * 0.4), (az = -0.2), (fx = -0.35 - d * 0.3); // fist pump
          else if (st === 0) (ax = 0.05 + Math.sin(b) * 0.12), (fx = -0.6);
          else if (st === 1) (ax = -2.75), (az = (0.3 + half * 0.25) * s), (fx = -0.25); // hands up, swaying
          else if (st === 2) (ax = -0.55 + Math.sin(b / 2 + (s > 0 ? 0 : Math.PI)) * 0.35), (fx = -1.35); // two-step
          else if (st === 3) (ax = -0.4 - d * 1.6), (az = 0.35 * s), (fx = -0.7); // jumping, arms flying up
          else if (st === 4 && s < 0) (ax = -2.05), (az = -0.1), (fx = -0.65); // filming it on their phone
          else if (st === 4) (ax = -0.05), (fx = -0.5);
          R('arm' + side, ax, 0, az);
          R('fore' + side, fx, st === 4 && s < 0 ? 0.4 : 0, 0);
          R('hand' + side, st === 4 && s < 0 ? 0.4 : 0, 0, 0);
          R('shoulder' + side, 0, 0, 0);
          // knees bend on the beat (feet stay flat); the two-step lifts one foot then the other
          const step = st === 2 ? Math.max(0, Math.sin(b / 2 + (s > 0 ? 0 : Math.PI))) * 0.35 : 0;
          R('thigh' + side, -0.32 * d - step, 0, 0.06 * s);
          R('shin' + side, 0.64 * d + step * 1.6, 0, 0);
          R('foot' + side, -0.32 * d - step * 0.6, 0, 0);
        }
        if (st === 3) lift = Math.max(0, -Math.cos(b)) * 0.16; // off the ground between beats
      }
      hipY = mode === 'dj' ? -0.02 - d * 0.03 : -0.07 * d + lift;
      tilt = 0;
    } else if (mode === 'air') {
      const up = clamp((state.vy || 0) / 6, -1, 1);
      R('hips', 0, 0, 0);
      R('spine', 0.08, 0, 0);
      R('chest', 0, 0, 0);
      R('neck', -0.05, 0, 0);
      R('head', 0, 0, 0);
      R('thighL', -0.75 + up * 0.2, 0, 0.06);
      R('shinL', 1.0, 0, 0);
      R('thighR', -0.15, 0, -0.06);
      R('shinR', 0.6 - up * 0.3, 0, 0);
      R('footL', 0.2, 0, 0);
      R('footR', 0.35, 0, 0);
      for (const [s, side] of [[1, 'L'], [-1, 'R']]) {
        R('arm' + side, -0.5 - up * 0.3, 0, (0.55 + up * 0.15) * s);
        R('fore' + side, -0.5, 0, 0);
        R('hand' + side, 0, 0, 0);
        R('shoulder' + side, 0, 0, 0.05 * s);
      }
    } else {
      // ---------------------------------------------------------------- walk / run / idle
      const move = smoothstep(0.08, 1.0, sp);
      const run = smoothstep(2.6, 5.4, sp);
      const sprint = smoothstep(6.5, 9, sp);
      const freq = lerp(0.82, 1.38, run) + sprint * 0.18 + clamp(sp - 1.2, 0, 2) * 0.05 * (1 - run);
      if (move > 0.001) this.phase += dt * Math.PI * 2 * freq;
      const p = this.phase;
      const Ah = lerp(0.36, 0.68, run) + sprint * 0.12; // thigh swing
      const Ak = lerp(1.0, 1.75, run) + sprint * 0.2; // swing-phase knee flexion
      const Aa = lerp(0.32, 0.8, run); // arm swing
      const elbow = lerp(0.22, 1.45, run);
      for (const [s, side] of [[1, 'L'], [-1, 'R']]) {
        const c = p + (s > 0 ? 0 : Math.PI);
        const thigh = -Ah * Math.sin(c) * move;
        // knee: big bend mid-swing, a little give just after heel strike
        const knee = (Ak * bump(c, -0.45, 0.85) + 0.18 * bump(c, 1.95, 0.45) * (1 - run) + 0.25 * run * bump(c, 2.2, 0.6)) * move + 0.04;
        // foot stays flat in stance, toes push off late, toes lift in swing
        let foot = -(thigh + knee) * 0.85 * move;
        foot += (0.4 * bump(c, -1.55, 0.45) - 0.18 * bump(c, 0.2, 0.6)) * move;
        R('thigh' + side, thigh - 0.02 * (1 - move), 0, 0.035 * s * (1 - run * 0.5));
        R('shin' + side, knee, 0, 0);
        R('foot' + side, foot, 0, 0);
        // arms swing against the opposite leg; elbows tuck in when running
        const arm = Aa * Math.sin(c) * move;
        const breath = Math.sin(this.t * 1.7 + s) * 0.02 * (1 - move);
        R('arm' + side, arm * 1.0 + 0.04 * (1 - move) + breath, 0, (0.08 + run * 0.06) * s);
        R('fore' + side, -(elbow + Math.max(0, -arm) * 0.35) * move - 0.12 * (1 - move), 0, 0);
        R('hand' + side, 0, 0, -0.1 * s);
        R('shoulder' + side, 0, 0, Math.sin(c) * 0.03 * move * s);
      }
      // pelvis: bob (high at mid-stance when walking, low when running), sway, rotation
      hipY = lerp(0.022, -0.045, run) * Math.cos(2 * p) * move - 0.03 * run;
      hipX = -0.022 * Math.cos(p) * move * (1 - run * 0.6) + Math.sin(this.t * 0.4) * 0.012 * (1 - move);
      const yaw = -0.13 * Math.sin(p) * move * (1 + run * 0.5);
      this.lean = damp(this.lean, lerp(0.03, 0.2, run) * move + sprint * 0.08, 5, dt);
      R('hips', 0, yaw, 0.035 * Math.cos(p) * move * (1 - run));
      R('spine', this.lean + 0.015 * Math.sin(this.t * 1.7) * (1 - move), -yaw * 0.6, 0);
      R('chest', this.lean * 0.4, -yaw * 1.1, 0);
      // head stays level and looks around a little when standing
      const look = (Math.sin(this.t * 0.31) * 0.5 + Math.sin(this.t * 0.13 + 2) * 0.3) * (1 - move);
      R('neck', -this.lean * 0.9, yaw * 0.6 + look * 0.35, 0);
      R('head', -this.lean * 0.3, look * 0.25, 0);
      tilt = -(state.turn || 0) * 0.12 * clamp(sp / 6, 0, 1);
    }
    // standing in line: heads down over a phone, or turned to talk to the next person
    if (mode === 'walk' && sp < 0.2) {
      if (state.phone) {
        // elbows in at the sides, forearms up, both hands in front of the chest round the phone
        R('armR', -0.12, 0, 0.1);
        R('foreR', -1.95, 0.35, 0);
        R('handR', 0.45, 0, 0);
        R('armL', -0.08, 0, -0.08);
        R('foreL', -1.75, -0.35, 0);
        R('neck', 0.32, Math.sin(this.t * 0.4) * 0.06, 0);
        R('head', 0.25, 0, 0);
      } else if (state.lab) {
        // at a bench: one hand on the tap, the other steadying the flask, eyes on it
        R('spine', 0.1, 0, 0);
        R('armR', -0.95, 0, 0.02);
        R('foreR', -0.75, 0.2, 0);
        R('armL', -0.6, 0, -0.04);
        R('foreL', -0.9 + Math.sin(this.t * 5) * 0.05, -0.3, Math.cos(this.t * 5) * 0.05);
        R('neck', 0.3, 0, 0);
        R('head', 0.12, Math.sin(this.t * 0.3) * 0.08, 0);
      } else if (state.lookYaw) {
        R('neck', -0.04, state.lookYaw * 0.6, 0);
        R('head', 0, state.lookYaw * 0.4 + Math.sin(this.t * 1.3) * 0.05, 0);
      }
    }
    // landing squash
    hipY -= this.land * 0.12;
    B.hips.position.set(this.rest[0].x + hipX, this.rest[0].y + hipY, this.rest[0].z);
    // on the bike: sit on the saddle (0.93 up, 0.28 behind the bike's middle)
    if (mode === 'bike') B.hips.position.set(this.rest[0].x, 0.97, -0.24);
    this.body.rotation.z = damp(this.body.rotation.z, tilt, 6, dt);
    this.body.rotation.x = damp(this.body.rotation.x, mode === 'swim' ? 1.25 : 0, 5, dt);
    this.body.position.y = damp(this.body.position.y, mode === 'swim' ? 0.75 : 0, 5, dt);
    if (mode === 'sit' || mode === 'bike') {
      // knees for the bend-over: shins and thighs set above
    }
  }
}

function makeBike() {
  const g = new THREE.Group();
  const frame = new THREE.MeshStandardMaterial({ color: 0x1d86b5, roughness: 0.45, metalness: 0.35 });
  const black = new THREE.MeshStandardMaterial({ color: 0x1b1b1b, roughness: 0.7 });
  const chrome = new THREE.MeshStandardMaterial({ color: 0xb8bcc0, roughness: 0.3, metalness: 0.8 });
  const wheelGeo = new THREE.TorusGeometry(0.33, 0.032, 8, 28);
  for (const z of [0.55, -0.5]) {
    const w = new THREE.Group();
    w.position.set(0, 0.36, z);
    const tyre = new THREE.Mesh(wheelGeo, black);
    tyre.rotation.y = Math.PI / 2;
    tyre.castShadow = true;
    w.add(tyre);
    for (let s = 0; s < 8; s++) {
      const spoke = new THREE.Mesh(new THREE.CylinderGeometry(0.004, 0.004, 0.62, 4), chrome);
      spoke.rotation.x = (s * Math.PI) / 8;
      w.add(spoke);
    }
    const hub = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.03, 0.08, 10), chrome);
    hub.rotation.z = Math.PI / 2;
    w.add(hub);
    g.add(w);
  }
  const bar = (len, x, y, z, rx, mat = frame, r = 0.02) => {
    const m = new THREE.Mesh(new THREE.CylinderGeometry(r, r, len, 8), mat);
    m.position.set(x, y, z);
    m.rotation.x = rx;
    m.castShadow = true;
    g.add(m);
  };
  bar(0.75, 0, 0.62, 0.05, Math.PI / 2 - 0.25);
  bar(0.55, 0, 0.6, -0.25, 0.45);
  bar(0.5, 0, 0.55, 0.42, -0.35);
  bar(0.35, 0, 0.88, 0.5, 0, chrome, 0.015);
  bar(0.4, 0, 0.42, -0.3, Math.PI / 2 - 0.1, frame, 0.016);
  const h = new THREE.Mesh(new THREE.CylinderGeometry(0.014, 0.014, 0.55, 8), black);
  h.rotation.z = Math.PI / 2;
  h.position.set(0, 1.06, 0.47);
  g.add(h);
  const seat = new THREE.Mesh(new RoundedBoxGeometry(0.13, 0.05, 0.25, 2, 0.02), black);
  seat.position.set(0, 0.93, -0.28);
  g.add(seat);
  const basket = new THREE.Mesh(new RoundedBoxGeometry(0.32, 0.18, 0.24, 2, 0.02), frame);
  basket.position.set(0, 0.95, 0.7);
  g.add(basket);
  return g;
}
