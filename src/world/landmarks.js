import * as THREE from 'three';
import { FACADES } from '../data/facades.js';
import { patch } from '../render/shaders.js';
import { hexToLinear, mulberry32, pointInFlatRing, toPts } from '../util/math.js';
import { buildingFrame, facadeOf } from './buildings.js';

// Landmark details that aren't walls and windows, from src/data/facades.js:
// - the Health Sciences Centre (`towers`, `stacks`, `annexes`, `lattice`): glass service towers (white steel lattices
//   with stairs and coloured ducts behind the glass), exhaust stacks, the canopy over the library door, courtyard floors;
// - buildings made of `blocks` (Mills Library): the stacks' precast pods with pierced solar screens and standing-seam
//   hoods (`screens`), entrances of glass between pylons (`entries`), glazed walls, canopies, skylights, rooftop
//   boxes and railings.

const BAY = 3.2; // one bay of the towers' steel lattice, in metres (one tile of the texture)
const WHITE = hexToLinear(0xe6e8e6);
const ROOF = hexToLinear(0x8e8d88);
const SILVER = hexToLinear(0xb9bcbd);
const SOOT = hexToLinear(0x232323);
const PAVING = hexToLinear(0xa29f98);
const BRONZE = hexToLinear(0x3b3128);
const RAIL = hexToLinear(0x8b8f92);
const PYLON = hexToLinear(0xd3c8ae);
const SCREEN_W = 0.84; // one tile of the pierced screen: two slots across...
const SCREEN_H = 1.12; // ...and four rows up, in metres
const SEAM = 0.42; // standing-seam spacing on the hoods
const PANE_W = 1.5; // one module of the bronze-framed glass
const PANE_H = 1.6;

const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const scale = (c, k) => c.map((x) => x * k);
const area = (r) => {
  let s = 0;
  for (let i = 0, j = r.length - 1; i < r.length; j = i++) s += r[j][0] * r[i][1] - r[i][0] * r[j][1];
  return s / 2;
};
/** Distance from a point to a flat ring [x0, z0, x1, z1, …]. */
function ringDist(x, z, o) {
  let m = Infinity;
  for (let i = 0; i < o.length; i += 2) {
    const j = (i + 2) % o.length, ax = o[i], az = o[i + 1], dx = o[j] - ax, dz = o[j + 1] - az, l2 = dx * dx + dz * dz;
    const t = l2 > 0 ? Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / l2)) : 0;
    m = Math.min(m, Math.hypot(x - ax - t * dx, z - az - t * dz));
  }
  return m;
}
/** Parameter along A→B where it crosses segment a→c, or -1. */
function segHit(A, B, a, c) {
  const rx = B[0] - A[0], rz = B[1] - A[1], sx = c[0] - a[0], sz = c[1] - a[1];
  const den = rx * sz - rz * sx;
  if (Math.abs(den) < 1e-9) return -1;
  const qx = a[0] - A[0], qz = a[1] - A[1];
  const t = (qx * sz - qz * sx) / den, u = (qx * rz - qz * rx) / den;
  return t >= 0 && t <= 1 && u >= -1e-6 && u <= 1 + 1e-6 ? t : -1;
}

/** Quads for one material: positions, normals, uvs and colours. */
class Mesher {
  constructor() {
    this.pos = [];
    this.nor = [];
    this.uv = [];
    this.col = [];
    this.idx = [];
  }
  poly(P, n, c = [1, 1, 1], uvs = null) {
    const b = this.pos.length / 3;
    P.forEach((p, k) => {
      this.pos.push(...p);
      this.nor.push(...n);
      this.uv.push(...(uvs ? uvs[k] : [0, 0]));
      this.col.push(...c);
    });
    const flip = dot(cross(sub(P[1], P[0]), sub(P[2], P[0])), n) < 0;
    for (let k = 1; k + 1 < P.length; k++) flip ? this.idx.push(b, b + k + 1, b + k) : this.idx.push(b, b + k, b + k + 1);
  }
  /** A vertical prism over a convex footprint; with lattice, uvs run in bays from y = uvY (shifted by uOff bays). */
  prism(foot, y0, y1, { top = true, bottom = false, c = [1, 1, 1], capC = c, lattice = false, uvY = y0, uOff = 0 } = {}) {
    const s = Math.sign(area(foot)) || 1;
    for (let k = 0; k < foot.length; k++) {
      const a = foot[k], b = foot[(k + 1) % foot.length];
      const dx = b[0] - a[0], dz = b[1] - a[1], l = Math.hypot(dx, dz) || 1;
      const n = [(s * dz) / l, 0, (-s * dx) / l];
      const v0 = (y0 - uvY) / BAY, v1 = (y1 - uvY) / BAY, u0 = uOff + k;
      const uvs = lattice ? [[u0, v0], [u0 + l / BAY, v0], [u0 + l / BAY, v1], [u0, v1]] : null;
      this.poly([[a[0], y0, a[1]], [b[0], y0, b[1]], [b[0], y1, b[1]], [a[0], y1, a[1]]], n, c, uvs);
    }
    if (top) this.poly(foot.map((p) => [p[0], y1, p[1]]), [0, 1, 0], capC);
    if (bottom) this.poly(foot.map((p) => [p[0], y0, p[1]]), [0, -1, 0], scale(c, 0.8));
  }
  /** Sides of an upright cylinder, with an optional disc on top. */
  cylinder(x, z, r, y0, y1, c, { seg = 16, cap = null } = {}) {
    for (let k = 0; k < seg; k++) {
      const a0 = (k / seg) * Math.PI * 2, a1 = ((k + 1) / seg) * Math.PI * 2, am = (a0 + a1) / 2;
      const P = (a, y) => [x + Math.cos(a) * r, y, z + Math.sin(a) * r];
      this.poly([P(a0, y0), P(a1, y0), P(a1, y1), P(a0, y1)], [Math.cos(am), 0, Math.sin(am)], c);
    }
    if (cap) {
      const ring = [];
      for (let k = seg - 1; k >= 0; k--) ring.push([x + Math.cos((k / seg) * Math.PI * 2) * r, y1, z + Math.sin((k / seg) * Math.PI * 2) * r]);
      this.poly(ring, [0, 1, 0], cap);
    }
  }
  mesh(material) {
    if (!this.idx.length) return null;
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.pos, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(this.nor, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(this.uv, 2));
    g.setAttribute('color', new THREE.Float32BufferAttribute(this.col, 3));
    g.setIndex(this.idx);
    g.computeBoundingSphere();
    const m = new THREE.Mesh(g, material);
    m.castShadow = m.receiveShadow = true;
    m.matrixAutoUpdate = false;
    return m;
  }
}

// ------------------------------------------------------------------------------------------------ textures
/**
 * Four bays of glazed steel lattice, one storey tall: dark glass with stairs, landings and ducts in safety colours
 * behind it (different in each bay), and white posts, rails and X braces in front.
 */
function latticeCanvas() {
  const S = 256, N = 4;
  const c = document.createElement('canvas');
  c.width = S * N;
  c.height = S;
  const g = c.getContext('2d');
  const sky = g.createLinearGradient(0, 0, 0, S);
  sky.addColorStop(0, '#71858b');
  sky.addColorStop(0.5, '#45555b');
  sky.addColorStop(1, '#2a363b');
  g.fillStyle = sky;
  g.fillRect(0, 0, S * N, S);
  g.globalAlpha = 0.5;
  const flight = (x0, dir) => {
    g.fillStyle = '#8f989a';
    g.fillRect(x0, S * 0.07, S, S * 0.045); // landing
    g.save();
    g.translate(x0 + (dir > 0 ? S * 0.06 : S * 0.94), S * 0.96);
    g.rotate(dir > 0 ? -0.56 : 0.56 + Math.PI);
    g.fillRect(0, -S * 0.028, S * 0.98, S * 0.056);
    g.restore();
  };
  const duct = (x, w, col) => {
    g.fillStyle = col;
    g.fillRect(x, 0, w, S);
  };
  flight(0, 1);
  duct(S + S * 0.18, S * 0.16, '#b4432c');
  duct(S + S * 0.5, S * 0.05, '#d99a2b');
  duct(S + S * 0.62, S * 0.035, '#3d6fa2');
  g.fillStyle = '#7d8689';
  g.fillRect(S * 2, S * 0.07, S, S * 0.045);
  flight(S * 3, -1);
  duct(S * 3 + S * 0.72, S * 0.08, '#c8742a');
  g.globalAlpha = 1;
  // white steel: a post between bays (half a post at the tile's edges), a mullion, rails and an X brace in each bay
  g.fillStyle = g.strokeStyle = '#eceeed';
  const post = S * 0.034;
  g.lineWidth = S * 0.016;
  for (let k = 0; k < N; k++) {
    const x = k * S;
    g.fillRect(x, 0, post, S);
    g.fillRect(x + S - post, 0, post, S);
    g.fillRect(x + S / 2 - S * 0.011, 0, S * 0.022, S);
    g.beginPath();
    g.moveTo(x, S);
    g.lineTo(x + S, 0);
    g.moveTo(x, 0);
    g.lineTo(x + S, S);
    g.stroke();
  }
  g.fillRect(0, 0, S * N, post * 0.8);
  g.fillRect(0, S - post * 0.8, S * N, post * 0.8);
  g.fillRect(0, S / 2 - S * 0.008, S * N, S * 0.016);
  return c;
}

/** One module of glazing in bronze frames: tinted glass with a mullion and transom round it. */
function paneCanvas() {
  const S = 128;
  const c = document.createElement('canvas');
  c.width = c.height = S;
  const g = c.getContext('2d');
  const sky = g.createLinearGradient(0, 0, S * 0.3, S);
  sky.addColorStop(0, '#62767a');
  sky.addColorStop(0.5, '#34443f');
  sky.addColorStop(1, '#1f2a27');
  g.fillStyle = sky;
  g.fillRect(0, 0, S, S);
  g.fillStyle = '#2c251e';
  g.fillRect(0, 0, 5, S);
  g.fillRect(S - 5, 0, 5, S);
  g.fillRect(0, 0, S, 5);
  g.fillRect(0, S - 5, S, 5);
  return c;
}

/** Glazing textures: the dark parts are glass, glossy by day and lit from inside at night. */
function glassTexMaterial(canvas, repeatU) {
  const tex = new THREE.CanvasTexture(canvas);
  tex.repeat.set(repeatU, 1);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  const m = new THREE.MeshStandardMaterial({ map: tex, roughness: 0.5, metalness: 0.05 });
  return patch(m, {
    key: 'lattice',
    fragPars: 'float gGlass;',
    fragColor: 'gGlass = 1.0 - smoothstep(0.16, 0.4, dot(diffuseColor.rgb, vec3(0.299, 0.587, 0.114)));',
    fragRough: 'roughnessFactor = mix(roughnessFactor, 0.07, gGlass);',
    fragEmissive: 'totalEmissiveRadiance += vec3(1.0, 0.86, 0.64) * gGlass * uNight * 0.4;',
  });
}

