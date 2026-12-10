import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { Character } from '../player/character.js';
import { U } from '../render/shaders.js';
import { mulberry32 } from '../util/math.js';
import { randomLook } from './life.js';

export const THODE = 'H.G. Thode Library of Science & Engineering';

/**
 * Inside Thode: the main floor as one big room you can walk into and study in. A stylised floor, not a survey of the
 * real one: the reading room with its long tables under a waffle-slab ceiling, carrels along the east ribbon windows,
 * the book stacks on the west side, the service desk facing the doors, the Reactor Cafe and a lounge to the south.
 *
 * It is its own small scene (the campus isn't drawn while you're inside, which keeps a laptop cool through a long
 * study session), laid out in the building's real spot: x east, z south, the doors in the east wall where the map has
 * Thode's entrance. So everyone's position stays an ordinary map position, inside the building's outline.
 */
const W = 29, D = 43, H = 4, DOOR_Z = 31.5;

const CONC = '#b9b3a8', METAL = '#2c3033', STEEL = '#9da3a8', WOOD = '#b48d60', WOOD_D = '#7a583b', WHITE = '#e9e6df';
const MAROON = '#7a003c', GOLD = '#fdbf57';

// ------------------------------------------------------------------------------------------------ geometry kit
/** A piece in one flat colour (position, normal, colour), moved into place. */
function part(geo, color, t = {}) {
  const g = geo.index ? geo.toNonIndexed() : geo;
  if (t.rx) g.rotateX(t.rx);
  if (t.ry) g.rotateY(t.ry);
  if (t.rz) g.rotateZ(t.rz);
  g.translate(t.x || 0, t.y || 0, t.z || 0);
  const c = new THREE.Color(color);
  const col = new Float32Array(g.attributes.position.count * 3);
  for (let i = 0; i < col.length; i += 3) (col[i] = c.r), (col[i + 1] = c.g), (col[i + 2] = c.b);
  g.setAttribute('color', new THREE.BufferAttribute(col, 3));
  g.deleteAttribute('uv');
  return g;
}
const box = (w, h, d, color, x, y, z, t) => part(new THREE.BoxGeometry(w, h, d), color, { x, y, z, ...t });
const cyl = (r0, r1, h, color, x, y, z, seg = 12) => part(new THREE.CylinderGeometry(r0, r1, h, seg), color, { x, y, z });
const ball = (r, color, x, y, z) => part(new THREE.IcosahedronGeometry(r, 1), color, { x, y, z });
/** Several pieces as one, turned (about the vertical) and moved. */
function placed(parts, x, z, ry = 0) {
  const g = mergeGeometries(parts);
  if (ry) g.rotateY(ry);
  return g.translate(x, 0, z);
}

/** A textured box whose texture runs in metres (su × sv metres per repeat), whichever way each face looks. */
function tbox(w, h, d, x, y, z, su, sv, uo = 0) {
  const g = new THREE.BoxGeometry(w, h, d).toNonIndexed();
  g.translate(x, y, z);
  const p = g.attributes.position, n = g.attributes.normal, uv = g.attributes.uv;
  for (let i = 0; i < p.count; i++) {
    const ax = Math.abs(n.getX(i)), ay = Math.abs(n.getY(i));
    if (ay > 0.5) uv.setXY(i, p.getX(i) / su, p.getZ(i) / sv);
    else if (ax > 0.5) uv.setXY(i, p.getZ(i) / su + uo, p.getY(i) / sv);
    else uv.setXY(i, p.getX(i) / su + uo, p.getY(i) / sv);
  }
  return g;
}

function canvasTexture(w, h, draw) {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  draw(c.getContext('2d'), w, h);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.anisotropy = 4;
  return t;
}

/** Thode's orange-red brick in running bond: one repeat is 0.9 m × 0.6 m. */
const brickTexture = () =>
  canvasTexture(256, 256, (g, w, h) => {
    const rnd = mulberry32(7);
    g.fillStyle = '#b5a28d';
    g.fillRect(0, 0, w, h);
    const bw = w / 4, bh = h / 8;
    for (let r = 0; r < 8; r++) {
      const cols = [0, 1, 2, 3].map(() => {
        const v = (rnd() - 0.5) * 30, d = rnd() < 0.14 ? -24 : 0;
        return `rgb(${Math.round(171 + v + d)},${Math.round(88 + v * 0.6 + d)},${Math.round(60 + v * 0.4 + d)})`;
      });
      for (let c = -1; c < 4; c++) {
        g.fillStyle = cols[(c + 4) % 4];
        g.fillRect(c * bw + (r % 2 ? bw / 2 : 0) + 1.5, r * bh + 1.5, bw - 3, bh - 3);
      }
    }
  });

/** Carpet tiles, half a metre square, in slate with the odd maroon or gold one: one repeat is 4 m × 4 m. */
const carpetTexture = () =>
  canvasTexture(512, 512, (g, w, h) => {
    const rnd = mulberry32(19);
    const base = ['#4b5762', '#46525d', '#505c67', '#48545f'];
    const s = w / 8;
    for (let r = 0; r < 8; r++) for (let c = 0; c < 8; c++) {
      const k = rnd();
      g.fillStyle = k < 0.022 ? '#5c2b3d' : k < 0.036 ? '#77694a' : base[Math.floor(rnd() * base.length)];
      g.fillRect(c * s, r * s, s, s);
      g.fillStyle = 'rgba(0,0,0,0.16)';
      g.fillRect(c * s, r * s, s, 1);
      g.fillRect(c * s, r * s, 1, s);
    }
    for (let i = 0; i < 9000; i++) {
      g.fillStyle = rnd() < 0.5 ? 'rgba(255,255,255,0.05)' : 'rgba(0,0,0,0.07)';
      g.fillRect(rnd() * w, rnd() * h, 1.5, 1.5);
    }
  });

