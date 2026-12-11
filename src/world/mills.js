import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { mulberry32 } from '../util/math.js';
import { box, canvasTexture, GOLD, MAROON, METAL, STEEL, tbox, WHITE } from './interior.js';
import { booksTexture, LibraryInterior, tileCarpet } from './library.js';

export const MILLS = 'Mills Memorial Library';

/**
 * Inside Mills: the humanities and social sciences library, as one big main floor off the north doors. A stylised
 * floor, not a survey of the real one: a reading room of long oak tables with green banker's lamps, carrels along the
 * tall west windows, the stacks to the east, and to the south a computer bench and booths for group work.
 */
const W = 30, D = 32, H = 4.4, DOOR_X = 4.5;
const PLASTER = '#e7e0d1', OAK = '#a87b4f', OAK_D = '#6d4a2e';

/** Cream plaster above an oak wainscot: one repeat is 2 m wide, H tall. */
const wallTexture = () =>
  canvasTexture(256, 512, (g, w, h) => {
    const rnd = mulberry32(3);
    g.fillStyle = PLASTER;
    g.fillRect(0, 0, w, h);
    for (let i = 0; i < 3000; i++) (g.fillStyle = rnd() < 0.5 ? 'rgba(255,255,255,0.05)' : 'rgba(0,0,0,0.035)'), g.fillRect(rnd() * w, rnd() * h, 2, 2);
    const wy = h * (1 - 1.1 / H); // the wainscot is 1.1 m tall
    g.fillStyle = OAK;
    g.fillRect(0, wy, w, h - wy);
    g.fillStyle = OAK_D;
    g.fillRect(0, wy, w, 6);
    g.fillRect(0, h - 10, w, 10);
    for (let x = 0; x < w; x += w / 2) g.fillRect(x, wy, 3, h - wy), g.strokeRect(x + 14, wy + 16, w / 2 - 28, h - wy - 36);
  });

export class MillsInterior extends LibraryInterior {
  constructor(game, door, floor) {
    super(game, {
      code: 'l',
      name: 'Mills Library',
      short: 'Mills',
      door,
      size: { W, D, H },
      at: { x: DOOR_X, z: 0 },
      wall: 'n',
      win: 'w',
      floor,
      breakTip: 'Stretch your legs, get some water, come back.',
      desk: { x: 13, z: 3.3, title: 'Mills Library', blurb: 'The humanities and social sciences library. Find a free seat anywhere on the floor and press E to sit. At a desk you can start a focus timer, and anyone else in here can see you’re studying and join your session. The timer keeps running if you switch to another tab.' },
    });
    this.where = 'Inside, on the main floor';
  }