/** Capitals cut into stone: dark in the cut, a pale lip below where the light catches it. */
function lettersCanvas(text) {
  const W = 2048, H = 160;
  const c = document.createElement('canvas');
  c.width = W;
  c.height = H;
  const g = c.getContext('2d');
  const spaced = text.split('').join('  ');
  let size = 120;
  g.font = `600 ${size}px Georgia, 'Times New Roman', serif`;
  const fit = W * 0.98 / g.measureText(spaced).width;
  if (fit < 1) size = Math.floor(size * fit);
  g.font = `600 ${size}px Georgia, 'Times New Roman', serif`;
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.fillStyle = 'rgba(250, 240, 220, 0.45)';
  g.fillText(spaced, W / 2, H / 2 + 4);
  g.fillStyle = 'rgba(62, 52, 40, 0.8)';
  g.fillText(spaced, W / 2, H / 2);
  return c;
}

/** A plain heraldic shield carved in low relief (a generic one, not any real coat of arms). */
function shieldCanvas() {
  const W = 256, H = 320;
  const c = document.createElement('canvas');
  c.width = W;
  c.height = H;
  const g = c.getContext('2d');
  const shape = (k) => {
    const x0 = W * k, x1 = W * (1 - k), y0 = H * k * 0.8, y1 = H * (1 - k * 0.7);
    g.beginPath();
    g.moveTo(x0, y0);
    g.lineTo(x1, y0);
    g.lineTo(x1, H * 0.55);
    g.quadraticCurveTo(x1, y1 - H * 0.12, W / 2, y1);
    g.quadraticCurveTo(x0, y1 - H * 0.12, x0, H * 0.55);
    g.closePath();
  };
  g.lineJoin = 'round';
  shape(0.06);
  g.fillStyle = 'rgba(70, 58, 44, 0.16)';
  g.fill();
  g.lineWidth = 9;
  g.strokeStyle = 'rgba(62, 52, 40, 0.75)';
  g.stroke();
  shape(0.14);
  g.lineWidth = 4;
  g.strokeStyle = 'rgba(62, 52, 40, 0.55)';
  g.stroke();
  // a band across the top third and a ring below it
  g.beginPath();
  g.moveTo(W * 0.14, H * 0.36);
  g.lineTo(W * 0.86, H * 0.36);
  g.stroke();
  g.beginPath();
  g.arc(W / 2, H * 0.58, W * 0.13, 0, Math.PI * 2);
  g.stroke();
  return c;
}

/** Carved work laid over a wall: see-through except where cut. */
function carvedMaterial(canvas) {
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return new THREE.MeshStandardMaterial({ map: tex, transparent: true, depthWrite: false, roughness: 0.92, metalness: 0, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 });
}

/**
 * Mills Library's precast solar screens: a running bond of horizontal slots (cut out of the alpha, so the glass
 * behind shows through). One tile is two slots across and four rows up.
 */
function screenCanvas() {
  const S = 256;
  const c = document.createElement('canvas');
  c.width = c.height = S;
  const g = c.getContext('2d');
  g.fillStyle = '#c9bea8';
  g.fillRect(0, 0, S, S);
  const rnd = mulberry32(11);
  for (let k = 0; k < 600; k++) {
    g.fillStyle = `rgba(84,74,58,${(rnd() * 0.08).toFixed(3)})`;
    g.fillRect(rnd() * S, rnd() * S, 2 + rnd() * 8, 2 + rnd() * 8);
  }
  const cw = S / 2, rh = S / 4, sw = cw * 0.78, sh = rh * 0.56;
  const slots = (fn) => {
    for (let r = 0; r < 4; r++) for (let k = -1; k < 3; k++) fn(k * cw + (r % 2) * (cw / 2) + (cw - sw) / 2, r * rh + (rh - sh) / 2);
  };
  // the sills of the slots are a little darker (weathering), then the slots themselves are cut out
  g.fillStyle = 'rgba(70,62,50,0.35)';
  slots((x, y) => g.fillRect(x - 2, y + sh, sw + 4, 4));
  g.globalCompositeOperation = 'destination-out';
  g.fillStyle = '#000';
  slots((x, y) => g.fillRect(x, y, sw, sh));
  g.globalCompositeOperation = 'source-over';
  return c;
}
function screenMaterial() {
  const tex = new THREE.CanvasTexture(screenCanvas());
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return new THREE.MeshStandardMaterial({ map: tex, vertexColors: true, alphaTest: 0.5, alphaToCoverage: true, side: THREE.DoubleSide, roughness: 0.92, metalness: 0 });
}

/** Standing-seam metal: a bright seam with a shadow beside it, every SEAM metres. */
function seamCanvas() {
  const c = document.createElement('canvas');
  c.width = 64;
  c.height = 8;
  const g = c.getContext('2d');
  const grad = g.createLinearGradient(0, 0, 64, 0);
  grad.addColorStop(0, '#f4f4f4');
  grad.addColorStop(0.06, '#ffffff');
  grad.addColorStop(0.1, '#8c8c8c');
  grad.addColorStop(0.2, '#c9c9c9');
  grad.addColorStop(1, '#d6d6d6');
  g.fillStyle = grad;
  g.fillRect(0, 0, 64, 8);
  return c;
}
function seamMaterial() {
  const tex = new THREE.CanvasTexture(seamCanvas());
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return new THREE.MeshStandardMaterial({ map: tex, vertexColors: true, roughness: 0.55, metalness: 0.2 });
}

// ------------------------------------------------------------------------------------------------ Health Sciences
/** A glass service tower over [u0, u1] × [v0, v1] in a building's frame, from y0 to y1. */
function glassTower(M, F, u0, u1, v0, v1, y0, y1) {
  const W = (u, v) => F.toW(u, v);
  const uOff = Math.floor(Math.abs(u0 * 7.3 + v0 * 3.1)) % 4; // so neighbouring towers show different bays
  M.glass.prism([W(u0, v0), W(u1, v0), W(u1, v1), W(u0, v1)], y0, y1, { top: false, lattice: true, uOff });
  // white steel corner posts standing proud of the glass, and a deep fascia round the flat roof
  const k = 0.2;
  for (const [cu, cv] of [[u0, v0], [u1, v0], [u1, v1], [u0, v1]]) {
    M.plain.prism([W(cu - k, cv - k), W(cu + k, cv - k), W(cu + k, cv + k), W(cu - k, cv + k)], y0, y1, { c: WHITE });
  }
  const e = 0.14;
  M.plain.prism([W(u0 - e, v0 - e), W(u1 + e, v0 - e), W(u1 + e, v1 + e), W(u0 - e, v1 + e)], y1 - 0.6, y1 + 0.12, { c: WHITE, capC: ROOF });
}

/** An exhaust stack tower: a glass lattice base with one or two tall stacks on top. */
function stackTower(M, F, u, v, y0, n) {
  const s = n > 1 ? 5.2 : 4.4, h = n > 1 ? 8.5 : 7;
  glassTower(M, F, u - s / 2, u + s / 2, v - s / 2, v + s / 2, y0, y0 + h);
  const top = y0 + h + 0.12;
  const r = n > 1 ? 0.75 : 0.95, H = n > 1 ? 11 : 12;
  for (let k = 0; k < n; k++) {
    const [x, z] = F.toW(u + (n > 1 ? (k - 0.5) * 2.1 : 0), v);
    M.metal.cylinder(x, z, r, top - 0.2, top + H, SILVER);
    M.metal.cylinder(x, z, r * 1.06, top + H - 0.45, top + H + 0.04, SOOT, { cap: SOOT });
  }
}

function healthSciences(M, F, b, f, base, solids, groundUnder) {
  const L = f.lattice, T = f.towers;
  // glass service towers: on alternate crossings of the wings, and along the front of the podium
  if (T && L) {
    const U = L.ns.at, V = L.ew.at, s = T.size / 2;
    const stack = new Set((f.stacks || []).map((q) => `${q.u},${q.v}`));
    U.forEach((u, a) => V.forEach((v, c) => {
      if ((T.crossings === 'alternate' && (a + c) % 2) || stack.has(`${u},${v}`)) return;
      if (v < (L.ns.from ?? -1e9) || v > (L.ns.to ?? 1e9)) return;
      glassTower(M, F, u - s, u + s, v - s, v + s, base + L.ns.h - 0.3, base + L.ns.h + T.above);
    }));
    // along the front: from the ground, filling the notches in the wall, up past the roof
    if (T.front) {
      const q = T.front.w / 2, [v0, v1] = T.front.v;
      for (const u of U) {
        const [cx, cz] = F.toW(u, (v0 + v1) / 2);
        if (!pointInFlatRing(cx, cz, b.o) && ringDist(cx, cz, b.o) > 1) continue; // the wall isn't there
        const foot = [F.toW(u - q, v0), F.toW(u + q, v0), F.toW(u + q, v1), F.toW(u - q, v1)];
        const g = groundUnder(foot);
        glassTower(M, F, u - q, u + q, v0, v1, g - 0.6, base + b.h + T.above);
        solids.push({ foot, y0: g - 1, y1: base + b.h + T.above });
      }
    }
  }
  for (const q of f.stacks || []) stackTower(M, F, q.u, q.v, base + (L?.ns?.h ?? b.h) - 0.3, q.n || 1);
  // annexes: full-height glass stair towers, and the canopy over the lobby door
  for (const a of f.annexes || []) {
    const [u0, u1] = a.u, [v0, v1] = a.v;
    const foot = [F.toW(u0, v0), F.toW(u1, v0), F.toW(u1, v1), F.toW(u0, v1)];
    if (a.kind === 'tower') {
      const g = groundUnder(foot);
      glassTower(M, F, u0, u1, v0, v1, g - 0.6, base + a.h);
      solids.push({ foot, y0: g - 1, y1: base + a.h });
    } else if (a.kind === 'lobby' && a.canopy) {
      const y = groundUnder(foot) + a.h - 0.5;
      M.plain.prism([F.toW(u1 - 0.3, v0 - 0.8), F.toW(u1 + a.canopy, v0 - 0.8), F.toW(u1 + a.canopy, v1 + 0.8), F.toW(u1 - 0.3, v1 + 0.8)], y, y + 0.3, { c: WHITE, capC: ROOF });
    }
  }
  // paved floors in the courtyards that go down to the ground
  for (const [u, v, su, sv] of L?.wells || []) {
    const r = [F.toW(u - su / 2, v - sv / 2), F.toW(u + su / 2, v - sv / 2), F.toW(u + su / 2, v + sv / 2), F.toW(u - su / 2, v + sv / 2)];
    if (!(b.ho || []).some((h) => pointInFlatRing(...F.toW(u, v), h))) continue; // that courtyard wasn't cut
    const y = groundUnder([...r, F.toW(u, v)], Math.max) + 0.04;
    M.plain.poly(r.map(([x, z]) => [x, y, z]), [0, 1, 0], PAVING);
  }
}