/** Five shelves of books, spines out, with their call-number labels: one repeat is 2.56 m wide. */
const booksTexture = () =>
  canvasTexture(512, 512, (g, w, h) => {
    const rnd = mulberry32(42);
    const pal = ['#6e2f2a', '#2f4a66', '#3d5a45', '#8a7648', '#2b2b30', '#c9c0aa', '#7b3f57', '#40607a', '#a35c33', '#56506e', '#31403a', '#93392f'];
    g.fillStyle = '#191715';
    g.fillRect(0, 0, w, h);
    const rh = h / 5;
    for (let r = 0; r < 5; r++) {
      const floor = (r + 1) * rh - 9;
      g.fillStyle = '#8d877c';
      g.fillRect(0, floor, w, 9);
      for (let x = 0; x < w; ) {
        const bw = 7 + rnd() * 11;
        if (rnd() < 0.045) {
          x += bw * 2.2;
          continue;
        }
        const bh = rh * (0.56 + rnd() * 0.3);
        g.fillStyle = pal[Math.floor(rnd() * pal.length)];
        g.fillRect(x, floor - bh, bw - 1, bh);
        g.fillStyle = 'rgba(255,255,255,0.08)';
        g.fillRect(x, floor - bh, 1.5, bh);
        if (rnd() < 0.85) {
          g.fillStyle = '#e6e1d4';
          g.fillRect(x + 1.5, floor - 17, bw - 4, 9);
        }
        x += bw;
      }
    }
  });

/** A flat sign: lines of text on a coloured board. `glow` signs light themselves (menu boards, EXIT). */
function sign(lines, { w, h, bg, fg = '#fff', glow = false }) {
  const cw = Math.min(2048, Math.max(512, Math.round(w * 230))), ch = Math.max(32, Math.round((cw * h) / w));
  const tex = canvasTexture(cw, ch, (g) => {
    g.fillStyle = bg;
    g.fillRect(0, 0, cw, ch);
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    const total = lines.reduce((s, l) => s + l.s * 1.2, 0);
    let y = (ch - total * ch) / 2;
    for (const l of lines) {
      const px = l.s * ch;
      g.font = `${l.b ?? 700} ${px}px "Barlow Condensed", "Barlow", sans-serif`;
      g.fillStyle = l.c || fg;
      g.fillText(l.t, cw / 2, y + px * 0.62, cw * 0.94);
      y += px * 1.2;
    }
  });
  tex.wrapS = tex.wrapT = THREE.ClampToEdgeWrapping;
  const mat = glow ? new THREE.MeshBasicMaterial({ map: tex }) : new THREE.MeshStandardMaterial({ map: tex, roughness: 0.75 });
  return new THREE.Mesh(new THREE.PlaneGeometry(w, h), mat);
}

function chairGeo(shell) {
  const p = [box(0.44, 0.05, 0.44, shell, 0, 0.435, 0), box(0.44, 0.4, 0.04, shell, 0, 0.74, -0.215, { rx: -0.1 })];
  for (const x of [-0.19, 0.19]) for (const z of [-0.19, 0.19]) p.push(box(0.03, 0.42, 0.03, METAL, x, 0.21, z));
  for (const x of [-0.19, 0.19]) p.push(box(0.03, 0.2, 0.03, METAL, x, 0.52, -0.2));
  return mergeGeometries(p);
}

function laptopGeo() {
  return mergeGeometries([
    box(0.32, 0.016, 0.22, '#8f959b', 0, 0.008, 0),
    box(0.27, 0.004, 0.1, '#3a3f44', 0, 0.018, 0.03),
    box(0.32, 0.21, 0.012, '#8f959b', 0, 0.115, -0.135, { rx: -0.25 }),
    box(0.29, 0.18, 0.004, '#cfe6f7', 0, 0.116, -0.127, { rx: -0.25 }),
  ]);
}

function bookGeo(cover) {
  return mergeGeometries([
    box(0.17, 0.02, 0.24, cover, -0.088, 0.012, 0, { rz: 0.06 }),
    box(0.17, 0.02, 0.24, cover, 0.088, 0.012, 0, { rz: -0.06 }),
    box(0.155, 0.012, 0.22, '#f1ece0', -0.086, 0.028, 0, { rz: 0.06 }),
    box(0.155, 0.012, 0.22, '#f1ece0', 0.086, 0.028, 0, { rz: -0.06 }),
    box(0.2, 0.012, 0.26, '#d9d2c2', 0.34, 0.006, 0.02, { ry: 0.2 }),
  ]);
}

// ------------------------------------------------------------------------------------------------ the room
export class ThodeInterior {
  /** door: the map's entrance { x, z, nx, nz } (outside, on the east face); floor: the height you stand at. */
  constructor(game, door, floor) {
    this.game = game;
    this.door = door;
    this.ox = door.x - W;
    this.oz = door.z - DOOR_Z;
    this.floor = floor;
    this.scene = new THREE.Scene();
    this.scene.name = 'thode';
    this.root = new THREE.Group();
    this.root.position.set(this.ox, floor, this.oz);
    this.scene.add(this.root);
    this.boxes = []; // things in the way: { x0, x1, z0, z1, h } in the room's own metres
    this.seats = [];
    this.npcs = [];
    this.laptops = [];
    this.bg = new THREE.Color();
    this.scene.background = this.bg;
    this.build();
    this.light();
    this.populate();
    const F = floor, world = game.world;
    // what the player and the camera need from a "world" while they're in here
    this.physics = {
      bounds: world.bounds,
      lakeLevel: -1e6,
      hf: { smooth: () => F },
      waterDepth: () => 0,
      groundHeight: (x, z, yRef = Infinity) => this.groundHeight(x, z, yRef),
      collide: (pos, r) => this.collide(pos, r),
      rayClear: (a, b, pad) => this.rayClear(a, b, pad),
    };
  }

  /** Where you stand when you walk in (just inside the doors, facing the room). */
  spawn() {
    return { x: this.ox + W - 1.7, z: this.oz + DOOR_Z, heading: -Math.PI / 2 };
  }

  solid(x0, z0, x1, z1, h) {
    this.boxes.push({ x0, x1, z0, z1, h });
  }

