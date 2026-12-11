import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { U } from '../render/shaders.js';
import { mulberry32 } from '../util/math.js';
import { ball, box, canvasTexture, chairGeo, cyl, GOLD, Interior, MAROON, METAL, metreUV, STEEL, tbox, WHITE, WOOD } from './interior.js';

export const MDCL = 'Michael G. DeGroote Centre for Learning and Discovery';

/**
 * Inside MDCL. The atrium and the corridor follow the architect's photos of the building (NORR): a drum of curved glass
 * with a garden in it, pale stacked stone with a dark water wall, a glass box hung off a wall of cedar slats, and a
 * leaning yellow wall with the lecture halls behind it. They sit where they really are, off the north doors. The lab
 * looks like the photos too (black tops, maroon cupboards), but where it is and how it's laid out are made up.
 */
const W = 53, D = 37.5, H = 11, LOW = 4.6;
const DOOR_X = 27.8, NORTH = 23.5; // the doors, in the corridor's north wall
const SOUTH = 31.5; // the foot of the yellow wall
const LAB_X = 34.15; // the glass wall between the corridor and the lab
const DRUM = [[-0.4, -0.5], [9.8, 2.5], [16.2, 8.6], [20.1, 14.7], [22.7, 23.6]]; // the curved glass, off the map
const FRAME = '#ccd2d1', STONE = '#cfc6b3', YELLOW = '#f8cb6c', CREAM = '#ece5d3', TOP = '#1d2022', CUPBOARD = '#6b1a30';
const LEAN = -0.234;

const stoneTexture = (dark) =>
  canvasTexture(512, 512, (g, w, h) => {
    const rnd = mulberry32(dark ? 31 : 23);
    g.fillStyle = dark ? '#1f2326' : '#a89f8c';
    g.fillRect(0, 0, w, h);
    for (let r = 0; r < 16; r++) {
      for (let x = -rnd() * 60; x < w; ) {
        const bw = 40 + rnd() * 90, v = (rnd() - 0.5) * (dark ? 22 : 30);
        g.fillStyle = dark ? `rgb(${58 + v},${64 + v},${70 + v})` : `rgb(${206 + v},${197 + v},${178 + v})`;
        g.fillRect(x + 1, r * 32 + 1, bw - 2, 30);
        x += bw;
      }
    }
  });

const terrazzoTexture = () =>
  canvasTexture(512, 512, (g, w, h) => {
    const rnd = mulberry32(77);
    g.fillStyle = '#cdbd9f';
    g.fillRect(0, 0, w, h);
    for (let i = 0; i < 9000; i++) {
      g.fillStyle = ['rgba(255,250,235,0.4)', 'rgba(120,96,66,0.28)', 'rgba(80,74,66,0.22)'][i % 3];
      g.fillRect(rnd() * w, rnd() * h, 1 + rnd() * 2.2, 1 + rnd() * 2.2);
    }
  });

const waterTexture = () =>
  canvasTexture(256, 256, (g, w, h) => {
    const rnd = mulberry32(3);
    g.clearRect(0, 0, w, h);
    for (let i = 0; i < 260; i++) {
      g.fillStyle = `rgba(225,242,250,${0.06 + rnd() * 0.22})`;
      const x = rnd() * w, y = rnd() * h, l = 30 + rnd() * 120;
      g.fillRect(x, y, 1 + rnd() * 2.5, l);
      g.fillRect(x, y - h, 1 + rnd() * 2.5, l);
    }
  });

/** The poster every lab has: the shape of the periodic table, blocks in colours. */
const periodicTexture = () =>
  canvasTexture(760, 440, (g, w, h) => {
    g.fillStyle = '#f7f4ec';
    g.fillRect(0, 0, w, h);
    g.fillStyle = MAROON;
    g.font = '700 34px "Barlow Condensed", sans-serif';
    g.fillText('PERIODIC TABLE', 190, 46);
    const cell = (c, r, col) => ((g.fillStyle = col), g.fillRect(20 + c * 40, 60 + r * 40, 37, 37));
    for (let r = 0; r < 7; r++) for (let c = 0; c < 18; c++) {
      if (r === 0 && c > 0 && c < 17) continue;
      if ((r === 1 || r === 2) && c > 1 && c < 12) continue;
      cell(c, r, c < 2 ? '#e58f7b' : c < 12 ? '#f2cf7e' : c === 17 ? '#a9c6e8' : '#a8d3a5');
    }
    for (let c = 3; c < 17; c++) cell(c, 7.4, '#d7b4dd'), cell(c, 8.4, '#c8a1cf');
  });

export class MdclInterior extends Interior {
  /** door: the map's entrance { x, z, nx, nz } (outside, on the north face); floor: the height you stand at. */
  constructor(game, door, floor) {
    super(game, { code: 'm', name: 'MDCL', door, size: { W, D, H }, at: { x: DOOR_X, z: NORTH }, floor });
    this.stations = []; // places to work: { i, x, z, wx, wz, rot, fx, fz (the flask), npc }
    this.booms = [];
    this.build();
    this.light();
    this.populate();
  }

  /** "Inside, in the …" for the location plate. */
  whereAt(pos) {
    const x = pos.x - this.ox, z = pos.z - this.oz;
    return x > LAB_X ? 'Inside, in the teaching lab' : z < NORTH ? 'Inside, in the atrium' : 'Inside, by the lecture halls';
  }
  inLab(pos) {
    return pos.x - this.ox > LAB_X;
  }

