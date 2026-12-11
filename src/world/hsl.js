import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { ball, box, cyl, METAL, part, STEEL, tbox, WHITE } from './interior.js';
import { booksTexture, LibraryInterior, tileCarpet } from './library.js';

/** The Health Sciences Centre's footprint on the map (it carries the hospital's name). */
export const HSC = 'McMaster Children\'s Hospital';

/**
 * Inside the Health Sciences Library, off the HSC's west doors. A stylised floor, not a survey of the real one. The one
 * thing borrowed from the real building is overhead: the HSC is known for leaving its services out in the open, ducts
 * and pipes painted by what they carry, so the ceiling here is a tangle of colour. Under it: glass group-study rooms
 * along the north wall, white tables, carrels by the windows, the journal stacks to the east, and a teaching skeleton.
 */
const W = 30, D = 26, H = 4.4, DOOR_Z = 12;
const TEAL = '#1f6f78', DUCT = ['#e2b23a', '#3b7cc4', '#c8452f', '#4f9a5a', '#e07b2c'];

export class HslInterior extends LibraryInterior {
  constructor(game, door, floor) {
    super(game, {
      code: 'h',
      name: 'Health Sciences Library',
      short: 'HSL',
      door,
      size: { W, D, H },
      at: { x: 0, z: DOOR_Z },
      wall: 'w',
      win: 'w',
      floor,
      breakTip: 'Stretch, refill your water, say hi to the skeleton.',
      desk: { x: 7.3, z: DOOR_Z, title: 'Health Sciences Library', blurb: 'The library for medicine, nursing, midwifery and the rehabilitation sciences, inside the Health Sciences Centre. Find a free seat and press E to sit. At a desk you can start a focus timer, and anyone else in here can see you’re studying and join your session. The timer keeps running if you switch to another tab.' },
    });
    this.where = 'Inside the Health Sciences Centre';
  }