  seat(x, z, rot, o = {}) {
    const desk = o.desk === false ? null : { x: x + Math.sin(rot) * 0.56, z: z + Math.cos(rot) * 0.56 };
    const s = { i: this.seats.length, x, z, wx: this.ox + x, wz: this.oz + z, y: this.floor, rot, desk, back: o.back !== false, kind: o.kind || 'chair', npc: null };
    this.seats.push(s);
    return s;
  }

  // ---------------------------------------------------------------------------------------------- building it
  build() {
    const S = [], BR = [], BK = [], G = [], L = [], OUT = [];
    const chairs = [chairGeo('#3b4147'), chairGeo('#6a2440'), chairGeo('#34505f')];
    let chairN = 0;
    const chair = (x, z, rot, o) => {
      S.push(chairs[chairN++ % 7 === 3 ? 1 : chairN % 5 === 0 ? 2 : 0].clone().rotateY(rot).translate(x, 0, z));
      return this.seat(x, z, rot, o);
    };

    // floor: carpet, with stone tile through the entrance and round the cafe
    const carpet = new THREE.Mesh(tbox(W, 0.2, D, W / 2, -0.1, D / 2, 4, 4), new THREE.MeshStandardMaterial({ map: carpetTexture(), roughness: 0.95 }));
    carpet.receiveShadow = true;
    this.root.add(carpet);
    S.push(box(21.2, 0.012, 7.4, '#b3aa9b', 18.4, 0.006, 31.5));
    S.push(box(12.6, 0.012, 8, '#b3aa9b', 22.7, 0.006, 39));
    S.push(box(11.5, 0.014, 6.4, '#3f1a29', 7.5, 0.007, 39.3)); // the lounge rug
    S.push(box(10.9, 0.016, 5.8, '#55233a', 7.5, 0.008, 39.3));

    // ceiling: a concrete waffle slab, with strip lights hung between the ribs
    S.push(box(W + 0.6, 0.3, D + 0.6, CONC, W / 2, H + 0.15, D / 2));
    for (let z = 1.45; z < D; z += 1.45) S.push(box(W, 0.35, 0.16, CONC, W / 2, H - 0.175, z));
    for (let x = 1.45; x < W; x += 1.45) S.push(box(0.16, 0.35, D, CONC, x, H - 0.175, D / 2));
    for (const x of [3.9, 10.9, 18.1, 24.6]) for (let z = 2.2; z < D; z += 3.4) {
      L.push(box(1.3, 0.05, 0.26, '#ffffff', x, H - 0.42, z));
      S.push(box(1.36, 0.06, 0.32, '#d8d5cf', x, H - 0.37, z));
      for (const dx of [-0.55, 0.55]) S.push(box(0.02, 0.36, 0.02, METAL, x + dx, H - 0.19, z));
    }

    // walls: brick all round; the east wall is windows (a ribbon over the carrels, a glass front by the doors)
    const brick = (w, h, d, x, y, z) => BR.push(tbox(w, h, d, x, y, z, 0.9, 0.6));
    brick(W + 0.6, H, 0.3, W / 2, H / 2, -0.15); // north
    brick(W + 0.6, H, 0.3, W / 2, H / 2, D + 0.15); // south
    brick(0.3, H, D, -0.15, H / 2, D / 2); // west
    brick(0.3, 0.9, 28, W + 0.15, 0.45, 14);
    brick(0.3, H - 2.9, 28, W + 0.15, (H + 2.9) / 2, 14);
    for (let z = 0; z <= 28; z += 4) brick(0.3, 2, 0.5, W + 0.15, 1.9, Math.max(0.25, z));
    brick(0.3, H - 3.3, D - 28, W + 0.15, (H + 3.3) / 2, (D + 28) / 2);
    brick(0.3, 3.3, 0.5, W + 0.15, 1.65, D - 0.25);
    for (let z = 0.25; z < 28; z += 1) if (Math.abs((z % 4) - 0.25) > 0.3) S.push(box(0.07, 2, 0.06, METAL, W + 0.12, 1.9, z));
    S.push(box(0.1, 0.05, 28, WHITE, W - 0.03, 0.92, 14)); // the sill
    G.push(box(0.02, 2, 28, '#9fc4d8', W + 0.16, 1.9, 14));
    for (let z = 28.25; z < D - 0.4; z += 1.5) if (z < DOOR_Z - 1.2 || z > DOOR_Z + 1.2) S.push(box(0.08, 3.3, 0.07, METAL, W + 0.12, 1.65, z));
    S.push(box(0.08, 0.12, D - 28.5, METAL, W + 0.12, 0.06, (D + 28.5) / 2), box(0.08, 0.08, D - 28.5, METAL, W + 0.12, 3.28, (D + 28.5) / 2));
    G.push(box(0.02, 3.3, D - 28.5, '#9fc4d8', W + 0.16, 1.65, (D + 28.5) / 2));
    // the doors: two glass leaves in a dark frame
    for (const z of [DOOR_Z - 1.05, DOOR_Z, DOOR_Z + 1.05]) S.push(box(0.1, 2.35, 0.09, METAL, W + 0.08, 1.175, z));
    S.push(box(0.1, 0.1, 2.2, METAL, W + 0.08, 2.35, DOOR_Z), box(0.1, 0.16, 2.2, METAL, W + 0.08, 0.08, DOOR_Z));
    for (const z of [DOOR_Z - 0.13, DOOR_Z + 0.13]) S.push(box(0.04, 0.5, 0.04, STEEL, W - 0.02, 1.1, z));
    this.addSign([{ t: 'EXIT', s: 0.7 }], { w: 0.62, h: 0.24, bg: '#b3262d', glow: true }, W - 0.04, 2.62, DOOR_Z, -Math.PI / 2);

    // columns on the structural grid
    for (const x of [7.25, 14.5, 21.75]) for (const z of [7, 14, 21, 28, 35]) {
      S.push(box(0.6, H, 0.6, CONC, x, H / 2, z));
      this.solid(x - 0.3, z - 0.3, x + 0.3, z + 0.3, H);
    }

    // ---- the stacks: double-sided ranges along the west wall
    let range = 0;
    for (let z = 2.6; z < 25.5; z += 2.2, range++) {
      const x0 = 0.9, x1 = 6.6, cx = (x0 + x1) / 2, len = x1 - x0;
      S.push(box(0.05, 2.25, 0.66, WHITE, x0, 1.125, z), box(0.05, 2.25, 0.66, WHITE, x1, 1.125, z), box(len, 0.05, 0.66, WHITE, cx, 2.25, z), box(len, 0.1, 0.62, '#57534d', cx, 0.05, z));
      S.push(box(len - 0.06, 2.1, 0.44, '#191715', cx, 1.15, z));
      S.push(box(0.012, 0.16, 0.3, '#f3efe4', x1 + 0.03, 1.55, z));
      for (const s of [-1, 1]) BK.push(tbox(len - 0.06, 2.1, 0.02, cx, 1.15, z + s * 0.23, 2.56, 2.1, range * 0.37 + (s > 0 ? 0.5 : 0)));
      this.solid(x0 - 0.03, z - 0.33, x1 + 0.03, z + 0.33, 2.25);
    }

    // ---- the reading room: long tables for six
    const table = (x, z) => {
      S.push(box(2.5, 0.05, 1.1, WOOD, x, 0.72, z), box(2.3, 0.08, 0.9, WOOD_D, x, 0.66, z));
      for (const dx of [-1.05, 1.05]) S.push(box(0.05, 0.66, 0.7, '#555a5f', x + dx, 0.33, z));
      S.push(box(1.6, 0.1, 0.1, '#d8d5cf', x, 0.8, z), box(1.6, 0.012, 0.12, METAL, x, 0.752, z)); // the power bar down the middle
      this.solid(x - 1.25, z - 0.55, x + 1.25, z + 0.55, 0.75);
      for (const k of [-0.8, 0, 0.8]) {
        chair(x + k, z - 0.88, 0);
        chair(x + k, z + 0.88, Math.PI);
      }
    };
    const planter = (x, z, s = 1) => {
      S.push(cyl(0.3 * s, 0.24 * s, 0.55, '#d9d4c8', x, 0.275, z), cyl(0.27 * s, 0.27 * s, 0.03, '#4a3a2c', x, 0.55, z));
      for (const [dx, dy, dz, r] of [[0, 0.55, 0, 0.42], [0.2, 0.3, 0.1, 0.3], [-0.18, 0.35, -0.12, 0.32], [0.05, 0.95, -0.05, 0.3]]) S.push(ball(r * s, dy > 0.5 ? '#3f6b45' : '#4d7a4c', x + dx * s, 0.75 + dy * s, z + dz * s));
      this.solid(x - 0.3, z - 0.3, x + 0.3, z + 0.3, 1.2);
    };
    for (const z of [4, 8, 12, 16, 20, 24]) {
      table(10.9, z);
      table(18.1, z);
      if (z % 8 === 4) table(24.2, z);
      else {
        // between the tables on the window side: a low shelf of new books, a plant at each end
        S.push(box(2.2, 1.05, 0.5, WHITE, 24.2, 0.525, z), box(2.26, 0.04, 0.56, WOOD, 24.2, 1.07, z));
        for (const s of [-1, 1]) BK.push(tbox(2.1, 0.84, 0.02, 24.2, 0.56, z + s * 0.256, 2.56, 2.1, z * 0.13 + s * 0.2));
        this.solid(23.1, z - 0.26, 25.3, z + 0.26, 1.08);
        planter(22.75, z, 0.8);
        planter(25.65, z, 0.8);
      }
    }
    // carrels along the ribbon windows, looking out
    for (let z = 1.3; z < 27; z += 1.45) {
      S.push(box(0.72, 0.04, 1.36, WOOD, W - 0.38, 0.725, z), box(0.04, 0.72, 1.36, WHITE, W - 0.04, 0.36, z));
      for (const s of [-1, 1]) S.push(box(0.72, 1.18, 0.035, WHITE, W - 0.38, 0.59, z + s * 0.7));
      S.push(box(0.05, 0.3, 0.28, '#d8d5cf', W - 0.1, 0.9, z + 0.35)); // a little task light
      this.solid(W - 0.76, z - 0.72, W, z + 0.72, 0.75);
      chair(W - 1.08, z, Math.PI / 2);
    }
    // a counter along the north wall
    S.push(box(16.8, 0.05, 0.55, WOOD, 17.2, 0.72, 0.3), box(16.8, 0.6, 0.04, WOOD_D, 17.2, 0.4, 0.5));
    this.solid(8.8, 0, 25.6, 0.58, 0.75);
    for (let x = 9.6; x < 25.4; x += 1.5) chair(x, 0.92, Math.PI);

    // ---- facing the doors: the service desk, in front of a maroon wall with the library's name on it
    S.push(box(11, 2.7, 0.2, MAROON, 18, 1.35, 27.7), box(11.1, 0.08, 0.26, GOLD, 18, 2.74, 27.7), box(11, 2.7, 0.02, WOOD_D, 18, 1.35, 27.59));
    this.solid(12.5, 27.58, 23.5, 27.82, 2.74);
    this.addSign([{ t: 'H.G. THODE LIBRARY', s: 0.42, c: GOLD }, { t: 'OF SCIENCE & ENGINEERING', s: 0.2, c: '#fbf8f2', b: 600 }], { w: 6.4, h: 1.2, bg: MAROON }, 18, 1.95, 27.815, 0);
    this.addSign([{ t: 'QUIET STUDY', s: 0.4, c: '#fbf8f2' }, { t: 'Phones on silent. Good luck on your exams.', s: 0.17, c: GOLD, b: 600 }], { w: 5.6, h: 1.4, bg: '#4a0024' }, 18, 1.7, 27.575, Math.PI);
    S.push(box(7.4, 1.02, 0.7, WOOD_D, 18, 0.51, 29.5), box(7.6, 0.05, 0.86, WHITE, 18, 1.045, 29.5), box(0.7, 1.02, 1.1, WOOD_D, 21.35, 0.51, 28.6), box(0.86, 0.05, 1.2, WHITE, 21.35, 1.045, 28.6));
    for (const x of [15.6, 18.8]) S.push(box(0.5, 0.32, 0.03, METAL, x, 1.3, 29.35, { ry: 0.2 }), box(0.06, 0.12, 0.06, METAL, x, 1.12, 29.33), box(0.34, 0.02, 0.14, '#3a3f44', x, 1.08, 29.6));
    S.push(box(0.9, 0.3, 0.02, '#f3efe4', 17.2, 1.22, 29.86)); // a little "Ask us" card
    this.solid(14.3, 29.1, 21.7, 29.9, 1.07);
    this.solid(21, 28, 21.75, 29.9, 1.07);
    // the book-detector gates inside the doors
    for (const z of [DOOR_Z - 1.2, DOOR_Z + 1.2]) {
      S.push(box(0.5, 1.5, 0.07, '#d8d5cf', 26.7, 0.75, z), box(0.56, 0.06, 0.16, METAL, 26.7, 0.03, z));
      this.solid(26.45, z - 0.05, 26.95, z + 0.05, 1.5);
    }
    // the stair and lift core in the west wall
    brick(5.6, H, 6, 2.8, H / 2, 30.5);
    this.solid(0, 27.5, 5.6, 33.5, H);
    for (const z of [29.2, 31.8]) S.push(box(0.04, 2.2, 1.15, STEEL, 5.62, 1.1, z), box(0.05, 2.3, 0.08, METAL, 5.63, 1.15, z - 0.62), box(0.05, 2.3, 0.08, METAL, 5.63, 1.15, z + 0.62), box(0.05, 0.08, 1.3, METAL, 5.63, 2.3, z), box(0.045, 2.2, 0.012, METAL, 5.625, 1.1, z));
    S.push(box(0.03, 0.2, 0.1, STEEL, 5.62, 1.15, 30.5));
    this.addSign([{ t: 'ELEVATORS', s: 0.6 }], { w: 1.5, h: 0.28, bg: '#2c3033' }, 5.625, 2.62, 30.5, Math.PI / 2);

    // ---- the Reactor Cafe, in the south-east corner
    S.push(box(8.6, 1, 0.66, WOOD_D, 22.8, 0.5, 40.25), box(8.8, 0.05, 0.8, '#ded8ca', 22.8, 1.025, 40.25), box(8.6, 0.12, 0.02, GOLD, 22.8, 0.86, 39.91));
    this.solid(18.5, 39.9, 27.1, 40.6, 1.05);
    G.push(box(2, 0.42, 0.6, '#bfe0ee', 20.2, 1.27, 40.25));
    S.push(box(2.04, 0.03, 0.64, METAL, 20.2, 1.49, 40.25), box(1.9, 0.02, 0.5, WHITE, 20.2, 1.06, 40.25));
    for (let i = 0; i < 7; i++) S.push(ball(0.07, i % 3 ? '#c08a4d' : '#7a4a2c', 19.45 + i * 0.25, 1.13, 40.15 + (i % 2) * 0.2));
    S.push(box(0.36, 0.3, 0.32, METAL, 24.6, 1.2, 40.25, { ry: 0.3 }), box(0.3, 0.2, 0.02, '#cfe6f7', 24.6, 1.4, 40.2, { ry: 0.3, rx: -0.3 }));
    for (let i = 0; i < 3; i++) S.push(cyl(0.05, 0.04, 0.11, '#f3efe4', 26 + i * 0.14, 1.105, 40.2 + (i % 2) * 0.1, 8));
    S.push(box(10.2, 0.92, 0.62, WHITE, 23.6, 0.46, 42.65), box(10.3, 0.04, 0.68, '#57534d', 23.6, 0.94, 42.65));
    this.solid(18.5, 42.3, 28.8, D, 0.96);
    S.push(box(0.75, 0.5, 0.5, STEEL, 22, 1.21, 42.6), box(0.75, 0.06, 0.52, METAL, 22, 1.49, 42.6), box(0.5, 0.04, 0.2, METAL, 22, 1.0, 42.3));
    for (const x of [23.4, 23.9]) S.push(cyl(0.16, 0.16, 0.5, STEEL, x, 1.21, 42.65), cyl(0.05, 0.05, 0.08, METAL, x, 1.5, 42.65, 8));
    S.push(box(4.6, 0.04, 0.3, WOOD, 26, 1.7, 42.8));
    for (let i = 0; i < 9; i++) S.push(cyl(0.06, 0.06, 0.18, ['#c9b48a', '#7a4a2c', '#e6e1d4'][i % 3], 24.1 + i * 0.46, 1.81, 42.8, 8));
    this.addSign([{ t: 'THE REACTOR CAFE', s: 0.62, c: GOLD }], { w: 6, h: 0.5, bg: MAROON }, 23, 3.28, D - 0.02, Math.PI);
    const menu = (x, head, items) => this.addSign([{ t: head, s: 0.17, c: GOLD }, ...items.map((t) => ({ t, s: 0.118, b: 600 }))], { w: 2.3, h: 1.3, bg: '#1f2326', glow: true }, x, 2.34, D - 0.02, Math.PI);
    menu(25.4, 'COFFEE', ['Drip coffee', 'Americano', 'Latte', 'Cappuccino', 'Mocha']);
    menu(22.8, 'TEA & COLD', ['Steeped tea', 'Chai latte', 'Hot chocolate', 'Iced coffee', 'Lemonade']);
    menu(20.2, 'EATS', ['Bagel & cream cheese', 'Muffins', 'Breakfast sandwich', 'Soup of the day', 'Cookies']);
    for (const x of [19.4, 22.9, 26.4]) {
      S.push(cyl(0.45, 0.45, 0.04, WOOD, x, 0.73, 37.1, 20), cyl(0.04, 0.04, 0.7, METAL, x, 0.36, 37.1, 8), cyl(0.26, 0.28, 0.03, METAL, x, 0.015, 37.1, 14));
      this.solid(x - 0.32, 36.78, x + 0.32, 37.42, 0.75);
      const a = chair(x - 0.78, 37.1, Math.PI / 2), b = chair(x + 0.78, 37.1, -Math.PI / 2);
      for (const s of [a, b]) s.desk = { x: s.x + Math.sin(s.rot) * 0.5, z: s.z + Math.cos(s.rot) * 0.5 };
    }
    planter(28.2, 35.6);
    planter(17.6, 42.2);

    // ---- the lounge, south-west: sofas round low tables
    const sofa = (x, z, rot, col) => {
      S.push(placed([box(1.7, 0.3, 0.8, col, 0, 0.29, 0), box(1.7, 0.14, 0.8, '#2c3033', 0, 0.07, 0), box(1.7, 0.5, 0.2, col, 0, 0.65, -0.36, { rx: -0.12 }), box(0.18, 0.34, 0.8, col, -0.86, 0.5, 0), box(0.18, 0.34, 0.8, col, 0.86, 0.5, 0)], x, z, rot));
      const c = Math.cos(rot), s = Math.sin(rot), hx = Math.abs(c) * 0.95 + Math.abs(s) * 0.4, hz = Math.abs(s) * 0.95 + Math.abs(c) * 0.4;
      this.solid(x - hx, z - hz, x + hx, z + hz, 0.44);
      for (const k of [-0.4, 0.4]) this.seat(x + c * k + s * 0.05, z - s * k + c * 0.05, rot, { desk: false, back: false, kind: 'sofa' });
    };
    for (const [x, col] of [[4.6, '#34505f'], [10.4, '#7d6a3a']]) {
      sofa(x, 37.55, 0, col);
      sofa(x, 41.05, Math.PI, col);
      S.push(box(1.2, 0.05, 0.6, WOOD, x, 0.4, 39.3), box(1, 0.34, 0.44, WOOD_D, x, 0.2, 39.3), box(0.2, 0.012, 0.26, '#f1ece0', x - 0.25, 0.432, 39.25, { ry: 0.3 }));
      this.solid(x - 0.6, 39, x + 0.6, 39.6, 0.43);
    }
    planter(0.7, 35);
    planter(7.5, 42.3);
    planter(13.6, 42.3);
    planter(0.7, 42.3);
    planter(8.2, 26.4);

    // ---- what's out the windows: lawn, the brick of the buildings across the way, trees (unlit: dimmed by the hour)
    this.lawn = new THREE.Mesh(new THREE.PlaneGeometry(90, 150).rotateX(-Math.PI / 2).translate(W + 45, -0.25, D / 2), new THREE.MeshBasicMaterial());
    this.root.add(this.lawn);
    OUT.push(box(90, 0.02, 3.2, '#a9a59c', W + 45, -0.2, DOOR_Z), box(4, 0.02, 150, '#a9a59c', W + 9, -0.2, D / 2));
    for (const [x, z, w, h, d, c] of [[58, -8, 26, 14, 46, '#b7a98f'], [62, 44, 30, 11, 30, '#9c5a40'], [50, 92, 22, 16, 30, '#8f8676']]) {
      OUT.push(box(w, h, d, c, W + x, h / 2, z));
      for (let y = 2.4; y < h - 1; y += 3.4) OUT.push(box(0.1, 1.5, d - 3, '#39424a', W + x - w / 2 - 0.06, y, z));
    }
    const leaves = [];
    const rnd = mulberry32(5);
    for (let i = 0; i < 16; i++) {
      const x = W + 6 + rnd() * 30, z = -30 + rnd() * 110, s = 0.8 + rnd() * 0.6;
      if (Math.abs(z - DOOR_Z) < 4) continue;
      OUT.push(cyl(0.16 * s, 0.22 * s, 3 * s, '#4f4136', x, 1.5 * s, z, 6));
      for (const [dx, dy, dz] of [[0, 0, 0], [0.9, -0.5, 0.3], [-0.8, -0.4, -0.5], [0.1, 0.9, -0.2]]) leaves.push(ball(1.7 * s, '#ffffff', x + dx * s, (4 + dy) * s, z + dz * s));
    }
    this.outside = new THREE.Mesh(mergeGeometries(OUT), new THREE.MeshBasicMaterial({ vertexColors: true }));
    this.leaves = new THREE.Mesh(mergeGeometries(leaves), new THREE.MeshBasicMaterial());
    this.root.add(this.outside, this.leaves);

    // ---- the pieces, merged by material
    this.solidMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.82 });
    this.furniture = S;
    const brickMesh = new THREE.Mesh(mergeGeometries(BR), new THREE.MeshStandardMaterial({ map: brickTexture(), roughness: 0.92 }));
    brickMesh.castShadow = brickMesh.receiveShadow = true;
    const books = new THREE.Mesh(mergeGeometries(BK), new THREE.MeshStandardMaterial({ map: booksTexture(), roughness: 0.85 }));
    books.receiveShadow = true;
    const glass = new THREE.Mesh(mergeGeometries(G), new THREE.MeshStandardMaterial({ vertexColors: true, transparent: true, opacity: 0.2, roughness: 0.08, depthWrite: false }));
    glass.renderOrder = 2;
    const lights = new THREE.Mesh(mergeGeometries(L), new THREE.MeshBasicMaterial({ color: new THREE.Color(2.1, 1.95, 1.7) }));
    this.root.add(brickMesh, books, glass, lights);
    this.laptopGeo = laptopGeo();
  }

  addSign(lines, o, x, y, z, ry) {
    const m = sign(lines, o);
    m.position.set(x, y, z);
    m.rotation.y = ry;
    this.root.add(m);
  }

  light() {
    const s = this.scene, r = this.game.renderer;
    const pm = new THREE.PMREMGenerator(r);
    s.environment = pm.fromScene(new RoomEnvironment(), 0.04).texture;
    pm.dispose();
    s.environmentIntensity = 0.42;
    this.hemi = new THREE.HemisphereLight(0xfff1dc, 0x6a5a4c, 0.8);
    s.add(this.hemi);
    const cx = this.ox + W / 2, cz = this.oz + D / 2, F = this.floor;
    // the ceiling lights, as one light straight down from just under the fittings (so the slab itself casts nothing;
    // it leans a hair to the south only so the shadow camera knows which way is up)
    const down = (this.down = new THREE.DirectionalLight(0xfff0dc, 1.35));
    down.position.set(cx, F + 3.45, cz + 0.02);
    down.target.position.set(cx, F, cz);
    const dc = down.shadow.camera;
    dc.left = -W / 2 - 1;
    dc.right = W / 2 + 1;
    dc.top = D / 2 + 1;
    dc.bottom = -D / 2 - 1;
    dc.near = 0.02;
    dc.far = 3.8;
    down.shadow.mapSize.set(2048, 2048);
    down.shadow.bias = -0.0006;
    down.shadow.normalBias = 0.02;
    // daylight slanting in through the east windows
    const sun = (this.sun = new THREE.DirectionalLight(0xfff4e2, 2.4));
    sun.position.set(cx + 45, F + 26, cz + 13);
    sun.target.position.set(cx, F + 1.2, cz);
    const sc = sun.shadow.camera;
    sc.left = -26;
    sc.right = 26;
    sc.top = 12;
    sc.bottom = -12;
    sc.near = 5;
    sc.far = 90;
    sun.shadow.mapSize.set(2048, 1024);
    sun.shadow.bias = -0.0006;
    sun.shadow.normalBias = 0.03;
    s.add(down, down.target, sun, sun.target);
  }

  /** The people who are always here: a few students with their heads down, someone at the desk, someone at the cafe. */
  populate() {
    const S = this.furniture;
    const day = Math.floor(Date.now() / 864e5); // the same crowd for everyone, a different one each day
    const rnd = mulberry32(day * 7919 + 13);
    const person = (x, z, rot, state) => {
      const c = new Character(randomLook(rnd), { bike: false, detail: 0.7 });
      c.root.scale.setScalar(0.94 + rnd() * 0.1);
      c.root.position.set(x, 0, z);
      c.root.rotation.y = rot;
      this.root.add(c.root);
      const n = { char: c, state, seat: null };
      this.npcs.push(n);
      return n;
    };
    const want = 11, pool = this.seats.filter((s) => Math.hypot(s.x - (W - 1.7), s.z - DOOR_Z) > 5);
    for (let k = 0; k < want && pool.length; k++) {
      const s = pool.splice(Math.floor(rnd() * pool.length), 1)[0];
      const n = person(s.x, s.z, s.rot, { speed: 0, mode: 'sit', study: !!s.desk });
      n.seat = s;
      s.npc = n;
      if (!s.desk) continue;
      const rot = s.rot + (rnd() - 0.5) * 0.25;
      n.prop = (rnd() < 0.62 ? this.laptopGeo.clone() : bookGeo(['#6e2f2a', '#2f4a66', '#3d5a45'][k % 3])).rotateY(rot + Math.PI).translate(s.desk.x, 0.748, s.desk.z);
      S.push(n.prop);
      if (rnd() < 0.5) S.push(cyl(0.04, 0.035, 0.11, '#f3efe4', s.desk.x + Math.cos(s.rot) * 0.3, 0.8, s.desk.z - Math.sin(s.rot) * 0.3, 8));
    }
    person(17.3, 28.75, 0, { speed: 0, mode: 'walk', lookYaw: 0.4 });
    person(23.6, 41.45, Math.PI, { speed: 0, mode: 'walk', phone: true });
    const mesh = new THREE.Mesh(mergeGeometries(S), this.solidMat);
    mesh.castShadow = mesh.receiveShadow = true;
    this.root.add(mesh);
    this.furniture = null;
  }

  // ---------------------------------------------------------------------------------------------- physics
  groundHeight(x, z, yRef) {
    const lx = x - this.ox, lz = z - this.oz, F = this.floor;
    let h = F;
    for (const b of this.boxes) {
      if (b.h > 1.2 || lx < b.x0 || lx > b.x1 || lz < b.z0 || lz > b.z1) continue;
      if (F + b.h > h && yRef > F + b.h - 0.25) h = F + b.h; // you can hop up onto the tables (please don't, people are studying)
    }
    return h;
  }

  collide(pos, r) {
    const { ox, oz } = this, feet = pos.y - this.floor;
    let hit = false;
    for (let iter = 0; iter < 3; iter++) {
      let moved = false;
      let lx = pos.x - ox, lz = pos.z - oz;
      const cx = Math.min(W - r, Math.max(r, lx)), cz = Math.min(D - r, Math.max(r, lz));
      if (cx !== lx || cz !== lz) (lx = cx), (lz = cz), (moved = true);
      for (const b of this.boxes) {
        if (feet > b.h - 0.2 || lx < b.x0 - r || lx > b.x1 + r || lz < b.z0 - r || lz > b.z1 + r) continue;
        const px = Math.min(b.x1, Math.max(b.x0, lx)), pz = Math.min(b.z1, Math.max(b.z0, lz));
        const dx = lx - px, dz = lz - pz, d = Math.hypot(dx, dz);
        if (d >= r) continue;
        if (d > 1e-6) {
          lx = px + (dx / d) * r;
          lz = pz + (dz / d) * r;
        } else {
          // right inside it: out through the nearest side
          const e = [lx - b.x0, b.x1 - lx, lz - b.z0, b.z1 - lz], m = Math.min(...e);
          if (m === e[0]) lx = b.x0 - r;
          else if (m === e[1]) lx = b.x1 + r;
          else if (m === e[2]) lz = b.z0 - r;
          else lz = b.z1 + r;
        }
        moved = true;
      }
      if (!moved) break;
      pos.x = lx + ox;
      pos.z = lz + oz;
      hit = true;
    }
    return hit;
  }

  /** How far along a→b the camera can go before a wall, the ceiling or something tall is in the way (0..1). */
  rayClear(a, b, pad = 0.35) {
    const ax = a.x - this.ox, az = a.z - this.oz, ay = a.y - this.floor;
    const dx = b.x - a.x, dy = b.y - a.y, dz = b.z - a.z;
    const len = Math.hypot(dx, dy, dz) || 1;
    let best = 1;
    const out = (p, d, lo, hi) => {
      if (d > 1e-9) best = Math.min(best, (hi - p) / d);
      else if (d < -1e-9) best = Math.min(best, (lo - p) / d);
    };
    out(ax, dx, 0.12, W - 0.12);
    out(az, dz, 0.12, D - 0.12);
    out(ay, dy, 0.15, H - 0.5);
    for (const q of this.boxes) {
      if (q.h < 1.4) continue;
      let t0 = 0, t1 = best, ok = true;
      for (const [p, d, lo, hi] of [[ax, dx, q.x0, q.x1], [az, dz, q.z0, q.z1], [ay, dy, -1, q.h]]) {
        if (Math.abs(d) < 1e-9) {
          if (p < lo || p > hi) ok = false;
        } else {
          const u = (lo - p) / d, v = (hi - p) / d;
          t0 = Math.max(t0, Math.min(u, v));
          t1 = Math.min(t1, Math.max(u, v));
        }
        if (!ok || t0 > t1) {
          ok = false;
          break;
        }
      }
      if (ok) best = Math.min(best, t0);
    }
    return Math.max(0, Math.min(1, best - pad / len));
  }

  // ---------------------------------------------------------------------------------------------- using it
  /** Is someone (one of the regulars, or another player) already in this seat? */
  taken(seat) {
    if (seat.npc && seat.npc.char.root.visible) return true;
    for (const r of this.game.others.remote.values()) {
      if (r.inside && r.mode === 'sit' && Math.hypot(r.to.x - seat.wx, r.to.z - seat.wz) < 0.45) return true;
    }
    return false;
  }

  /** The seat nearest a spot on the map (for working out which chair another player is in). */
  seatAt(x, z) {
    for (const s of this.seats) if (Math.abs(s.wx - x) < 0.3 && Math.abs(s.wz - z) < 0.3) return s;
    return null;
  }

  /** What E would do from here. */
  interaction(pos) {
    const lx = pos.x - this.ox, lz = pos.z - this.oz;
    let best = null, bd = Infinity;
    const consider = (d, it) => {
      if (d < bd) (bd = d), (best = it);
    };
    const dd = Math.hypot(lx - (W - 0.9), lz - DOOR_Z);
    if (dd < 2.3) consider(dd - 1.4, { type: 'leave', text: 'Leave Thode Library' });
    for (const s of this.seats) {
      const d = Math.hypot(lx - s.x, lz - s.z);
      if (d < 1.25 && d < bd + 0.5 && !this.taken(s)) consider(d - 0.5, { type: 'seat', seat: s, text: s.desk ? 'Sit down and study' : 'Sit down' });
    }
    const at = (x, z) => ({ x: this.ox + x, z: this.oz + z, r: 6 });
    const dc = Math.hypot(lx - 22.8, lz - 39.2);
    if (dc < 2.2) consider(dc + 0.6, { type: 'info', text: 'Read about the Reactor Cafe', info: { title: 'The Reactor Cafe', meta: 'Café, inside Thode Library', blurb: 'Coffee and snacks inside Thode Library, named for the nuclear reactor next door: fuel for long study sessions.', anchor: at(22.8, 39.2) } });
    const ds = Math.hypot(lx - 18, lz - 30.6);
    if (ds < 2.2) consider(ds + 0.6, { type: 'info', text: 'Ask at the service desk', info: { code: 'TL', title: 'Thode Library', meta: 'Main floor', blurb: 'Find a free seat anywhere on the floor and press E to sit. At a desk you can start a focus timer, and anyone else in the library can see you’re studying and join your session. The timer keeps running if you switch to another tab.', anchor: at(18, 30.6) } });
    return best;
  }

  /** Shadows follow the graphics setting (none on Low). */
  setQuality(q) {
    const on = q !== 'low';
    if (this.down.castShadow !== on) this.down.castShadow = this.sun.castShadow = on;
  }

  /** Every frame while you're inside. `studying`: [{ seat }] for the players with a session on, to give them a laptop. */
  update(dt, studying) {
    const g = this.game, day = 1 - U.uNight.value, un = g.sky.uniforms;
    this.sun.intensity = 2.4 * day;
    this.hemi.intensity = 0.72 + 0.2 * day;
    this.bg.copy(un.uHorizon.value).lerp(un.uZenith.value, 0.3);
    const dim = 0.06 + 0.94 * day, season = U.uSeason.value;
    this.lawn.material.color.set(season === 2 ? '#dfe5ea' : season === 1 ? '#8a8a4e' : '#6f8f4f').multiplyScalar(dim);
    this.outside.material.color.setScalar(dim);
    this.leaves.visible = season !== 2;
    this.leaves.material.color.set(season === 1 ? '#c2772e' : '#4c7741').multiplyScalar(dim);
    const sitters = [];
    for (const r of g.others.remote.values()) if (r.inside && r.mode === 'sit') sitters.push(r.to);
    for (const n of this.npcs) {
      // a regular gives up their seat if another player's game has them somewhere else today
      if (n.seat) n.char.root.visible = !sitters.some((q) => Math.hypot(q.x - n.seat.wx, q.z - n.seat.wz) < 0.45);
      if (n.char.root.visible) n.char.animate(dt, n.state);
    }
    // a laptop in front of everyone with a session on
    let k = 0;
    for (const s of studying) {
      if (!s?.desk) continue;
      let m = this.laptops[k];
      if (!m) {
        m = this.laptops[k] = new THREE.Mesh(this.laptopGeo, this.solidMat);
        m.castShadow = true;
        this.root.add(m);
      }
      m.visible = true;
      m.position.set(s.desk.x, 0.748, s.desk.z);
      m.rotation.y = s.rot + Math.PI;
      k++;
    }
    for (; k < this.laptops.length; k++) this.laptops[k].visible = false;
  }
}
