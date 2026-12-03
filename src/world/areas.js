import * as THREE from 'three';
import { GeoWriter, patch } from '../render/shaders.js';
import { flatCentroid, flatRingArea, hexToLinear, pointInFlatRing, toPts } from '../util/math.js';
import { AREA_COLOUR } from './palette.js';

// Areas with hard, man-made edges get real geometry so their borders stay crisp up close.
const HARD = ['parking', 'plaza', 'playground', 'pitch', 'turf', 'court', 'track', 'pool', 'bed'];
const KIND_ID = { parking: 1, plaza: 2, playground: 3, pitch: 4, turf: 5, court: 6, track: 7, pool: 8, bed: 9 };

/**
 * Clips a triangle against the terrain grid's own triangles (cells split along the (i+1,j)–(i,j+1) diagonal),
 * so every piece lies exactly in one terrain facet and a tiny lift keeps it cleanly on top.
 */
function drape(tri, hf, out) {
  const res = hf.res, x0 = hf.minX, z0 = hf.minZ;
  const xs = tri.map((p) => p[0]), zs = tri.map((p) => p[1]);
  const i0 = Math.floor((Math.min(...xs) - x0) / res), i1 = Math.floor((Math.max(...xs) - x0) / res);
  const j0 = Math.floor((Math.min(...zs) - z0) / res), j1 = Math.floor((Math.max(...zs) - z0) / res);
  for (let i = i0; i <= i1; i++)
    for (let j = j0; j <= j1; j++) {
      const ax = x0 + i * res, az = z0 + j * res;
      const A = [ax, az], B = [ax + res, az], C = [ax, az + res], D = [ax + res, az + res];
      for (const T of [[A, C, B], [B, C, D]]) {
        const poly = clipTri(tri, T);
        for (let k = 1; k + 1 < poly.length; k++) out.push([poly[0], poly[k], poly[k + 1]]);
      }
    }
}

function clipTri(subject, clip) {
  let out = subject;
  let area = 0;
  for (let i = 0; i < 3; i++) {
    const a = clip[i], b = clip[(i + 1) % 3];
    area += a[0] * b[1] - b[0] * a[1];
  }
  const sgn = area >= 0 ? 1 : -1;
  for (let i = 0; i < 3 && out.length; i++) {
    const a = clip[i], b = clip[(i + 1) % 3];
    const side = (p) => sgn * ((b[0] - a[0]) * (p[1] - a[1]) - (b[1] - a[1]) * (p[0] - a[0]));
    const inp = out;
    out = [];
    let prev = inp[inp.length - 1], ps = side(prev);
    for (const cur of inp) {
      const cs = side(cur);
      if (cs >= -1e-9) {
        if (ps < -1e-9) out.push(cut(prev, cur, ps, cs));
        out.push(cur);
      } else if (ps >= -1e-9) out.push(cut(prev, cur, ps, cs));
      prev = cur;
      ps = cs;
    }
  }
  return out;
}
const cut = (p, q, sp, sq) => {
  const t = sp / (sp - sq);
  return [p[0] + (q[0] - p[0]) * t, p[1] + (q[1] - p[1]) * t];
};