  build() {
    const S = this.S, G = this.glass, L = this.glow, WALL = [];
    this.regulars = 10;
    this.staff = [[9.25, DOOR_Z + 0.4, -Math.PI / 2, { lookYaw: 0.3 }]];

    // floor: teal and grey carpet tiles, pale terrazzo through the entrance
    const carpet = new THREE.Mesh(tbox(W, 0.2, D, W / 2, -0.1, D / 2, 4, 4), new THREE.MeshStandardMaterial({ map: tileCarpet(61, ['#55606a', '#4f5a64', '#5a6670', '#4b565f'], [['#1f6f78', 0.06], ['#7aa8a4', 0.08]]), roughness: 0.95 }));
    carpet.receiveShadow = true;
    S.push(box(6, 0.012, 6.4, '#d6d2c8', 3, 0.006, DOOR_Z));

    // ceiling: dark, open, with the services hung under it in their colours
    S.push(box(W + 0.6, 0.3, D + 0.6, '#3b4045', W / 2, H + 0.15, D / 2));
    for (let x = 3; x < W; x += 6) S.push(box(0.4, 0.55, D, '#4a5056', x, H - 0.27, D / 2)); // the beams
    const runs = [[2.2, 0.32, 0], [5.6, 0.18, 1], [8.4, 0.24, 2], [12.8, 0.4, 0], [16.4, 0.14, 3], [19.6, 0.22, 4], [23.6, 0.32, 1], [24.4, 0.12, 2]];
    for (const [z, r, c] of runs) {
      const y = H - 0.75 - (c % 2) * 0.18;
      S.push(cyl(r, r, W, DUCT[c], W / 2, y, z, 14, { rz: Math.PI / 2 }));
      for (let x = 1.5; x < W; x += 3) S.push(box(0.03, H - y - r, 0.03, METAL, x, (H + y + r) / 2, z));
    }
    S.push(box(W, 0.6, 0.5, '#a9b0b6', W / 2, H - 0.62, 10.6)); // a big square supply duct
    for (let x = 0.5; x < W; x += 4) S.push(box(0.5, 0.02, 0.4, '#5a6066', x + 1.5, H - 0.93, 10.6));
    for (const z of [4, 15, 21]) S.push(box(W, 0.06, 0.3, '#8b9197', W / 2, H - 1.02, z)); // cable trays
    for (const x of [4.5, 10.5, 16.5, 22.5, 27.5]) for (let z = 2.2; z < D; z += 3.6) {
      L.push(box(0.22, 0.04, 1.6, '#ffffff', x, H - 1.22, z));
      S.push(box(0.3, 0.07, 1.68, '#2c3033', x, H - 1.17, z));
      for (const dz of [-0.6, 0.6]) S.push(box(0.012, 1.1, 0.012, METAL, x, H - 0.6, z + dz));
    }

    // walls: white; windows either side of the doors in the west wall
    const wall = (w, h, d, x, y, z) => WALL.push(tbox(w, h, d, x, y, z, 4, H));
    wall(W + 0.6, H, 0.3, W / 2, H / 2, -0.15);
    wall(W + 0.6, H, 0.3, W / 2, H / 2, D + 0.15);
    wall(0.3, H, D, W + 0.15, H / 2, D / 2);
    wall(0.3, 0.6, DOOR_Z - 1.1, -0.15, 0.3, (DOOR_Z - 1.1) / 2);
    wall(0.3, 0.6, D - DOOR_Z - 1.1, -0.15, 0.3, (D + DOOR_Z + 1.1) / 2);
    wall(0.3, H - 3, D, -0.15, (H + 3) / 2, D / 2);
    for (let z = 0.6; z < D; z += 2) if (Math.abs(z - DOOR_Z) > 1.3) S.push(box(0.1, 2.4, 0.08, METAL, 0.02, 1.8, z));
    for (const z of [DOOR_Z - 1.15, DOOR_Z + 1.15]) S.push(box(0.12, 2.4, 0.12, METAL, 0.02, 1.8, z));
    G.push(box(0.02, 2.4, DOOR_Z - 1.2, '#9fc4d8', -0.16, 1.8, (DOOR_Z - 1.2) / 2), box(0.02, 2.4, D - DOOR_Z - 1.2, '#9fc4d8', -0.16, 1.8, (D + DOOR_Z + 1.2) / 2));
    // the doors (glass, to the floor)
    G.push(box(0.02, 2.4, 2.2, '#9fc4d8', -0.16, 1.2, DOOR_Z));
    S.push(box(0.1, 0.12, 2.3, METAL, -0.08, 0.06, DOOR_Z), box(0.1, 0.1, 2.3, METAL, -0.08, 2.4, DOOR_Z), box(0.1, 2.4, 0.08, METAL, -0.08, 1.2, DOOR_Z));
    for (const z of [DOOR_Z - 0.13, DOOR_Z + 0.13]) S.push(box(0.04, 0.5, 0.04, STEEL, 0.02, 1.1, z));
    this.addSign([{ t: 'EXIT', s: 0.7 }], { w: 0.62, h: 0.24, bg: '#b3262d', glow: true }, 0.04, 2.7, DOOR_Z, Math.PI / 2);
    for (const z of [DOOR_Z - 1.25, DOOR_Z + 1.25]) {
      S.push(box(0.5, 1.5, 0.07, '#d8d5cf', 2.4, 0.75, z), box(0.56, 0.06, 0.16, METAL, 2.4, 0.03, z));
      this.solid(2.15, z - 0.05, 2.65, z + 0.05, 1.5);
    }

    // columns, round, in white
    for (const x of [12, 18, 24]) for (const z of [6.5, 19.5]) {
      S.push(cyl(0.32, 0.32, H, WHITE, x, H / 2, z, 16));
      this.solid(x - 0.3, z - 0.3, x + 0.3, z + 0.3, H);
    }

    // ---- the service desk, facing the doors, and a teal wall behind it with the library's name
    S.push(box(0.7, 1.02, 4.6, '#d9dcdf', 8.3, 0.51, DOOR_Z), box(0.86, 0.05, 4.8, WHITE, 8.3, 1.045, DOOR_Z), box(0.02, 0.14, 4.6, TEAL, 7.94, 0.84, DOOR_Z));
    for (const z of [DOOR_Z - 1.2, DOOR_Z + 1.2]) S.push(box(0.03, 0.32, 0.5, METAL, 8.45, 1.3, z, { ry: -0.2 }), box(0.06, 0.12, 0.06, METAL, 8.48, 1.12, z), box(0.14, 0.02, 0.34, '#3a3f44', 8.2, 1.08, z));
    this.solid(7.9, DOOR_Z - 2.35, 8.7, DOOR_Z + 2.35, 1.07);
    S.push(box(0.22, 2.9, 7.2, TEAL, 10.6, 1.45, DOOR_Z), box(0.28, 0.08, 7.3, '#9fd3cf', 10.6, 2.94, DOOR_Z));
    this.solid(10.48, DOOR_Z - 3.6, 10.72, DOOR_Z + 3.6, 2.95);
    this.addSign([{ t: 'HEALTH SCIENCES LIBRARY', s: 0.34, c: '#ffffff' }, { t: 'MEDICINE · NURSING · REHABILITATION SCIENCE', s: 0.15, c: '#bfe6e2', b: 600 }], { w: 6.2, h: 1.2, bg: TEAL }, 10.485, 2.05, DOOR_Z, -Math.PI / 2);
    this.addSign([{ t: 'QUIET STUDY', s: 0.4, c: '#ffffff' }, { t: 'Future doctors at work. Be cool.', s: 0.17, c: '#bfe6e2', b: 600 }], { w: 5, h: 1.3, bg: '#17545b' }, 10.715, 1.75, DOOR_Z, Math.PI / 2);

    // the skeleton, on its stand by the doors
    this.skeleton(4.6, DOOR_Z - 3.6);
    this.extras.push({ x: 4.6, z: DOOR_Z - 3.6, r: 1.9, item: { type: 'info', text: 'Say hi to the skeleton', info: { title: 'The teaching skeleton', meta: 'By the doors', blurb: 'Every one of the 206 bones, wired together. A good one to quiz yourself on before an anatomy exam.' } } });

    // ---- group-study rooms along the north wall: glass fronts, a table and a whiteboard in each
    for (const [x0, x1] of [[11, 16.6], [16.6, 22.2], [22.2, 27.8]]) this.groupRoom(x0, x1, 4.4);

    // carrels along the windows, looking out
    for (let z = 1.2; z < D; z += 1.5) if (Math.abs(z - DOOR_Z) > 4.4) this.carrel(z);

    // ---- white tables with task lights
    for (const z of [8.4, 15.8]) for (const x of [14.9, 21.1]) this.table(x, z, { top: WHITE, under: '#c9cdd1', lamps: 'task', shell: TEAL });
    this.table(14.9, 12.1, { top: WHITE, under: '#c9cdd1', lamps: 'task', shell: '#3b4147' });

    // ---- the journal stacks, east, running north to south
    let k = 0;
    for (const x of [25.4, 27.6]) this.stacks(x, 13.4, 9.2, { alongZ: true, shelf: '#e9ecee', k: k++ });
    this.stacks(29.55, 13.4, 9.2, { alongZ: true, shelf: '#e9ecee', k: k++ });
    this.addSign([{ t: 'JOURNALS', s: 0.55 }], { w: 1.4, h: 0.3, bg: '#2c3033' }, 25.4, 2.6, 8.76, Math.PI);

    // ---- south: round tables, and a row of carrels along the wall
    for (const x of [14, 17.8, 21.6]) this.roundTable(x, 22.2, WHITE, TEAL);
    for (let x = 25; x < 29; x += 1.5) this.southCarrel(x);
    this.planter(1.1, 24.8, 0.9);
    this.planter(10.5, 24.8);
    this.planter(28.9, 1.2);
    this.planter(28.9, 19.2, 0.9);

    this.outsideView(29, [[42, -6, 30, 18, 36, '#a99e8a'], [48, 40, 24, 9, 30, '#8f8676']]);
    const walls = new THREE.Mesh(mergeGeometries(WALL), new THREE.MeshStandardMaterial({ color: '#ecebe7', roughness: 0.9 }));
    walls.castShadow = walls.receiveShadow = true;
    this.finish({ booksTex: booksTexture(77, ['#1f4e79', '#2a2a2e', '#7a2d2d', '#c9c0aa', '#1f6f78', '#3b4a6b', '#5c5c66', '#b9b2a0', '#2e5a43']), extra: [carpet, walls] });
  }