// ------------------------------------------------------------------------------------------------ blocks (Mills)
const FACE_DIR = { n: [1, 0], s: [-1, 0], e: [0, 1], w: [0, -1] };

/** The stretch [lo, hi] along one face of a block (n, s, e or w in its building's frame) where its outer wall runs. */
function faceSpan(F, ring, face) {
  const dir = FACE_DIR[face], L = ring.map(([x, z]) => F.toL(x, z));
  const across = dir[0] !== 0 ? 1 : 0; // the coordinate that runs along the face
  const edges = [];
  for (let k = 0; k < L.length; k++) {
    const a = L[k], c = L[(k + 1) % L.length];
    const du = c[0] - a[0], dv = c[1] - a[1], l = Math.hypot(du, dv);
    if (l < 0.5 || (dv / l) * dir[0] - (du / l) * dir[1] < 0.95) continue; // facing that way (outward normal (dv, -du))
    edges.push({ a, c, pos: a[0] * dir[0] + a[1] * dir[1] });
  }
  if (!edges.length) return null;
  const out = Math.max(...edges.map((e) => e.pos));
  const keep = edges.filter((e) => e.pos > out - 1.0);
  const xs = keep.flatMap((e) => [e.a[across], e.c[across]]);
  return [Math.min(...xs), Math.max(...xs)];
}

/** Where a run out from a block's middle, through `at` on one of its faces, leaves the block: the wall point, the wall's
 * direction and outward normal, and that wall's end points. */
function wallHit(F, ring, blk, face, at) {
  const [u0, u1, v0, v1] = blk.at;
  const cu = (u0 + u1) / 2, cv = (v0 + v1) / 2;
  const [A, B] = face === 'n' ? [F.toW(cu, at), F.toW(u1 + 8, at)] : face === 's' ? [F.toW(cu, at), F.toW(u0 - 8, at)]
    : face === 'e' ? [F.toW(at, cv), F.toW(at, v1 + 8)] : [F.toW(at, cv), F.toW(at, v0 - 8)];
  let best = null;
  for (let k = 0; k < ring.length; k++) {
    const a = ring[k], c = ring[(k + 1) % ring.length];
    const t = segHit(A, B, a, c);
    if (t >= 0 && (!best || t > best.t)) best = { t, a, c };
  }
  if (!best) return null;
  const p = [A[0] + (B[0] - A[0]) * best.t, A[1] + (B[1] - A[1]) * best.t];
  const dx = best.c[0] - best.a[0], dz = best.c[1] - best.a[1], l = Math.hypot(dx, dz) || 1;
  const t = [dx / l, dz / l], n = [dz / l, -dx / l]; // rings are wound so this normal points out
  const along = (q) => (q[0] - p[0]) * t[0] + (q[1] - p[1]) * t[1];
  return { p, t, n, s0: Math.min(along(best.a), along(best.c)), s1: Math.max(along(best.a), along(best.c)) };
}

/** Helpers for building things against a wall: s along it, o out from it, y up. */
function wallSpace(hit) {
  const { p, t, n } = hit;
  const P2 = (s, o) => [p[0] + t[0] * s + n[0] * o, p[1] + t[1] * s + n[1] * o];
  return {
    P2,
    P3: (s, o, y) => { const q = P2(s, o); return [q[0], y, q[1]]; },
    box: (s0, s1, o0, o1) => [P2(s0, o0), P2(s1, o0), P2(s1, o1), P2(s0, o1)],
    N: [n[0], 0, n[1]], T: [t[0], 0, t[1]], Tm: [-t[0], 0, -t[1]],
  };
}

/**
 * One of the stacks' pods, on the wall at `hit`: a precast frame standing off the glass with two storeys of pierced
 * screen, twice over, between heavy ledges (the screen has a front and a back layer, so it reads thick); a cap; and a
 * standing-seam hood sloping from the cap back to the roof edge. Nothing is built below `cut` (the roof of a lower
 * block in front). Heights stack from the ground floor slab, squeezed a little where the ground in front rises.
 */
function pod(M, S, hit, base, H, cut, ground) {
  const { P3, box, N, T, Tm } = wallSpace(hit);
  const g = Math.max(0, Math.min(H * 0.22, ground - base - 0.3));
  const Y = (y) => base + g + (y * (H - g)) / H;
  const hw = S.w / 2, d = S.d, conc = hexToLinear(S.c);
  let y = S.from;
  const ledge = (h, e, oe) => {
    const y0 = Math.max(Y(y), cut), y1 = Y(y + h);
    if (y1 > y0 + 0.01) M.concrete.prism(box(-hw - e, hw + e, 0, d + oe), y0, y1, { c: conc, bottom: true });
    y += h;
  };
  const tier = (h) => {
    const yb = Y(y), y0 = Math.max(yb, cut), y1 = Y(y + h);
    y += h;
    if (y1 < y0 + 0.05) return;
    const uv = (s, yy) => [s / SCREEN_W, (yy - yb) / SCREEN_H];
    for (const [o, k] of [[d - 0.06, 1], [d - 0.2, 0.78]]) {
      const e = d - o, col = [k, k, k];
      M.screen.poly([P3(-hw + e, o, y0), P3(hw - e, o, y0), P3(hw - e, o, y1), P3(-hw + e, o, y1)], N, col, [uv(-hw + e, y0), uv(hw - e, y0), uv(hw - e, y1), uv(-hw + e, y1)]);
      for (const sg of [-1, 1]) {
        const s = sg * (hw - e);
        M.screen.poly([P3(s, 0, y0), P3(s, o, y0), P3(s, o, y1), P3(s, 0, y1)], sg > 0 ? T : Tm, col, [uv(0, y0), uv(o, y0), uv(o, y1), uv(0, y1)]);
      }
    }
    // slim posts at the front corners frame the screens
    for (const sg of [-1, 1]) {
      const s = sg * (hw - 0.07);
      M.concrete.prism(box(s - 0.07, s + 0.07, d - 0.14, d), y0, y1, { c: conc, top: false });
    }
  };
  ledge(S.base, 0.05, 0.05);
  tier(S.tier);
  ledge(S.mid, 0.05, 0.05);
  tier(S.tier);
  ledge(S.cap, 0.1, 0.12);
  // the hood, from the back of the cap up to the roof edge, with flat cheeks
  const y0 = Y(y), y1 = base + H;
  const ya = Math.max(y0, cut);
  if (y1 <= ya + 0.2) return;
  const oB = d - 0.3, oT = 0.06, hh = hw - 0.04;
  const oa = oB + ((oT - oB) * (ya - y0)) / (y1 - y0);
  const sl = Math.hypot(oB - oT, y1 - y0);
  const NS = [(N[0] * (y1 - y0)) / sl, (oB - oT) / sl, (N[2] * (y1 - y0)) / sl];
  const hc = hexToLinear(S.hood), v = (yy) => (yy - y0) / (y1 - y0);
  M.seam.poly([P3(-hh, oa, ya), P3(hh, oa, ya), P3(hh, oT, y1), P3(-hh, oT, y1)], NS, hc, [[0, v(ya)], [(2 * hh) / SEAM, v(ya)], [(2 * hh) / SEAM, 1], [0, 1]]);
  for (const sg of [-1, 1]) {
    const s = sg * hh;
    M.seam.poly([P3(s, 0, ya), P3(s, oa, ya), P3(s, oT, y1), P3(s, 0, y1)], sg > 0 ? T : Tm, scale(hc, 0.92), [[0, 0], [oa / SEAM, 0], [oT / SEAM, 1], [0, 1]]);
  }
}

/** A flat pane of bronze-framed glass against a wall, over [s0, s1] × [y0, y1], o out from it. */
function pane(M, ws, s0, s1, y0, y1, o, tint = [1, 1, 1]) {
  const uv = (s, y) => [(s - s0) / PANE_W, (y - y0) / PANE_H];
  M.curtain.poly([ws.P3(s0, o, y0), ws.P3(s1, o, y0), ws.P3(s1, o, y1), ws.P3(s0, o, y1)], ws.N, tint, [uv(s0, y0), uv(s1, y0), uv(s1, y1), uv(s0, y1)]);
}

/**
 * The run of walls of a block that face one way (n, s, e or w), even where the wall curves (the Engineering drum):
 * consecutive edges, in ring order, each { a, c, n, s0, l } with s0 its start along the run.
 */
function faceRun(F, ring, face) {
  const dir = FACE_DIR[face], n = ring.length, ok = [];
  for (let k = 0; k < n; k++) {
    const a = F.toL(...ring[k]), c = F.toL(...ring[(k + 1) % n]);
    const du = c[0] - a[0], dv = c[1] - a[1], l = Math.hypot(du, dv);
    ok.push(l > 0.3 && (dv / l) * dir[0] - (du / l) * dir[1] > 0.5);
  }
  // the longest stretch of facing edges (rings wrap round, so start after an edge that doesn't face that way)
  const start = ok.findIndex((v, k) => !v && ok[(k + 1) % n]);
  if (start < 0) return null;
  let best = [], cur = [];
  for (let q = 1; q <= n; q++) {
    const k = (start + q) % n;
    if (ok[k]) cur.push(k);
    else {
      if (cur.length && cur.reduce((m, j) => m + Math.hypot(ring[(j + 1) % n][0] - ring[j][0], ring[(j + 1) % n][1] - ring[j][1]), 0) >
        best.reduce((m, j) => m + Math.hypot(ring[(j + 1) % n][0] - ring[j][0], ring[(j + 1) % n][1] - ring[j][1]), 0)) best = cur;
      cur = [];
    }
  }
  let s0 = 0;
  return best.map((k) => {
    const a = ring[k], c = ring[(k + 1) % n], l = Math.hypot(c[0] - a[0], c[1] - a[1]);
    const e = { a, c, t: [(c[0] - a[0]) / l, (c[1] - a[1]) / l], n: [(c[1] - a[1]) / l, -(c[0] - a[0]) / l], s0, l };
    s0 += l;
    return e;
  });
}

