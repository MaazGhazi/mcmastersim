import * as THREE from 'three';
import { GeoWriter, patch } from '../render/shaders.js';
import { hexToLinear, lerp, toPts } from '../util/math.js';
import { Grid2D } from '../util/spatial.js';
import { ROAD } from './palette.js';

const ATTRS = { position: 3, normal: 3, color: 3, aRoad: 4, aMark: 1 };

// draw layers (bottom → top): paths, service/pedestrian, streets, arterials, crosswalks
const layerOf = (r) => (r.m === 3 ? 4 : r.c >= 7 ? 3 : r.c >= 4 ? 2 : r.c >= 2 ? 1 : 0);
const LIFT = [0.06, 0.08, 0.1, 0.12, 0.15];

function densify(pts, maxLen) {
  const out = [pts[0]];
  for (let i = 1; i < pts.length; i++) {
    const [ax, az] = pts[i - 1], [bx, bz] = pts[i];
    const L = Math.hypot(bx - ax, bz - az);
    const n = Math.max(1, Math.ceil(L / maxLen));
    for (let k = 1; k <= n; k++) out.push([ax + ((bx - ax) * k) / n, az + ((bz - az) * k) / n]);
  }
  return out;
}

/**
 * Writes a ribbon along a polyline. yAt(x, z, s) gives the surface height (s = distance along the line).
 * Returns cross-section data (for bridges' side walls).
 */
function ribbon(w, pts, hw, yAt, col, mark, ext) {
  if (pts.length < 2) return null;
  // extend the ends a little so neighbouring ribbons overlap at junctions
  const p = pts.map((q) => q.slice());
  const e0 = [p[0][0] - p[1][0], p[0][1] - p[1][1]], l0 = Math.hypot(...e0) || 1;
  const n1 = p.length - 1, e1 = [p[n1][0] - p[n1 - 1][0], p[n1][1] - p[n1 - 1][1]], l1 = Math.hypot(...e1) || 1;
  p[0] = [p[0][0] + (e0[0] / l0) * ext, p[0][1] + (e0[1] / l0) * ext];
  p[n1] = [p[n1][0] + (e1[0] / l1) * ext, p[n1][1] + (e1[1] / l1) * ext];
  const P = densify(p, 3);
  const S = hw > 5 ? 4 : hw > 2.5 ? 2 : 1; // segments across
  const n = P.length;
  const cum = new Float32Array(n);
  for (let i = 1; i < n; i++) cum[i] = cum[i - 1] + Math.hypot(P[i][0] - P[i - 1][0], P[i][1] - P[i - 1][1]);
  const L = cum[n - 1];
  const rows = [];
  const up = [0, 1, 0];
  for (let i = 0; i < n; i++) {
    const a = P[Math.max(0, i - 1)], b = P[Math.min(n - 1, i + 1)];
    let tx = b[0] - a[0], tz = b[1] - a[1];
    const tl = Math.hypot(tx, tz) || 1;
    tx /= tl;
    tz /= tl;
    let nx = -tz, nz = tx;
    // miter: scale so the ribbon keeps its width through bends
    let k = 1;
    if (i > 0 && i < n - 1) {
      const sx = P[i + 1][0] - P[i][0], sz = P[i + 1][1] - P[i][1], sl = Math.hypot(sx, sz) || 1;
      const d = nx * (-sz / sl) + nz * (sx / sl);
      k = 1 / Math.max(0.5, Math.abs(d));
    }
    const row = [];
    for (let s = 0; s <= S; s++) {
      const f = -1 + (2 * s) / S;
      const x = P[i][0] + nx * f * hw * k, z = P[i][1] + nz * f * hw * k;
      const y = yAt(x, z, cum[i], P[i]);
      row.push(w.v({ position: [x, y, z], normal: up, color: col, aRoad: [cum[i], f * hw, L, hw], aMark: mark }));
    }
    rows.push({ row, x: P[i][0], z: P[i][1], nx: nx * k, nz: nz * k, s: cum[i] });
  }
  for (let i = 0; i < n - 1; i++) {
    const A = rows[i].row, B = rows[i + 1].row;
    // cross-section runs along n = (-tz, tx); (a, b, c) and (b, d, c) face up
    for (let s = 0; s < S; s++) {
      const a = A[s], b = A[s + 1], c = B[s], d = B[s + 1];
      w.tri(a, b, c);
      w.tri(b, d, c);
    }
  }
  return { rows, L };
}