  carrel(z) {
    const S = this.S;
    S.push(box(0.72, 0.04, 1.4, WHITE, 0.62, 0.725, z), box(0.04, 0.6, 1.4, '#c9cdd1', 0.28, 0.36, z));
    for (const s of [-1, 1]) S.push(box(0.72, 1.2, 0.035, TEAL, 0.62, 0.6, z + s * 0.7));
    this.solid(0.26, z - 0.72, 0.98, z + 0.72, 0.75);
    this.chair(1.28, z, -Math.PI / 2, undefined, '#3b4147');
  }

  southCarrel(x) {
    const S = this.S, z = D - 0.4;
    S.push(box(1.36, 0.04, 0.72, WHITE, x, 0.725, z), box(1.36, 0.72, 0.04, '#c9cdd1', x, 0.36, D - 0.04));
    for (const s of [-1, 1]) S.push(box(0.035, 1.2, 0.72, TEAL, x + s * 0.7, 0.6, z));
    this.solid(x - 0.72, D - 0.76, x + 0.72, D, 0.75);
    this.chair(x, D - 1.08, 0, undefined, '#3b4147');
  }

  /** A glass-fronted room from x0 to x1, z 0 to `depth`, open in the middle of its front. */
  groupRoom(x0, x1, depth) {
    const S = this.S, G = this.glass, cx = (x0 + x1) / 2, gap = 1.1;
    S.push(box(0.12, H, depth, '#d9dcdf', x0, H / 2, depth / 2), box(0.12, H, depth, '#d9dcdf', x1, H / 2, depth / 2));
    this.solid(x0 - 0.06, 0, x0 + 0.06, depth, H);
    this.solid(x1 - 0.06, 0, x1 + 0.06, depth, H);
    for (const [a, b] of [[x0, cx - gap / 2], [cx + gap / 2, x1]]) {
      G.push(box(b - a, 2.6, 0.02, '#cfe4ec', (a + b) / 2, 1.3, depth));
      S.push(box(b - a, 0.06, 0.06, METAL, (a + b) / 2, 2.63, depth), box(b - a, 0.08, 0.06, METAL, (a + b) / 2, 0.04, depth));
      S.push(box(b - a, 0.12, 0.025, '#ffffff', (a + b) / 2, 1.35, depth + 0.012)); // a frosted band
      this.solid(a, depth - 0.04, b, depth + 0.04, H);
    }
    S.push(box(x1 - x0, H - 2.66, 0.12, '#d9dcdf', cx, (H + 2.66) / 2, depth));
    // a whiteboard, with some revision on it
    S.push(box(2.4, 1.1, 0.03, '#f8f8f6', cx, 1.55, 0.03), box(2.46, 0.04, 0.08, '#9da3a8', cx, 0.98, 0.06));
    for (let i = 0; i < 5; i++) S.push(box(0.4 + ((i * 37) % 9) / 10, 0.025, 0.005, i % 2 ? '#2f4a66' : '#7a2d2d', cx - 0.7 + ((i * 53) % 5) / 10, 1.9 - i * 0.16, 0.05));
    this.table(cx, depth / 2 + 0.2, { top: WHITE, under: '#c9cdd1', len: 2.5, shell: '#3b4147' });
  }