/** A flat picture laid on a run of walls (bending round any corners), centred at sc along it: w wide over y0..y1. */
function decal(Mx, run, sc, w, y0, y1, o) {
  const lo = sc - w / 2, hi = sc + w / 2;
  for (const e of run) {
    const a = Math.max(lo, e.s0), b = Math.min(hi, e.s0 + e.l);
    if (b <= a + 1e-3) continue;
    const P = (s, y) => [e.a[0] + e.t[0] * (s - e.s0) + e.n[0] * o, y, e.a[1] + e.t[1] * (s - e.s0) + e.n[1] * o];
    const U = (s) => (hi - s) / w; // the run goes right to left as you face the wall
    Mx.poly([P(a, y0), P(b, y0), P(b, y1), P(a, y1)], [e.n[0], 0, e.n[1]], [1, 1, 1], [[U(a), 0], [U(b), 0], [U(b), 1], [U(a), 1]]);
  }
}

/**
 * Collegiate Gothic leaded lights in a limestone frame: one light per tile across, a pointed cusped head, small
 * rectangular leaded panes and a stone transom. Dark parts read as glass (see glassTexMaterial).
 */
function traceryCanvas() {
  const W = 128, H = 512;
  const c = document.createElement('canvas');
  c.width = W;
  c.height = H;
  const g = c.getContext('2d');
  g.fillStyle = '#d6ccb5';
  g.fillRect(0, 0, W, H);
  // the light: a pointed head over a tall opening
  const x0 = 16, x1 = W - 16, top = 30, spring = 92, bot = H - 14;
  const light = (y0, y1, head) => {
    g.beginPath();
    g.moveTo(x0, y1);
    g.lineTo(x0, head ? y0 + (spring - top) : y0);
    if (head) {
      g.quadraticCurveTo(x0, y0 + 6, W / 2, y0);
      g.quadraticCurveTo(x1, y0 + 6, x1, y0 + (spring - top));
    } else g.lineTo(x1, y0);
    g.lineTo(x1, y1);
    g.closePath();
  };
  const glass = g.createLinearGradient(0, 0, W, H);
  glass.addColorStop(0, '#46565c');
  glass.addColorStop(0.5, '#27323a');
  glass.addColorStop(1, '#1d262c');
  const tr = 300; // the transom
  light(top, tr - 6, true);
  g.fillStyle = glass;
  g.fill();
  light(tr + 10, bot, false);
  g.fill();
  // leading: small panes
  g.strokeStyle = 'rgba(120, 128, 126, 0.55)';
  g.lineWidth = 2;
  g.save();
  light(top, tr - 6, true);
  g.clip();
  for (let y = top + 40; y < tr; y += 26) g.strokeRect(x0, y, x1 - x0, 0.01);
  g.beginPath();
  g.moveTo(W / 2, top);
  g.lineTo(W / 2, tr);
  g.stroke();
  g.restore();
  g.save();
  light(tr + 10, bot, false);
  g.clip();
  for (let y = tr + 36; y < bot; y += 26) g.strokeRect(x0, y, x1 - x0, 0.01);
  g.beginPath();
  g.moveTo(W / 2, tr);
  g.lineTo(W / 2, bot);
  g.stroke();
  g.restore();
  // a cusp in the head, and a soft shadow down the reveal
  g.strokeStyle = '#d6ccb5';
  g.lineWidth = 5;
  g.beginPath();
  g.arc(W / 2, top + 42, 18, Math.PI * 1.05, Math.PI * 1.95);
  g.stroke();
  g.fillStyle = 'rgba(60, 50, 38, 0.25)';
  g.fillRect(x0, top + 20, 6, bot - top - 20);
  g.fillRect(x0 - 16, 0, 4, H);
  return c;
}

/** Blind tracery carved in limestone: a row of cusped pointed panels under quatrefoils, between mouldings. */
function carvingCanvas() {
  const W = 256, H = 128;
  const c = document.createElement('canvas');
  c.width = W;
  c.height = H;
  const g = c.getContext('2d');
  g.fillStyle = '#d8cfb9';
  g.fillRect(0, 0, W, H);
  const shade = 'rgba(70, 58, 42, 0.42)', lit = 'rgba(255, 250, 238, 0.55)';
  // mouldings top and bottom
  for (const [y, h] of [[0, 10], [H - 12, 12]]) {
    g.fillStyle = shade;
    g.fillRect(0, y + h - 3, W, 3);
    g.fillStyle = lit;
    g.fillRect(0, y, W, 2);
  }
  for (let k = 0; k < 4; k++) {
    const cx = k * 64 + 32;
    // a pointed panel
    g.beginPath();
    g.moveTo(cx - 22, H - 18);
    g.lineTo(cx - 22, 62);
    g.quadraticCurveTo(cx - 22, 40, cx, 34);
    g.quadraticCurveTo(cx + 22, 40, cx + 22, 62);
    g.lineTo(cx + 22, H - 18);
    g.closePath();
    g.fillStyle = shade;
    g.fill();
    g.strokeStyle = lit;
    g.lineWidth = 2;
    g.stroke();
    // a quatrefoil between the panels' heads
    const qx = cx + 32, qy = 22;
    g.fillStyle = shade;
    for (const [dx, dy] of [[0, -6], [6, 0], [0, 6], [-6, 0]]) {
      g.beginPath();
      g.arc(qx + dx, qy + dy, 5.5, 0, Math.PI * 2);
      g.fill();
    }
  }
  return c;
}

const VDIR = { 'u+': [1, 0], 'u-': [-1, 0], 'v+': [0, 1], 'v-': [0, -1] };

/** A wall of a building given in its frame: the point (u, v) on it and which way it faces (u+, u-, v+, v-). */
function wallAt(F, u, v, face) {
  const d = VDIR[face];
  const p = F.toW(u, v), q = F.toW(u + d[0], v + d[1]), r = F.toW(u + d[1], v + d[0]);
  const n = [q[0] - p[0], q[1] - p[1]], t = [r[0] - p[0], r[1] - p[1]];
  return { p, n, t };
}

/**
 * Carved stonework laid on a building that isn't cut into blocks (facades.js `ornaments`, in the building's frame):
 * - frontispiece: a limestone panel standing proud of a wall, stacked from `from` up with carved bands and tall
 *   traceried windows (University Hall's tower over the archway);
 * - band: a carved band (the parapet over a porch);
 * - window: a traceried window in a limestone surround;
 * - dormers: wall dormers, stone gables rising through the eaves with a window and a little slate roof behind;
 * - chimney: a tall stone stack with a cap;
 * - bayStacks: on every wall facing ±v that is between `min` and `max` long and at least `out` from the axis (the
 *   fronts of a sawtooth of projecting bays, McKay Hall), a column of glass `w` wide with a grey panel at each
 *   floor, and a copper roof sloping back from the top of the wall.
 */
/**
 * The McMaster Nuclear Reactor (1959): a tall twelve-sided drum of pale concrete under a heavy coping, its faces split
 * by fine joints, standing on a lower podium ringed with horizontal grooves; a low dome on top, a ladder in a safety
 * cage up the side from a small entrance block, and a downpipe. From photos (the map's own shape is hidden, `hide`).
 */
function reactor(M, b, o, base, hf) {
  const ring = toPts(b.o);
  let cx = 0, cz = 0;
  for (const [x, z] of ring) (cx += x), (cz += z);
  cx /= ring.length;
  cz /= ring.length;
  const rp = ring.reduce((s, [x, z]) => s + Math.hypot(x - cx, z - cz), 0) / ring.length;
  const N = o.sides ?? 12, R = o.r ?? 12.3, H = base + o.h, yP = base + (o.podium ?? 4.3);
  const wall = hexToLinear(o.c ?? 0xdcd8cc), pod = hexToLinear(o.podiumC ?? 0xd3cfc3), cope = hexToLinear(0xe6e3da), groove = hexToLinear(0xa9a59b);
  const a0 = o.turn ?? 0;
  const gon = (r, n = N, off = 0) => Array.from({ length: n }, (_, k) => {
    const a = a0 + off + (k / n) * Math.PI * 2;
    return [cx + Math.cos(a) * r, cz + Math.sin(a) * r];
  });
  const low = Math.min(...ring.map(([x, z]) => hf.sample(x, z))) - 0.3;
  // the podium and its grooves
  const PN = 24;
  M.concrete.prism(gon(rp, PN, 0.13), low, yP, { c: pod, capC: scale(pod, 0.85) });
  for (let y = base + 0.9; y < yP - 0.4; y += 0.85) M.concrete.prism(gon(rp + 0.03, PN, 0.13), y, y + 0.06, { c: groove, top: false });
  M.concrete.prism(gon(rp + 0.12, PN, 0.13), yP - 0.05, yP + 0.25, { c: cope, bottom: true });
  // the drum: faces, fine vertical joints, a line under the coping, the coping, and the dome
  const yC = H - 0.95;
  M.concrete.prism(gon(R), yP, yC, { c: wall, top: false });
  const g = gon(R);
  for (let k = 0; k < N; k++) {
    const p = g[k], q = g[(k + 1) % N];
    for (const t of [1 / 3, 2 / 3]) {
      const x = p[0] + (q[0] - p[0]) * t, z = p[1] + (q[1] - p[1]) * t, nx = x - cx, nz = z - cz, l = Math.hypot(nx, nz);
      const tx = (q[0] - p[0]) / Math.hypot(q[0] - p[0], q[1] - p[1]), tz = (q[1] - p[1]) / Math.hypot(q[0] - p[0], q[1] - p[1]);
      const o0 = [x - tx * 0.04, z - tz * 0.04], o1 = [x + tx * 0.04, z + tz * 0.04];
      const out = (pt, d) => [pt[0] + (nx / l) * d, pt[1] + (nz / l) * d];
      M.concrete.prism([o0, o1, out(o1, 0.02), out(o0, 0.02)], yP + 0.2, yC - 0.1, { c: scale(wall, 0.86), top: false });
    }
  }
  M.concrete.prism(gon(R + 0.05), yC - 0.75, yC - 0.65, { c: scale(wall, 0.84), top: false });
  M.concrete.prism(gon(R + 0.5), yC, H, { c: cope, capC: scale(cope, 0.9), bottom: true });
  const top = gon(R + 0.1);
  for (let k = 0; k < N; k++) {
    const p = top[k], q = top[(k + 1) % N];
    const P = [[p[0], H, p[1]], [q[0], H, q[1]], [cx, H + (o.dome ?? 1.6), cz]];
    const nrm = cross(sub(P[1], P[0]), sub(P[2], P[0])), l = Math.hypot(...nrm);
    M.concrete.poly(P, nrm[1] < 0 ? nrm.map((v) => -v / l) : nrm.map((v) => v / l), scale(cope, 0.93));
  }
  // the entrance block by the ladder, facing `door` (radians round from +x)
  const ad = o.door ?? 0, dx = Math.cos(ad), dz = Math.sin(ad), tx = -dz, tz = dx;
  const P2 = (s, r) => [cx + dx * r + tx * s, cz + dz * r + tz * s];
  const box = (s0, s1, r0, r1) => [P2(s0, r0), P2(s1, r0), P2(s1, r1), P2(s0, r1)];
  const yB = yP + 2.6;
  M.concrete.prism(box(-2.2, 2.2, R - 0.6, R + 2.2), yP - 0.1, yB, { c: wall, capC: scale(wall, 0.9) });
  M.concrete.prism(box(-2.35, 2.35, R - 0.6, R + 2.4), yB, yB + 0.35, { c: cope, bottom: true });
  // the ladder and its cage, from the block's roof to the coping
  const lad = hexToLinear(0xf0f0ee), ls = 1.1, lr = R + 0.25;
  for (const s of [ls - 0.25, ls + 0.25]) M.metal.prism(box(s - 0.03, s + 0.03, lr, lr + 0.06), yB + 0.3, H + 1.1, { c: lad });
  for (let y = yB + 0.6; y < H; y += 0.3) M.metal.prism(box(ls - 0.25, ls + 0.25, lr + 0.01, lr + 0.04), y, y + 0.03, { c: lad });
  for (let y = yB + 2.4; y < H + 1; y += 0.9) {
    for (const [s0, s1, r0, r1] of [[ls - 0.4, ls + 0.4, lr + 0.75, lr + 0.79], [ls - 0.4, ls - 0.36, lr, lr + 0.79], [ls + 0.36, ls + 0.4, lr, lr + 0.79]])
      M.metal.prism(box(s0, s1, r0, r1), y, y + 0.05, { c: lad });
  }
  for (const s of [ls - 0.38, ls, ls + 0.38]) M.metal.prism(box(s - 0.02, s + 0.02, lr + 0.76, lr + 0.8), yB + 2.4, H + 1.05, { c: lad, top: false });
  // a downpipe from the coping, a third of the way round
  const ap = ad - 0.55, px = cx + Math.cos(ap) * (R + 0.12), pz = cz + Math.sin(ap) * (R + 0.12);
  M.metal.cylinder(px, pz, 0.07, yP, yC, hexToLinear(0xc9cbca), { seg: 6 });
}