export function roadMaterial(layer) {
  const mat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.92, metalness: 0, polygonOffset: true, polygonOffsetFactor: -1 - layer, polygonOffsetUnits: -4 - layer * 4 });
  return patch(mat, {
    key: 'road' + layer,
    vertexPars: 'attribute vec4 aRoad; attribute float aMark; varying vec4 vRoad; varying float vMark;',
    vertexMain: 'vRoad = aRoad; vMark = aMark;',
    fragPars: 'varying vec4 vRoad; varying float vMark;',
    fragColor: /* glsl */ `
      float u = vRoad.x, a = vRoad.y, L = vRoad.z, hw = vRoad.w;
      float mk = floor(vMark + 0.5);
      vec3 c = diffuseColor.rgb;
      float near = 1.0 - smoothstep(0.05, 0.3, length(fwidth(vWPos.xz)));
      float sp = hash12(floor(vWPos.xz * 8.0));
      c *= 1.0 + ((sp - 0.5) * 0.1 + (vnoise(vWPos.xz * 0.6) - 0.5) * 0.12) * near;
      // soft darker edges (kerb shadow / worn verges)
      c *= mix(0.86, 1.0, smoothstep(0.0, 0.35, hw - abs(a)));
      vec2 fw = fwidth(vec2(u, a));
      float aa = max(fw.x, fw.y) * 0.8 + 0.002;
      float endFade = smoothstep(3.0, 6.0, u) * smoothstep(3.0, 6.0, L - u);
      vec3 yellow = vec3(0.86, 0.62, 0.12), white = vec3(0.86, 0.86, 0.82);
      float paint = 0.0; vec3 pc = white;
      if (mk == 1.0) {
        paint = (1.0 - smoothstep(0.07 - aa, 0.07 + aa, abs(a))) * step(fract(u / 6.0), 0.5) * endFade;
        pc = yellow;
      } else if (mk == 2.0) {
        float dbl = 1.0 - smoothstep(0.055 - aa, 0.055 + aa, abs(abs(a) - 0.12));
        float edge = 1.0 - smoothstep(0.06 - aa, 0.06 + aa, abs(hw - 0.4 - abs(a)));
        paint = max(dbl, edge) * endFade;
        pc = dbl > edge ? yellow : white;
      } else if (mk == 3.0) {
        paint = step(fract(u / 1.0), 0.5) * (1.0 - smoothstep(hw * 0.82 - aa, hw * 0.82 + aa, abs(a)));
      } else if (mk == 4.0) {
        c *= 0.8 + 0.2 * step(0.16, fract(u / 0.34));
      } else if (mk == 5.0) {
        float lanes = max(1.0, floor(2.0 * hw / 3.5 + 0.5));
        float lw = 2.0 * hw / lanes;
        float x = a + hw;
        float kk = fract(x / lw);
        float dl = min(kk, 1.0 - kk) * lw;
        float inner = step(0.8, x) * step(x, 2.0 * hw - 0.8);
        float lane = (1.0 - smoothstep(0.06 - aa, 0.06 + aa, dl)) * step(fract(u / 9.0), 0.35) * inner;
        float edge = 1.0 - smoothstep(0.06 - aa, 0.06 + aa, abs(hw - 0.4 - abs(a)));
        paint = max(lane, edge) * endFade;
      }
      paint *= 0.85 + 0.15 * hash12(floor(vec2(u, a) * 3.0)); // worn paint
      c = mix(c, pc, paint * (1.0 - smoothstep(0.25, 0.6, max(fw.x, fw.y))) * 0.92);
      if (uSeason > 1.5) c = mix(c, vec3(0.8, 0.82, 0.86), (1.0 - smoothstep(0.0, hw * 0.75, hw - abs(a))) * 0.6 + 0.12);
      diffuseColor.rgb = c;`,
  });
}

