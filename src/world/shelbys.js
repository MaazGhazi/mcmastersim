import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { box, cyl, sign } from './interior.js';

export const SHELBYS = 'Shelby’s Legendary Shawarma';
const AT = [-610, 737]; // 1481 Main Street West

/** The map has 1481 Main Street West as a nameless house: make it the two-storey brick shop it is. (Before the world is built.) */
export function addShelbys(data) {
  const b = data.buildings.find((q) => {
    let x = 0, z = 0;
    for (let i = 0; i < q.o.length; i += 2) (x += q.o[i]), (z += q.o[i + 1]);
    return Math.hypot((2 * x) / q.o.length - AT[0], (2 * z) / q.o.length - AT[1]) < 3;
  });
  if (b && !b.n) Object.assign(b, { n: SHELBYS, k: 'retail', r: 0, h: 7.2, wt: 7.2, lv: 2, c: 0x8c6152, rc: 0x55504a });
}

/** The shopfront on Main Street, from a photo: Shelby's on the right, the barber's next door on the left. */
export function buildShelbys(world) {
  const group = new THREE.Group();
  const b = world.buildings.find((q) => q.name === SHELBYS);
  if (!b) return { group };
  // the front is the wall furthest north
  let A = null;
  for (let i = 0; i < b.o.length; i += 2) {
    const j = (i + 2) % b.o.length, e = [b.o[i], b.o[i + 1], b.o[j], b.o[j + 1]];
    if (!A || e[1] + e[3] < A[1] + A[3]) A = e;
  }
  const W = Math.hypot(A[2] - A[0], A[3] - A[1]), mx = (A[0] + A[2]) / 2, mz = (A[1] + A[3]) / 2;
  let nx = (A[3] - A[1]) / W, nz = -(A[2] - A[0]) / W;
  if (nz > 0) (nx = -nx), (nz = -nz);
  group.position.set(mx, world.groundHeight(mx + nx * 0.8, mz + nz * 0.8), mz);
  group.rotation.y = Math.atan2(nx, nz);

  // looking at it from the street: x runs left to right, z comes out of the wall
  const S = [], G = [], R = W / 2, split = -0.75;
  const STONE = ['#8d8078', '#978a80', '#82766f', '#8a5f5c'], DARK = '#17191c';
  let seed = 7;
  const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  const stone = (x0, x1, y0, y1) => {
    S.push(box(x1 - x0, y1 - y0, 0.1, '#6f655e', (x0 + x1) / 2, (y0 + y1) / 2, 0.03));
    for (let y = y0; y < y1 - 0.02; y += 0.17) for (let x = x0; x < x1 - 0.02; ) {
      const w = Math.min(x1 - x, 0.3 + rnd() * 0.45), h = Math.min(0.155, y1 - y);
      S.push(box(w - 0.015, h, 0.12, STONE[rnd() < 0.14 ? 3 : Math.floor(rnd() * 3)], x + w / 2, y + h / 2, 0.05));
      x += w;
    }
  };
  const pane = (x0, x1, y0, y1, z = 0.07) => {
    G.push(box(x1 - x0, y1 - y0, 0.03, '#38454d', (x0 + x1) / 2, (y0 + y1) / 2, z));
    for (const x of [x0, x1]) S.push(box(0.09, y1 - y0 + 0.09, 0.1, DARK, x, (y0 + y1) / 2, z + 0.03));
    for (const y of [y0, y1]) S.push(box(x1 - x0, 0.09, 0.1, DARK, (x0 + x1) / 2, y, z + 0.03));
  };
  // Shelby's: a door at the left, the big window, stone below and beside it
  stone(0.6, R, -0.6, 0.75);
  stone(R - 0.75, R, 0.75, 2.8);
  pane(0.68, R - 0.82, 0.82, 2.72);
  pane(split + 0.35, 0.5, 0.06, 2.72, 0.04);
  S.push(cyl(0.015, 0.015, 0.5, '#b9bdbf', 0.36, 1.1, 0.14, 6), box(0.95, 0.5, 0.3, '#8a8580', 0.05, -0.2, 0.2));
  // next door
  stone(split - 0.1, split + 0.28, -0.6, 2.8);
  stone(-R, -R + 0.5, -0.6, 2.8);
  stone(-R + 0.5, -2, -0.6, 0.75);
  pane(-R + 0.56, -2.08, 0.82, 2.72);
  pane(-1.85, split - 0.18, 0.06, 2.72, 0.04);
  // the signs' boards, lamps over them, and the windows upstairs
  S.push(box(R - split, 1.2, 0.22, '#1b2430', (R + split) / 2, 3.42, 0.11), box(split + R - 0.08, 1.05, 0.18, '#1e2226', (split - R) / 2 - 0.04, 3.38, 0.09));
  for (const x of [0.5, R - 1]) S.push(box(0.34, 0.2, 0.24, '#26292c', x, 4.32, 0.16), box(0.28, 0.02, 0.18, '#f3ead2', x, 4.21, 0.18));
  for (const x of [-R + 1.9, 2.2]) pane(x - 1.05, x + 1.05, 4.75, 6.2), S.push(box(0.07, 1.45, 0.08, DARK, x, 5.47, 0.1), box(2.4, 0.14, 0.2, '#a39a8c', x, 4.64, 0.08));
  S.push(box(W + 0.1, 0.18, 0.2, '#4a4540', 0, 7.14, 0.02));

  // the spit on the sign: a skewer through a stack of orange slices
  const sx = split + 0.62;
  S.push(box(0.05, 0.98, 0.03, '#f4f2ec', sx, 3.42, 0.235));
  for (const [k, w] of [0.62, 0.54, 0.46, 0.36].entries()) S.push(box(w, 0.13, 0.05, '#f0562b', sx, 3.72 - k * 0.19, 0.25, { rz: 0.05 }));

  const mesh = new THREE.Mesh(mergeGeometries(S), new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.85 }));
  mesh.castShadow = mesh.receiveShadow = true;
  const glass = new THREE.Mesh(mergeGeometries(G), new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.12, metalness: 0.3 }));
  group.add(mesh, glass);
  // (lit signs, as the front faces north and never sees the sun; drawn narrow and stretched, for the real sign's broad letters)
  const put = (lines, o, x, y, z, wide = 1) => {
    const m = sign(lines, { glow: true, ...o, w: o.w / wide });
    m.scale.x = wide;
    m.position.set(x, y, z);
    group.add(m);
  };
  const w = R - split - 1.25;
  put([{ t: 'SHELBY’S', s: 0.6, c: '#f7f5ef' }, { t: 'LEGENDARY SHAWARMA', s: 0.21, c: '#ff5f33' }], { w, h: 1.16, bg: '#131a24' }, R - w / 2 - 0.02, 3.42, 0.225, 2);
  put([{ t: 'BARBER SHOP', s: 0.5, c: '#58a9dd' }], { w: 2.6, h: 0.8, bg: '#15181b' }, (split - R) / 2 - 0.04, 3.38, 0.185);
  put([{ t: 'OPEN', s: 0.72, c: '#ff5a3c' }], { w: 0.6, h: 0.24, bg: '#20262b' }, 1.15, 2.4, 0.095);
  return { group };
}