function ornaments(M, F, b, f, base, hf, parts = [], doors = []) {
  const stone = hexToLinear(f.c ?? 0x7f7465), trim = hexToLinear(f.t ?? 0xd2c9b4), slate = hexToLinear(f.slate ?? 0x5d686b);
  const lightsQuad = (ws, s0, s1, y0, y1, o, lights) => {
    M.tracery.poly([ws.P3(s0, o, y0), ws.P3(s1, o, y0), ws.P3(s1, o, y1), ws.P3(s0, o, y1)], ws.N, [1, 1, 1], [[0, 0], [lights, 0], [lights, 1], [0, 1]]);
  };
  const carveQuad = (ws, s0, s1, y0, y1, o) => {
    const rep = Math.max(1, Math.round((s1 - s0) / 2.4));
    M.carving.poly([ws.P3(s0, o, y0), ws.P3(s1, o, y0), ws.P3(s1, o, y1), ws.P3(s0, o, y1)], ws.N, [1, 1, 1], [[0, 0], [rep, 0], [rep, 1], [0, 1]]);
  };
  const ledge = (ws, s0, s1, y, o0, o1) => M.concrete.prism(ws.box(s0, s1, o0, o1), y, y + 0.16, { c: trim, bottom: true });

  for (const o of f.ornaments || []) {
    const ws = o.face && o.u != null ? wallSpace(wallAt(F, o.u, o.v, o.face)) : null;
    if (o.kind === 'frontispiece') {
      const hw = o.w / 2, d = o.d ?? 0.3, mw = o.margin ?? 0.55;
      let y = base + o.from;
      const top = y + o.stack.reduce((s, k) => s + (k.band ?? k.win), 0);
      M.concrete.prism(ws.box(-hw, hw, 0, d), y, top, { c: trim });
      for (const k of o.stack) {
        if (k.band) {
          carveQuad(ws, -hw, hw, y, y + k.band, d + 0.012);
          ledge(ws, -hw - 0.1, hw + 0.1, y + k.band - 0.16, 0, d + 0.14);
          y += k.band;
        } else {
          lightsQuad(ws, -hw + mw, hw - mw, y + 0.1, y + k.win - 0.1, d + 0.012, k.lights ?? 3);
          y += k.win;
        }
      }
      // a moulded cap at the top
      M.concrete.prism(ws.box(-hw - 0.12, hw + 0.12, 0, d + 0.16), top, top + 0.22, { c: trim, bottom: true });
    } else if (o.kind === 'band') {
      const hw = o.w / 2, d = o.d ?? 0.12, y0 = base + o.y0, y1 = base + o.y1;
      M.concrete.prism(ws.box(-hw, hw, 0, d), y0, y1, { c: trim, bottom: true });
      carveQuad(ws, -hw, hw, y0, y1 - 0.16, d + 0.012);
      ledge(ws, -hw - 0.08, hw + 0.08, y1 - 0.16, 0, d + 0.12);
    } else if (o.kind === 'window') {
      const hw = o.w / 2, y0 = base + o.y0, y1 = base + o.y1, d = o.d ?? 0.14;
      M.concrete.prism(ws.box(-hw - 0.22, hw + 0.22, 0, d), y0 - 0.25, y1 + 0.25, { c: trim });
      lightsQuad(ws, -hw, hw, y0, y1, d + 0.012, o.lights ?? 3);
      ledge(ws, -hw - 0.35, hw + 0.35, y0 - 0.4, 0, d + 0.12);
    } else if (o.kind === 'dormers') {
      for (const u of o.at) {
        const W = wallSpace(wallAt(F, u, o.v, o.face));
        const hw = o.w / 2, y0 = base + o.y, yw = y0 + (o.wall ?? 1.9), ya = yw + (o.gable ?? 1.9), dep = o.depth ?? 2.2;
        // the gable front, a touch proud of the wall below
        M.plain.poly([W.P3(-hw, 0.08, y0 - 0.6), W.P3(hw, 0.08, y0 - 0.6), W.P3(hw, 0.08, yw), W.P3(0, 0.08, ya), W.P3(-hw, 0.08, yw)], W.N, stone);
        for (const sg of [-1, 1]) {
          M.plain.poly([W.P3(sg * hw, 0.08, y0 - 0.6), W.P3(sg * hw, -dep, y0 - 0.6), W.P3(sg * hw, -dep, yw), W.P3(sg * hw, 0.08, yw)], sg > 0 ? W.T : W.Tm, stone);
          // the little roof behind the gable, and a stone coping up the rake
          const e0 = W.P3(sg * (hw + 0.12), 0.02, yw - 0.1), e1 = W.P3(sg * (hw + 0.12), -dep, yw - 0.1), r0 = W.P3(0, 0.02, ya), r1 = W.P3(0, -dep, ya);
          const sl = Math.hypot(hw, ya - yw), up = [(W.T[0] * sg * (ya - yw)) / sl, hw / sl, (W.T[2] * sg * (ya - yw)) / sl];
          M.plain.poly([e0, e1, r1, r0], up, slate);
          const c0 = W.P3(sg * (hw + 0.1), 0.24, yw - 0.05), c1 = W.P3(0, 0.24, ya + 0.12);
          M.plain.poly([c0, c1, [c1[0], c1[1] + 0.2, c1[2]], [c0[0], c0[1] + 0.2, c0[2]]], W.N, trim);
        }
        M.concrete.prism(W.box(-0.13, 0.13, 0.02, 0.3), ya, ya + 0.65, { c: trim });
        lightsQuad(W, -hw + 0.55, hw - 0.55, y0 + 0.15, yw + 0.35, 0.1, 2);
      }
    } else if (o.kind === 'bayStacks') {
      const ring = toPts(b.o), top = base + b.h, panel = hexToLinear(o.panel ?? 0x5b5f62), roofC = hexToLinear(o.roof ?? 0x5d9286);
      for (let k = 0; k < ring.length; k++) {
        const a = ring[k], c = ring[(k + 1) % ring.length], l = Math.hypot(c[0] - a[0], c[1] - a[1]);
        if (l < o.min || l > o.max) continue;
        const t = [(c[0] - a[0]) / l, (c[1] - a[1]) / l], mid = [(a[0] + c[0]) / 2, (a[1] + c[1]) / 2];
        let n = [t[1], -t[0]];
        if (pointInFlatRing(mid[0] + n[0] * 0.5, mid[1] + n[1] * 0.5, b.o)) n = [-n[0], -n[1]];
        const mL = F.toL(...mid), nL = F.toL(mid[0] + n[0], mid[1] + n[1]);
        if (Math.abs(nL[1] - mL[1]) < 0.9 || Math.abs(mL[1]) < o.out) continue;
        const ws = wallSpace({ p: mid, t, n }), hw = o.w / 2, y0 = base + (o.from ?? 0.5), y1 = top - (o.top ?? 1.0);
        pane(M, ws, -hw, hw, y0, y1, 0.05, [0.78, 0.86, 0.9]);
        // a grey panel under each floor's windows, and a light frame round the stack
        for (let y = base + o.floor; y < y1 - 1; y += o.floor) M.concrete.prism(ws.box(-hw, hw, 0, 0.16), y - 0.35, y + 0.45, { c: panel, bottom: true });
        for (const [s0, s1, a0, a1] of [[-hw - 0.16, -hw, y0, y1 + 0.16], [hw, hw + 0.16, y0, y1 + 0.16], [-hw, hw, y1, y1 + 0.16]])
          M.concrete.prism(ws.box(s0, s1, 0, 0.2), a0, a1, { c: trim, bottom: true });
        // the copper roof over the bay: a slope back from the wall head, closed at the ends
        const r = o.rise ?? 1.6, d = o.depth ?? 2.4, e = l / 2;
        const p0 = ws.P3(-e, 0.3, top), p1 = ws.P3(e, 0.3, top), p2 = ws.P3(e, -d, top + r), p3 = ws.P3(-e, -d, top + r);
        const sl = Math.hypot(r, d + 0.3), up = [(n[0] * r) / sl, (d + 0.3) / sl, (n[1] * r) / sl];
        M.plain.poly([p0, p1, p2, p3], up, roofC);
        M.plain.poly([p0, p3, ws.P3(-e, -d, top)], ws.Tm, roofC);
        M.plain.poly([p1, ws.P3(e, -d, top), p2], ws.T, roofC);
      }
    } else if (o.kind === 'chimney') {
      const P = (du, dv) => F.toW(o.u + du, o.v + dv), hu = o.w / 2, hv = (o.d ?? o.w) / 2;
      M.plain.prism([P(-hu, -hv), P(hu, -hv), P(hu, hv), P(-hu, hv)], base + o.y0, base + o.y1, { c: stone, capC: scale(stone, 0.4) });
      M.concrete.prism([P(-hu - 0.15, -hv - 0.15), P(hu + 0.15, -hv - 0.15), P(hu + 0.15, hv + 0.15), P(-hu - 0.15, hv + 0.15)], base + o.y1 - 0.5, base + o.y1 - 0.25, { c: trim, bottom: true });
      M.concrete.prism([P(-hu + 0.12, -hv + 0.12), P(hu - 0.12, -hv + 0.12), P(hu - 0.12, hv - 0.12), P(-hu + 0.12, hv - 0.12)], base + o.y1, base + o.y1 + 0.35, { c: trim });
    } else if (o.kind === 'tunnel') {
      // the inside of a walk-through passage: white ceiling and lamps; a shop front; a soffit over the way in
      const CEIL = hexToLinear(0xd4d1c8), LAMP = [3.2, 2.6, 1.7], PANEL = hexToLinear(0xa9a69e);
      for (const p of f.passages || []) {
        const [hw, h] = p, pts = [];
        for (let k = 5; k + 1 < p.length; k += 2) pts.push([p[k], p[k + 1]]);
        for (let k = 0; k < pts.length - 1; k++) {
          const A = pts[k], B = pts[k + 1], L = Math.hypot(B[0] - A[0], B[1] - A[1]), d = [(B[0] - A[0]) / L, (B[1] - A[1]) / L], n = [-d[1], d[0]];
          const at = (s, x) => [A[0] + d[0] * s + n[0] * x, A[1] + d[1] * s + n[1] * x];
          const steps = Math.max(1, Math.ceil(L / 2));
          for (let j = 0; j < steps; j++) {
            const s0 = (L * j) / steps, s1 = (L * (j + 1)) / steps, m = at((s0 + s1) / 2, 0);
            const y = hf.sample(m[0], m[1]) + h - 0.05;
            M.plain.poly([at(s0, -hw), at(s1, -hw), at(s1, hw), at(s0, hw)].map(([x, z]) => [x, y, z]), [0, -1, 0], CEIL);
          }
          // a lamp down the middle every 5 m, and an access panel now and then
          for (let s = 2.5; s < L - 0.5; s += 5) {
            const c = at(s, 0), y = hf.sample(c[0], c[1]) + h - 0.06;
            M.plain.prism([at(s - 0.3, -0.3), at(s + 0.3, -0.3), at(s + 0.3, 0.3), at(s - 0.3, 0.3)], y - 0.05, y, { c: LAMP, top: false, bottom: true });
            if (hw > 3) {
              const q = (x0, x1, s0, s1) => [at(s0, x0), at(s1, x0), at(s1, x1), at(s0, x1)];
              M.plain.poly(q(1.2, 2.3, s + 1, s + 1.9).map(([x, z]) => [x, y - 0.005, z]), [0, -1, 0], PANEL);
            }
          }
          // wall lamps, warm, alternating sides
          for (let s = 4, side = 1; s < L - 1; s += 7, side = -side) {
            const c = at(s, side * (hw - 0.08)), y = hf.sample(c[0], c[1]) + 2.6;
            M.plain.prism([at(s - 0.13, side * (hw - 0.16)), at(s + 0.13, side * (hw - 0.16)), at(s + 0.13, side * (hw - 0.01)), at(s - 0.13, side * (hw - 0.01))], y, y + 0.22, { c: [2.6, 1.7, 0.9], bottom: true });
          }
        }
      }
      if (o.centro) {
        // the Centro doors: a glass shop front across the end of the way in, with its red sign above
        const [x, z] = o.centro, y = hf.sample(x, z), W = 2.9;
        M.curtain.prism([[x, z - W], [x + 0.08, z - W], [x + 0.08, z + W], [x, z + W]], y, y + 2.55, { top: false, lattice: true });
        M.plain.prism([[x, z - W - 0.1], [x + 0.12, z - W - 0.1], [x + 0.12, z + W + 0.1], [x, z + W + 0.1]], y + 2.55, y + 3.3, { c: hexToLinear(0x8c1d2c), bottom: true });
        M.plain.prism([[x + 0.12, z - 1.1], [x + 0.15, z - 1.1], [x + 0.15, z + 1.1], [x + 0.12, z + 1.1]], y + 2.78, y + 3.08, { c: [2.2, 2.2, 2.2], top: false });
        for (const s of [-W, -W / 3, W / 3, W]) M.metal.prism([[x + 0.02, z + s - 0.05], [x + 0.11, z + s - 0.05], [x + 0.11, z + s + 0.05], [x + 0.02, z + s + 0.05]], y, y + 2.55, { c: hexToLinear(0x2a2c2e), top: false });
      }
      if (o.mouth) {
        // the upper floors stand out over the way in on a white soffit; three concrete planters out front
        const [x, z] = o.mouth, y = hf.sample(x + 2, z);
        M.concrete.prism([[x + 1.2, z - 12], [x + 1.2, z + 7], [x - 0.3, z + 7], [x - 0.3, z - 12]], y + 3.4, y + 3.75, { c: hexToLinear(0xdedbd3), bottom: true });
        for (const dz of [-3.2, 0, 3.2]) {
          const px = x + 4.5, pz = z + dz, py = hf.sample(px, pz);
          M.concrete.cylinder(px, pz, 0.55, py, py + 0.7, hexToLinear(0xb8b3a9), { seg: 12, cap: hexToLinear(0x4a3a2c) });
          M.plain.cylinder(px, pz, 0.42, py + 0.7, py + 1.0, hexToLinear(0x4f7a32), { seg: 10, cap: hexToLinear(0xb8364a) });
        }
      }
    } else if (o.kind === 'curtain') {
      // a wall of glass over runs of the outline (vertex i to vertex j), standing just proud of the wall, full height,
      // with mullions, a transom at each floor and a thin metal brow on top
      const ring = toPts(b.o), n = ring.length, top = base + b.h - 0.3, MUL = hexToLinear(0xc9cdcf);
      for (const [i0, i1] of o.edges) {
        for (let k = i0; k !== i1; k = (k + 1) % n) {
          const a = ring[k], c = ring[(k + 1) % n], l = Math.hypot(c[0] - a[0], c[1] - a[1]);
          if (l < 0.3) continue;
          const t = [(c[0] - a[0]) / l, (c[1] - a[1]) / l], mid = [(a[0] + c[0]) / 2, (a[1] + c[1]) / 2];
          let nn = [t[1], -t[0]];
          if (pointInFlatRing(mid[0] + nn[0] * 0.5, mid[1] + nn[1] * 0.5, b.o)) nn = [-nn[0], -nn[1]];
          const ws2 = wallSpace({ p: mid, t, n: nn }), hw = l / 2 + 0.06, y0 = Math.min(hf.sample(a[0], a[1]), hf.sample(c[0], c[1])) - 0.2;
          pane(M, ws2, -hw, hw, y0 + 0.2, top, 0.12, o.tint ?? [0.6, 0.8, 0.82]);
          for (let s = -hw; s <= hw + 0.01; s += l / Math.max(1, Math.round(l / 1.6))) M.metal.prism(ws2.box(s - 0.05, s + 0.05, 0.1, 0.26), y0, top, { c: MUL, top: false });
          for (let y = base + o.floor; y < top - 0.5; y += o.floor) M.metal.prism(ws2.box(-hw, hw, 0.1, 0.3), y, y + 0.12, { c: MUL, bottom: true });
          M.metal.prism(ws2.box(-hw - 0.1, hw + 0.1, -0.2, o.brow ?? 1.2), top, top + 0.45, { c: MUL, bottom: true });
        }
      }
    } else if (o.kind === 'reactor') {
      reactor(M, b, o, base, hf);
    } else if (o.kind === 'pavilion') {
      // an entrance pavilion of dressed stone standing out from the wall and up past it: pilasters, two tiers of glass
      // with carved panels between them, an entablature and a plain attic over it (the ITB's front doors)
      const hw = o.w / 2, d = o.d ?? 0.7, H = base + o.h, pc = hexToLinear(o.c ?? f.c), dark = scale(pc, 0.86);
      const yE = base + (o.ent ?? o.h - 3.4); // the entablature over the pilasters
      M.concrete.prism(ws.box(-hw, hw, -0.4, d), base - 0.4, H, { c: pc, capC: scale(pc, 0.9) });
      M.concrete.prism(ws.box(-hw - 0.15, hw + 0.15, -0.4, d + 0.15), H, H + 0.3, { c: trim, bottom: true });
      const n = o.pilasters ?? 4, pw = o.pw ?? 1.25, inner = o.inner ?? 0.24;
      const at = n === 4 ? [-hw + pw / 2, -o.w * inner, o.w * inner, hw - pw / 2] : Array.from({ length: n }, (_, k) => -hw + pw / 2 + (k * (o.w - pw)) / (n - 1));
      for (const s of at) M.concrete.prism(ws.box(s - pw / 2, s + pw / 2, d, d + 0.35), base - 0.2, yE, { c: dark, top: false });
      M.concrete.prism(ws.box(-hw - 0.1, hw + 0.1, d, d + 0.5), yE, yE + 0.55, { c: trim, bottom: true });
      // glass between the pilasters, carved stone panels between the tiers
      const tint = o.tint ?? [0.72, 0.96, 1.02];
      for (let k = 0; k + 1 < at.length; k++) {
        const s0 = at[k] + pw / 2 + 0.3, s1 = at[k + 1] - pw / 2 - 0.3;
        if (s1 - s0 < 0.8) continue;
        pane(M, ws, s0, s1, base + 0.05, base + 3.3, d + 0.02, tint);
        carveQuad(ws, s0 - 0.15, s1 + 0.15, base + 3.6, base + 4.7, d + 0.02);
        pane(M, ws, s0, s1, base + 4.95, base + 8.1, d + 0.02, tint);
      }
    } else if (o.kind === 'strips') {
      // at both ends of every long wall, a column of windows over grey panels set into the brick (the West Quad)
      // a building of several parts (a podium with towers on it): each wall of each part, up to that part's own roof,
      // and from the roof of any lower part in front of it
      const panel = hexToLinear(o.panel ?? 0x8e9391);
      const P = parts.length ? parts : [b];
      for (const q of P) {
      const ring = toPts(q.o), top = base + q.h - (o.top ?? 0.7);
      for (let k = 0; k < ring.length; k++) {
        const a = ring[k], c = ring[(k + 1) % ring.length], l = Math.hypot(c[0] - a[0], c[1] - a[1]);
        if (l < o.min) continue;
        const t = [(c[0] - a[0]) / l, (c[1] - a[1]) / l], mid = [(a[0] + c[0]) / 2, (a[1] + c[1]) / 2];
        let nn = [t[1], -t[0]];
        if (pointInFlatRing(mid[0] + nn[0] * 0.5, mid[1] + nn[1] * 0.5, q.o)) nn = [-nn[0], -nn[1]];
        const ox = mid[0] + nn[0] * 0.6, oz = mid[1] + nn[1] * 0.6;
        const front = Math.max(0, ...P.filter((r) => r !== q && pointInFlatRing(ox, oz, r.o)).map((r) => r.h));
        if (front > q.h - 3) continue;
        const from0 = Math.max(o.from ?? 0.4, front + 0.4);
        const ws2 = wallSpace({ p: mid, t, n: nn }), hw = o.w / 2;
        // at both ends of the wall, or (every) evenly along it
        const room = l / 2 - (o.inset ?? 0.9) - hw;
        const at = o.every
          ? ((n) => Array.from({ length: n }, (_, k) => (n === 1 ? 0 : -room + (2 * room * k) / (n - 1))))(room > 0 ? Math.max(1, Math.round((2 * room) / o.every) + 1) : 1)
          : (l < o.min * 1.8 ? [o.side ?? 1] : [-1, 1]).map((sg) => sg * room);
        // where along this wall the doors and archways are (a bay over one starts above it)
        const gaps = [];
        for (const d of doors) {
          const rx = d[0] - mid[0], rz = d[1] - mid[1];
          if (Math.abs(rx * nn[0] + rz * nn[1]) < 2) gaps.push([rx * t[0] + rz * t[1], 1.2, 4.4]);
        }
        for (const P of (f.passages || b.ps || []).filter((p) => p[3] || p[4])) {
          for (let j = 5; j + 3 < P.length; j += 2) {
            const p0 = [P[j], P[j + 1]], p1 = [P[j + 2], P[j + 3]], ex = p1[0] - p0[0], ez = p1[1] - p0[1];
            const den = (c[0] - a[0]) * ez - (c[1] - a[1]) * ex;
            if (Math.abs(den) < 1e-9) continue;
            const qx = p0[0] - a[0], qz = p0[1] - a[1], u = (qx * ez - qz * ex) / den, v = (qx * (c[1] - a[1]) - qz * (c[0] - a[0])) / den;
            if (u > -0.05 && u < 1.05 && v > -0.3 && v < 1.3) gaps.push([u * l - l / 2, P[0] + 0.3, P[1] + 1.0]);
          }
        }
        for (const s of at) {
          const from = gaps.reduce((m, [g, w, h]) => (Math.abs(g - s) < hw + w ? Math.max(m, h) : m), from0);
          M.concrete.prism(ws2.box(s - hw, s + hw, 0, 0.06), base + from, top, { c: panel });
          // with fins: precast fins standing out the full height, splitting the bay into narrow windows (the 1960s towers)
          const nf = o.fins ?? 1, fw = (2 * hw) / nf;
          if (o.fins) for (let i = 0; i <= nf; i++) {
            const x = s - hw + i * fw, e = i === 0 || i === nf ? 0.16 : 0.08;
            M.concrete.prism(ws2.box(x - e, x + e, 0.06, o.finD ?? 0.4), base + from, top + 0.15, { c: hexToLinear(o.finC ?? o.panel), bottom: true });
          }
          for (let y = base + o.floor * 0.3 + Math.ceil(Math.max(0, from - 0.5) / o.floor) * o.floor; y + 1.4 < top; y += o.floor)
            for (let i = 0; i < nf; i++) pane(M, ws2, s - hw + i * fw + (o.fins ? 0.12 : 0.18), s - hw + (i + 1) * fw - (o.fins ? 0.12 : 0.18), y, y + (o.win ?? 1.45), 0.075, o.glass ?? [0.62, 0.68, 0.72]);
        }
      }
      }
    }
  }
}