  build() {
    const S = this.S, G = this.glass, L = this.glow, WALL = [];
    this.regulars = 11;
    this.staff = [[13.2, 5.35, Math.PI, { lookYaw: -0.3 }], [24.4, 8.2, Math.PI / 2, { phone: true }]];

    // floor: burgundy and taupe carpet tiles, with stone through the entrance
    const carpet = new THREE.Mesh(tbox(W, 0.2, D, W / 2, -0.1, D / 2, 4, 4), new THREE.MeshStandardMaterial({ map: tileCarpet(23, ['#6b2b36', '#652733', '#70303b', '#5e2530'], [['#8a7752', 0.03], ['#3c3f44', 0.05]]), roughness: 0.95 }));
    carpet.receiveShadow = true;
    S.push(box(7, 0.012, 6.6, '#bdb4a3', DOOR_X + 0.5, 0.006, 3.3));
    S.push(box(16, 0.012, 7, '#bdb4a3', 20.5, 0.006, 28.4)); // under the computers

    // ceiling: white plaster coffers, a lay-in light in each
    S.push(box(W + 0.6, 0.3, D + 0.6, WHITE, W / 2, H + 0.15, D / 2));
    for (let z = 2.4; z < D; z += 2.4) S.push(box(W, 0.28, 0.22, '#dcd6cb', W / 2, H - 0.14, z));
    for (let x = 2.5; x < W; x += 2.5) S.push(box(0.22, 0.28, D, '#dcd6cb', x, H - 0.14, D / 2));
    for (let x = 1.25; x < W; x += 2.5) for (let z = 1.2; z < D; z += 2.4) if ((Math.round(x / 2.5) + Math.round(z / 2.4)) % 2 === 0) L.push(box(1.1, 0.02, 0.6, '#ffffff', x, H - 0.02, z));

    // walls: plaster over oak; tall windows down the west side; the doors in the north wall
    const wall = (w, h, d, x, y, z) => WALL.push(tbox(w, h, d, x, y, z, 2, H));
    wall(DOOR_X - 1.1, H, 0.3, (DOOR_X - 1.1) / 2, H / 2, -0.15);
    wall(W - DOOR_X - 1.1, H, 0.3, (W + DOOR_X + 1.1) / 2, H / 2, -0.15);
    wall(2.2, H - 2.4, 0.3, DOOR_X, (H + 2.4) / 2, -0.15);
    wall(W + 0.6, H, 0.3, W / 2, H / 2, D + 0.15);
    wall(0.3, H, D, W + 0.15, H / 2, D / 2);
    // west: a wall up to the sill, windows to 3.6 m, mullions every 1.6 m
    wall(0.3, 0.75, D - 6, -0.15, 0.375, (D + 6) / 2);
    wall(0.3, H - 3.6, D - 6, -0.15, (H + 3.6) / 2, (D + 6) / 2);
    wall(0.3, H, 6, -0.15, H / 2, 3);
    for (let z = 6; z <= D; z += 1.6) S.push(box(0.12, 2.85, 0.1, '#e9e4d8', 0.02, 2.175, Math.min(z, D - 0.05)));
    S.push(box(0.26, 0.05, D - 6, '#dcd4c2', 0.1, 0.77, (D + 6) / 2)); // the sill
    G.push(box(0.02, 2.85, D - 6, '#9fc4d8', -0.16, 2.175, (D + 6) / 2));
    // the doors: two glass leaves in a dark frame
    for (const x of [DOOR_X - 1.05, DOOR_X, DOOR_X + 1.05]) S.push(box(0.09, 2.4, 0.1, METAL, x, 1.2, -0.08));
    S.push(box(2.2, 0.1, 0.1, METAL, DOOR_X, 2.4, -0.08), box(2.2, 0.16, 0.1, METAL, DOOR_X, 0.08, -0.08));
    G.push(box(2.1, 2.3, 0.02, '#9fc4d8', DOOR_X, 1.2, -0.16));
    for (const x of [DOOR_X - 0.13, DOOR_X + 0.13]) S.push(box(0.04, 0.5, 0.04, STEEL, x, 1.1, 0.02));
    this.addSign([{ t: 'EXIT', s: 0.7 }], { w: 0.62, h: 0.24, bg: '#b3262d', glow: true }, DOOR_X, 2.68, 0.03, 0);
    // the book-detector gates inside the doors
    for (const x of [DOOR_X - 1.2, DOOR_X + 1.2]) {
      S.push(box(0.07, 1.5, 0.5, '#d8d5cf', x, 0.75, 2.6), box(0.16, 0.06, 0.56, METAL, x, 0.03, 2.6));
      this.solid(x - 0.05, 2.35, x + 0.05, 2.85, 1.5);
    }

    // columns, cased in oak to head height
    for (const x of [8.25, 15, 23]) for (const z of [8, 15, 22]) {
      this.column(x, z, 0.62, PLASTER);
      S.push(box(0.68, 1.1, 0.68, OAK, x, 0.55, z));
    }

    // ---- the service desk, east of the doors, and a maroon wall behind it with the library's name
    S.push(box(6.4, 1.02, 0.7, OAK_D, 13, 0.51, 4.3), box(6.6, 0.05, 0.86, '#efe9dc', 13, 1.045, 4.3), box(0.7, 1.02, 1.6, OAK_D, 9.95, 0.51, 5));
    S.push(box(6.4, 0.1, 0.02, GOLD, 13, 0.82, 3.94));
    for (const x of [11.6, 14.6]) S.push(box(0.5, 0.32, 0.03, METAL, x, 1.3, 4.45, { ry: Math.PI + 0.2 }), box(0.06, 0.12, 0.06, METAL, x, 1.12, 4.47), box(0.34, 0.02, 0.14, '#3a3f44', x, 1.08, 4.2));
    this.solid(9.6, 3.95, 16.2, 4.65, 1.07);
    this.solid(9.6, 3.95, 10.3, 5.8, 1.07);
    S.push(box(10, 2.9, 0.22, MAROON, 14, 1.45, 6.6), box(10.1, 0.08, 0.28, GOLD, 14, 2.94, 6.6));
    this.solid(9, 6.48, 19, 6.72, 2.95);
    this.addSign([{ t: 'MILLS MEMORIAL LIBRARY', s: 0.36, c: GOLD }, { t: 'HUMANITIES & SOCIAL SCIENCES', s: 0.18, c: '#fbf8f2', b: 600 }], { w: 6.6, h: 1.25, bg: MAROON }, 14, 2.05, 6.485, Math.PI);
    this.addSign([{ t: 'QUIET FLOOR', s: 0.4, c: '#fbf8f2' }, { t: 'Whispers only. You’ve got this.', s: 0.17, c: GOLD, b: 600 }], { w: 5, h: 1.3, bg: '#4a0024' }, 14, 1.75, 6.715, 0);

    // a display case from the archives, by the doors
    S.push(box(2.4, 0.85, 0.8, OAK_D, 3.5, 0.425, 7.3), box(2.44, 0.03, 0.84, OAK, 3.5, 0.865, 7.3));
    G.push(box(2.36, 0.62, 0.76, '#d4e8f2', 3.5, 1.19, 7.3));
    S.push(box(2.4, 0.03, 0.8, METAL, 3.5, 1.515, 7.3));
    S.push(box(0.36, 0.03, 0.26, '#d9c9a3', 2.8, 0.89, 7.3, { ry: 0.15 }), box(0.3, 0.05, 0.22, '#5a2e22', 3.5, 0.9, 7.25), box(0.42, 0.02, 0.3, '#e8dfc8', 4.2, 0.885, 7.35, { ry: -0.2 }));
    this.solid(2.3, 6.9, 4.7, 7.7, 1.52);
    this.extras.push({ x: 3.5, z: 6.5, r: 1.8, item: { type: 'info', text: 'Look in the display case', info: { title: 'From the archives', meta: 'Display case', blurb: 'McMaster’s William Ready Division of Archives and Research Collections looks after rare books, maps and papers, Bertrand Russell’s archive among them. A few of them take turns in this case.' } } });

    // ---- the reading room: long oak tables with green banker's lamps
    for (const x of [5.4, 11.3]) for (const z of [10.6, 14.2, 17.8, 21.4]) this.table(x, z, { top: OAK, under: OAK_D, lamps: 'green', shell: x > 8 ? '#4b2a1e' : '#3b2a20' });

    // carrels along the windows, looking out (oak, with low sides)
    for (let z = 7.4; z < D - 1; z += 1.6) this.carrel(z);

    // ---- the stacks, to the east
    let k = 0;
    for (let z = 9.2; z < 23; z += 2.2) {
      this.stacks(19.6, z, 5.6, { shelf: '#efe9dc', k: k++ });
      this.stacks(26.6, z, 5.6, { shelf: '#efe9dc', k: k++ });
    }
    for (const [x, t] of [[19.6, 'B – HX'], [26.6, 'J – PZ']]) this.addSign([{ t, s: 0.55 }], { w: 1.2, h: 0.3, bg: '#2c3033' }, x, 2.6, 8.84, Math.PI);

    // ---- south: computer benches and round tables for group work
    for (const z of [26.4, 29.4]) this.computers(13.5, 27.5, z);
    for (const x of [3.6, 7.3, 11]) this.booth(x, 29.6);
    this.planter(28.9, 25.2);
    this.planter(29.2, 1.2);
    this.planter(17.5, 1.2);

    this.outsideView(11, [[40, 6, 30, 16, 40, '#b2a68f'], [52, 54, 28, 12, 34, '#9b8f7d']]);
    const walls = new THREE.Mesh(mergeGeometries(WALL), new THREE.MeshStandardMaterial({ map: wallTexture(), roughness: 0.9 }));
    walls.castShadow = walls.receiveShadow = true;
    this.finish({ booksTex: booksTexture(58), extra: [carpet, walls] });
  }