export function buildAreas(world, hf) {
  // overlapping areas stack by containment: one layer above every larger area that contains it
  // (a football field inside a running track inside a park), so coplanar surfaces never fight
  const BUCKETS = 4;
  const writers = Array.from({ length: BUCKETS }, () => new GeoWriter({ position: 3, normal: 3, color: 3, aArea: 3 }));
  const hard = world.areas.filter((a) => HARD.includes(a.k)).map((a) => ({ a, area: Math.abs(flatRingArea(a.o)), c: flatCentroid(a.o) }));
  const inside = (p, x) => pointInFlatRing(p[0], p[1], x.a.o) && !(x.a.h || []).some((h) => pointInFlatRing(p[0], p[1], h));
  for (const h of hard) h.depth = Math.min(BUCKETS - 1, hard.filter((o) => o !== h && o.area > h.area && inside(h.c, o)).length);
  const depthOf = new Map(hard.map((h) => [h.a, h.depth]));
  const lines = new GeoWriter({ position: 3, normal: 3 });
  const up = [0, 1, 0];
  for (const a of world.areas) {
    if (!HARD.includes(a.k)) continue;
    const outer = toPts(a.o);
    const holes = (a.h || []).map(toPts);
    let faces;
    try {
      faces = THREE.ShapeUtils.triangulateShape(outer.map(([x, z]) => new THREE.Vector2(x, z)), holes.map((h) => h.map(([x, z]) => new THREE.Vector2(x, z))));
    } catch {
      continue;
    }
    const pts = [...outer, ...holes.flat()];
    const tris = [];
    for (const f of faces) drape(f.map((i) => pts[i]), hf, tris);
    const col = hexToLinear(parseInt(AREA_COLOUR[a.k].slice(1), 16));
    let area = 0;
    for (let i = 0, j = outer.length - 1; i < outer.length; j = i++) area += outer[j][0] * outer[i][1] - outer[i][0] * outer[j][1];
    area = Math.abs(area / 2);
    const bucket = depthOf.get(a) || 0;
    const w = writers[bucket];
    const lift = 0.03 + bucket * 0.012;
    // stripes / court lines run along the pitch's long axis
    const ob = a.b;
    const ang = ob ? ob[2] : 0, ux = Math.cos(ang), uz = Math.sin(ang);
    for (const t of tris) {
      let [p, q, r] = t;
      const cy = (q[1] - p[1]) * (r[0] - p[0]) - (q[0] - p[0]) * (r[1] - p[1]);
      if (cy < 0) [q, r] = [r, q];
      for (const v of [p, q, r]) {
        const along = ob ? (v[0] - ob[0]) * ux + (v[1] - ob[1]) * uz : 0;
        w.v({ position: [v[0], hf.sample(v[0], v[1]) + lift, v[1]], normal: up, color: col, aArea: [KIND_ID[a.k], along, ob ? ob[3] : 0] });
      }
      w.tri(w.count - 3, w.count - 2, w.count - 1);
    }
    // field markings on big rectangular pitches
    const rectangular = ob && area / (4 * ob[3] * ob[4]) > 0.86;
    if (rectangular && (a.k === 'pitch' || a.k === 'turf') && ob[3] > 28 && ob[4] > 18 && /soccer|football|rugby|lacrosse|hockey/.test(a.sp || '')) {
      const [cx, cz, , hl, hw] = ob;
      const L = hl - 2.5, Wd = hw - 2.5;
      const P = (u, v) => [cx + u * ux - v * uz, cz + u * uz + v * ux];
      const seg = (u0, v0, u1, v1) => line(lines, hf, P(u0, v0), P(u1, v1), 0.12, lift + 0.012);
      seg(-L, -Wd, L, -Wd);
      seg(-L, Wd, L, Wd);
      seg(-L, -Wd, -L, Wd);
      seg(L, -Wd, L, Wd);
      seg(0, -Wd, 0, Wd);
      if (/football/.test(a.sp)) {
        for (let u = -L + 9.14; u < L - 1; u += 9.14) seg(u, -Wd, u, Wd);
      } else {
        const R = Math.min(9.15, Wd * 0.4);
        for (let i = 0; i < 32; i++) {
          const a0 = (i / 32) * Math.PI * 2, a1 = ((i + 1) / 32) * Math.PI * 2;
          seg(Math.cos(a0) * R, Math.sin(a0) * R, Math.cos(a1) * R, Math.sin(a1) * R);
        }
        for (const s of [-1, 1]) {
          const bx = s * L, d = Math.min(16.5, L * 0.3), bw = Math.min(20, Wd * 0.6);
          seg(bx, -bw, bx - s * d, -bw);
          seg(bx, bw, bx - s * d, bw);
          seg(bx - s * d, -bw, bx - s * d, bw);
        }
      }
    }
  }
  const group = new THREE.Group();
  group.name = 'areas';
  writers.forEach((w, b) => {
    if (w.empty) return;
    const mat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.95, metalness: 0, polygonOffset: true, polygonOffsetFactor: -1 - b * 0.5, polygonOffsetUnits: -2 - b * 2 });
    patch(mat, {
      key: 'areas',
      vertexPars: 'attribute vec3 aArea; varying vec3 vArea;',
      vertexMain: 'vArea = aArea;',
      fragPars: 'varying vec3 vArea;',
      fragColor: /* glsl */ `
        float kind = floor(vArea.x + 0.5);
        float near = 1.0 - smoothstep(0.05, 0.3, length(fwidth(vWPos.xz)));
        float sp = hash12(floor(vWPos.xz * 8.0));
        vec3 c = diffuseColor.rgb;
        c *= 1.0 + ((sp - 0.5) * 0.09 + (vnoise(vWPos.xz * 0.5) - 0.5) * 0.12) * near;
        if (kind == 4.0 || kind == 5.0) c *= 0.94 + 0.12 * step(0.5, fract(vArea.y / 5.5));
        if (kind == 2.0) {
          // concrete slabs with dark joints, each slab its own shade, and bands of darker pavers every few metres
          vec2 sl = vWPos.xz / 1.2;
          vec2 g = fract(sl);
          float joint = (1.0 - smoothstep(0.0, 0.035, min(min(g.x, g.y), min(1.0 - g.x, 1.0 - g.y)))) * near;
          c *= 0.93 + 0.11 * hash12(floor(sl));
          float bandX = step(fract(vWPos.x / 7.2), 0.17), bandZ = step(fract(vWPos.z / 7.2), 0.17);
          c = mix(c, c * vec3(0.78, 0.74, 0.72), max(bandX, bandZ) * 0.85);
          c *= 1.0 - joint * 0.22;
          // a little wear and staining
          c *= 1.0 - 0.08 * smoothstep(0.55, 0.9, vnoise(vWPos.xz * 0.35));
        }
        if (kind == 8.0) c = mix(c, vec3(0.3, 0.6, 0.75), 0.5);
        // mulch: shredded bark, dark and broken up
        if (kind == 9.0) c *= 0.7 + 0.6 * hash12(floor(vWPos.xz * 16.0)) * (0.6 + 0.4 * vnoise(vWPos.xz * 2.0));
        if (uSeason > 1.5) c = mix(c, vec3(0.85, 0.88, 0.92), kind == 1.0 || kind == 2.0 ? 0.35 : 0.75);
        diffuseColor.rgb = c;`,
    });
    const m = new THREE.Mesh(w.build(), mat);
    m.receiveShadow = true;
    m.matrixAutoUpdate = false;
    m.renderOrder = b;
    group.add(m);
  });
  if (!lines.empty) {
    const m = new THREE.Mesh(lines.build(), new THREE.MeshStandardMaterial({ color: 0xf4f2ea, roughness: 0.9, polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -12 }));
    m.receiveShadow = true;
    m.matrixAutoUpdate = false;
    group.add(m);
  }
  return { group };
}

function line(w, hf, a, b, width, lift) {
  const dx = b[0] - a[0], dz = b[1] - a[1], L = Math.hypot(dx, dz);
  if (L < 0.01) return;
  const nx = (-dz / L) * width * 0.5, nz = (dx / L) * width * 0.5;
  const n = Math.max(1, Math.ceil(L / 4));
  const up = [0, 1, 0];
  let prev = null;
  for (let i = 0; i <= n; i++) {
    const x = a[0] + (dx * i) / n, z = a[1] + (dz * i) / n;
    const y = hf.sample(x, z) + lift;
    const l = w.v({ position: [x + nx, y, z + nz], normal: up }), r = w.v({ position: [x - nx, y, z - nz], normal: up });
    if (prev) {
      w.tri(prev[1], prev[0], r);
      w.tri(prev[0], l, r);
    }
    prev = [l, r];
  }
}