/** Builds every road and path ribbon, bridges included. Returns meshes plus a bridge-deck lookup for walking. */
export function buildRoads(world, hf) {
  const writers = [0, 1, 2, 3, 4].map(() => new GeoWriter(ATTRS));
  const bridgeW = new GeoWriter({ position: 3, normal: 3, color: 3 });
  const decks = new Grid2D(16);
  const colours = {};
  for (const k in ROAD) colours[k] = hexToLinear(parseInt(ROAD[k].slice(1), 16));
  const concrete = hexToLinear(0xa9a59c);

  for (const r of world.roads) {
    if (r.t === 'steps') continue; // real stairs: see architecture.js
    const pts = toPts(r.p);
    const L = layerOf(r);
    const hw = r.w / 2;
    const col = r.m === 3 ? colours.a : colours[r.s] || colours.a;
    const lift = LIFT[L];
    const ext = r.c >= 4 ? Math.min(hw, 2) : r.m === 3 ? 0 : 0.35;
    if (r.b) {
      // bridge: straight deck between the ground heights at its two ends
      let len = 0;
      for (let i = 1; i < pts.length; i++) len += Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]);
      const h0 = hf.sample(pts[0][0], pts[0][1]), h1 = hf.sample(pts[pts.length - 1][0], pts[pts.length - 1][1]);
      const deckY = (s) => lerp(h0, h1, Math.min(1, Math.max(0, (s - ext) / Math.max(1, len)))) + 0.25;
      const res = ribbon(writers[L], pts, hw, (x, z, s) => deckY(s) + lift, col, r.m || 0, ext);
      if (!res) continue;
      const rows = res.rows;
      // side walls, parapets and underside
      for (let i = 0; i < rows.length - 1; i++) {
        const A = rows[i], B = rows[i + 1];
        const ya = deckY(A.s), yb = deckY(B.s);
        for (const side of [-1, 1]) {
          const ax = A.x + A.nx * hw * side, az = A.z + A.nz * hw * side, bx = B.x + B.nx * hw * side, bz = B.z + B.nz * hw * side;
          wallQuad(bridgeW, [ax, az], [bx, bz], ya - 1.1, yb - 1.1, ya + 1.0, yb + 1.0, [A.nx * side, A.nz * side], concrete);
          const ix = A.x + A.nx * (hw - 0.3) * side, iz = A.z + A.nz * (hw - 0.3) * side, jx = B.x + B.nx * (hw - 0.3) * side, jz = B.z + B.nz * (hw - 0.3) * side;
          wallQuad(bridgeW, [ix, iz], [jx, jz], ya, yb, ya + 1.0, yb + 1.0, [-A.nx * side, -A.nz * side], concrete);
          flatQuad(bridgeW, [ax, ya + 1.0, az], [bx, yb + 1.0, bz], [jx, yb + 1.0, jz], [ix, ya + 1.0, iz], 1, concrete);
        }
        const l = (q, sd) => [q.x + q.nx * hw * sd, q.z + q.nz * hw * sd];
        const [a1x, a1z] = l(A, -1), [a2x, a2z] = l(A, 1), [b1x, b1z] = l(B, -1), [b2x, b2z] = l(B, 1);
        flatQuad(bridgeW, [a1x, ya - 1.1, a1z], [a2x, ya - 1.1, a2z], [b2x, yb - 1.1, b2z], [b1x, yb - 1.1, b1z], -1, concrete);
        const seg = { ax: A.x, az: A.z, ay: ya, bx: B.x, bz: B.z, by: yb, hw: hw + 0.2 };
        decks.insert(seg, Math.min(A.x, B.x) - hw, Math.min(A.z, B.z) - hw, Math.max(A.x, B.x) + hw, Math.max(A.z, B.z) + hw);
      }
    } else {
      ribbon(writers[L], pts, hw, (x, z) => hf.sample(x, z) + lift, col, r.m || 0, ext);
    }
  }

  const group = new THREE.Group();
  group.name = 'roads';
  writers.forEach((w, i) => {
    if (w.empty) return;
    const m = new THREE.Mesh(w.build(), roadMaterial(i));
    m.receiveShadow = true;
    m.renderOrder = 1 + i;
    m.matrixAutoUpdate = false;
    group.add(m);
  });
  if (!bridgeW.empty) {
    const m = new THREE.Mesh(bridgeW.build(), new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.9 }));
    m.castShadow = m.receiveShadow = true;
    m.matrixAutoUpdate = false;
    group.add(m);
  }
  return { group, decks };
}

function wallQuad(w, p0, p1, y0a, y0b, y1a, y1b, n, col) {
  const nn = [n[0], 0, n[1]];
  const l = Math.hypot(nn[0], nn[2]) || 1;
  nn[0] /= l;
  nn[2] /= l;
  const A = [p0[0], y0a, p0[1]], B = [p1[0], y0b, p1[1]], C = [p1[0], y1b, p1[1]], D = [p0[0], y1a, p0[1]];
  const ia = w.v({ position: A, normal: nn, color: col }), ib = w.v({ position: B, normal: nn, color: col });
  const ic = w.v({ position: C, normal: nn, color: col }), id = w.v({ position: D, normal: nn, color: col });
  const g = [(B[1] - A[1]) * (C[2] - A[2]) - (B[2] - A[2]) * (C[1] - A[1]), (B[2] - A[2]) * (C[0] - A[0]) - (B[0] - A[0]) * (C[2] - A[2]), (B[0] - A[0]) * (C[1] - A[1]) - (B[1] - A[1]) * (C[0] - A[0])];
  if (g[0] * nn[0] + g[2] * nn[2] < 0) w.tri(ia, ic, ib), w.tri(ia, id, ic);
  else w.tri(ia, ib, ic), w.tri(ia, ic, id);
}

function flatQuad(w, A, B, C, D, ny, col) {
  const nn = [0, ny, 0];
  const ia = w.v({ position: A, normal: nn, color: col }), ib = w.v({ position: B, normal: nn, color: col });
  const ic = w.v({ position: C, normal: nn, color: col }), id = w.v({ position: D, normal: nn, color: col });
  const gy = (B[2] - A[2]) * (C[0] - A[0]) - (B[0] - A[0]) * (C[2] - A[2]);
  if (gy * ny < 0) w.tri(ia, ic, ib), w.tri(ia, id, ic);
  else w.tri(ia, ib, ic), w.tri(ia, ic, id);
}