function blockDetails(M, F, b, f, base, hf, solids, groundUnder) {
  const groundAt = (q) => hf.sample(q[0], q[1]);
  const byId = new Map(b.blocks.map((k) => [k.id, k]));
  const ringOf = (k) => toPts(k.o);

  // the stacks: a pod in every bay of each face, from the ground or from the roof of the lower block in front
  const S = f.screens, sb = S && byId.get(S.block);
  if (sb) {
    const ring = ringOf(sb);
    for (const face of S.faces) {
      const span = faceSpan(F, ring, face);
      if (!span) continue;
      const n = Math.max(1, Math.round((span[1] - span[0]) / S.pitch)), step = (span[1] - span[0]) / n;
      for (let k = 0; k < n; k++) {
        const hit = wallHit(F, ring, sb, face, span[0] + (k + 0.5) * step);
        if (!hit) continue;
        const q = [hit.p[0] + hit.n[0] * (S.d + 0.5), hit.p[1] + hit.n[1] * (S.d + 0.5)];
        let hb = 0;
        if (pointInFlatRing(q[0], q[1], b.o)) for (const o of b.blocks) if (o !== sb && pointInFlatRing(q[0], q[1], o.o)) hb = Math.max(hb, o.h);
        pod(M, S, hit, base, sb.h, hb > 0 ? base + hb + 0.03 : -Infinity, groundAt(q));
      }
    }
  }

  // entrances: tall glass between two pylons, bronze finials on the pylons, a bronze canopy over the door
  for (const e of f.entries || []) {
    const k = byId.get(e.block);
    const hit = k && wallHit(F, ringOf(k), k, e.face, e.at);
    if (!hit) continue;
    const ws = wallSpace(hit);
    const gw = e.glass ?? 4.6, pw = e.pylon ?? 1.5, pd = e.d ?? 0.6, rise = e.rise ?? 1.4;
    const top = base + k.h, g0 = groundAt(ws.P2(0, 1.2));
    for (const sg of [-1, 1]) {
      const sa = sg * (gw / 2), sz = sg * (gw / 2 + pw), sm = (sa + sz) / 2;
      const foot = ws.box(Math.min(sa, sz), Math.max(sa, sz), 0, pd);
      const g = groundUnder(foot) - 0.3;
      M.concrete.prism(foot, g, top + rise, { c: PYLON });
      solids.push({ foot, y0: g - 0.7, y1: top + rise });
      // a dark groove up the pylon's face, and a slim bronze finial with a cap on top
      M.metal.prism(ws.box(sm - 0.06, sm + 0.06, pd, pd + 0.03), g0 + 4.2, top - 0.6, { c: BRONZE, top: false });
      M.metal.prism(ws.box(sm - 0.24, sm + 0.24, pd / 2 - 0.24, pd / 2 + 0.24), top + rise, top + rise + 1.6, { c: BRONZE });
      M.metal.prism(ws.box(sm - 0.33, sm + 0.33, pd / 2 - 0.33, pd / 2 + 0.33), top + rise + 1.6, top + rise + 1.78, { c: BRONZE });
    }
    // glazing over the door and up the bay, in a bronze frame
    pane(M, ws, -gw / 2, gw / 2, g0 + 0.05, g0 + 3.3, 0.02);
    pane(M, ws, -gw / 2, gw / 2, g0 + 3.75, top - 1.0, 0.05);
    M.metal.prism(ws.box(-gw / 2, gw / 2, 0, 0.14), top - 1.0, top - 0.75, { c: BRONZE, bottom: true });
    M.metal.prism(ws.box(-gw / 2, gw / 2, 0, 1.8), g0 + 3.35, g0 + 3.6, { c: BRONZE, bottom: true });
  }

  // walls of glass (the stair tower's face), held in from the corners
  for (const gz of f.glazed || []) {
    const k = byId.get(gz.block);
    if (!k) continue;
    const ring = ringOf(k), span = faceSpan(F, ring, gz.face);
    const hit = span && wallHit(F, ring, k, gz.face, (span[0] + span[1]) / 2);
    if (!hit) continue;
    const ws = wallSpace(hit), inset = gz.inset ?? 0.5;
    pane(M, ws, hit.s0 + inset, hit.s1 - inset, groundAt(hit.p) + 0.4, base + k.h - 1.0, 0.05);
  }

  // tall bays of glass set into a stone wall, in a slim dark frame (at: where along the face, w: how wide)
  for (const y of f.bays || []) {
    const k = byId.get(y.block);
    const hit = k && wallHit(F, ringOf(k), k, y.face, y.at);
    if (!hit) continue;
    const ws = wallSpace(hit), hw = y.w / 2, fc = hexToLinear(y.frame ?? 0x3a3d3f);
    const y0 = groundAt(ws.P2(0, 1)) + (y.from ?? 0.6), y1 = base + k.h - (y.top ?? 1.2);
    pane(M, ws, -hw, hw, y0, y1, 0.04, y.tint ?? [0.82, 0.9, 0.92]);
    for (const [s0, s1, a0, a1] of [[-hw - 0.14, -hw, y0 - 0.14, y1 + 0.14], [hw, hw + 0.14, y0 - 0.14, y1 + 0.14], [-hw, hw, y1, y1 + 0.14], [-hw, hw, y0 - 0.14, y0]])
      M.metal.prism(ws.box(s0, s1, 0, 0.12), a0, a1, { c: fc, bottom: true });
  }

  // words cut into the stone over a door, and a shield above them
  for (const t of f.inscriptions || []) {
    const k = byId.get(t.block), run = k && faceRun(F, ringOf(k), t.face);
    if (!run?.length) continue;
    const total = run[run.length - 1].s0 + run[run.length - 1].l, sc = total / 2 + (t.at ?? 0);
    const mid = run.find((e) => sc >= e.s0 && sc <= e.s0 + e.l) || run[0];
    const g = groundAt([mid.a[0] + mid.n[0] * 2, mid.a[1] + mid.n[1] * 2]);
    if (t.text) {
      const w = t.w ?? t.h * t.text.length * 1.2;
      decal(M.letters, run, sc, w, g + t.y - t.h / 2, g + t.y + t.h / 2, 0.025);
      M.lettersText = t.text;
    }
    if (t.shield) decal(M.shield, run, sc, t.shield.w, g + t.shield.y - t.shield.h / 2, g + t.shield.y + t.shield.h / 2, 0.025);
  }

  // flat canopies over doors
  for (const c of f.canopies || []) {
    const k = byId.get(c.block);
    const hit = k && wallHit(F, ringOf(k), k, c.face, c.at);
    if (!hit) continue;
    const ws = wallSpace(hit), y = groundAt(ws.P2(0, 1)) + (c.y ?? 3.3), col = hexToLinear(c.c ?? 0x8b2c31);
    M.plain.prism(ws.box(-c.w / 2, c.w / 2, 0, c.d), y, y + 0.28, { c: col, bottom: true });
  }

  // a glazed ridge skylight on a block's roof
  for (const s of f.skylights || []) {
    const k = byId.get(s.block);
    if (!k) continue;
    const [u0, u1, v0, v1] = s.at, y0 = base + k.h + 0.05, y1 = y0 + 0.35, yr = y1 + s.h;
    const curb = [F.toW(u0, v0), F.toW(u1, v0), F.toW(u1, v1), F.toW(u0, v1)];
    M.concrete.prism(curb, y0, y1, { c: PYLON });
    const along = u1 - u0 > v1 - v0, vm = (v0 + v1) / 2, um = (u0 + u1) / 2;
    const P = (u, v, y) => { const [x, z] = F.toW(u, v); return [x, y, z]; };
    const [r0, r1] = along ? [P(u0, vm, yr), P(u1, vm, yr)] : [P(um, v0, yr), P(um, v1, yr)];
    const half = along ? (v1 - v0) / 2 : (u1 - u0) / 2, len = along ? u1 - u0 : v1 - v0;
    const slope = Math.hypot(half, s.h);
    for (const side of [0, 1]) {
      const e0 = along ? P(u0, side ? v1 : v0, y1) : P(side ? u1 : u0, v0, y1);
      const e1 = along ? P(u1, side ? v1 : v0, y1) : P(side ? u1 : u0, v1, y1);
      const mid = [(e0[0] + e1[0]) / 2 - (r0[0] + r1[0]) / 2, 0, (e0[2] + e1[2]) / 2 - (r0[2] + r1[2]) / 2];
      const ml = Math.hypot(mid[0], mid[2]) || 1;
      const nn = [((mid[0] / ml) * s.h) / slope, half / slope, ((mid[2] / ml) * s.h) / slope];
      M.curtain.poly([e0, e1, r1, r0], nn, [1, 1, 1], [[0, 0], [len / PANE_W, 0], [len / PANE_W, slope / PANE_H], [0, slope / PANE_H]]);
    }
    // the gable ends, facing out along the ridge
    for (const end of [0, 1]) {
      const a = along ? P(end ? u1 : u0, v0, y1) : P(u0, end ? v1 : v0, y1), c = along ? P(end ? u1 : u0, v1, y1) : P(u1, end ? v1 : v0, y1);
      const out = end ? 1 : -1;
      const dir = along ? [F.ux * out, 0, F.uz * out] : [-F.uz * out, 0, F.ux * out];
      M.curtain.poly([a, c, end ? r1 : r0], dir, [1, 1, 1], [[0, 0], [(2 * half) / PANE_W, 0], [half / PANE_W, s.h / PANE_H]]);
    }
    M.metal.prism(along ? [F.toW(u0, vm - 0.12), F.toW(u1, vm - 0.12), F.toW(u1, vm + 0.12), F.toW(u0, vm + 0.12)] : [F.toW(um - 0.12, v0), F.toW(um + 0.12, v0), F.toW(um + 0.12, v1), F.toW(um - 0.12, v1)], yr - 0.05, yr + 0.1, { c: BRONZE });
  }

  // boxes on the roofs: plant rooms, and a glazed lantern
  for (const x of f.boxes || []) {
    const k = byId.get(x.block);
    if (!k) continue;
    const [u0, u1, v0, v1] = x.at, y0 = base + k.h, foot = [F.toW(u0, v0), F.toW(u1, v0), F.toW(u1, v1), F.toW(u0, v1)];
    if (x.glass) {
      M.concrete.prism(foot, y0, y0 + 0.4, { c: PYLON });
      for (let q = 0; q < 4; q++) {
        const a = foot[q], c = foot[(q + 1) % 4], l = Math.hypot(c[0] - a[0], c[1] - a[1]);
        const s = Math.sign(area(foot)) || 1, nn = [(s * (c[1] - a[1])) / l, 0, (-s * (c[0] - a[0])) / l];
        M.curtain.poly([[a[0], y0 + 0.4, a[1]], [c[0], y0 + 0.4, c[1]], [c[0], y0 + x.h, c[1]], [a[0], y0 + x.h, a[1]]], nn, [1, 1, 1], [[0, 0], [l / PANE_W, 0], [l / PANE_W, (x.h - 0.4) / PANE_H], [0, (x.h - 0.4) / PANE_H]]);
      }
      M.metal.prism(foot, y0 + x.h, y0 + x.h + 0.15, { c: BRONZE });
    } else M.concrete.prism(foot, y0, y0 + x.h, { c: PYLON });
  }

  // guard rails along the outside edges of a block's roof, on the parapet
  for (const r of f.railings || []) {
    const k = byId.get(r.block);
    if (!k) continue;
    const ring = ringOf(k), y0 = base + k.h + 0.81, y1 = y0 + 1.0;
    for (let q = 0; q < ring.length; q++) {
      const a = ring[q], c = ring[(q + 1) % ring.length], dx = c[0] - a[0], dz = c[1] - a[1], l = Math.hypot(dx, dz);
      if (l < 2) continue;
      const nn = [dz / l, -dx / l], mid = [(a[0] + c[0]) / 2 + nn[0] * 0.6, (a[1] + c[1]) / 2 + nn[1] * 0.6];
      if (pointInFlatRing(mid[0], mid[1], b.o)) continue; // inside the building: an edge against a taller block
      const ws = wallSpace({ p: a, t: [dx / l, dz / l], n: nn });
      const o0 = -0.2, o1 = -0.15, np = Math.max(1, Math.round(l / 1.8));
      for (let j = 0; j <= np; j++) {
        const s = 0.3 + ((l - 0.6) * j) / np;
        M.metal.prism(ws.box(s - 0.025, s + 0.025, o0, o1), y0, y1, { c: RAIL, top: false });
      }
      for (const yy of [y1 - 0.05, y0 + 0.5]) M.metal.prism(ws.box(0.3, l - 0.3, o0 - 0.005, o1 + 0.005), yy, yy + 0.05, { c: RAIL, bottom: true });
    }
  }
}