  /** Where you stand when you walk in (just inside the doors, turned towards the atrium). */
  spawn() {
    return { x: this.ox + DOOR_X, z: this.oz + NORTH + 2.4, heading: -1.8 };
  }

  // ---------------------------------------------------------------------------------------------- building it
  build() {
    const S = [], G = [], L = [], ST = [], DK = [], FL = [], OUT = [];
    const rnd = mulberry32(11);

    // ---- the drum: follow the map's corners with a smooth curve, inside is to its south-west
    const arc = new THREE.CatmullRomCurve3(DRUM.map(([x, z]) => new THREE.Vector3(x, 0, z))).getPoints(18);
    const shape = (pts) => new THREE.Shape(pts.map(([x, z]) => new THREE.Vector2(x, z)));
    const slab = (pts, depth, y) => new THREE.ExtrudeGeometry(shape(pts), { depth, bevelEnabled: false }).rotateX(Math.PI / 2).translate(0, y, 0);
    const room = [[-0.4, NORTH], ...arc.map((p) => [p.x, p.z])];
    for (let i = 0; i < arc.length - 1; i++) {
      const a = arc[i], b = arc[i + 1], len = a.distanceTo(b), ry = Math.atan2(-(b.z - a.z), b.x - a.x);
      const cx = (a.x + b.x) / 2, cz = (a.z + b.z) / 2;
      let nx = -(b.z - a.z) / len, nz = (b.x - a.x) / len;
      if (nx * (6 - cx) + nz * (18 - cz) < 0) (nx = -nx), (nz = -nz);
      this.planes.push({ nx, nz, d: nx * cx + nz * cz, z1: NORTH });
      S.push(box(0.09, H, 0.14, FRAME, a.x, H / 2, a.z, { ry }));
      for (let y = 0.06; y < H; y += 1.36) S.push(box(len + 0.04, 0.07, 0.1, FRAME, cx, y, cz, { ry }));
      G.push(box(len, H, 0.02, '#a9d6cf', cx, H / 2, cz, { ry }));
      // the garden along the foot of the glass
      if (i > 2 && i < 16) {
        S.push(box(len + 0.1, 0.42, 0.9, '#b9b2a3', cx + nx * 0.75, 0.21, cz + nz * 0.75, { ry }), box(len, 0.04, 0.74, '#4a3a2c', cx + nx * 0.75, 0.42, cz + nz * 0.75, { ry }));
        this.planes.push({ nx, nz, d: nx * cx + nz * cz + 1.2, z1: NORTH - 1.5 });
        for (let k = 0; k < 3; k++) S.push(ball(0.24 + rnd() * 0.16, ['#4d7a4c', '#3f6b45', '#6b9454'][k], cx + nx * 0.75 + (rnd() - 0.5) * len, 0.62, cz + nz * 0.75 + (rnd() - 0.5) * 0.4));
      }
      if (i === 4 || i === 8 || i === 12) {
        const x = cx + nx * 1.9, z = cz + nz * 1.9;
        S.push(cyl(0.34, 0.34, H, '#c3beb3', x, H / 2, z, 18), cyl(0.37, 0.37, 0.16, '#3c4347', x, 0.08, z, 18));
        this.solid(x - 0.3, z - 0.3, x + 0.3, z + 0.3, H);
      }
      if (i === 6 || i === 10 || i === 14) this.tree(S, cx + nx * 0.8, cz + nz * 0.8, rnd);
    }

    // ---- floors and ceilings
    FL.push(metreUV(slab(room, 0.2, 0), 2.2, 2.2), tbox(LAB_X + 0.4, 0.2, SOUTH - NORTH + 0.4, LAB_X / 2 - 0.2, -0.1, (NORTH + SOUTH) / 2 + 0.2, 2.2, 2.2));
    for (let x = 3.4; x < LAB_X; x += 6.8) S.push(box(0.3, 0.008, SOUTH - NORTH, '#6b655b', x, 0.004, (NORTH + SOUTH) / 2));
    for (const r of [5.2, 5.5]) S.push(new THREE.RingGeometry(r, r + 0.14, 48).rotateX(-Math.PI / 2).translate(9.5, 0.006, 14.5)), (S[S.length - 1] = this.paint(S[S.length - 1], '#6b655b'));
    const lid = slab([[-0.4, NORTH + 0.4], ...arc.map((p) => [p.x + 1.1, p.z - 0.9]), [23.8, NORTH + 0.4]], 0.4, H + 0.4);
    S.push(this.paint(lid, '#f1ede4'));
    S.push(box(LAB_X + 0.4, 0.3, SOUTH - NORTH + 1, '#545c61', LAB_X / 2 - 0.2, LOW + 0.15, (NORTH + SOUTH) / 2 + 0.3));
    this.solid(-0.4, NORTH, LAB_X, D, H + 1, LOW - 0.3); // (what the camera mustn't go up into)
    // ducts, white panels and hanging lights over the corridor
    for (const [z, r] of [[27.2, 0.24], [27.9, 0.14], [28.3, 0.14]]) S.push(cyl(r, r, LAB_X, '#8c979b', LAB_X / 2, LOW - 0.32, z, 12, { rz: Math.PI / 2 }));
    for (const x of [5, 15.5, 27.8]) S.push(box(6, 0.1, 2.4, '#f1ede4', x, LOW - 0.62, 25));
    for (let x = 2.6; x < LAB_X; x += 4.6) {
      S.push(box(2.6, 0.08, 0.34, '#6d7a7e', x, 3.68, 29), box(0.02, 0.9, 0.02, METAL, x - 1, 4.1, 29), box(0.02, 0.9, 0.02, METAL, x + 1, 4.1, 29));
      L.push(box(2.4, 0.03, 0.24, '#ffffff', x, 3.63, 29));
    }

    // ---- walls: stone on the west, with the water wall in it
    ST.push(tbox(0.3, H, SOUTH + 0.6, -0.15, H / 2, SOUTH / 2, 2.6, 2.6));
    DK.push(tbox(0.24, 4.6, 5.4, 0.12, 2.3, 10.6, 2.2, 2.2));
    this.water = new THREE.Mesh(new THREE.PlaneGeometry(5, 4.4).rotateY(Math.PI / 2).translate(0.27, 2.35, 10.6), new THREE.MeshStandardMaterial({ map: waterTexture(), transparent: true, roughness: 0.15, depthWrite: false }));
    this.water.material.map.repeat.set(2, 1.4);
    this.root.add(this.water);
    for (const [w, d, x, z] of [[1.7, 0.2, 0.95, 7.8], [1.7, 0.2, 0.95, 13.4], [0.24, 5.8, 1.8, 10.6]]) S.push(box(w, 0.46, d, '#8f897d', x, 0.23, z));
    S.push(box(1.6, 0.02, 5.4, '#4f7f8d', 0.95, 0.34, 10.6));
    this.solid(0, 7.7, 1.92, 13.5, 0.48);
    // cedar slats over the way through to the corridor, and the glass box hung off them
    S.push(box(23.2, H - LOW, 0.14, '#8d4f29', 11.4, (H + LOW) / 2, NORTH + 0.12));
    for (let y = LOW + 0.1, k = 0; y < H; y += 0.2, k++) S.push(box(23.1, 0.12, 0.07, ['#b56c3a', '#a9622f', '#bf7843'][(k * 7) % 3], 11.4, y, NORTH + 0.02));
    S.push(box(9.4, 0.5, 7.2, '#e8e6e0', 10, 6.6, 20), box(9.4, 0.2, 7.2, '#e8e6e0', 10, 9.5, 20));
    for (const x of [5.35, 10, 14.65]) S.push(box(0.1, 2.6, 0.1, FRAME, x, 8.1, 16.45));
    S.push(box(9.3, 0.05, 0.05, STEEL, 10, 7.85, 16.6));
    G.push(box(9.2, 2.6, 0.03, '#a9d6cf', 10, 8.1, 16.45), box(0.03, 2.6, 7, '#a9d6cf', 5.35, 8.1, 20), box(0.03, 2.6, 7, '#a9d6cf', 14.65, 8.1, 20));
    for (const x of [6.6, 10, 13.4]) for (const z of [17.6, 19.8, 22]) L.push(cyl(0.13, 0.13, 0.02, '#ffffff', x, 6.34, z, 12));
    this.solid(5.3, 16.4, 14.7, NORTH, 9.6, 6.35);
    for (const x of [4.2, 10.8, 17.4]) {
      S.push(cyl(0.36, 0.36, LOW, '#c3beb3', x, LOW / 2, NORTH + 0.3, 18), cyl(0.39, 0.39, 0.16, '#3c4347', x, 0.08, NORTH + 0.3, 18));
      this.solid(x - 0.32, NORTH - 0.02, x + 0.32, NORTH + 0.62, H);
    }

    // ---- the north front by the doors: glass, with the plaza behind it
    this.solid(22.7, 0, W, NORTH, H);
    S.push(box(11.8, LOW - 2.9, 0.2, FRAME, 28.6, (LOW + 2.9) / 2, NORTH - 0.1), box(0.5, LOW, 0.3, '#c3beb3', 22.9, LOW / 2, NORTH - 0.1));
    for (let x = 24.2; x < LAB_X; x += 1.2) S.push(box(0.08, 2.9, 0.1, FRAME, x, 1.45, NORTH - 0.1));
    G.push(box(11.2, 2.9, 0.02, '#a9d6cf', 28.6, 1.45, NORTH - 0.1));
    for (const dx of [-0.13, 0.13]) S.push(box(0.04, 0.5, 0.05, METAL, 27.8 + dx, 1.1, NORTH + 0.02));
    this.addSign([{ t: 'EXIT', s: 0.7 }], { w: 0.62, h: 0.24, bg: '#b3262d', glow: true }, DOOR_X, 2.72, NORTH + 0.03, 0);

    // ---- the leaning yellow wall: the underside of the lecture halls
    S.push(box(LAB_X + 0.3, 5, 0.2, YELLOW, LAB_X / 2, 2.4, SOUTH - 0.48, { rx: LEAN }), box(LAB_X, 0.16, 0.12, '#4a5358', LAB_X / 2, 0.08, SOUTH - 0.12));
    this.solid(0, SOUTH - 0.35, LAB_X, D, H);
    for (const [x, n] of [[9, '1305'], [19.6, '1307']]) {
      const on = (w, h, d, c, dx, y, out = 0) => S.push(box(w, h, d, c, x + dx, y, SOUTH - y * 0.238 - 0.14 - out, { rx: LEAN }));
      on(2.7, 2.6, 0.1, '#e0a244', 0, 1.3);
      for (const s of [-1, 1]) on(1.05, 2.2, 0.08, '#8a5a34', s * 0.54, 1.1, 0.05), on(0.2, 0.8, 0.02, '#29323a', s * 0.36, 1.5, 0.1), on(0.04, 0.4, 0.05, STEEL, s * 0.1, 1.05, 0.12);
      const m = this.addSign([{ t: n, s: 0.62, c: GOLD }], { w: 1, h: 0.46, bg: MAROON }, x, 2.95, SOUTH - 2.95 * 0.238 - 0.16, 0);
      m.rotation.set(LEAN, Math.PI, 0);
    }
    const plate = this.addSign([{ t: 'MDCL', s: 0.5, c: '#7a003c' }, { t: 'LEARNING AND DISCOVERY', s: 0.2, c: '#5a3a10', b: 600 }], { w: 4.4, h: 1.3, bg: YELLOW }, 27.8, 2.3, SOUTH - 2.3 * 0.238 - 0.13, 0);
    plate.rotation.set(LEAN, Math.PI, 0);

    // ---- places to sit: cafe tables in the atrium, benches along the corridor
    const shells = [chairGeo('#34505f'), chairGeo('#6a2440'), chairGeo('#3b4147')];
    const chair = (x, z, rot) => {
      S.push(shells[this.seats.length % 3].clone().rotateY(rot).translate(x, 0, z));
      return this.seat(x, z, rot, { desk: false });
    };
    for (const [x, z] of [[5.6, 5.8], [9.4, 9.6], [6.4, 15.2], [12.6, 14.2], [16.8, 19.4], [10.6, 19.6]]) {
      S.push(cyl(0.48, 0.48, 0.04, WOOD, x, 0.73, z, 20), cyl(0.04, 0.04, 0.7, METAL, x, 0.36, z, 8), cyl(0.28, 0.3, 0.03, METAL, x, 0.015, z, 14));
      this.solid(x - 0.34, z - 0.34, x + 0.34, z + 0.34, 0.75);
      const t = rnd() * 0.8;
      for (let k = 0; k < 3; k++) {
        const a = t + (k * Math.PI * 2) / 3;
        chair(x + Math.sin(a) * 0.86, z + Math.cos(a) * 0.86, a + Math.PI);
      }
    }
    for (const x of [7.5, 14.1]) {
      S.push(box(2.6, 0.08, 0.5, WOOD, x, 0.42, NORTH + 0.5), box(2.2, 0.4, 0.3, '#8f897d', x, 0.2, NORTH + 0.5));
      this.solid(x - 1.3, NORTH + 0.25, x + 1.3, NORTH + 0.75, 0.46);
      for (const k of [-0.7, 0.7]) this.seat(x + k, NORTH + 0.55, 0, { desk: false, back: false });
    }

    this.buildLab(S, G, L, rnd);

    // ---- outside: the plaza, the brick across the way, trees (unlit: dimmed by the hour)
    this.lawn = new THREE.Mesh(new THREE.PlaneGeometry(170, 90).rotateX(-Math.PI / 2).translate(26, -0.3, -28), new THREE.MeshBasicMaterial());
    OUT.push(box(60, 0.02, 34, '#b9b4a9', 30, -0.22, 10));
    for (const [x, z, w, h, d, c] of [[-4, -44, 50, 14, 20, '#9c6a50'], [52, -40, 40, 18, 18, '#b7a98f'], [66, 4, 22, 13, 34, '#8f8676']]) {
      OUT.push(box(w, h, d, c, x, h / 2, z));
      for (let y = 2.4; y < h - 1; y += 3.4) OUT.push(box(w - 3, 1.5, 0.1, '#39424a', x, y, z + d / 2 + 0.06), box(0.1, 1.5, d - 3, '#39424a', x - w / 2 - 0.06, y, z));
    }
    const leaves = [];
    for (let i = 0; i < 18; i++) {
      const x = -24 + i * 5 + rnd() * 3, z = -8 - rnd() * 18, s = 0.8 + rnd() * 0.6;
      OUT.push(cyl(0.16 * s, 0.22 * s, 3 * s, '#4f4136', x, 1.5 * s, z, 6));
      for (const [dx, dy, dz] of [[0, 0, 0], [0.9, -0.5, 0.3], [-0.8, -0.4, -0.5], [0.1, 0.9, -0.2]]) leaves.push(ball(1.7 * s, '#ffffff', x + dx * s, (4 + dy) * s, z + dz * s));
    }
    this.outside = new THREE.Mesh(mergeGeometries(OUT), new THREE.MeshBasicMaterial({ vertexColors: true }));
    this.leaves = new THREE.Mesh(mergeGeometries(leaves), new THREE.MeshBasicMaterial());
    this.root.add(this.lawn, this.outside, this.leaves);

    // ---- the pieces, merged by material
    const add = (geos, mat, cast = true) => {
      const m = new THREE.Mesh(mergeGeometries(geos), mat);
      m.castShadow = cast;
      m.receiveShadow = true;
      this.root.add(m);
      return m;
    };
    this.solidMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.78 });
    add(S, this.solidMat);
    add(ST, new THREE.MeshStandardMaterial({ map: stoneTexture(false), roughness: 0.95 }));
    add(DK, new THREE.MeshStandardMaterial({ map: stoneTexture(true), roughness: 0.5 }));
    add(FL, new THREE.MeshStandardMaterial({ map: terrazzoTexture(), roughness: 0.38 }), false);
    const glass = new THREE.Mesh(mergeGeometries(G), new THREE.MeshStandardMaterial({ vertexColors: true, transparent: true, opacity: 0.16, roughness: 0.06, depthWrite: false }));
    glass.renderOrder = 2;
    this.root.add(glass, new THREE.Mesh(mergeGeometries(L), new THREE.MeshBasicMaterial({ color: new THREE.Color(2.1, 1.95, 1.7) })));
  }

  paint(geo, color) {
    const g = geo.index ? geo.toNonIndexed() : geo, c = new THREE.Color(color);
    const col = new Float32Array(g.attributes.position.count * 3);
    for (let i = 0; i < col.length; i += 3) (col[i] = c.r), (col[i + 1] = c.g), (col[i + 2] = c.b);
    g.setAttribute('color', new THREE.BufferAttribute(col, 3));
    g.deleteAttribute('uv');
    return g;
  }

  tree(S, x, z, rnd) {
    S.push(cyl(0.06, 0.09, 2.4, '#6a5442', x, 1.5, z, 7));
    for (const [dx, dy, dz, r] of [[0, 0, 0, 0.85], [0.55, -0.35, 0.2, 0.6], [-0.5, -0.25, -0.3, 0.65], [0.1, 0.65, 0.05, 0.6]]) S.push(ball(r, rnd() < 0.5 ? '#4d7a4c' : '#5f8c4e', x + dx, 3.1 + dy, z + dz));
  }

  /** The teaching lab: four benches of four places, fume hoods down the south side. */
  buildLab(S, G, L, rnd) {
    const TOPY = 3.4, x0 = LAB_X, z0 = NORTH, cx = (x0 + W) / 2, w = W - x0, dz = D - z0, cz = (z0 + D) / 2;
    S.push(box(w, 0.2, dz, '#d8d0bd', cx, -0.1, cz), box(w + 0.4, 0.25, dz + 0.4, '#f1ede4', cx, TOPY + 0.125, cz));
    S.push(box(w, TOPY, 0.2, CREAM, cx, TOPY / 2, z0 + 0.0), box(w, TOPY, 0.2, CREAM, cx, TOPY / 2, D + 0.1), box(0.2, TOPY, dz, CREAM, W + 0.1, TOPY / 2, cz));
    this.solid(x0, z0, W, D, H + 1, TOPY - 0.15);
    for (const z of [25.4, 30.4, 35.4]) for (const x of [38, 42.6, 47.2, 51.2]) L.push(box(1.9, 0.02, 0.5, '#ffffff', x, TOPY - 0.01, z));
    // the glass wall, with the way in
    const DOOR = [27.1, 29.1];
    for (const [a, b] of [[z0, DOOR[0]], [DOOR[1], D]]) {
      this.solid(x0 - 0.08, a, x0 + 0.08, b, TOPY);
      G.push(box(0.03, 2.5, b - a, '#a9d6cf', x0, 1.25, (a + b) / 2));
      for (let z = a; z <= b + 0.01; z += (b - a) / Math.round((b - a) / 1.3)) S.push(box(0.1, 2.5, 0.07, FRAME, x0, 1.25, z));
      S.push(box(0.1, 0.12, b - a, FRAME, x0, 0.06, (a + b) / 2));
    }
    S.push(box(0.14, LOW - 2.5, SOUTH + 0.2 - z0, FRAME, x0, (LOW + 2.5) / 2, (z0 + SOUTH) / 2), box(0.14, TOPY - 2.5, D - SOUTH, FRAME, x0, (TOPY + 2.5) / 2, (D + SOUTH) / 2));
    this.addSign([{ t: 'TEACHING LAB', s: 0.42, c: GOLD }, { t: 'No coat, no goggles, no lab', s: 0.24, b: 600 }], { w: 2.6, h: 0.72, bg: MAROON }, x0 - 0.09, 2.98, 28.1, -Math.PI / 2);

    // the coat rack, just inside on the right
    const rack = (this.rack = { x: x0 + 0.5, z: 31.4 });
    S.push(box(0.08, 0.08, 3, WOOD, x0 + 0.16, 1.75, rack.z));
    for (let k = 0; k < 7; k++) S.push(box(0.16, 1.05, 0.3, k % 3 === 1 ? '#e3e6e6' : '#f3f4f2', x0 + 0.26, 1.17, rack.z - 1.26 + k * 0.42, { ry: (rnd() - 0.5) * 0.3 }));
    this.solid(x0, rack.z - 1.5, x0 + 0.36, rack.z + 1.5, 1.8);

    // the benches
    const flaskGlass = [];
    for (const bz of [27.6, 33]) for (const bx of [41.7, 48.2]) {
      S.push(box(5, 0.05, 1.5, TOP, bx, 0.905, bz), box(4.8, 0.8, 1.3, CUPBOARD, bx, 0.48, bz), box(4.7, 0.08, 1.2, METAL, bx, 0.04, bz));
      for (const s of [-1, 1]) for (let k = 0; k < 6; k++) S.push(box(0.74, 0.72, 0.02, '#7d2340', bx - 2 + k * 0.8, 0.48, bz + s * 0.655), box(0.2, 0.02, 0.03, STEEL, bx - 2 + k * 0.8, 0.76, bz + s * 0.675));
      for (const dx of [-2.35, 0, 2.35]) S.push(box(0.1, 1.0, 0.1, '#b9bdbd', bx + dx, 1.42, bz));
      S.push(box(4.8, 0.03, 0.3, '#8d9aa5', bx, 1.62, bz));
      for (let k = 0; k < 15; k++) if (rnd() < 0.8) {
        const h = 0.12 + rnd() * 0.12;
        S.push(cyl(0.045, 0.045, h, ['#7a4a24', '#e8ecec', '#3f6f8f', '#e8ecec', '#d3b04a'][Math.floor(rnd() * 5)], bx - 2.2 + k * 0.31, 1.635 + h / 2, bz, 8), cyl(0.02, 0.02, 0.04, '#22262a', bx - 2.2 + k * 0.31, 1.655 + h, bz, 6));
      }
      this.solid(bx - 2.5, bz - 0.75, bx + 2.5, bz + 0.75, 0.93);
      this.solid(bx - 2.4, bz - 0.15, bx + 2.4, bz + 0.15, 1.9, 1.55);
      for (const s of [-1, 1]) for (const dx of [-1.2, 1.2]) {
        const x = bx + dx, z = bz + s * 1.14, fz = bz + s * 0.46;
        this.stations.push({ i: this.stations.length, x, z, wx: this.ox + x, wz: this.oz + z, rot: s > 0 ? Math.PI : 0, fx: x, fz, npc: null });
        // a burette on its stand over a flask, a wash bottle and a notebook
        S.push(box(0.2, 0.015, 0.14, '#3a3f44', x + 0.17, 0.94, fz), cyl(0.007, 0.007, 0.86, STEEL, x + 0.2, 1.37, fz, 6), box(0.2, 0.02, 0.02, METAL, x + 0.1, 1.55, fz), box(0.06, 0.02, 0.025, '#3f6f8f', x, 1.245, fz));
        S.push(cyl(0.035, 0.035, 0.14, '#eef2f2', x - 0.42, 1.0, fz, 8), cyl(0.008, 0.02, 0.07, '#b3262d', x - 0.42, 1.1, fz, 6), box(0.2, 0.012, 0.27, '#f1ece0', x - 0.3, 0.937, fz + s * 0.12, { ry: 0.2 }));
        flaskGlass.push(cyl(0.028, 0.088, 0.15, '#dff0f4', x, 1.01, fz, 14), cyl(0.028, 0.028, 0.07, '#dff0f4', x, 1.12, fz, 12), cyl(0.014, 0.014, 0.6, '#dff0f4', x, 1.56, fz, 8));
      }
    }
    const fg = new THREE.Mesh(mergeGeometries(flaskGlass), new THREE.MeshStandardMaterial({ vertexColors: true, transparent: true, opacity: 0.32, roughness: 0.05, depthWrite: false }));
    fg.renderOrder = 3;
    this.root.add(fg);
    // what's in the flasks and burettes: one of each per place, coloured and sized as people work
    const n = this.stations.length;
    this.liquid = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.052, 0.082, 1, 14).translate(0, 0.5, 0), new THREE.MeshStandardMaterial({ roughness: 0.2 }), n);
    this.titrant = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.01, 0.01, 1, 8).translate(0, 0.5, 0), new THREE.MeshStandardMaterial({ color: '#9fd0e6', roughness: 0.2 }), n);
    this.foam = new THREE.InstancedMesh(new THREE.IcosahedronGeometry(1, 2), new THREE.MeshStandardMaterial({ color: '#f285bb', roughness: 0.7 }), FOAM * 3);
    this.foam.count = 0;
    for (const m of [this.liquid, this.titrant, this.foam]) (m.frustumCulled = false), this.root.add(m);

    // fume hoods along the south wall
    for (const x of [37.6, 40.2, 42.8, 45.4]) {
      S.push(box(2.3, 0.9, 0.95, CUPBOARD, x, 0.45, D - 0.5), box(2.4, 0.05, 1, TOP, x, 0.92, D - 0.5), box(2.4, 0.8, 0.95, '#d9dcda', x, 2.75, D - 0.5), box(2.2, 1.4, 0.05, '#c8cdcb', x, 1.65, D - 0.05));
      for (const s of [-1, 1]) S.push(box(0.1, 1.45, 0.95, '#d9dcda', x + s * 1.15, 1.65, D - 0.5));
      S.push(box(2.1, 0.06, 0.05, STEEL, x, 1.5, D - 0.94), cyl(0.07, 0.11, 0.2, '#a9d6cf', x - 0.4, 1.05, D - 0.45, 10), cyl(0.06, 0.06, 0.24, '#7a4a24', x + 0.3, 1.07, D - 0.35, 8));
      G.push(box(2.1, 0.85, 0.02, '#a9d6cf', x, 1.93, D - 0.94));
      L.push(box(1.8, 0.02, 0.2, '#ffffff', x, 2.34, D - 0.5));
    }
    this.solid(36.4, D - 1, 46.6, D, 3.2);
    // fridge, a counter with sinks along the north wall, the board, the poster, the safety shower
    S.push(box(0.9, 2, 0.8, '#eceeed', 51.9, 1, D - 0.45), box(0.03, 0.6, 0.05, STEEL, 51.55, 1.3, D - 0.88));
    this.solid(51.4, D - 0.9, 52.4, D, 2);
    S.push(box(14, 0.05, 0.6, TOP, 44.5, 0.905, z0 + 0.4), box(14, 0.86, 0.55, CUPBOARD, 44.5, 0.45, z0 + 0.38));
    for (const x of [40, 49]) S.push(box(0.7, 0.02, 0.4, STEEL, x, 0.935, z0 + 0.42), cyl(0.015, 0.015, 0.34, STEEL, x, 1.1, z0 + 0.2, 6), box(0.02, 0.02, 0.2, STEEL, x, 1.27, z0 + 0.3));
    this.solid(37.5, z0, 51.5, z0 + 0.7, 0.93);
    this.addSign([{ t: 'TODAY: TITRATION', s: 0.18, c: '#7a003c' }, { t: '1. Let the base run in, slower and slower', s: 0.115, b: 600 }, { t: '2. The pink takes longer to fade near the end', s: 0.115, b: 600 }, { t: '3. Stop at the first faint pink that stays', s: 0.115, b: 600 }, { t: 'Do NOT just leave the tap open', s: 0.13, c: '#b3262d' }], { w: 3.8, h: 1.5, bg: '#f8f9f7', fg: '#26323a' }, 44.5, 1.95, z0 + 0.11, 0);
    const poster = new THREE.Mesh(new THREE.PlaneGeometry(2.6, 1.5), new THREE.MeshStandardMaterial({ map: periodicTexture(), roughness: 0.8 }));
    poster.position.set(W - 0.01, 1.9, 30.3);
    poster.rotation.y = -Math.PI / 2;
    this.root.add(poster);
    S.push(cyl(0.025, 0.025, 2.5, '#3f8f5a', 52.4, 1.25, 25, 8), box(0.6, 0.03, 0.03, '#3f8f5a', 52.1, 2.45, 25), cyl(0.05, 0.15, 0.08, '#e7c93a', 51.85, 2.4, 25, 12), cyl(0.16, 0.1, 0.1, '#e7c93a', 52.3, 1, 25, 12));
    this.solid(52.2, 24.8, 52.6, 25.2, 2.5);
  }

  light() {
    const s = this.scene;
    this.ambient(0.5);
    this.hemi = new THREE.HemisphereLight(0xfff6e8, 0xa89a86, 1.25);
    s.add(this.hemi);
    const cx = this.ox + W / 2, cz = this.oz + D / 2, F = this.floor;
    // the ceiling lights, as one light straight down from below every ceiling (see Thode)
    const down = (this.down = new THREE.DirectionalLight(0xfff2e0, 1.15));
    down.position.set(cx, F + 2.4, cz + 0.02);
    down.target.position.set(cx, F, cz);
    Object.assign(down.shadow.camera, { left: -W / 2 - 1, right: W / 2 + 1, top: D / 2 + 1, bottom: -D / 2 - 1, near: 0.02, far: 2.8 });
    down.shadow.mapSize.set(2048, 2048);
    down.shadow.bias = -0.0006;
    down.shadow.normalBias = 0.02;
    // the sun through the curved glass, from the north-east (morning light, all day: it's the look of the place)
    const sun = (this.sun = new THREE.DirectionalLight(0xfff1da, 2.6));
    sun.position.set(this.ox + 10 + 34, F + 34, this.oz + 16 - 28);
    sun.target.position.set(this.ox + 10, F, this.oz + 16);
    Object.assign(sun.shadow.camera, { left: -34, right: 34, top: 24, bottom: -24, near: 5, far: 110 });
    sun.shadow.mapSize.set(2048, 2048);
    sun.shadow.bias = -0.0006;
    sun.shadow.normalBias = 0.04;
    s.add(down, down.target, sun, sun.target);
  }

  /** The people who are always here: some in the atrium, a few working in the lab, and the TA. */
  populate() {
    const rnd = mulberry32(Math.floor(Date.now() / 864e5) * 6151 + 5);
    const pool = [...this.seats];
    for (let k = 0; k < 7; k++) {
      const s = pool.splice(Math.floor(rnd() * pool.length), 1)[0];
      s.npc = this.person(rnd, s.x, s.z, s.rot, { speed: 0, mode: 'sit' });
      s.npc.seat = s;
    }
    this.person(rnd, 12.4, 28.4, Math.PI / 2, { speed: 0, mode: 'walk', lookYaw: 0.3 });
    this.person(rnd, 13.5, 28.5, -Math.PI / 2, { speed: 0, mode: 'walk', lookYaw: -0.3 });
    this.person(rnd, 21.8, 29.2, Math.PI, { speed: 0, mode: 'walk', phone: true });
    for (const i of [1, 6, 12]) {
      const s = this.stations[i];
      s.npc = this.person(rnd, s.x, s.z, s.rot, { speed: 0, mode: 'walk', lab: true }, 1);
    }
    this.person(rnd, 37.1, 25.6, -2.2, { speed: 0, mode: 'walk', lookYaw: 0.25 }, 1); // the TA, watching the door
  }

  // ---------------------------------------------------------------------------------------------- using it
  stationTaken(st) {
    if (st.npc) return true;
    for (const r of this.game.others.remote.values()) if (r.inside === this.code && (r.lab?.station === st.i || Math.hypot(r.to.x - st.wx, r.to.z - st.wz) < 0.45)) return true;
    return false;
  }

  /** What E would do from here. */
  interaction(pos) {
    const lx = pos.x - this.ox, lz = pos.z - this.oz, lab = this.game.lab;
    let best = null, bd = Infinity;
    const consider = (d, it) => {
      if (d < bd) (bd = d), (best = it);
    };
    const dd = Math.hypot(lx - DOOR_X, lz - (NORTH + 0.9));
    if (dd < 2.3) consider(dd - 1.4, { type: 'leave', text: 'Leave MDCL' });
    const at = (x, z) => ({ x: this.ox + x, z: this.oz + z, r: 6 });
    if (lx > LAB_X) {
      const dr = Math.abs(lz - this.rack.z) < 1.5 ? lx - this.rack.x : Math.hypot(lx - this.rack.x, lz - this.rack.z);
      if (dr < 1.7) consider(dr, { type: 'coat', text: lab.coat ? (lab.coat === 2 ? 'Swap your pink coat for a clean one' : 'Hang up your lab coat') : 'Put on a lab coat and goggles' });
      for (const s of this.stations) {
        const d = Math.hypot(lx - s.x, lz - s.z);
        if (d < 1.1 && !this.stationTaken(s)) consider(d, { type: 'station', station: s, text: lab.coat ? 'Start a titration' : 'You need a lab coat first (by the door)' });
      }
      return best;
    }
    for (const s of this.seats) {
      const d = Math.hypot(lx - s.x, lz - s.z);
      if (d < 1.1 && !this.taken(s)) consider(d - 0.5, { type: 'seat', seat: s, text: 'Sit down' });
    }
    const info = (x, z, r, text, title, blurb) => {
      const d = Math.hypot(lx - x, lz - z);
      if (d < r) consider(d + 0.6, { type: 'info', text, info: { code: 'MDCL', title, meta: 'Inside MDCL', blurb, anchor: at(x, z) } });
    };
    info(2.6, 10.6, 2.4, 'Look at the water wall', 'The atrium', 'A three-storey drum of curved glass with a garden and running water in it, at the corner of the building. The glass box hanging overhead is a meeting space with a very good view.');
    for (const [x, n] of [[9, '1305'], [19.6, '1307']]) info(x, SOUTH - 1.2, 2.2, `Try the doors of ${n}`, `Lecture hall ${n}`, 'One of the big halls used for first-year courses. There’s a lecture on. Everyone turned around to look at you.');
    return best;
  }

  /** Foam everywhere, from the flask at this place. */
  boom(station) {
    const st = this.stations[station];
    if (!st) return;
    const seed = mulberry32(station * 97 + this.booms.length);
    const bits = Array.from({ length: FOAM }, () => ({ a: seed() * 6.283, v: 0.3 + seed() * 1.5, up: 2.2 + seed() * 3.2, r: 0.04 + seed() * 0.1, t0: seed() * 0.9 }));
    this.booms.push({ st, bits, t: 0 });
    if (this.booms.length > 3) this.booms.shift();
  }

  /** Every frame while you're inside. `work`: [{ station, vol (mL), pink 0..1 }] for everyone at a bench. */
  update(dt, work) {
    const day = 1 - U.uNight.value, un = this.game.sky.uniforms;
    this.sun.intensity = 2.6 * day;
    this.bg.copy(un.uHorizon.value).lerp(un.uZenith.value, 0.3);
    const dim = 0.06 + 0.94 * day, season = U.uSeason.value;
    this.lawn.material.color.set(season === 2 ? '#dfe5ea' : season === 1 ? '#8a8a4e' : '#6f8f4f').multiplyScalar(dim);
    this.outside.material.color.setScalar(dim);
    this.leaves.visible = season !== 2;
    this.leaves.material.color.set(season === 1 ? '#c2772e' : '#4c7741').multiplyScalar(dim);
    this.water.material.map.offset.y += dt * 0.35;
    this.updatePeople(dt);

    for (const s of this.stations) {
      const w = work.find((q) => q.station === s.i), vol = w ? w.vol : 0, pink = w ? w.pink : s.npc ? 0.25 : 0;
      _m.makeScale(1, 0.05 + Math.min(1, vol / 40) * 0.075, 1).setPosition(s.fx, 0.938, s.fz);
      this.liquid.setMatrixAt(s.i, _m);
      this.liquid.setColorAt(s.i, pinkness(pink, _c));
      _m.makeScale(1, Math.max(0.02, 0.56 * (1 - vol / 50)), 1).setPosition(s.fx, 1.27, s.fz);
      this.titrant.setMatrixAt(s.i, _m);
    }
    this.liquid.instanceMatrix.needsUpdate = this.titrant.instanceMatrix.needsUpdate = this.liquid.instanceColor.needsUpdate = true;

    let k = 0;
    for (const b of this.booms) {
      b.t += dt;
      for (const q of b.bits) {
        const t = b.t - q.t0;
        if (t < 0) continue;
        const land = (q.up + Math.sqrt(q.up * q.up + 4 * 4.5 * 1.05)) / 9, u = Math.min(t, land);
        const r = q.r * Math.min(1, t * 5) * Math.max(0, Math.min(1, (5.5 - b.t) / 1.5));
        _m.makeScale(r, r * (t > land ? 0.5 : 1), r).setPosition(b.st.fx + Math.sin(q.a) * q.v * u, Math.max(0.03, 1.1 + q.up * u - 4.5 * u * u), b.st.fz + Math.cos(q.a) * q.v * u);
        this.foam.setMatrixAt(k++, _m);
      }
    }
    this.booms = this.booms.filter((b) => b.t < 5.5);
    this.foam.count = k;
    this.foam.instanceMatrix.needsUpdate = true;
  }
}

const FOAM = 90;
const _m = new THREE.Matrix4(), _c = new THREE.Color();
const CLEAR = new THREE.Color('#dcebf0'), FAINT = new THREE.Color('#f6b3d3'), HOT = new THREE.Color('#df0f78');
/** The colour of the flask: 0 clear, about 0.3 the faint pink you want, 1 far too much. */
export function pinkness(p, out = new THREE.Color()) {
  return p < 0.3 ? out.copy(CLEAR).lerp(FAINT, p / 0.3) : out.copy(FAINT).lerp(HOT, Math.min(1, (p - 0.3) / 0.7));
}