  /** A carrel against the west windows at z, with its chair. */
  carrel(z) {
    const S = this.S;
    S.push(box(0.72, 0.04, 1.5, OAK, 0.66, 0.725, z), box(0.04, 0.7, 1.5, OAK_D, 0.32, 0.36, z));
    for (const s of [-1, 1]) S.push(box(0.72, 1.05, 0.035, OAK_D, 0.66, 0.525, z + s * 0.75));
    this.solid(0.3, z - 0.77, 1.02, z + 0.77, 0.75);
    this.chair(1.32, z, -Math.PI / 2, undefined, '#3b2a20');
  }

  /** A bench of computers from x0 to x1 at z, with seats on both sides. */
  computers(x0, x1, z) {
    const S = this.S, cx = (x0 + x1) / 2, len = x1 - x0;
    S.push(box(len, 0.04, 1.2, '#e6e1d6', cx, 0.73, z), box(len, 0.66, 0.06, '#7d7a74', cx, 0.36, z), box(len, 0.3, 0.04, '#cfc9bd', cx, 0.9, z));
    this.solid(x0, z - 0.6, x1, z + 0.6, 0.76);
    for (let x = x0 + 0.75; x < x1 - 0.5; x += 1.5) for (const s of [-1, 1]) {
      S.push(box(0.54, 0.34, 0.03, '#1d2022', x, 1.08, z + s * 0.2), box(0.5, 0.3, 0.005, '#3f6f93', x, 1.08, z + s * 0.218), box(0.06, 0.2, 0.06, '#1d2022', x, 0.84, z + s * 0.17));
      S.push(box(0.42, 0.02, 0.14, '#2a2d30', x, 0.76, z + s * 0.42));
      this.chair(x, z + s * 0.98, s < 0 ? 0 : Math.PI, undefined, '#2f3437');
    }
  }

  /** A round table for four, for group work. */
  booth(x, z) {
    this.roundTable(x, z, '#efe9dc', '#4b2a1e');
  }
}