// ------------------------------------------------------------------------------------------------ build
export function buildLandmarks(world) {
  const group = new THREE.Group();
  group.name = 'landmarks';
  const B = world.data.buildings, hf = world.hf;
  const M = { glass: new Mesher(), plain: new Mesher(), metal: new Mesher(), concrete: new Mesher(), screen: new Mesher(), seam: new Mesher(), curtain: new Mesher(), letters: new Mesher(), shield: new Mesher(), tracery: new Mesher(), carving: new Mesher() };
  const solids = []; // footprints that reach the ground, for collisions
  const groundUnder = (pts, f = Math.min) => f(...pts.map(([x, z]) => hf.sample(x, z)));
  for (const info of world.buildings) {
    const f = facadeOf(B[info.index]);
    if (!f || !(f.towers || f.stacks || f.annexes || f.lattice || f.blocks || f.ornaments)) continue;
    const b = B[info.index], F = buildingFrame(b.o);
    if (!F) continue;
    healthSciences(M, F, b, f, info.base, solids, groundUnder);
    if (b.blocks) blockDetails(M, F, b, f, info.base, hf, solids, groundUnder);
    if (f.ornaments) ornaments(M, F, b, f, info.base, hf, B.filter((q) => q.p === info.index && !q.hp), (world.data?.entrances || []).filter((e) => e[5] === info.index));
  }

  const dom = typeof document !== 'undefined'; // the textures are drawn on canvases (not in the Node tests)
  const glassMat = dom ? glassTexMaterial(latticeCanvas(), 0.25) : new THREE.MeshStandardMaterial({ color: 0x5b6b70 });
  const curtainMat = dom ? glassTexMaterial(paneCanvas(), 1) : new THREE.MeshStandardMaterial({ color: 0x3a4744 });
  const screenMat = dom ? screenMaterial() : new THREE.MeshStandardMaterial({ vertexColors: true });
  const seamMat = dom ? seamMaterial() : new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.42, metalness: 0.55 });
  const plainMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.62, metalness: 0.05 });
  const metalMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.38, metalness: 0.55 });
  const concreteMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.9, metalness: 0 });
  const meshes = [M.glass.mesh(glassMat), M.plain.mesh(plainMat), M.metal.mesh(metalMat), M.concrete.mesh(concreteMat), M.screen.mesh(screenMat), M.seam.mesh(seamMat), M.curtain.mesh(curtainMat)];
  for (const m of meshes) if (m) group.add(m);
  if (dom) {
    const tracery = M.tracery.mesh(glassTexMaterial(traceryCanvas(), 1));
    const carvingTex = new THREE.CanvasTexture(carvingCanvas());
    carvingTex.wrapS = THREE.RepeatWrapping;
    carvingTex.colorSpace = THREE.SRGBColorSpace;
    carvingTex.anisotropy = 4;
    const carving = M.carving.mesh(new THREE.MeshStandardMaterial({ map: carvingTex, roughness: 0.9, metalness: 0 }));
    for (const m of [tracery, carving]) if (m) group.add(m);
  }
  if (dom) for (const [Mx, canvas] of [[M.letters, M.lettersText && lettersCanvas(M.lettersText)], [M.shield, shieldCanvas()]]) {
    const m = canvas && Mx.mesh(carvedMaterial(canvas));
    if (m) group.add(m);
  }

  // the towers and pylons that stand on the ground block the way like any wall
  if (world.carColliders) {
    for (const s of solids) {
      for (let k = 0; k < s.foot.length; k++) {
        const a = s.foot[k], c = s.foot[(k + 1) % s.foot.length];
        const seg = { ax: a[0], az: a[1], bx: c[0], bz: c[1], y0: s.y0, y1: s.y1 };
        world.carColliders.insert(seg, Math.min(seg.ax, seg.bx), Math.min(seg.az, seg.bz), Math.max(seg.ax, seg.bx), Math.max(seg.az, seg.bz));
      }
    }
  }
  return { group };
}