  /** A teaching skeleton on a wheeled stand. */
  skeleton(x, z) {
    const S = this.S, B = '#ece6d6';
    S.push(cyl(0.3, 0.3, 0.04, METAL, x, 0.08, z, 5), cyl(0.02, 0.02, 1.85, STEEL, x, 1, z - 0.12, 6), box(0.04, 0.04, 0.16, STEEL, x, 1.88, z - 0.05));
    S.push(ball(0.11, B, x, 1.68, z), box(0.12, 0.05, 0.08, B, x, 1.58, z + 0.04)); // skull and jaw
    S.push(cyl(0.02, 0.02, 0.62, B, x, 1.25, z - 0.02, 6)); // spine
    for (let i = 0; i < 6; i++) S.push(part(new THREE.TorusGeometry(0.13 - Math.abs(i - 2) * 0.012, 0.012, 4, 14, Math.PI * 1.3), B, { rx: Math.PI / 2, ry: Math.PI * 1.35, x, y: 1.46 - i * 0.055, z: z + 0.02 }));
    S.push(box(0.34, 0.03, 0.04, B, x, 1.5, z - 0.02)); // collarbones
    S.push(box(0.26, 0.12, 0.12, B, x, 0.93, z)); // pelvis
    for (const s of [-1, 1]) {
      S.push(cyl(0.022, 0.018, 0.3, B, x + s * 0.2, 1.33, z, 6, { rz: s * 0.15 }), cyl(0.018, 0.015, 0.27, B, x + s * 0.24, 1.04, z + 0.03, 6, { rz: s * 0.08 }));
      S.push(cyl(0.028, 0.022, 0.42, B, x + s * 0.08, 0.66, z, 6), cyl(0.022, 0.018, 0.4, B, x + s * 0.08, 0.26, z, 6), box(0.07, 0.03, 0.16, B, x + s * 0.08, 0.06, z + 0.04));
    }
    this.solid(x - 0.3, z - 0.3, x + 0.3, z + 0.3, 1.8);
  }
}

