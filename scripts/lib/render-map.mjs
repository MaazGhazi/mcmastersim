// Debug: renders the processed world to a 1 px = 1 m PNG (hillshade, areas, water, roads, buildings, trees).
import { writeFileSync } from 'node:fs';
import { PNG } from 'pngjs';
import * as G from './geom.mjs';

const AREA_COL = {
  wood: [96, 128, 74], wetland: [120, 140, 100], scrub: [120, 140, 85], meadow: [170, 180, 110], sand: [220, 205, 160],
  grass: [140, 180, 100], garden: [110, 160, 90], parking: [110, 110, 115], plaza: [205, 200, 190], pitch: [100, 170, 90],
  turf: [70, 160, 80], court: [90, 120, 160], track: [190, 90, 70], playground: [210, 180, 130], dirt: [170, 140, 100],
  urban: [190, 185, 175], pool: [90, 170, 210],
};

export function renderMap(world, H, outUrl) {
  const W = world.bounds;
  const w = Math.ceil(W.maxX - W.minX), h = Math.ceil(W.maxZ - W.minZ);
  const png = new PNG({ width: w, height: h });
  const T = world.terrain.inner;
  const hAt = (x, z) => {
    const fx = Math.max(0, Math.min(T.nx - 1.001, (x - T.minX) / T.res)), fz = Math.max(0, Math.min(T.nz - 1.001, (z - T.minZ) / T.res));
    const i = Math.floor(fx), j = Math.floor(fz), u = fx - i, v = fz - j;
    const a = H[j * T.nx + i] * (1 - u) + H[j * T.nx + i + 1] * u, b = H[(j + 1) * T.nx + i] * (1 - u) + H[(j + 1) * T.nx + i + 1] * u;
    return a * (1 - v) + b * v;
  };
  const set = (i, j, c, a = 1) => {
    if (i < 0 || j < 0 || i >= w || j >= h) return;
    const k = (j * w + i) * 4;
    png.data[k] = png.data[k] * (1 - a) + c[0] * a;
    png.data[k + 1] = png.data[k + 1] * (1 - a) + c[1] * a;
    png.data[k + 2] = png.data[k + 2] * (1 - a) + c[2] * a;
    png.data[k + 3] = 255;
  };
  // base: grass tinted by hillshade
  for (let j = 0; j < h; j++)
    for (let i = 0; i < w; i++) {
      const x = W.minX + i, z = W.minZ + j;
      const dx = hAt(x + 2, z) - hAt(x - 2, z), dz = hAt(x, z + 2) - hAt(x, z - 2);
      const shade = Math.max(0.55, Math.min(1.25, 1 + (-dx - dz) * 0.35));
      const e = hAt(x, z);
      set(i, j, [150 * shade + e * 0.3, 175 * shade, 115 * shade]);
    }
  const pts = (f) => { const a = []; for (let i = 0; i < f.length; i += 2) a.push([f[i], f[i + 1]]); return a; };
  const fill = (rings, c, a = 1) => G.rasterize(rings, W.minX, W.minZ, 1, w, h, (i, j) => set(i, j, c, a));
  const order = ['urban', 'meadow', 'wood', 'wetland', 'scrub', 'grass', 'garden', 'dirt', 'parking', 'sand', 'playground', 'pitch', 'turf', 'court', 'track', 'plaza', 'pool'];
  for (const k of order) for (const a of world.areas) if (a.k === k) fill([pts(a.o), ...(a.h || []).map(pts)], AREA_COL[k] || [255, 0, 255], 0.9);
  for (const wt of world.water) fill([pts(wt.o), ...(wt.h || []).map(pts)], [70, 120, 170]);
  const line = (p, half, c) => {
    for (let q = 0; q < p.length - 1; q++) {
      const [ax, az] = p[q], [bx, bz] = p[q + 1];
      const i0 = Math.floor(Math.min(ax, bx) - half - W.minX), i1 = Math.ceil(Math.max(ax, bx) + half - W.minX);
      const j0 = Math.floor(Math.min(az, bz) - half - W.minZ), j1 = Math.ceil(Math.max(az, bz) + half - W.minZ);
      for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) if (G.distToSeg(W.minX + i, W.minZ + j, ax, az, bx, bz) < half) set(i, j, c);
    }
  };
  for (const s of world.streams) line(pts(s.p), s.w / 2, [70, 120, 170]);
  const SC = { a: [70, 72, 76], c: [215, 212, 205], p: [190, 170, 150], d: [160, 130, 95], g: [175, 165, 140] };
  const sorted = world.roads.slice().sort((a, b) => a.c - b.c);
  for (const r of sorted) line(pts(r.p), r.w / 2, r.m === 3 ? [250, 250, 250] : r.b ? [200, 60, 60] : SC[r.s]);
  for (const b of world.buildings) {
    if (b.hp) continue;
    const c = [(b.c >> 16) & 255, (b.c >> 8) & 255, b.c & 255].map((v) => v * 0.85);
    fill([pts(b.o), ...(b.ho || []).map(pts)], c);
  }
  for (let i = 0; i < world.trees.length; i += 4) {
    const x = world.trees[i] - W.minX, z = world.trees[i + 1] - W.minZ, k = world.trees[i + 2];
    const r = k === 2 ? 1 : 2;
    for (let a = -r; a <= r; a++) for (let b = -r; b <= r; b++) if (a * a + b * b <= r * r) set(Math.round(x + a), Math.round(z + b), k === 1 ? [40, 80, 50] : [55, 105, 45], 0.85);
  }
  for (const [x, z] of world.props.lamp) set(Math.round(x - W.minX), Math.round(z - W.minZ), [255, 220, 80]);
  writeFileSync(outUrl, PNG.sync.write(png));
}
