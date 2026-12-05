import * as THREE from 'three';
import { FACADES, MATERIALS } from '../data/facades.js';
import { GeoWriter, patch } from '../render/shaders.js';
import { Grid2D } from '../util/spatial.js';
import { flatBBox, flatCentroid, flatOBB, flatRingArea, hexToLinear, mulberry32, pointInFlatRing, toPts } from '../util/math.js';

const ATTRS = { position: 3, normal: 3, color: 3, aWall: 4, aInfo: 4 };
const CHUNK = 360;
const GOTHIC_SPACING = 3.0; // window spacing of the Gothic style; must match the shader (buttresses sit between windows)
// Wall code in aInfo.x: window style + 16 (no windows: the wall above an archway) + 32 × material + 256 × ivy.
const NO_WINDOWS = 16;
const wallCode = (ws, mat = 0, ivy = 0) => (ws || 0) + 32 * mat + 256 * ivy;
// window bay spacing and width per style (must match the shader) - piers stand between the bays
const BAY = { 15: [3.6, 2.2], 14: [1.75, 1.15], 1: [3.1, 1.5], 2: [3.4, 1.1], 3: [1.6, 1.5], 4: [3.0, 1.5], 6: [4.4, 3.0], 8: [2.55, 1.3], 10: [1.3, 0.6], 11: [1.6, 1.6], 12: [1.25, 1.25], 13: [3.2, 1.7] };
const bayGrid = (len, spacing) => {
  const n = Math.max(1, Math.floor((len - 0.8) / spacing));
  return { n, margin: (len - n * spacing) * 0.5 };
};

/** Stacks a building's facade zones (from the ground up; one may be 'fill') over its wall height. */
function resolveZones(zs, H) {
  const fixed = zs.reduce((sum, z) => sum + (z.h === 'fill' ? 0 : z.h), 0);
  let k = 1, fill = H - fixed;
  if (fill < 1.2) {
    k = Math.max(0.3, (H - 1.2) / Math.max(fixed, 1));
    fill = H - fixed * k;
  }
  let y = 0;
  return zs.map((z, i) => {
    const h = z.h === 'fill' ? Math.max(0, fill) : z.h * k;
    const out = { ...z, y0: y, y1: y + h, first: i === 0, last: i === zs.length - 1, rel: z.h !== 'fill' };
    y += h;
    return out;
  });
}

/** A vertical cylinder (sides only), e.g. a column under an overhang. */
function column(w, x, z, r, y0, y1, col, inf, seg = 10) {
  for (let k = 0; k < seg; k++) {
    const a0 = (k / seg) * Math.PI * 2, a1 = ((k + 1) / seg) * Math.PI * 2, am = (a0 + a1) / 2;
    const P = (a, y) => [x + Math.cos(a) * r, y, z + Math.sin(a) * r];
    face(w, [P(a0, y0), P(a1, y0), P(a1, y1), P(a0, y1)], [Math.cos(am), 0, Math.sin(am)], col, inf);
  }
}
const Z4 = [0, 0, 0, 0];
const UP = [0, 1, 0];
const PAVING = hexToLinear(0x9d9a93);

// ------------------------------------------------------------------------------------------------ geometry helpers
const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const scale3 = (c, k) => [c[0] * k, c[1] * k, c[2] * k];
const mix3 = (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
const lerp2 = (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];

function ringSignedArea(r) {
  let a = 0;
  for (let i = 0, j = r.length - 1; i < r.length; j = i++) a += r[j][0] * r[i][1] - r[i][0] * r[j][1];
  return a / 2;
}

function pointInRing(x, z, r) {
  let inside = false;
  for (let i = 0, j = r.length - 1; i < r.length; j = i++) {
    const xi = r[i][0], zi = r[i][1], xj = r[j][0], zj = r[j][1];
    if (zi > z !== zj > z && x < ((xj - xi) * (z - zi)) / (zj - zi) + xi) inside = !inside;
  }
  return inside;
}

function distToRing(x, z, r) {
  let m = Infinity;
  for (let i = 0, j = r.length - 1; i < r.length; j = i++) {
    const ax = r[j][0], az = r[j][1], dx = r[i][0] - ax, dz = r[i][1] - az, l2 = dx * dx + dz * dz;
    const t = l2 > 0 ? Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / l2)) : 0;
    m = Math.min(m, Math.hypot(x - (ax + t * dx), z - (az + t * dz)));
  }
  return m;
}

/** Sutherland–Hodgman clip of a simple polygon against a convex polygon (either orientation). */
function clipConvex(subject, clip) {
  const s = Math.sign(ringSignedArea(clip)) || 1;
  let out = subject;
  for (let i = 0; i < clip.length && out.length; i++) {
    const a = clip[i], b = clip[(i + 1) % clip.length];
    const ex = b[0] - a[0], ez = b[1] - a[1];
    const side = (p) => s * (ex * (p[1] - a[1]) - ez * (p[0] - a[0]));
    const inp = out;
    out = [];
    let prev = inp[inp.length - 1], ps = side(prev);
    for (const cur of inp) {
      const cs = side(cur);
      if (cs >= -1e-7) {
        if (ps < -1e-7) out.push(lerpAt(prev, cur, ps, cs));
        out.push(cur);
      } else if (ps >= -1e-7) out.push(lerpAt(prev, cur, ps, cs));
      prev = cur;
      ps = cs;
    }
  }
  return out;
}
const lerpAt = (p, q, sp, sq) => {
  const t = sp / (sp - sq);
  return [p[0] + (q[0] - p[0]) * t, p[1] + (q[1] - p[1]) * t];
};

/** Parameter t on segment a→c where it crosses segment s = [x0, z0, x1, z1] (or -1). */
function segT(a, c, s) {
  const rx = c[0] - a[0], rz = c[1] - a[1], sx = s[2] - s[0], sz = s[3] - s[1];
  const den = rx * sz - rz * sx;
  if (Math.abs(den) < 1e-9) return -1;
  const qx = s[0] - a[0], qz = s[1] - a[1];
  const t = (qx * sz - qz * sx) / den, u = (qx * rz - qz * rx) / den;
  return u >= -1e-6 && u <= 1 + 1e-6 ? t : -1;
}

/** The parameter interval of segment a→b that lies inside a ring (the longest one), or null. */
function clipSegToRing(a, b, ring) {
  const ts = [0, 1];
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const t = segT(a, b, [ring[j][0], ring[j][1], ring[i][0], ring[i][1]]);
    if (t > 1e-6 && t < 1 - 1e-6) ts.push(t);
  }
  ts.sort((p, q) => p - q);
  let best = null;
  for (let k = 0; k < ts.length - 1; k++) {
    const t0 = ts[k], t1 = ts[k + 1];
    if (t1 - t0 < 1e-6) continue;
    const m = lerp2(a, b, (t0 + t1) / 2);
    if (!pointInRing(m[0], m[1], ring)) continue;
    if (best && best[1] === t0) best[1] = t1;
    else if (!best || t1 - t0 > best[1] - best[0]) best = [t0, t1];
  }
  return best;
}

function triangulate(contour, holes = []) {
  const v2 = (p) => new THREE.Vector2(p[0], p[1]);
  const c = contour.map(v2), h = holes.map((r) => r.map(v2));
  let faces;
  try {
    faces = THREE.ShapeUtils.triangulateShape(c, h);
  } catch {
    return { pts: [], faces: [] };
  }
  return { pts: [...contour, ...holes.flat()], faces };
}

/** Inward offset of a ring (negative d grows it). Works for outer rings and holes given the orientation convention. */
function insetRing(r, d) {
  const n = r.length, out = [];
  for (let i = 0; i < n; i++) {
    const p = r[(i + n - 1) % n], c = r[i], q = r[(i + 1) % n];
    const ax = c[0] - p[0], az = c[1] - p[1], bx = q[0] - c[0], bz = q[1] - c[1];
    const la = Math.hypot(ax, az) || 1, lb = Math.hypot(bx, bz) || 1;
    const n1 = [-az / la, ax / la], n2 = [-bz / lb, bx / lb];
    let mx = n1[0] + n2[0], mz = n1[1] + n2[1];
    const ml = Math.hypot(mx, mz);
    if (ml < 1e-6) (mx = n1[0]), (mz = n1[1]);
    else (mx /= ml), (mz /= ml);
    const k = d / Math.max(0.35, mx * n1[0] + mz * n1[1]);
    out.push([c[0] + mx * k, c[1] + mz * k]);
  }
  return out;
}

/**
 * The line of a ground-floor arcade's glass: each wall of ring moved in by d, except walls against a neighbouring block
 * of the same building (`shared`), which stay where they are. Per wall i (ring[i] → ring[i + 1]): { s, e, d }. Where a
 * moved wall runs on in line with one that stays, the step between them is closed by a short wall (`close`, each
 * { a, c, n } with n facing into the arcade).
 */
function arcadeLine(r, d, shared) {
  const n = r.length, N = [], D = [];
  for (let i = 0; i < n; i++) {
    const a = r[i], c = r[(i + 1) % n], l = Math.hypot(c[0] - a[0], c[1] - a[1]) || 1;
    const nx = -(c[1] - a[1]) / l, nz = (c[0] - a[0]) / l; // inward, as insetRing
    N.push([nx, nz]);
    D.push(shared && shared((a[0] + c[0]) / 2 - nx * 0.3, (a[1] + c[1]) / 2 - nz * 0.3) ? 0 : d);
  }
  const edges = r.map(() => ({ s: null, e: null, d: 0 })), close = [];
  for (let i = 0; i < n; i++) {
    const j = (i + n - 1) % n, c = r[i], n1 = N[j], n2 = N[i], da = D[j], db = D[i];
    const det = n1[0] * n2[1] - n1[1] * n2[0];
    if (Math.abs(det) > 0.08) {
      const X = [c[0] + (da * n2[1] - db * n1[1]) / det, c[1] + (n1[0] * db - n2[0] * da) / det];
      edges[j].e = X;
      edges[i].s = X;
    } else {
      edges[j].e = [c[0] + n1[0] * da, c[1] + n1[1] * da];
      edges[i].s = [c[0] + n2[0] * db, c[1] + n2[1] * db];
      if (Math.abs(da - db) > 0.05) {
        const q = r[(i + 1) % n], l = Math.hypot(q[0] - c[0], q[1] - c[1]) || 1, s = db > da ? 1 : -1;
        close.push({ a: edges[j].e, c: edges[i].s, n: [((q[0] - c[0]) / l) * s, ((q[1] - c[1]) / l) * s] });
      }
    }
    edges[i].d = db;
  }
  return { edges, close };
}

/** A footprint's own axes (from its oriented bounding box): u along the long side, v across, in metres. */
export function buildingFrame(o) {
  const ob = flatOBB(o);
  if (!ob) return null;
  const { cx, cz, ux, uz } = ob;
  return {
    ux, uz,
    toW: (u, v) => [cx + u * ux - v * uz, cz + u * uz + v * ux],
    toL: (x, z) => {
      const dx = x - cx, dz = z - cz;
      return [dx * ux + dz * uz, -dx * uz + dz * ux];
    },
  };
}

/** The stretch [lo, hi] of a straight run (along u at v = at, or along v at u = at) that stays inside a ring. */
function insideRun(F, ring, alongU, at, from, to) {
  const a = alongU ? F.toW(from, at) : F.toW(at, from), c = alongU ? F.toW(to, at) : F.toW(at, to);
  const s = clipSegToRing(a, c, ring);
  return s && [from + (to - from) * s[0], from + (to - from) * s[1]];
}

/**
 * The Health Sciences Centre's lattice: taller wings standing on the podium along the structural grid (extra parts
 * of the building), and courtyards cut down through the podium between them (holes in its footprint).
 */
function addLattice(B, i, f) {
  const b = B[i], F = buildingFrame(b.o), L = f.lattice;
  if (!F) return;
  const ring = toPts(b.o);
  const sign = Math.sign(ringSignedArea(ring)) || 1;
  const hw = L.w / 2;
  const rect = (u0, u1, v0, v1) => [F.toW(u0, v0), F.toW(u1, v0), F.toW(u1, v1), F.toW(u0, v1)];
  const wound = (r, s) => (Math.sign(ringSignedArea(r)) === s ? r : r.slice().reverse());
  const wing = (alongU, at, from, to, H) => {
    // both long sides must stay inside the footprint; stop just short of the outside walls
    let lo = -Infinity, hi = Infinity;
    for (const s of [-hw, hw]) {
      const run = insideRun(F, ring, alongU, at + s, from, to);
      if (!run) return;
      lo = Math.max(lo, Math.min(run[0], run[1]) + 0.15);
      hi = Math.min(hi, Math.max(run[0], run[1]) - 0.15);
    }
    if (hi - lo < 4) return;
    const r = alongU ? rect(lo, hi, at - hw, at + hw) : rect(at - hw, at + hw, lo, hi);
    B.push({
      ...b, o: wound(r, sign).flat(), ho: undefined, ps: undefined, mh: b.wt, wt: H, h: H, lv: Math.max(2, Math.round(H / 4.4)), p: i, upper: 1, n: undefined, code: undefined,
      fac: L.zones ? { ...f, zones: L.zones } : undefined,
    });
  };
  for (const v of L.ew?.at || []) wing(true, v, -400, 400, L.ew.h);
  for (const u of L.ns?.at || []) wing(false, u, L.ns.from ?? -400, L.ns.to ?? 400, L.ns.h);
  // courtyards down to the ground (only where the whole opening is inside the podium)
  const holes = [];
  for (const [u, v, su, sv] of L.wells || []) {
    const r = rect(u - su / 2, u + su / 2, v - sv / 2, v + sv / 2);
    if (r.every(([x, z]) => pointInRing(x, z, ring) && distToRing(x, z, ring) > 1)) holes.push(wound(r, -sign).flat());
  }
  if (holes.length) b.ho = [...(b.ho || []), ...holes];
}

/** Small buildings added beside a landmark (a glass lobby at a door): parts standing on their own ground. */
function addAnnexes(B, i, f, entrances) {
  const b = B[i], F = buildingFrame(b.o);
  if (!F) return;
  for (const a of f.annexes) {
    if (a.kind !== 'lobby') continue; // the glass towers are built in landmarks.js
    const [u0, u1] = a.u, [v0, v1] = a.v;
    const r = [F.toW(u0, v0), F.toW(u1, v0), F.toW(u1, v1), F.toW(u0, v1)];
    const sign = Math.sign(ringSignedArea(toPts(b.o))) || 1;
    const ring = Math.sign(ringSignedArea(r)) === sign ? r : r.slice().reverse();
    B.push({
      ...b, o: ring.flat(), ho: undefined, ps: undefined, mh: 0, wt: a.h, h: a.h, lv: a.lv ?? 1, p: i, upper: 1, solid: 1, gb: 1, n: undefined, code: undefined, hp: undefined, blocks: undefined,
      fac: a.fac || { c: 0x56646c, m: 'glass', w: 3, t: 0xdcdedb, relief: false, penthouse: false },
    });
    // the building's door moves out to the lobby's front
    if (a.door && entrances) {
      let best = null, bd = 18;
      const [mx, mz] = F.toW((u0 + u1) / 2, (v0 + v1) / 2);
      for (const e of entrances) {
        if (e[5] !== i) continue;
        const d = Math.hypot(e[0] - mx, e[1] - mz);
        if (d < bd) (bd = d), (best = e);
      }
      if (best) {
        const [eu, ev] = F.toL(best[0], best[1]);
        // on the lobby's front: its +u face, or the face given (face: 'u-', 'v+' or 'v-')
        const face = a.face || 'u+', cu = Math.max(u0 + 1.5, Math.min(u1 - 1.5, eu)), cv = Math.max(v0 + 1.5, Math.min(v1 - 1.5, ev));
        const [x, z] = face === 'v+' ? F.toW(cu, v1) : face === 'v-' ? F.toW(cu, v0) : face === 'u-' ? F.toW(u0, cv) : F.toW(u1, cv);
        const [nu, nv] = { 'u+': [1, 0], 'u-': [-1, 0], 'v+': [0, 1], 'v-': [0, -1] }[face];
        best[0] = x;
        best[1] = z;
        best[2] = nu * F.ux - nv * F.uz;
        best[3] = nu * F.uz + nv * F.ux;
      }
    }
  }
}

/** Drops repeated points, points partway along a straight edge, and spikes (an edge that folds straight back). */
function cleanRing(r) {
  const pts = r.slice();
  for (let guard = 0; guard < 500 && pts.length >= 3; guard++) {
    const n = pts.length;
    let k = -1;
    for (let i = 0; i < n && k < 0; i++) {
      const a = pts[(i + n - 1) % n], b = pts[i], c = pts[(i + 1) % n];
      const abx = b[0] - a[0], abz = b[1] - a[1], bcx = c[0] - b[0], bcz = c[1] - b[1];
      const lab = Math.hypot(abx, abz), lbc = Math.hypot(bcx, bcz);
      if (lab < 0.03 || lbc < 1e-6) k = i;
      else {
        const cos = (abx * bcx + abz * bcz) / (lab * lbc);
        const off = Math.abs(abx * bcz - abz * bcx) / Math.max(lab, lbc); // how far b sits off the straight line
        if (cos < -0.995 || (cos > 0 && off < 0.02)) k = i;
      }
    }
    if (k < 0) break;
    pts.splice(k, 1);
  }
  return pts;
}

/**
 * A building made of distinct blocks (facades.js `blocks`): its mapped outline is cut into them, each a part with its
 * own height and facade. The building itself stays (name, map outline, doors, collisions) but isn't drawn.
 */
function addBlocks(B, i, f, entrances) {
  const b = B[i], F = buildingFrame(b.o);
  if (!F) return;
  const ring = toPts(b.o);
  const sign = Math.sign(ringSignedArea(ring)) || 1;
  const blocks = [];
  // the map's own parts of the building give way to the blocks (they keep their collisions)
  for (const q of B) if (q.p === i && !q.blk) q.hp = 1;
  for (const k of f.blocks) {
    const [u0, u1, v0, v1] = k.at;
    let r = cleanRing(clipConvex(ring, [F.toW(u0, v0), F.toW(u1, v0), F.toW(u1, v1), F.toW(u0, v1)]));
    if (r.length < 3 || Math.abs(ringSignedArea(r)) < 4) continue;
    if (Math.sign(ringSignedArea(r)) !== sign) r = r.reverse();
    const o = r.flat();
    blocks.push({ id: k.id, o, h: k.h, at: k.at });
    B.push({
      ...b, o, ho: undefined, ps: undefined, mh: 0, wt: k.h, h: k.h, lv: k.lv ?? Math.max(1, Math.round(k.h / 4.2)), p: i, upper: 1, hp: undefined, n: undefined, code: undefined,
      fac: k.fac, blk: k.id,
      // a block can carry its own pitched roof (Matthews Hall's wings)
      ...(k.roof ? { r: k.roof.r, rc: k.roof.c ?? b.rc, wt: k.h - k.roof.h } : { r: 0 }),
    });
  }
  if (!blocks.length) return;
  // a door on a block with an arcade (the Engineering drum) stands back on the glass, under the floors above
  for (const k of f.blocks) {
    const d = k.fac?.zones?.[0]?.inset, q = d && blocks.find((o) => o.id === k.id);
    if (!q || !entrances) continue;
    const ring = toPts(q.o);
    for (const e of entrances) {
      if (e[5] !== i || distToRing(e[0], e[1], ring) > 0.6) continue;
      e[0] -= e[2] * d;
      e[1] -= e[3] * d;
    }
  }
  b.hp = 1;
  b.blocks = blocks;
  b.wt = b.h = Math.max(...blocks.map((q) => q.h));
}

/** A planar polygon (3+ points), wound to face n. */
function face(w, P, n, col, info, walls) {
  const ids = P.map((p, i) => w.v({ position: p, normal: n, color: col, aWall: walls ? walls[i] : Z4, aInfo: info }));
  let g = [0, 0, 0];
  for (let i = 1; i + 1 < P.length; i++) {
    const c = cross(sub(P[i], P[0]), sub(P[i + 1], P[0]));
    g = [g[0] + c[0], g[1] + c[1], g[2] + c[2]];
  }
  const flip = dot(g, n) < 0;
  for (let i = 1; i + 1 < ids.length; i++) flip ? w.tri(ids[0], ids[i + 1], ids[i]) : w.tri(ids[0], ids[i], ids[i + 1]);
}

/** Vertical prism over a small convex footprint (any winding): sides, top and optionally a sloped/pyramid cap. */
function prism(w, foot, y0, y1, col, info, { top = true, apex = 0, capCol = col } = {}) {
  const s = Math.sign(ringSignedArea(foot)) || 1;
  const n = foot.length;
  let cx = 0, cz = 0;
  for (const p of foot) (cx += p[0] / n), (cz += p[1] / n);
  for (let i = 0; i < n; i++) {
    const a = foot[i], c = foot[(i + 1) % n];
    const dx = c[0] - a[0], dz = c[1] - a[1], l = Math.hypot(dx, dz) || 1;
    const nn = [(s * dz) / l, 0, (-s * dx) / l];
    face(w, [[a[0], y0, a[1]], [c[0], y0, c[1]], [c[0], y1, c[1]], [a[0], y1, a[1]]], nn, col, info);
    if (apex > 0) {
      const A = [a[0], y1, a[1]], C = [c[0], y1, c[1]], T = [cx, y1 + apex, cz];
      const g = cross(sub(C, A), sub(T, A));
      const gl = Math.hypot(...g) || 1;
      const nc = g[0] * nn[0] + g[2] * nn[2] < 0 ? scale3(g, -1 / gl) : scale3(g, 1 / gl);
      face(w, [A, C, T], nc, capCol, info);
    }
  }
  if (top && apex <= 0) face(w, foot.map((p) => [p[0], y1, p[1]]), UP, capCol, info);
}

// ------------------------------------------------------------------------------------------------ roofs
/**
 * Roof as a height field over the footprint's oriented bounding box, split into planar regions.
 * ov enlarges the regions so the planes run on past the walls (eaves overhang).
 * Returns h(x,z) (height above the eaves), regions [{poly, plane}] and internal crease segments for wall splitting.
 */
function roofModel(b, roofH, ov = 0) {
  const ob = flatOBB(b.o);
  if (!ob || ob.hw < 0.4) return null;
  let { cx, cz, ux, uz, hl, hw } = ob;
  let shape = b.r === 5 ? 3 : b.r;
  if (shape === 1 && b.ra) {
    [hl, hw] = [hw, hl];
    [ux, uz] = [-uz, ux];
  }
  const toW = (u, v) => [cx + u * ux - v * uz, cz + u * uz + v * ux];
  const toL = (x, z) => {
    const dx = x - cx, dz = z - cz;
    return [dx * ux + dz * uz, -dx * uz + dz * ux];
  };
  const E = 0.05 + ov * 2, HL = hl + E, HW = hw + E;
  let hL, regions, splits;
  if (shape === 1) {
    hL = (u, v) => roofH * Math.max(0, 1 - Math.abs(v) / hw);
    regions = [
      { poly: [[-HL, 0], [HL, 0], [HL, HW], [-HL, HW]], plane: (u, v) => roofH * (1 - v / hw) },
      { poly: [[-HL, -HW], [HL, -HW], [HL, 0], [-HL, 0]], plane: (u, v) => roofH * (1 + v / hw) },
    ];
    splits = [[-HL, 0, HL, 0]];
  } else if (shape === 2) {
    const a = Math.max(0, hl - hw);
    hL = (u, v) => roofH * Math.max(0, Math.min(1 - Math.abs(v) / hw, (hl - Math.abs(u)) / hw));
    regions = [
      { poly: [[-HL, HW], [HL, HW], [a, 0], [-a, 0]], plane: (u, v) => roofH * (1 - v / hw) },
      { poly: [[-HL, -HW], [-a, 0], [a, 0], [HL, -HW]], plane: (u, v) => roofH * (1 + v / hw) },
      { poly: [[HL, HW], [HL, -HW], [a, 0]], plane: (u) => (roofH * (hl - u)) / hw },
      { poly: [[-HL, -HW], [-HL, HW], [-a, 0]], plane: (u) => (roofH * (hl + u)) / hw },
    ];
    splits = [[-a, 0, a, 0], [a, 0, HL, HW], [a, 0, HL, -HW], [-a, 0, -HL, HW], [-a, 0, -HL, -HW]];
  } else if (shape === 3) {
    const k = 1 + E / Math.max(0.5, Math.min(hl, hw));
    const PL = hl * k, PW = hw * k;
    hL = (u, v) => roofH * Math.max(0, Math.min(1 - Math.abs(u) / hl, 1 - Math.abs(v) / hw));
    regions = [
      { poly: [[0, 0], [PL, -PW], [PL, PW]], plane: (u) => roofH * (1 - u / hl) },
      { poly: [[0, 0], [-PL, PW], [-PL, -PW]], plane: (u) => roofH * (1 + u / hl) },
      { poly: [[0, 0], [PL, PW], [-PL, PW]], plane: (u, v) => roofH * (1 - v / hw) },
      { poly: [[0, 0], [-PL, -PW], [PL, -PW]], plane: (u, v) => roofH * (1 + v / hw) },
    ];
    splits = [[0, 0, PL, PW], [0, 0, PL, -PW], [0, 0, -PL, PW], [0, 0, -PL, -PW]];
  } else {
    // skillion: one sloped plane, low side facing roof:direction if given
    let plane;
    if (b.rd != null) {
      const th = (b.rd * Math.PI) / 180, dx = Math.sin(th), dz = -Math.cos(th);
      let mn = Infinity, mx = -Infinity;
      for (let i = 0; i < b.o.length; i += 2) {
        const p = b.o[i] * dx + b.o[i + 1] * dz;
        mn = Math.min(mn, p);
        mx = Math.max(mx, p);
      }
      const span = Math.max(0.1, mx - mn);
      const fn = (x, z) => (roofH * (mx - (x * dx + z * dz))) / span;
      hL = (u, v) => fn(...toW(u, v));
      plane = (u, v) => fn(...toW(u, v));
    } else {
      hL = (u, v) => (roofH * (v + hw)) / (2 * hw);
      plane = hL;
    }
    regions = [{ poly: [[-HL, -HW], [HL, -HW], [HL, HW], [-HL, HW]], plane }];
    splits = [];
  }
  return {
    h: (x, z) => hL(...toL(x, z)),
    regions: regions.map((r) => ({ poly: r.poly.map(([u, v]) => toW(u, v)), plane: (x, z) => r.plane(...toL(x, z)) })),
    splits: splits.map(([a, b2, c, d]) => [...toW(a, b2), ...toW(c, d)]),
  };
}

// ------------------------------------------------------------------------------------------------ passages
/** Decodes an outline's passages: [hw, clear height, arch, open0, open1, x0, z0, …] → objects with an arch profile. */
function decodePassages(ps) {
  if (!ps) return null;
  return ps
    .filter((p) => p[3] || p[4]) // a passage with no open end is invisible from outside
    .map((p) => {
      const [hw, h, arch, open0, open1] = p;
      const pts = toPts(p.slice(5));
      // extend open ends past the wall so wall clipping finds the real crossing
      const ext = (i, j) => {
        const dx = pts[i][0] - pts[j][0], dz = pts[i][1] - pts[j][1], l = Math.hypot(dx, dz) || 1;
        return [pts[i][0] + (dx / l) * 1.5, pts[i][1] + (dz / l) * 1.5];
      };
      const run = pts.slice();
      if (open0) run[0] = ext(0, 1);
      if (open1) run[run.length - 1] = ext(pts.length - 1, pts.length - 2);
      // pointed (Tudor-ish) arch: two arcs of radius R meeting at the apex, h is the apex height
      const R = hw * 1.2;
      const rise = Math.sqrt(R * R - (R - hw) * (R - hw));
      const spring = arch ? Math.max(1.8, h - rise) : h;
      const topAt = (x) => {
        const ax = Math.min(hw, Math.abs(x));
        if (!arch) return h;
        return spring + Math.sqrt(Math.max(0, R * R - (ax + R - hw) * (ax + R - hw)));
      };
      // cross-section: left wall up, over the vault, right wall down (y relative to the passage floor)
      const prof = [[-hw, -0.7], [-hw, spring]];
      if (arch) for (let k = 1; k < 10; k++) {
        const x = -hw + (2 * hw * k) / 10;
        prof.push([x, topAt(x)]);
      }
      prof.push([hw, spring], [hw, -0.7]);
      return { hw, h, arch, open: [!!open0, !!open1], pts, run, spring, topAt, prof };
    });
}

/** Where a passage crosses wall a→c: [{t0, t1, top(t)}] in the wall's parameter space. */
function wallOpenings(a, c, passages, hf) {
  const out = [];
  if (!passages) return out;
  const dx = c[0] - a[0], dz = c[1] - a[1], len = Math.hypot(dx, dz);
  if (len < 0.5) return out;
  for (const P of passages) {
    const run = P.run;
    for (let k = 0; k < run.length - 1; k++) {
      const p = run[k], q = run[k + 1];
      const t = segT(a, c, [p[0], p[1], q[0], q[1]]);
      if (t <= 0 || t >= 1) continue;
      const ex = dx / len, ez = dz / len;
      const px = q[0] - p[0], pz = q[1] - p[1], pl = Math.hypot(px, pz) || 1;
      const sin = Math.max(0.35, Math.abs(ex * (pz / pl) - ez * (px / pl)));
      const half = P.hw / sin / len;
      const X = lerp2(a, c, t);
      const fy = hf.sample(X[0], X[1]);
      out.push({ t0: t - half, t1: t + half, tc: t, top: (tt) => fy + P.topAt((tt - t) * len * sin), P, fy, X });
    }
  }
  return out;
}

// ------------------------------------------------------------------------------------------------ builder
function addBuilding(w, b, base, seed, ctx) {
  const outer = toPts(b.o);
  const holes = (b.ho || []).map(toPts);
  const roofH = Math.max(0, b.h - b.wt);
  const area = Math.abs(flatRingArea(b.o));
  const house = b.k === 'house';
  const gothic = !!b.g;
  const grounded = b.mh < 0.5;
  const pitched = b.r !== 0 && roofH > 0.3 && !holes.length;
  const ov = pitched ? (house ? 0.45 : gothic ? 0.32 : 0.35) : 0;
  const rf = pitched ? roofModel(b, roofH, ov) : null;
  const flatTop = !rf;
  const yBot = grounded ? Math.min(base - 0.8, (ctx.foot ?? base) - 0.3) : base + b.mh;
  const yTop = base + b.wt + (flatTop ? roofH : 0);
  const wallCol = hexToLinear(b.c);
  const roofCol = hexToLinear(b.rc);
  const lv = Math.max(1, b.lv || 1);
  const floorH = Math.min(5.2, Math.max(2.6, b.mh > 0.5 ? b.wt / lv : (b.wt - b.mh) / lv));
  const wtRel = flatTop ? b.h : b.wt;
  const aoBase = grounded ? 0 : -1000;
  const wallH = b.wt - b.mh;
  const fac = ctx.facade || {};
  const parapet = flatTop && (b.ws0 ?? b.ws) !== 0 && !house && area > 60 && wallH > 3.5 && fac.parapet !== false ? 0.75 : 0;
  const info = [wallCode(b.ws, fac.mat, fac.ivy), seed, wtRel, aoBase];
  const plainInfo = [NO_WINDOWS + wallCode(b.ws, fac.mat, fac.ivy), seed, wtRel, aoBase];
  const trimInfo = [0, seed, 0, -1000];
  const brick = fac.mat === 3 || (wallCol[0] / Math.max(0.001, wallCol[1]) > 1.55 && !gothic);
  const campusy = !house && b.k !== 'roof' && b.k !== 'wall' && (b.ws0 ?? b.ws) !== 0;
  // details: a stone/concrete plinth, a band at the first floor, a cornice or coping at the top
  const plinthH = grounded && campusy ? (gothic ? 0.75 : 0.55) : grounded && house ? 0.4 : 0;
  const stoneTrim = fac.trim != null ? hexToLinear(fac.trim) : gothic ? mix3(wallCol, [0.62, 0.56, 0.45], 0.25).map((v) => v * 1.06) : brick ? hexToLinear(0xc9c3b6) : scale3(wallCol, 1.06);
  const plinthCol = gothic ? scale3(wallCol, 0.82) : house ? hexToLinear(0x8c8a85) : brick ? scale3(wallCol, 0.78) : scale3(wallCol, 0.8);
  const exterior = ctx.exterior;
  // facade zones (glass ground floor behind columns, louvre bands, glass crowns...) from facades.js
  const zones = flatTop && !gothic && fac.zones ? resolveZones(fac.zones, b.wt - b.mh) : null;
  if (zones) for (const z of zones) {
    z.col = z.c != null ? hexToLinear(z.c) : wallCol;
    const mat = z.m ? Math.max(0, MATERIALS.indexOf(z.m)) : fac.mat || 0;
    z.info = [wallCode(z.w ?? 0, mat, fac.ivy), seed, z.rel ? z.y1 - z.y0 + 0.45 : wtRel, z.first ? aoBase : -1000];
  }
  const arcadeZ = zones && grounded && zones[0].inset ? zones[0] : null;
  const zb = base + (grounded ? 0 : b.mh); // zones stack up from the bottom of this block
  const arcL = arcadeZ ? arcadeLine(outer, arcadeZ.inset, ctx.shared) : null;
  // the arcade's end walls, where it stops against a neighbouring block in line with it
  if (arcL) for (const C of arcL.close) {
    const y1 = zb + arcadeZ.y1, L = Math.hypot(C.c[0] - C.a[0], C.c[1] - C.a[1]);
    face(w, [[C.a[0], yBot, C.a[1]], [C.c[0], yBot, C.c[1]], [C.c[0], y1, C.c[1]], [C.a[0], y1, C.a[1]]], [C.n[0], 0, C.n[1]], wallCol, plainInfo,
      [[0, yBot - base, L, floorH], [L, yBot - base, L, floorH], [L, y1 - base, L, floorH], [0, y1 - base, L, floorH]]);
  }
  // generic relief on campus buildings: piers between the window bays, ledges along the floor lines
  const relief = !zones && !gothic && grounded && campusy && lv >= 2 && fac.relief !== false && BAY[b.ws];
  const course = !relief && !zones && grounded && campusy && lv >= 2 && (gothic || brick) && floorH + 0.3 < wallH;
  const reliefCol = brick ? scale3(wallCol, 1.05) : scale3(wallCol, 1.03);
  const ledgeCol = brick ? stoneTrim : scale3(wallCol, 1.08);

  const quad = (p0, p1, y0a, y0b, y1a, y1b, n, col, wallLen, u0, u1, inf) => {
    // p0,p1: [x,z]; bottom y0a/y0b, top y1a/y1b at p0/p1
    const A = [p0[0], y0a, p0[1]], B = [p1[0], y0b, p1[1]], C = [p1[0], y1b, p1[1]], D = [p0[0], y1a, p0[1]];
    const nn = [n[0], 0, n[1]];
    face(w, [A, B, C, D], nn, col, inf, [
      [u0, y0a - base, wallLen, floorH],
      [u1, y0b - base, wallLen, floorH],
      [u1, y1b - base, wallLen, floorH],
      [u0, y1a - base, wallLen, floorH],
    ]);
  };
  /** A horizontal band projecting d from the wall line between heights y0..y1, along the wall a→c for t in [t0, t1]. */
  const band = (a, c, nrm, t0, t1, y0, y1, d, col, { top = true, bottom = true } = {}) => {
    const p0 = lerp2(a, c, t0), p1 = lerp2(a, c, t1);
    const o0 = [p0[0] + nrm[0] * d, p0[1] + nrm[1] * d], o1 = [p1[0] + nrm[0] * d, p1[1] + nrm[1] * d];
    face(w, [[o0[0], y0, o0[1]], [o1[0], y0, o1[1]], [o1[0], y1, o1[1]], [o0[0], y1, o0[1]]], [nrm[0], 0, nrm[1]], col, trimInfo);
    if (top) face(w, [[p0[0], y1, p0[1]], [p1[0], y1, p1[1]], [o1[0], y1, o1[1]], [o0[0], y1, o0[1]]], UP, col, trimInfo);
    if (bottom) face(w, [[p0[0], y0, p0[1]], [p1[0], y0, p1[1]], [o1[0], y0, o1[1]], [o0[0], y0, o0[1]]], [0, -1, 0], scale3(col, 0.8), trimInfo);
    // end caps so a band that stops short (at an archway) doesn't look hollow
    for (const [p, o, s] of [[p0, o0, -1], [p1, o1, 1]]) {
      const ex = (c[0] - a[0]) * s, ez = (c[1] - a[1]) * s, l = Math.hypot(ex, ez) || 1;
      face(w, [[p[0], y0, p[1]], [o[0], y0, o[1]], [o[0], y1, o[1]], [p[0], y1, p[1]]], [ex / l, 0, ez / l], col, trimInfo);
    }
  };

  // ---------------------------------------------------------------- walls
  const doorSpots = ctx.doors || [];
  for (const ring of [outer, ...holes]) {
    const n = ring.length;
    for (let i = 0; i < n; i++) {
      const a = ring[i], c = ring[(i + 1) % n];
      const dx = c[0] - a[0], dz = c[1] - a[1];
      const len = Math.hypot(dx, dz);
      if (len < 0.05) continue;
      const nrm = [dz / len, -dx / len];
      const ts = [0, 1];
      if (rf) for (const s of rf.splits) {
        const t = segT(a, c, s);
        if (t > 1e-4 && t < 1 - 1e-4) ts.push(t);
      }
      const ops = grounded && ring === outer ? wallOpenings(a, c, ctx.passages, ctx.hf) : [];
      for (const o of ops) {
        const K = o.P.arch ? 10 : 1;
        for (let k = 0; k <= K; k++) {
          const t = o.t0 + ((o.t1 - o.t0) * k) / K;
          if (t > 1e-4 && t < 1 - 1e-4) ts.push(t);
        }
      }
      ts.sort((p, q) => p - q);
      const emid = lerp2(a, c, 0.5);
      // a wall that runs into a neighbouring block of the same building stops at the roof (no parapet there)
      const abut = !!ctx.abuts?.(emid[0] + nrm[0] * 0.3, emid[1] + nrm[1] * 0.3);
      const topAt = (t) => yTop + (rf ? rf.h(a[0] + dx * t, a[1] + dz * t) : abut ? 0 : parapet);
      const opAt = (t) => ops.find((o) => t > o.t0 && t < o.t1);
      const ext = exterior(emid[0] + nrm[0] * 0.45, emid[1] + nrm[1] * 0.45);
      // facade zones on the outside walls, and on the walls of courtyards cut into the building
      const zoned = zones && (ring === outer ? ext : true) && len > 0.3;
      // where the ground rises along a big building, its window bands start from the ground there (the stack is
      // squeezed a little so the roof line stays level)
      let zmap = (y) => zb + y;
      if (zoned && grounded && !arcadeZ) {
        const H = b.wt - b.mh;
        const g = Math.max(0, Math.min(H * 0.22, ctx.hf.sample(emid[0] + nrm[0] * 1.5, emid[1] + nrm[1] * 1.5) - base - 0.3));
        if (g > 0) zmap = (y) => zb + g + (y * (H - g)) / H;
      }
      for (let k = 0; k < ts.length - 1; k++) {
        const t0 = ts[k], t1 = ts[k + 1];
        if (t1 - t0 < 1e-5) continue;
        const p0 = lerp2(a, c, t0), p1 = lerp2(a, c, t1);
        const top0 = topAt(t0), top1 = topAt(t1);
        const op = opAt((t0 + t1) / 2);
        if (!op && zoned) {
          for (const z of zones) {
            const y0 = z.first ? yBot : zmap(z.y0), y1 = z.last ? top0 : zmap(z.y1);
            if (y1 <= y0 + 0.02) continue;
            const arc = arcL && z.inset && ring === outer;
            const ia = arc ? arcL.edges[i].s : null, ic = arc ? arcL.edges[i].e : null;
            const P0 = ia ? lerp2(ia, ic, t0) : p0, P1 = ia ? lerp2(ia, ic, t1) : p1;
            const L = ia ? Math.hypot(ic[0] - ia[0], ic[1] - ia[1]) : len;
            const vb = z.rel ? zmap(z.y0) : base, fh = z.rel ? Math.max(2.4, zmap(z.y1) - zmap(z.y0)) : floorH;
            const A = [P0[0], y0, P0[1]], B = [P1[0], y0, P1[1]], C = [P1[0], y1, P1[1]], D = [P0[0], y1, P0[1]];
            face(w, [A, B, C, D], [nrm[0], 0, nrm[1]], z.col, z.info, [[t0 * L, y0 - vb, L, fh], [t1 * L, y0 - vb, L, fh], [t1 * L, y1 - vb, L, fh], [t0 * L, y1 - vb, L, fh]]);
          }
          continue;
        }
        if (!op) {
          quad(p0, p1, yBot, yBot, top0, top1, nrm, wallCol, len, t0 * len, t1 * len, zones ? zones[zones.length - 1].info : info);
          continue;
        }
        // above an archway: plain masonry up to the next floor line, then the window pattern carries on
        const b0 = op.top(Math.max(t0, op.t0)), b1 = op.top(Math.min(t1, op.t1));
        if (Math.min(top0, top1) <= Math.max(b0, b1) + 0.05) continue;
        const vf = base + Math.ceil((Math.max(b0, b1) - base + 0.5) / floorH) * floorH;
        if (vf < Math.min(top0, top1) - 0.2) {
          quad(p0, p1, b0, b1, vf, vf, nrm, wallCol, len, t0 * len, t1 * len, plainInfo);
          quad(p0, p1, vf, vf, top0, top1, nrm, wallCol, len, t0 * len, t1 * len, info);
        } else quad(p0, p1, b0, b1, top0, top1, nrm, wallCol, len, t0 * len, t1 * len, plainInfo);
      }

      // ------------------------------------------------ wall details (outside walls only)
      if (!ext) continue;
      if (zoned) {
        for (const z of zones) {
          const zy0 = zmap(z.y0), zy1 = zmap(z.y1);
          // the arcade: a ceiling under the floors above, a paved floor, and columns along the old wall line
          if (z.inset && arcL && arcL.edges[i].d > 0) {
            const ia = arcL.edges[i].s, ic = arcL.edges[i].e;
            face(w, [[a[0], zy1, a[1]], [c[0], zy1, c[1]], [ic[0], zy1, ic[1]], [ia[0], zy1, ia[1]]], [0, -1, 0], z.soffit != null ? hexToLinear(z.soffit) : scale3(z.col, 0.7), trimInfo);
            const g = (p) => ctx.hf.sample(p[0], p[1]) + 0.04;
            face(w, [[a[0], g(a), a[1]], [c[0], g(c), c[1]], [ic[0], g(ic), ic[1]], [ia[0], g(ia), ia[1]]], UP, PAVING, trimInfo);
            if (z.columns && len > 2) {
              const nc = Math.max(1, Math.round(len / z.columns.every));
              const cc = hexToLinear(z.columns.c ?? 0xd6d2c8), r = z.columns.r ?? 0.3;
              for (let q = 0; q < nc; q++) {
                const P = lerp2(a, c, (q + 0.5) / nc);
                const x = P[0] - nrm[0] * (r + 0.08), zz = P[1] - nrm[1] * (r + 0.08);
                column(w, x, zz, r, ctx.hf.sample(x, zz) - 0.3, zy1, cc, trimInfo);
              }
            }
          }
          // sunshade louvres: thin horizontal blades standing off the glass
          if (z.louvres) {
            const nl = z.louvres.n || 3, d = z.louvres.d || 0.6, lc = hexToLinear(z.louvres.c ?? 0x8e9296);
            for (let q = 0; q < nl; q++) {
              const y = zy0 + ((q + 0.75) / nl) * (zy1 - zy0);
              band(a, c, nrm, 0.005, 0.995, y - 0.035, y, d, lc);
            }
          }
          if (z.band) band(a, c, nrm, 0, 1, zy1 - (z.band.h || 0.3), zy1, z.band.d || 0.15, z.band.c != null ? hexToLinear(z.band.c) : stoneTrim);
        }
      }
      // spans of this wall that aren't an archway or a doorway (bands stop either side of them)
      const gaps = ops.map((o) => [o.t0 - 0.12 / len, o.t1 + 0.12 / len]);
      for (const [x, z, kind] of doorSpots) {
        const t = ((x - a[0]) * dx + (z - a[1]) * dz) / (len * len);
        if (t < -0.05 || t > 1.05) continue;
        const px = a[0] + dx * t - x, pz = a[1] + dz * t - z;
        if (Math.hypot(px, pz) > 0.4) continue;
        const half = (kind === 1 ? (gothic ? 1.55 : 1.4) : gothic ? 1.0 : 0.75) / len;
        gaps.push([t - half, t + half]);
      }
      gaps.sort((p, q) => p[0] - q[0]);
      const spans = [];
      let s0 = 0;
      for (const [g0, g1] of gaps) {
        const e0 = Math.max(0, g0);
        if (e0 > s0 + 1e-3) spans.push([s0, e0]);
        s0 = Math.max(s0, Math.min(1, g1));
      }
      if (s0 < 1 - 1e-3) spans.push([s0, 1]);
      for (const [t0, t1] of spans) {
        if ((t1 - t0) * len < 0.1) continue;
        if (plinthH && !arcadeZ) band(a, c, nrm, t0, t1, yBot, base + plinthH, gothic ? 0.1 : 0.07, plinthCol, { bottom: false });
        if (course) band(a, c, nrm, t0, t1, base + floorH - 0.14, base + floorH + 0.05, 0.06, stoneTrim);
        // ledges: under every row of windows (and over the ribbon windows) so long walls read in floors
        if (relief && ring === outer) {
          const ribbon = b.ws === 11;
          for (let f = ribbon ? 0 : 1; f < lv; f++) {
            const sill = ribbon ? 0.95 : b.ws === 13 ? 1.05 : 0.9;
            const y = base + f * floorH + sill;
            if (y + 0.2 > yTop) continue;
            band(a, c, nrm, t0, t1, y - 0.16, y - 0.02, ribbon ? 0.13 : 0.08, ledgeCol);
            if (ribbon && y + 1.5 < yTop) band(a, c, nrm, t0, t1, y + 1.35, y + 1.47, 0.13, ledgeCol);
          }
        }
      }
      // piers between the window bays (every bay on the slot-window towers, every other bay elsewhere)
      if (relief && ring === outer && len > 5 && b.ws !== 11 && b.ws !== 3 && b.ws !== 12) {
        const [spacing, ww] = BAY[b.ws];
        const { n: nb, margin } = bayGrid(len, spacing);
        const every = b.ws === 10 ? 1 : 2;
        const pw = Math.min(0.62, (spacing - ww) * 0.7), pd = b.ws === 10 ? 0.24 : 0.16;
        const tx = dx / len, tz = dz / len;
        for (let k = 0; k <= nb; k += every) {
          const u = margin + k * spacing;
          if (u < 0.35 || u > len - 0.35) continue;
          const t = u / len;
          if (gaps.some(([g0, g1]) => t > g0 - 0.4 / len && t < g1 + 0.4 / len)) continue;
          const P = lerp2(a, c, t);
          const L0 = [P[0] - (tx * pw) / 2, P[1] - (tz * pw) / 2], R0 = [P[0] + (tx * pw) / 2, P[1] + (tz * pw) / 2];
          const L1 = [L0[0] + nrm[0] * pd, L0[1] + nrm[1] * pd], R1 = [R0[0] + nrm[0] * pd, R0[1] + nrm[1] * pd];
          prism(w, [L0, R0, R1, L1], yBot, yTop + parapet - 0.02, reliefCol, trimInfo);
        }
      }
      // pilasters from the facade zones: between the window bays of a zone, and on up through the zones above it
      if (zoned && ring === outer && len > 5) {
        zones.forEach((z, zi) => {
          const bay = z.piers && BAY[z.w];
          if (!bay) return;
          const { n: nb, margin } = bayGrid(len, bay[0]);
          const top = zones[Math.min(zones.length - 1, zi + (z.piers.span || 1) - 1)];
          const y0 = z.first ? yBot : zmap(z.y0), y1 = top.last ? yTop + parapet - 0.02 : zmap(top.y1);
          const pw = z.piers.w ?? 0.55, pd = z.piers.d ?? 0.18, pc = z.piers.c != null ? hexToLinear(z.piers.c) : reliefCol;
          const tx = dx / len, tz = dz / len;
          for (let k = 0; k <= nb; k++) {
            const u = margin + k * bay[0];
            if (u < 0.35 || u > len - 0.35) continue;
            const t = u / len;
            if (gaps.some(([g0, g1]) => t > g0 - 0.4 / len && t < g1 + 0.4 / len)) continue;
            const P = lerp2(a, c, t);
            const L0 = [P[0] - (tx * pw) / 2, P[1] - (tz * pw) / 2], R0 = [P[0] + (tx * pw) / 2, P[1] + (tz * pw) / 2];
            prism(w, [L0, R0, [R0[0] + nrm[0] * pd, R0[1] + nrm[1] * pd], [L0[0] + nrm[0] * pd, L0[1] + nrm[1] * pd]], y0, y1, pc, trimInfo);
          }
        });
      }
      // archway: a moulded stone (or concrete) surround standing proud of the wall
      for (const o of ops) arch(w, a, c, nrm, len, o, gothic ? stoneTrim : scale3(wallCol, 0.92), gothic, trimInfo);
      // Gothic buttresses between the windows (never in front of a door or an archway)
      if (gothic && grounded && b.ws === 4 && wallH > 6 && len > 6) {
        const nWin = Math.max(1, Math.floor((len - 0.8) / GOTHIC_SPACING));
        const margin = (len - nWin * GOTHIC_SPACING) * 0.5;
        for (let k = 0; k <= nWin; k += 2) {
          if (nWin > 2 && k === nWin - 1) continue;
          const u = margin + k * GOTHIC_SPACING;
          if (u < 0.5 || u > len - 0.5) continue;
          const t = u / len;
          if (ops.some((o) => t > o.t0 - 1.2 / len && t < o.t1 + 1.2 / len)) continue;
          const P = lerp2(a, c, t);
          if (doorSpots.some(([x, z]) => Math.hypot(x - P[0], z - P[1]) < 2.2)) continue;
          buttress(w, P, [dx / len, dz / len], nrm, base, yBot, b.wt, wallCol, stoneTrim, trimInfo, ctx.colliders);
        }
      }
    }
  }

  // ---------------------------------------------------------------- tunnel lining for archways
  if (grounded && ctx.passages) {
    const pc = ctx.facade?.passageWall != null ? hexToLinear(ctx.facade.passageWall) : scale3(wallCol, gothic ? 0.86 : 0.9);
    for (const P of ctx.passages) passageLining(w, outer, P, ctx.hf, pc, trimInfo, ctx.passages.filter((Q) => Q !== P));
  }

  // ---------------------------------------------------------------- roofs
  const roofInfo = [b.ws === 9 ? -3 : flatTop ? -1 : -2, seed, 0, -1000];
  if (flatTop) {
    const { pts, faces } = triangulate(outer, holes);
    const base0 = w.count;
    for (const p of pts) w.v({ position: [p[0], yTop, p[1]], normal: UP, color: roofCol, aWall: Z4, aInfo: roofInfo });
    for (const f of faces) {
      const [a, bb, c] = f;
      const cy = (pts[bb][1] - pts[a][1]) * (pts[c][0] - pts[a][0]) - (pts[bb][0] - pts[a][0]) * (pts[c][1] - pts[a][1]);
      if (cy >= 0) w.tri(base0 + a, base0 + bb, base0 + c);
      else w.tri(base0 + a, base0 + c, base0 + bb);
    }
    const yP = yTop + parapet;
    // a cornice/coping projecting past the wall (deeper on big campus blocks), or a thin fascia on small flat roofs
    const big = campusy && !gothic && lv >= 3;
    const capOut = parapet ? (gothic ? 0.07 : big ? 0.17 : 0.1) : 0.04;
    const capCol = parapet ? (gothic ? stoneTrim : brick ? hexToLinear(0xb9b4a8) : scale3(wallCol, 0.94)) : house ? hexToLinear(0xd9d6cf) : scale3(wallCol, 0.85);
    const capTop = yP + (parapet ? 0.06 : 0.04);
    const capBot = yP - (parapet ? (big ? 0.42 : 0.2) : 0.22);
    for (const ring of [outer, ...holes]) {
      const inner = parapet ? insetRing(ring, 0.32) : ring;
      const outR = insetRing(ring, -capOut);
      const n = ring.length;
      for (let i = 0; i < n; i++) {
        const a = ring[i], c = ring[(i + 1) % n], ai = inner[i], ci = inner[(i + 1) % n], ao = outR[i], co = outR[(i + 1) % n];
        const dx = c[0] - a[0], dz = c[1] - a[1], len = Math.hypot(dx, dz);
        if (len < 0.05) continue;
        const nrm = [dz / len, -dx / len];
        // no parapet or coping where this roof runs into the wall of a taller block of the same building
        if (ctx.abuts && ctx.abuts((a[0] + c[0]) / 2 + nrm[0] * 0.3, (a[1] + c[1]) / 2 + nrm[1] * 0.3)) continue;
        if (parapet) quad(ai, ci, yTop, yTop, yP, yP, [-nrm[0], -nrm[1]], scale3(wallCol, 0.9), len, 0, len, trimInfo);
        // coping: outer face, soffit, cap
        quad(ao, co, capBot, capBot, capTop, capTop, nrm, capCol, len, 0, len, trimInfo);
        face(w, [[a[0], capBot, a[1]], [c[0], capBot, c[1]], [co[0], capBot, co[1]], [ao[0], capBot, ao[1]]], [0, -1, 0], scale3(capCol, 0.75), trimInfo);
        face(w, [[ao[0], capTop, ao[1]], [co[0], capTop, co[1]], [ci[0], capTop, ci[1]], [ai[0], capTop, ai[1]]], UP, capCol, trimInfo);
        if (parapet) quad(ai, ci, yP, yP, capTop, capTop, [-nrm[0], -nrm[1]], capCol, len, 0, len, trimInfo);
      }
    }
    // battlements: University Hall's tower parapet (mapped as thin "wall" parts on top of the tower)
    if (gothic && b.k === 'wall') {
      const ob = flatOBB(b.o);
      if (ob && ob.hl > 0.8) {
        const n = 2 * Math.max(1, Math.round((ob.hl * 2) / 2.4)) + 1;
        const step = (ob.hl * 2) / n;
        const P = (u, v) => [ob.cx + u * ob.ux - v * ob.uz, ob.cz + u * ob.uz + v * ob.ux];
        const hw = ob.hw + 0.03;
        for (let k = 0; k < n; k += 2) {
          const u0 = -ob.hl + k * step, u1 = u0 + step;
          prism(w, [P(u0, -hw), P(u1, -hw), P(u1, hw), P(u0, hw)], yTop, yTop + 0.7, stoneTrim, trimInfo);
        }
      }
    }
    // a mechanical penthouse set back on the roofs of big campus blocks
    if (parapet && !gothic && !holes.length && fac.penthouse !== false && (fac.penthouse || (campusy && area > 1400 && lv >= 4))) {
      const ph = fac.penthouse?.h ?? 3.4;
      const inset = fac.penthouse?.inset ?? Math.max(4, Math.min(12, Math.sqrt(area) * 0.2));
      const pr = insetRing(outer, inset);
      const pa = ringSignedArea(pr), oa = ringSignedArea(outer);
      if (Math.sign(pa) === Math.sign(oa) && Math.abs(pa) > Math.max(40, Math.abs(oa) * 0.1) && pr.every(([x, z]) => pointInFlatRing(x, z, b.o))) {
        const metal = hexToLinear(fac.penthouse?.c ?? 0xa4a6a3);
        const pinfo = [wallCode(0, 6), seed, 99, -1000];
        for (let k = 0; k < pr.length; k++) {
          const q0 = pr[k], q1 = pr[(k + 1) % pr.length];
          const ex = q1[0] - q0[0], ez = q1[1] - q0[1], el = Math.hypot(ex, ez);
          if (el < 0.05) continue;
          const nn = [ez / el, -ex / el];
          face(w, [[q0[0], yTop, q0[1]], [q1[0], yTop, q1[1]], [q1[0], yTop + ph, q1[1]], [q0[0], yTop + ph, q0[1]]], [nn[0], 0, nn[1]], metal, pinfo, [[0, 0, el, 3], [el, 0, el, 3], [el, ph, el, 3], [0, ph, el, 3]]);
        }
        const { pts: pp, faces: pf } = triangulate(pr);
        for (const f of pf) face(w, f.map((q) => [pp[q][0], yTop + ph, pp[q][1]]), UP, scale3(roofCol, 0.95), roofInfo);
      }
    }
    // rooftop mechanical units on big flat roofs
    if (parapet && area > 450 && !holes.length && !gothic) {
      const rnd = mulberry32(seed * 7 + 3);
      const ob = flatOBB(b.o);
      const count = Math.min(5, 1 + Math.floor(area / 1500));
      const boxCol = hexToLinear(0xa7a8a3);
      for (let k = 0; k < count && ob; k++) {
        const u = (rnd() * 2 - 1) * ob.hl * 0.6, v = (rnd() * 2 - 1) * ob.hw * 0.6;
        const bx = ob.cx + u * ob.ux - v * ob.uz, bz = ob.cz + u * ob.uz + v * ob.ux;
        const sx = 1.5 + rnd() * 3.5, sz = 1.5 + rnd() * 2.5, sh = 1.2 + rnd() * 1.4;
        const corners = [[-sx, -sz], [sx, -sz], [sx, sz], [-sx, sz]].map(([p, q]) => [bx + p * ob.ux - q * ob.uz, bz + p * ob.uz + q * ob.ux]);
        if (!corners.every(([x, z]) => pointInFlatRing(x, z, b.o))) continue;
        prism(w, corners, yTop, yTop + sh, boxCol, trimInfo);
      }
    }
  } else {
    // pitched: planes run past the walls into eaves; underside (soffit) and fascia boards close them off
    const eave = insetRing(outer, -ov);
    const soffit = house ? hexToLinear(0xd8d4ca) : scale3(roofCol, 0.55);
    const fascia = house ? hexToLinear(0xe2ded5) : scale3(roofCol, 0.7);
    for (const reg of rf.regions) {
      const piece = clipConvex(eave, reg.poly);
      if (piece.length < 3 || Math.abs(ringSignedArea(piece)) < 0.01) continue;
      const { pts, faces } = triangulate(piece);
      const Y = (p) => yTop + reg.plane(p[0], p[1]);
      for (const f of faces) {
        const P = f.map((i) => [pts[i][0], Y(pts[i]), pts[i][1]]);
        let g = cross(sub(P[1], P[0]), sub(P[2], P[0]));
        if (g[1] < 0) g = scale3(g, -1);
        const l = Math.hypot(...g) || 1;
        const nn = scale3(g, 1 / l);
        face(w, P, nn, roofCol, roofInfo);
        face(w, P.map((p) => [p[0], p[1] - 0.12, p[2]]), scale3(nn, -1), soffit, trimInfo);
      }
      // fascia along the eaves and verges
      const s = Math.sign(ringSignedArea(piece)) || 1;
      for (let i = 0; i < piece.length; i++) {
        const p = piece[i], q = piece[(i + 1) % piece.length];
        const m = lerp2(p, q, 0.5);
        if (distToRing(m[0], m[1], eave) > 0.03) continue;
        const ex = q[0] - p[0], ez = q[1] - p[1], el = Math.hypot(ex, ez);
        if (el < 0.02) continue;
        const nrm = [(s * ez) / el, 0, (-s * ex) / el];
        const ya = Y(p), yb = Y(q);
        face(w, [[p[0], ya - 0.2, p[1]], [q[0], yb - 0.2, q[1]], [q[0], yb + 0.02, q[1]], [p[0], ya + 0.02, p[1]]], nrm, fascia, trimInfo);
      }
    }
  }
}

/** A stone (or concrete) arch ring round an archway opening, standing proud of the wall. */
function arch(w, a, c, nrm, len, o, col, gothic, inf) {
  const P = o.P;
  const fw = gothic ? 0.42 : 0.25, d = gothic ? 0.22 : 0.12;
  const steps = 12;
  const tx = (c[0] - a[0]) / len, tz = (c[1] - a[1]) / len;
  const sin = Math.max(0.35, (P.hw * 2) / ((o.t1 - o.t0) * len));
  const inner = [];
  const outerL = [];
  const left = (o.t0 - o.tc) * len, right = (o.t1 - o.tc) * len;
  inner.push([left, o.fy - 0.3]);
  for (let k = 0; k <= steps; k++) {
    const u = left + ((right - left) * k) / steps;
    inner.push([u, o.top(o.tc + u / len)]);
  }
  inner.push([right, o.fy - 0.3]);
  for (const [u, y] of inner) {
    const x = (u * sin) / P.hw;
    const isJamb = y <= o.fy + P.spring + 0.01 || !P.arch;
    let ou = u + Math.sign(u) * fw, oy = y;
    if (!isJamb || (y > o.fy + P.spring - 0.01 && Math.abs(x) < 0.999)) oy = y + fw * (P.arch ? 0.9 : 1);
    if (!P.arch && Math.abs(Math.abs(x) - 1) < 1e-3 && y > o.fy) oy = y + fw;
    outerL.push([ou, oy]);
  }
  const X = o.X;
  const at = (u, y, dd) => [X[0] + tx * u + nrm[0] * dd, y, X[1] + tz * u + nrm[1] * dd];
  for (let k = 0; k < inner.length - 1; k++) {
    const [u0, y0] = inner[k], [u1, y1] = inner[k + 1], [ou0, oy0] = outerL[k], [ou1, oy1] = outerL[k + 1];
    face(w, [at(u0, y0, d), at(u1, y1, d), at(ou1, oy1, d), at(ou0, oy0, d)], [nrm[0], 0, nrm[1]], col, inf);
    const ix = u1 - u0, iy = y1 - y0, il = Math.hypot(ix, iy) || 1;
    let nx = -iy / il, ny = ix / il;
    if (ny > 0.01 || (Math.abs(ny) < 0.01 && nx * (u0 + u1) > 0)) (nx = -nx), (ny = -ny);
    face(w, [at(u0, y0, 0), at(u1, y1, 0), at(u1, y1, d), at(u0, y0, d)], [tx * nx, ny, tz * nx], scale3(col, 0.85), inf);
    const ox = ou1 - ou0, oy = oy1 - oy0, ol = Math.hypot(ox, oy) || 1;
    let mx = -oy / ol, my = ox / ol;
    if (my < -0.01 || (Math.abs(my) < 0.01 && mx * (ou0 + ou1) < 0)) (mx = -mx), (my = -my);
    face(w, [at(ou0, oy0, 0), at(ou1, oy1, 0), at(ou1, oy1, d), at(ou0, oy0, d)], [tx * mx, my, tz * mx], col, inf);
  }
  if (gothic) {
    // a square hood mould (label) over the arch, with short drops at its ends
    const top = Math.max(...outerL.map((p) => p[1])) + 0.1;
    const hl = left - fw - 0.15, hr = right + fw + 0.15, dd = d + 0.1;
    const W = (u, e) => [X[0] + tx * u + nrm[0] * e, X[1] + tz * u + nrm[1] * e];
    prism(w, [W(hl, 0), W(hr, 0), W(hr, dd), W(hl, dd)], top, top + 0.2, col, inf);
    prism(w, [W(hl, 0), W(hl + 0.22, 0), W(hl + 0.22, dd), W(hl, dd)], top - 0.6, top, col, inf);
    prism(w, [W(hr - 0.22, 0), W(hr, 0), W(hr, dd), W(hr - 0.22, dd)], top - 0.6, top, col, inf);
  }
}

/** Side walls and vault of an archway, clipped to the footprint ring; a back wall where the passage ends indoors. */
/** Parameter intervals of a→b inside any of the other passages (where two passages meet, neither walls the other off). */
function insideOthers(a, b, others) {
  const out = [];
  for (const Q of others) {
    for (let k = 0; k < Q.run.length - 1; k++) {
      const p = Q.run[k], q = Q.run[k + 1], dx = q[0] - p[0], dz = q[1] - p[1], L = Math.hypot(dx, dz);
      if (L < 0.05) continue;
      const d = [dx / L, dz / L], n = [-d[1], d[0]], hw = Q.hw - 0.02;
      // clip a→b to the corridor's rectangle (Cyrus–Beck on its four sides)
      let t0 = 0, t1 = 1;
      const rel = (P2) => [P2[0] - p[0], P2[1] - p[1]];
      const A = rel(a), D = [b[0] - a[0], b[1] - a[1]];
      for (const [ax, lo, hi] of [[d, 0, L], [n, -hw, hw]]) {
        const s0 = A[0] * ax[0] + A[1] * ax[1], ds = D[0] * ax[0] + D[1] * ax[1];
        if (Math.abs(ds) < 1e-9) { if (s0 < lo || s0 > hi) t1 = -1; continue; }
        let ta = (lo - s0) / ds, tb = (hi - s0) / ds;
        if (ta > tb) [ta, tb] = [tb, ta];
        t0 = Math.max(t0, ta), t1 = Math.min(t1, tb);
      }
      if (t1 > t0 + 1e-4) out.push([t0, t1]);
    }
  }
  return out;
}

function passageLining(w, ring, P, hf, col, inf, others = []) {
  const run = P.run;
  for (let k = 0; k < run.length - 1; k++) {
    const A = run[k], B = run[k + 1];
    const dx = B[0] - A[0], dz = B[1] - A[1], L = Math.hypot(dx, dz);
    if (L < 0.05) continue;
    const d = [dx / L, dz / L], nL = [-d[1], d[0]];
    const lines = P.prof.map(([x, y]) => {
      const a = [A[0] + nL[0] * x, A[1] + nL[1] * x], b = [B[0] + nL[0] * x, B[1] + nL[1] * x];
      const span = clipSegToRing(a, b, ring);
      return span && { a, b, span, x, y };
    });
    const floorAt = (p, x) => hf.sample(p[0] - nL[0] * x, p[1] - nL[1] * x);
    for (let j = 0; j < lines.length - 1; j++) {
      const l0 = lines[j], l1 = lines[j + 1];
      if (!l0 || !l1) continue;
      const pa = lerp2(l0.a, l0.b, l0.span[0]), pb = lerp2(l0.a, l0.b, l0.span[1]);
      const qa = lerp2(l1.a, l1.b, l1.span[0]), qb = lerp2(l1.a, l1.b, l1.span[1]);
      const cx = l1.x - l0.x, cy = l1.y - l0.y, cl = Math.hypot(cx, cy) || 1;
      const ncs = [cy / cl, -cx / cl];
      const nn = [nL[0] * ncs[0], ncs[1], nL[1] * ncs[0]];
      const Y = (p, l) => floorAt(p, l.x) + l.y;
      // a side wall is left open where another passage joins this one
      let spans = [[0, 1]];
      if (l0.x === l1.x && others.length) {
        for (const [c0, c1] of insideOthers(pa, pb, others)) spans = spans.flatMap(([s0, s1]) => [[s0, Math.min(s1, c0)], [Math.max(s0, c1), s1]].filter(([x, y]) => y - x > 1e-3));
      }
      for (const [s0, s1] of spans) {
        const A0 = lerp2(pa, pb, s0), A1 = lerp2(pa, pb, s1), B0 = lerp2(qa, qb, s0), B1 = lerp2(qa, qb, s1);
        face(w, [[A0[0], Y(A0, l0), A0[1]], [A1[0], Y(A1, l0), A1[1]], [B1[0], Y(B1, l1), B1[1]], [B0[0], Y(B0, l1), B0[1]]], nn, col, inf);
      }
    }
    // paved floor across the passage (the ground under a building is painted dark)
    const f0 = lines[0], f1 = lines[lines.length - 1];
    if (f0 && f1) {
      const fa = lerp2(f0.a, f0.b, f0.span[0]), fb = lerp2(f0.a, f0.b, f0.span[1]);
      const ga = lerp2(f1.a, f1.b, f1.span[0]), gb = lerp2(f1.a, f1.b, f1.span[1]);
      const F = (p, l) => [p[0], floorAt(p, l.x) + 0.035, p[1]];
      face(w, [F(fa, f0), F(fb, f0), F(gb, f1), F(ga, f1)], UP, PAVING, inf);
    }
    for (const [end, E, s] of [[k === 0 && !P.open[0], A, 1], [k === run.length - 2 && !P.open[1], B, -1]]) {
      if (!end || !pointInRing(E[0], E[1], ring)) continue;
      const fy = hf.sample(E[0], E[1]);
      const pts = P.prof.map(([x, y]) => [E[0] + nL[0] * x, fy + y, E[1] + nL[1] * x]);
      face(w, pts, [d[0] * s, 0, d[1] * s], scale3(col, 0.7), inf);
    }
  }
}

/** A two-stage Gothic buttress at P on a wall (t: wall direction, n: outward normal). */
function buttress(w, P, t, n, base, yBot, wt, wallCol, capCol, inf, colliders) {
  const H = wt;
  const stages = [
    { d: 0.62, hw: 0.36, y0: yBot, y1: base + H * 0.45 },
    { d: 0.4, hw: 0.3, y0: base + H * 0.45, y1: base + H - 1.3 },
  ];
  for (const s of stages) {
    if (s.y1 <= s.y0 + 0.3) continue;
    const L = [P[0] - t[0] * s.hw, P[1] - t[1] * s.hw], R = [P[0] + t[0] * s.hw, P[1] + t[1] * s.hw];
    const LF = [L[0] + n[0] * s.d, L[1] + n[1] * s.d], RF = [R[0] + n[0] * s.d, R[1] + n[1] * s.d];
    const slope = s.d * 0.9;
    const top = s.y1, wallTop = s.y1 + slope;
    face(w, [[LF[0], s.y0, LF[1]], [RF[0], s.y0, RF[1]], [RF[0], top, RF[1]], [LF[0], top, LF[1]]], [n[0], 0, n[1]], wallCol, inf);
    face(w, [[L[0], s.y0, L[1]], [LF[0], s.y0, LF[1]], [LF[0], top, LF[1]], [L[0], wallTop, L[1]]], [-t[0], 0, -t[1]], scale3(wallCol, 0.97), inf);
    face(w, [[R[0], s.y0, R[1]], [RF[0], s.y0, RF[1]], [RF[0], top, RF[1]], [R[0], wallTop, R[1]]], [t[0], 0, t[1]], scale3(wallCol, 0.97), inf);
    const sl = Math.hypot(slope, s.d);
    face(w, [[LF[0], top, LF[1]], [RF[0], top, RF[1]], [R[0], wallTop, R[1]], [L[0], wallTop, L[1]]], [(n[0] * slope) / sl, s.d / sl, (n[1] * slope) / sl], capCol, inf);
  }
  if (colliders) {
    const s = stages[0];
    const L = [P[0] - t[0] * s.hw, P[1] - t[1] * s.hw], R = [P[0] + t[0] * s.hw, P[1] + t[1] * s.hw];
    const LF = [L[0] + n[0] * s.d, L[1] + n[1] * s.d], RF = [R[0] + n[0] * s.d, R[1] + n[1] * s.d];
    colliders.push([L, LF, s.y0, base + H], [LF, RF, s.y0, base + H], [RF, R, s.y0, base + H]);
  }
}

// ------------------------------------------------------------------------------------------------ material
const WINDOWS_GLSL = /* glsl */ `
varying vec4 vWall; varying vec4 vInfo;
float gWin, gLit, gGlassV, gReveal, gDirect, gAOk, gTrim, gShade, gFrame, gOpenDeck;
vec3 gRevealN, gTrimCol, gFrameCol;
float gStyle, gPlain, gMat, gIvy;
const vec3 LIMESTONE = vec3(0.64, 0.585, 0.47);

// aInfo.x = window style + 16 x no-windows + 32 x material + 256 x ivy (roofs are negative)
void decodeWall() {
  float code = floor(vInfo.x + 0.5);
  gStyle = code; gPlain = 0.0; gMat = 0.0; gIvy = 0.0;
  if (code < -0.5) return;
  gIvy = floor(code / 256.0); code -= gIvy * 256.0;
  gMat = floor(code / 32.0); code -= gMat * 32.0;
  gPlain = floor(code / 16.0); gStyle = code - gPlain * 16.0;
}

// window opening: signed distance (negative inside); p from the sill centre; R = 0 flat head, R >= hw arched head
float openSD(vec2 p, float hw, float h, float R) {
  if (R < 0.01) return max(abs(p.x) - hw, max(-p.y, p.y - h));
  float ys = h - sqrt(max(R * R - (R - hw) * (R - hw), 0.0));
  if (p.y <= ys) return max(abs(p.x) - hw, -p.y);
  return length(vec2(abs(p.x) + R - hw, p.y - ys)) - R;
}
float band(float x, float a, float b, float aa) { return smoothstep(a - aa, a + aa, x) * (1.0 - smoothstep(b - aa, b + aa, x)); }

void computeWindows(vec2 fwUV, vec3 wallCol) {
  gWin = 0.0; gLit = 0.0; gGlassV = 0.0; gReveal = 0.0; gDirect = 1.0; gAOk = 1.0; gTrim = 0.0; gShade = 1.0; gFrame = 0.0; gOpenDeck = 0.0;
  gRevealN = vec3(0.0, 1.0, 0.0); gTrimCol = vec3(0.0); gFrameCol = vec3(0.0);
  float style = gStyle;
  if (style < 0.5 || style == 9.0 || gPlain > 0.5) return;
  float u = vWall.x, v = vWall.y, len = vWall.z, fh = max(vWall.w, 2.4);
  if (v > vInfo.z - 0.45 || v < 0.15) return;
  float spacing = 3.1, ww = 1.5, wh = 1.7, sill = 0.95, depth = 0.16, R = 0.0;
  if (style == 2.0) { spacing = 3.4; ww = 1.1; wh = 1.3; sill = 0.85; depth = 0.1; }
  else if (style == 3.0) { spacing = 1.6; ww = 1.5; wh = fh - 0.75; sill = 0.35; depth = 0.06; }
  else if (style == 4.0) { spacing = 3.0; ww = 1.5; wh = 2.0; sill = 0.9; depth = 0.26; }
  else if (style == 5.0) { spacing = 7.0; ww = 6.7; wh = 1.3; sill = 1.0; depth = 3.0; gOpenDeck = 1.0; }
  else if (style == 6.0) { spacing = 4.4; ww = 3.0; wh = 0.9; sill = fh - 1.6; depth = 0.08; }
  else if (style == 7.0) { spacing = 3.8; ww = 1.2; wh = 4.0; sill = 1.5; depth = 0.3; R = 0.95; }
  else if (style == 8.0) { spacing = 2.55; ww = 1.3; wh = 1.5; sill = 0.9; depth = 0.14; }
  else if (style == 10.0) { spacing = 1.3; ww = 0.6; wh = fh - 0.6; sill = 0.3; depth = 0.32; }
  else if (style == 11.0) { spacing = 1.6; ww = 1.6; wh = 1.35; sill = 0.95; depth = 0.14; }
  else if (style == 12.0) { spacing = 1.25; ww = 1.25; wh = fh - 0.42; sill = 0.2; depth = 0.05; }
  else if (style == 13.0) { spacing = 3.2; ww = 1.7; wh = 1.2; sill = 1.05; depth = 0.55; }
  else if (style == 14.0) { spacing = 1.75; ww = 1.15; wh = 1.1; sill = 1.25; depth = 0.5; }
  else if (style == 15.0) { spacing = 3.6; ww = 2.2; wh = fh - 0.95; sill = 0.5; depth = 0.24; }
  bool contig = style == 11.0 || style == 12.0; // continuous glazing: one opening along the row, mullions between bays
  wh = min(wh, fh - sill - (contig ? 0.12 : 0.3));
  if (len < ww + 0.8 || wh < 0.3) return;
  float n = max(1.0, floor((len - 0.8) / spacing));
  float margin = (len - n * spacing) * 0.5;
  float cu = (u - margin) / spacing;
  float iu = floor(cu);
  if (iu < 0.0 || iu > n - 1.0) return;
  if (style == 14.0 && mod(iu, 5.0) > 3.5) return; // windows come in groups of four
  float fi = floor(v / fh);
  float fv = v - fi * fh;
  float fwm = max(fwUV.x, fwUV.y);
  float far = max(smoothstep(0.07, 0.28, fwm), 1.0 - uWinDetail);
  float hsh = hash12(vec2(iu * 1.31 + vInfo.y * 0.0137 + len * 3.7, fi * 2.17 + vInfo.y * 0.0053));
  gLit = mix(step(0.58, hsh), 0.38, far);
  float cover = (ww * wh) / (spacing * fh);
  if (far > 0.999) { gWin = cover * 0.8; return; }
  float aa = fwm * 0.75 + 1e-4;
  float hw = ww * 0.5;
  vec2 p = vec2((fract(cu) - 0.5) * spacing, fv - sill);

  // which pane opening ("light") this fragment is in
  vec2 lc = vec2(0.0);
  float lhw = hw, lh = wh;
  if (style == 4.0) {
    // Tudor mullioned window: two lights, split by a stone mullion and transom set in the wall face
    float tY = wh * 0.66;
    lhw = hw * 0.5 - 0.045;
    lc.x = p.x < 0.0 ? -(lhw + 0.045) : (lhw + 0.045);
    if (p.y < tY) { lh = tY - 0.045; } else { lc.y = tY + 0.045; lh = wh - tY - 0.045; }
  } else if (style == 15.0) {
    // a pair of tall lights either side of a panel mullion
    lhw = hw * 0.5 - 0.1;
    lc.x = p.x < 0.0 ? -(lhw + 0.1) : (lhw + 0.1);
  }
  if (contig) lhw = 1e3;
  vec2 q = contig ? vec2(0.0, p.y) : p - lc;
  float d = openSD(q, lhw, lh, R);
  float dW = contig ? d : openSD(p, hw, wh, R);
  float near = 1.0 - far;
  // white and grey panels in among the glass of the modern facades
  if (style == 12.0 && d <= 0.0) {
    float ph = hash12(vec2(iu * 0.73 + vInfo.y * 0.011, fi * 1.91));
    if (ph < 0.42) {
      gTrim = near;
      gTrimCol = ph < 0.27 ? vec3(0.74, 0.74, 0.72) : vec3(0.3, 0.31, 0.32);
      gWin = cover * 0.45 * far;
      return;
    }
  }

  // ---- trim on the wall face: sills, hood moulds, stone surrounds, painted casings
  float brick = smoothstep(1.55, 2.3, wallCol.r / max(wallCol.g, 0.001));
  vec3 stone = gMat == 1.0 || style == 4.0 || style == 7.0 ? (gMat == 1.0 || gMat == 3.0 ? LIMESTONE : wallCol * 1.14) : mix(wallCol * 1.08, vec3(0.53, 0.51, 0.47), brick);
  float sillB = band(p.y, -0.11, 0.0, aa) * (1.0 - smoothstep(hw + 0.1 - aa, hw + 0.1 + aa, abs(p.x)));
  float sillS = band(p.y, -0.19, -0.11, aa) * (1.0 - smoothstep(hw + 0.08 - aa, hw + 0.08 + aa, abs(p.x)));
  if (style == 4.0 || style == 7.0) {
    float surround = dW < 0.0 ? 1.0 : 1.0 - smoothstep(0.09 - aa, 0.09 + aa, dW);
    float hood = band(p.y, wh + 0.12, wh + 0.25, aa) * (1.0 - smoothstep(hw + 0.24 - aa, hw + 0.24 + aa, abs(p.x)));
    float drops = band(abs(p.x), hw + 0.11, hw + 0.24, aa) * band(p.y, wh - 0.32, wh + 0.25, aa);
    float hoodS = band(p.y, wh + 0.07, wh + 0.12, aa) * (1.0 - smoothstep(hw + 0.1 - aa, hw + 0.1 + aa, abs(p.x)));
    gTrim = max(max(surround, sillB), max(hood, drops) * (style == 4.0 ? 1.0 : 0.0));
    gTrimCol = stone;
    gShade = 1.0 - 0.3 * max(sillS, hoodS * (style == 4.0 ? 1.0 : 0.0));
  } else if (style == 2.0) {
    float casing = dW < 0.0 ? 1.0 : 1.0 - smoothstep(0.08 - aa, 0.08 + aa, dW);
    gTrim = max(casing, sillB);
    gTrimCol = vec3(0.78, 0.77, 0.73);
    gShade = 1.0 - 0.28 * sillS;
  } else if (style == 1.0 || style == 8.0 || style == 15.0) {
    float lintel = band(p.y, wh, wh + 0.2, aa) * (1.0 - smoothstep(hw + 0.08 - aa, hw + 0.08 + aa, abs(p.x))) * brick;
    gTrim = max(sillB, lintel * 0.5);
    gTrimCol = mix(stone, wallCol * 0.8, step(0.0, p.y));
    gShade = 1.0 - 0.25 * sillS;
  }
  gTrim *= near;
  gShade = mix(1.0, gShade, near);
  if (d > 0.0) { gWin = cover * 0.8 * far; return; }

  // ---- inside the opening: trace the view ray into the recess
  vec3 N = normalize(vWNor);
  vec3 T = vec3(-N.z, 0.0, N.x);
  vec3 V = normalize(vWPos - cameraPosition);
  float vn = min(dot(V, N), -0.06);
  vec2 dir = vec2(dot(V, T), V.y) / -vn;
  float z = depth;
  vec2 hp = q + dir * depth;
  float reveal = 0.0;
  vec2 hn = vec2(0.0, 1.0);
  if (openSD(hp, lhw, lh, R) > 0.0) {
    float lo = 0.0, hi = depth;
    for (int i = 0; i < 7; i++) {
      float m = 0.5 * (lo + hi);
      if (openSD(q + dir * m, lhw, lh, R) <= 0.0) lo = m; else hi = m;
    }
    z = lo;
    hp = q + dir * z;
    vec2 e = vec2(0.008, 0.0);
    vec2 g = vec2(openSD(hp + e.xy, lhw, lh, R) - openSD(hp - e.xy, lhw, lh, R), openSD(hp + e.yx, lhw, lh, R) - openSD(hp - e.yx, lhw, lh, R));
    hn = -g / max(length(g), 1e-6);
    reveal = 1.0;
  }
  // sunlight reaches the hit point only if the sun's ray back out passes through the opening
  float sn = dot(uSunDir, N);
  float lit = 0.0;
  if (sn > 0.0) {
    vec2 pe = hp + vec2(dot(uSunDir, T), uSunDir.y) * (z / max(sn, 0.03));
    lit = 1.0 - smoothstep(-0.02, 0.02, openSD(pe, lhw, lh, R));
  }
  gDirect = mix(1.0, lit, near * (1.0 - uNight));
  float kz = z / max(depth, 0.01);
  if (reveal > 0.5) {
    gReveal = near;
    gRevealN = normalize(T * hn.x + vec3(0.0, hn.y, 0.0));
    gAOk = mix(1.0, mix(0.95, 0.6, kz), near);
    gTrim = style == 4.0 || style == 7.0 ? gReveal : 0.0;
    gTrimCol = stone * 0.92;
    gShade = 1.0;
  } else {
    float edgeD = -openSD(hp, lhw, lh, R);
    gWin = 1.0;
    gTrim = 0.0;
    gShade = 1.0;
    gAOk = mix(1.0, mix(0.55, 1.0, smoothstep(0.0, 0.3, edgeD)), near);
    gGlassV = clamp(hp.y / max(lh, 0.1), 0.0, 1.0);
    // frame and glazing bars in the glass plane
    float fq = aa * (1.0 + depth * 3.0);
    float fr = 1.0 - smoothstep(0.04 - fq, 0.04 + fq, edgeD);
    if (contig) fr = max(fr, 1.0 - smoothstep(0.035 - fq, 0.035 + fq, hw - abs(fract((p.x + hp.x - q.x) / spacing + 0.5) - 0.5) * spacing));
    if (style == 1.0) fr = max(fr, 1.0 - smoothstep(0.028 - fq, 0.028 + fq, abs(hp.x)));
    else if (style == 10.0) fr = max(fr, 1.0 - smoothstep(0.03 - fq, 0.03 + fq, abs(hp.y - lh * 0.72)));
    else if (style == 13.0) fr = max(fr, 1.0 - smoothstep(0.03 - fq, 0.03 + fq, abs(hp.x)));
    else if (style == 15.0) fr = max(fr, 1.0 - smoothstep(0.035 - fq, 0.035 + fq, min(abs(hp.y - lh * 0.3), abs(hp.y - lh * 0.74))));
    else if (style == 2.0) fr = max(fr, 1.0 - smoothstep(0.02 - fq, 0.02 + fq, min(abs(hp.x), abs(hp.y - lh * 0.5))));
    else if (style == 8.0) fr = max(fr, 1.0 - smoothstep(0.03 - fq, 0.03 + fq, abs(hp.y - lh * 0.3)));
    else if (style == 6.0) fr = max(fr, 1.0 - smoothstep(0.02 - fq, 0.02 + fq, abs(fract(hp.x / 0.5) - 0.5) * 0.5));
    else if (style == 4.0 || style == 7.0) {
      // leaded lights: small panes (diamond quarries in the church windows)
      vec2 gq = style == 7.0 ? vec2(hp.x + hp.y, hp.y - hp.x) * 0.7071 : hp;
      vec2 cs = vec2(0.15, 0.2);
      vec2 cell = abs(fract(gq / cs) - 0.5) * cs;
      float lead = 1.0 - smoothstep(0.006 - fq, 0.006 + fq, min(cell.x, cell.y));
      fr = max(fr, lead * (1.0 - smoothstep(0.008, 0.025, fwm)));
    }
    if (gOpenDeck > 0.5) fr = 0.0;
    gFrame = fr * near;
    gFrameCol = style == 2.0 ? vec3(0.8, 0.79, 0.76) : style == 8.0 ? vec3(0.55, 0.56, 0.55) : (style == 4.0 || style == 7.0) ? vec3(0.07, 0.07, 0.07) : style == 15.0 ? vec3(0.085, 0.07, 0.055) : vec3(0.1, 0.11, 0.12);
  }
  gWin = mix(gWin, cover * 0.8, far);
}
`;

export function buildingMaterial() {
  const mat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.88, metalness: 0 });
  return patch(mat, {
    key: 'bld',
    vertexPars: 'attribute vec4 aWall; attribute vec4 aInfo; varying vec4 vWall; varying vec4 vInfo;',
    vertexMain: 'vWall = aWall; vInfo = aInfo;',
    fragPars: WINDOWS_GLSL,
    fragColor: /* glsl */ `
      vec2 fwUV = fwidth(vWall.xy);
      float fwP = length(fwidth(vWPos));
      decodeWall();
      computeWindows(fwUV, diffuseColor.rgb);
      vec3 nW = normalize(vWNor);
      if (vInfo.x < -0.5) {
        // roofs: gravel speckle on flat roofs, soft shingle banding on pitched ones
        float sp = hash12(floor(vWPos.xz * 6.0));
        float nb = vnoise(vWPos.xz * 0.35);
        diffuseColor.rgb *= 0.9 + 0.12 * nb + (sp - 0.5) * 0.06;
        if (vInfo.x < -2.5) {
          // stadium seating: rows of seats with concrete steps between them
          float row = fract(vWPos.y / 0.42);
          diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.42, 0.41, 0.39), step(0.6, row));
          diffuseColor.rgb *= 0.9 + 0.1 * step(0.5, fract(dot(vWPos.xz, vec2(0.707)) * 2.0));
        } else if (vInfo.x < -1.5) {
          // shingle or slate courses with staggered joints
          float rowc = vWPos.y * 4.2;
          float joint = step(0.86, fract(rowc));
          float tile = hash12(vec2(floor(dot(vWPos.xz, vec2(0.71, 0.71)) * 2.4 + floor(rowc) * 0.5), floor(rowc)));
          float nearR = 1.0 - smoothstep(0.02, 0.08, fwP);
          diffuseColor.rgb *= 1.0 - (joint * 0.16 - (tile - 0.5) * 0.08) * nearR;
        }
        if (uSeason > 1.5) diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.9, 0.92, 0.96), smoothstep(0.35, 0.7, nW.y));
      } else {
        float ms = gStyle;
        float grime = vnoise(vec2(vWall.x * 0.35 + vInfo.y * 0.01, vWall.y * 0.6));
        diffuseColor.rgb *= 0.93 + 0.1 * grime;
        // rain streaks below the roof line
        float streak = vnoise(vec2(vWall.x * 2.3 + vInfo.y, vWall.y * 0.08)) * smoothstep(vInfo.z - 6.0, vInfo.z, vWall.y);
        diffuseColor.rgb *= 1.0 - 0.07 * streak * step(0.5, ms);
        // the wall's material up close (fading to its average colour with distance)
        float fwV = max(fwUV.x, fwUV.y);
        float close = 1.0 - smoothstep(0.012, 0.05, fwV);
        if (close > 0.0 && (ms > 0.5 || gMat > 0.5) && gWin < 0.5) {
          vec3 base = diffuseColor.rgb;
          float mat = gMat;
          if (mat < 0.5) mat = ms == 4.0 ? 2.0 : smoothstep(1.7, 2.6, base.r / max(base.g, 0.01)) > 0.5 ? 3.0 : 0.0;
          vec3 col = base;
          float uu = vWall.x, vv = vWall.y, sd = vInfo.y * 0.013;
          if (mat == 1.0) {
            // coursed rubble: courses of uneven stones, each its own grey, brown or tan, deep mortar joints
            float rowH = 0.31;
            float row = floor(vv / rowH), ry = fract(vv / rowH);
            float sw = 0.58;
            float x = uu + hash12(vec2(row, sd)) * sw;
            float k = floor(x / sw);
            float b0 = k * sw + (hash12(vec2(k, row + sd)) - 0.5) * 0.34;
            float b1 = (k + 1.0) * sw + (hash12(vec2(k + 1.0, row + sd)) - 0.5) * 0.34;
            float id = k;
            if (x < b0) { id = k - 1.0; b1 = b0; b0 = (k - 1.0) * sw + (hash12(vec2(k - 1.0, row + sd)) - 0.5) * 0.34; }
            else if (x > b1) { id = k + 1.0; b0 = b1; b1 = (k + 2.0) * sw + (hash12(vec2(k + 2.0, row + sd)) - 0.5) * 0.34; }
            float top = 1.0 - hash12(vec2(id, row + 7.1 + sd)) * 0.22, bot = hash12(vec2(id, row + 3.3 + sd)) * 0.16;
            float dj = min(min(x - b0, b1 - x), min(ry - bot, top - ry) * rowH);
            float joint = 1.0 - smoothstep(0.004, 0.03, dj);
            float t = hash12(vec2(id * 1.7, row + sd * 3.0));
            vec3 tone = mix(vec3(0.86, 0.86, 0.88), vec3(1.14, 1.03, 0.88), t) * (0.8 + 0.4 * hash12(vec2(id + 0.5, row * 1.3 + sd)));
            float face = 0.93 + 0.14 * vnoise(vec2(uu, vv) * 9.0);
            col = mix(base * tone * face, base * 0.5, joint * 0.85);
          } else if (mat == 2.0) {
            // dressed ashlar: big even blocks, fine joints
            float rowH = 0.45, colW = 0.92;
            float row = floor(vv / rowH);
            float fx = fract(uu / colW + row * 0.5), fy = fract(vv / rowH);
            float joint = max(1.0 - smoothstep(0.0, 0.025, fy), 1.0 - smoothstep(0.0, 0.016, fx));
            col = base * (0.95 + 0.1 * hash12(vec2(floor(uu / colW + row * 0.5), row) + sd));
            col = mix(col, col * 0.78, joint);
          } else if (mat == 3.0) {
            // brick: stretcher bond, each brick a slightly different burn, mortar a shade lighter
            float rowH = 0.15, colW = 0.42;
            float row = floor(vv / rowH);
            float fx = fract(uu / colW + row * 0.5), fy = fract(vv / rowH);
            float joint = max(1.0 - smoothstep(0.0, 0.11, fy), 1.0 - smoothstep(0.0, 0.035, fx));
            float h = hash12(vec2(floor(uu / colW + row * 0.5), row) + sd);
            col = base * (0.86 + 0.26 * h) * (0.96 + 0.08 * vnoise(vec2(uu, vv) * 14.0));
            col = mix(col, mix(base, vec3(0.62, 0.6, 0.56), 0.55), joint * 0.85);
          } else if (mat == 4.0) {
            // precast concrete panels with fine joints
            float pw = 1.5, ph = max(vWall.w, 2.4) * 0.5;
            float fx = fract(uu / pw), fy = fract(vv / ph);
            float joint = max(1.0 - smoothstep(0.0, 0.012, fy), 1.0 - smoothstep(0.0, 0.01, fx));
            col = base * (0.95 + 0.08 * hash12(vec2(floor(uu / pw), floor(vv / ph)) + sd));
            col = mix(col, col * 0.62, joint);
          } else if (mat == 5.0) {
            // board-formed concrete: faint board lines, tie holes and weather streaks
            float boards = 1.0 - 0.06 * (1.0 - smoothstep(0.0, 0.08, fract(vv / 0.16)));
            vec2 th = abs(fract(vec2(uu / 0.6, vv / 0.6)) - 0.5);
            float holes = 1.0 - 0.3 * (1.0 - smoothstep(0.02, 0.035, length(th) * 0.6));
            float streaks = 1.0 - 0.12 * vnoise(vec2(uu * 1.7 + sd, vv * 0.06));
            col = base * boards * holes * streaks;
          } else if (mat == 6.0) {
            float seam = 1.0 - smoothstep(0.0, 0.02, abs(fract(uu / 0.5) - 0.5) * 0.5 - 0.235);
            col = base * (1.0 + 0.12 * seam);
          }
          diffuseColor.rgb = mix(base, col, close * (1.0 - gTrim));
        }
        // ivy climbing the walls from the ground, in ragged patches (red in the fall, bare vines in winter)
        if (gIvy > 0.5 && gWin < 0.5) {
          float cov = gIvy / 3.0;
          float sid = vInfo.y * 0.0371;
          float patchN = vnoise(vec2(vWall.x * 0.09 + sid, sid * 3.0));
          float inPatch = smoothstep(0.66 - cov * 0.42, 0.72 - cov * 0.42, patchN);
          float topH = (3.0 + cov * 12.0) * (0.35 + 0.8 * vnoise(vec2(vWall.x * 0.15 + 3.1, sid)));
          float edge = vnoise(vWall.xy * 2.1 + sid) * 1.3 + vnoise(vWall.xy * 7.0) * 0.5;
          float ivyM = inPatch * (1.0 - smoothstep(topH - 0.4, topH + 0.4, vWall.y + edge));
          float leaf = vnoise(vWall.xy * 11.0 + sid);
          vec3 ivyCol = mix(vec3(0.025, 0.06, 0.018), vec3(0.08, 0.15, 0.04), leaf) * (0.75 + 0.5 * vnoise(vWall.xy * 3.3));
          if (uSeason > 0.5 && uSeason < 1.5) ivyCol = mix(ivyCol, vec3(0.32, 0.05, 0.025) * (0.7 + 0.6 * leaf), 0.85);
          if (uSeason > 1.5) { ivyCol = vec3(0.12, 0.09, 0.06); ivyM *= step(0.62, leaf); }
          diffuseColor.rgb = mix(diffuseColor.rgb, ivyCol, ivyM * (1.0 - gReveal * 0.5));
        }
        // darker where walls meet the ground
        diffuseColor.rgb *= mix(0.72, 1.0, smoothstep(-0.8, 1.4, vWall.y - vInfo.w));
        diffuseColor.rgb = mix(diffuseColor.rgb, gTrimCol, gTrim);
        diffuseColor.rgb *= gShade;
        diffuseColor.rgb *= mix(1.0, 0.9, gReveal * (1.0 - gTrim));
        vec3 glass = mix(vec3(0.03, 0.045, 0.06), vec3(0.2, 0.26, 0.31), gGlassV * gGlassV);
        glass = mix(glass, uSkyTint * 0.3, 0.3) * (1.0 - uNight * 0.8);
        glass = mix(glass, vec3(0.04, 0.04, 0.042), gOpenDeck);
        glass = mix(glass, gFrameCol, gFrame);
        diffuseColor.rgb = mix(diffuseColor.rgb, glass, gWin);
      }`,
    fragRough: 'roughnessFactor = mix(roughnessFactor, 0.12, gWin * (1.0 - gFrame) * (1.0 - gOpenDeck));',
    fragNormal: 'if (gReveal > 0.01) normal = normalize(mix(normal, (viewMatrix * vec4(gRevealN, 0.0)).xyz, gReveal));',
    fragLight: /* glsl */ `
      reflectedLight.directDiffuse *= gDirect;
      reflectedLight.directSpecular *= gDirect;
      reflectedLight.indirectDiffuse *= gAOk;
      reflectedLight.indirectSpecular *= gAOk;`,
    fragEmissive: /* glsl */ `
      vec3 warm = mix(vec3(1.0, 0.68, 0.36), vec3(0.78, 0.84, 0.95), step(0.82, fract(vInfo.y * 0.731 + floor(vWall.y / max(vWall.w, 2.4)) * 0.37)));
      totalEmissiveRadiance += warm * gWin * (1.0 - gFrame) * gLit * uNight * mix(0.55, 0.95, gGlassV);`,
  });
}

// ------------------------------------------------------------------------------------------------ public
/** A building's facade (src/data/facades.js); a name the map gives several buildings may carry one per site. */
export const facadeOf = (b) => FACADES[b.fk ?? b.n];

/** Names shared by separate buildings (Lincoln Alexander Hall's two): each takes the site nearest its centre. */
function resolveSites(B) {
  for (const b of B) {
    const f = FACADES[b.n];
    if (!f?.sites || b.p != null || b.fk) continue;
    const [cx, cz] = flatCentroid(b.o);
    let best = 0, bd = Infinity;
    f.sites.forEach((q, k) => {
      const d = Math.hypot(q.near[0] - cx, q.near[1] - cz);
      if (d < bd) (bd = d), (best = k);
    });
    const key = `${b.n}#${best}`;
    if (!FACADES[key]) {
      const { sites, ...rest } = f;
      FACADES[key] = { ...rest, ...f.sites[best] };
    }
    b.fk = key;
  }
}

export function buildBuildings(world, hf) {
  const B = world.buildings;
  // landmarks: real heights, and an upper block set back on a terrace (as an extra part of the building)
  if (!world._massing) {
    world._massing = true;
    resolveSites(B);
    const n0 = B.length;
    for (let i = 0; i < n0; i++) {
      const b = B[i], f = facadeOf(b);
      if (f?.pinnacles && b.p == null) {
        // slender stone pinnacles on the tower's corners (mapped as small parts with pointed roofs)
        for (let j = 0; j < n0; j++) {
          const q = B[j];
          if (q.p !== i || q.r !== 3 || Math.abs(flatRingArea(q.o)) > 6) continue;
          q.rc = f.t ?? q.c;
          q.h = q.wt + f.pinnacles.h;
        }
      }
      // a pitched roof the map doesn't have: { r: roof shape (1 gabled, 2 hipped), h: its height, c: colour }
      if (f?.roof && b.p == null) {
        b.r = f.roof.r;
        b.wt = Math.min(b.wt, b.h - f.roof.h);
        if (f.roof.c != null) b.rc = f.roof.c;
      }
      // a building drawn entirely by hand in src/world/landmarks.js (the reactor): hide the map's shape, keep its walls solid
      if (f?.hide && b.p == null) {
        b.hp = 1;
        for (let j = 0; j < n0; j++) if (B[j].p === i) B[j].hp = 1;
      }
      // walk-through passages the map doesn't have (or has wrong): [half width, clear height, arch, open0, open1, x, z, …]
      if (f?.passages && b.p == null) b.ps = f.passages;
      // parts the map has too tall (lidar catching the roof plant): cap them
      if (f?.partMax && b.p == null) for (let j = 0; j < n0; j++) if (B[j].p === i && B[j].h > f.partMax) B[j].h = B[j].wt = f.partMax;
      if (!f || b.p != null || (b.hp && !f.blocks) || (!f.h && !f.terrace && !f.lattice && !f.annexes && !f.blocks)) continue;
      const H = f.h ?? b.h;
      b.wt = b.h = H;
      if (f.roof) b.wt = H - f.roof.h;
      b.lv = f.lv ?? Math.max(b.lv || 1, Math.round(H / 6.5));
      if (f.lattice) addLattice(B, i, f);
      if (f.blocks) addBlocks(B, i, f, world.entrances);
      if (f.annexes) addAnnexes(B, i, f, world.entrances);
      // enclosed bridges that run out from this building take its skywalk look
      if (f.skywalks) {
        const ring = toPts(b.o);
        for (let j = 0; j < n0; j++) {
          const s = B[j];
          if (s.k !== 'bridge' || s.n || s.p != null || s.fac) continue;
          if (!toPts(s.o).some(([x, z]) => distToRing(x, z, ring) < 2)) continue;
          s.fac = { ...f.skywalks, relief: false, penthouse: false };
          s.ws = f.skywalks.w;
          s.lv = 1;
        }
      }
      if (f.terrace) {
        const ring = insetRing(toPts(b.o), f.terrace.inset);
        const a0 = ringSignedArea(toPts(b.o)), a1 = ringSignedArea(ring);
        if (Math.sign(a0) === Math.sign(a1) && Math.abs(a1) > Math.abs(a0) * 0.15) {
          b.wt = b.h = f.terrace.low;
          B.push({ ...b, o: ring.flatMap(([x, z]) => [x, z]), ho: undefined, ps: undefined, mh: f.terrace.low, wt: H, h: H, p: i, upper: 1, n: undefined, code: undefined });
        }
      }
    }
  }
  // the ground floor sits at the ground's usual height round the walls (a low percentile, so a sunken stairwell or a
  // loading-dock ramp beside a building doesn't drag the whole building down into it); the foundation walls run on
  // down to the lowest ground (foot), so those pits show a basement wall rather than a gap
  const base = new Float32Array(B.length), foot = new Float32Array(B.length);
  const groundOf = (o, i) => {
    const hs = [];
    for (let k = 0; k < o.length; k += 2) {
      const j = (k + 2) % o.length, len = Math.hypot(o[j] - o[k], o[j + 1] - o[k + 1]), n = Math.max(1, Math.ceil(len / 2));
      for (let t = 0; t < n; t++) hs.push(hf.sample(o[k] + ((o[j] - o[k]) * t) / n, o[k + 1] + ((o[j + 1] - o[k + 1]) * t) / n));
    }
    hs.sort((x, y) => x - y);
    foot[i] = hs[0];
    base[i] = Math.min(hs[Math.floor(hs.length * 0.2)], hs[0] + 4);
  };
  for (let i = 0; i < B.length; i++) if (B[i].p == null || B[i].gb) groundOf(B[i].o, i);
  for (let i = 0; i < B.length; i++) if (B[i].p != null && !B[i].gb) (base[i] = base[B[i].p]), (foot[i] = foot[B[i].p]);

  // outlines by area, to tell outside walls from walls shared with a neighbour (terraces, parts)
  const outlines = new Grid2D(32);
  for (let i = 0; i < B.length; i++) {
    if (B[i].p != null) continue;
    const bb = flatBBox(B[i].o);
    outlines.insert({ i, bb }, bb.minX, bb.minZ, bb.maxX, bb.maxZ);
  }
  const insideAnyOutline = (x, z) => {
    let hit = false;
    outlines.query(x, z, x, z, (it) => {
      if (x < it.bb.minX || x > it.bb.maxX || z < it.bb.minZ || z > it.bb.maxZ) return;
      if (pointInFlatRing(x, z, B[it.i].o)) {
        hit = true;
        return false;
      }
    });
    return hit;
  };
  const passages = new Map();
  for (let i = 0; i < B.length; i++) if (B[i].ps && B[i].p == null) passages.set(i, decodePassages(B[i].ps));
  const doorsBy = new Map();
  for (const e of world.entrances || []) {
    if (!doorsBy.has(e[5])) doorsBy.set(e[5], []);
    doorsBy.get(e[5]).push([e[0], e[1], e[4]]);
  }

  const chunks = new Map();
  const info = [];
  const infoOf = new Map();
  const topOf = new Float32Array(B.length);
  for (let i = 0; i < B.length; i++) topOf[i] = B[i].h;
  for (let i = 0; i < B.length; i++) if (B[i].p != null) topOf[B[i].p] = Math.max(topOf[B[i].p], B[i].h);
  for (let i = 0; i < B.length; i++) {
    const b = B[i];
    if (b.p != null) continue;
    const [cx, cz] = flatCentroid(b.o);
    infoOf.set(i, info.length);
    info.push({
      index: i, name: b.n || null, code: b.code || null, kind: b.k, cx, cz, base: base[i], top: base[i] + topOf[i], o: b.o, ho: b.ho,
      area: Math.abs(flatRingArea(b.o)), gothic: !!b.g, wall: facadeOf(b)?.c ?? b.c, trim: facadeOf(b)?.t ?? null, passages: passages.get(i) || null,
    });
  }

  const colliders = new Grid2D(16);
  const addCollider = (ax, az, bx, bz, y0, y1, bi) => {
    const seg = { ax, az, bx, bz, y0, y1, b: bi };
    colliders.insert(seg, Math.min(ax, bx), Math.min(az, bz), Math.max(ax, bx), Math.max(az, bz));
  };
  for (let i = 0; i < B.length; i++) {
    const b = B[i];
    const root = b.p ?? i;
    const [cx, cz] = flatCentroid(b.o);
    const extra = [];
    if (!b.hp) {
      const key = `${Math.floor(cx / CHUNK)},${Math.floor(cz / CHUNK)}`;
      let w = chunks.get(key);
      if (!w) chunks.set(key, (w = new GeoWriter(ATTRS)));
      const isPart = b.p != null;
      const parentO = isPart ? B[b.p].o : null;
      const exterior = b.upper ? () => true : isPart ? (x, z) => !pointInFlatRing(x, z, parentO) && !insideAnyOutline(x, z) : (x, z) => !insideAnyOutline(x, z);
      // what the building is really made of, where we know (src/data/facades.js); annexes bring their own
      const f = b.fac || facadeOf(B[root]);
      let bb = b, facade = null;
      if (f) {
        bb = { ...b, c: f.c ?? b.c, ws: b.ws ? (f.w ?? b.ws) : b.ws, ws0: b.ws };
        facade = { mat: Math.max(0, MATERIALS.indexOf(f.m || 'auto')), trim: f.t ?? null, ivy: f.ivy || 0, zones: f.zones || null, penthouse: f.penthouse ?? null, relief: f.relief, parapet: f.parapet, passageWall: f.passageWall };
      }
      // a block of a building made of blocks: which neighbours (as tall or taller) its roof runs into
      const taller = b.blk ? B.filter((s) => s !== b && s.p === b.p && s.blk && s.h >= b.h) : [];
      const abuts = taller.length ? (x, z) => taller.some((s) => pointInFlatRing(x, z, s.o)) : null;
      const sibs = b.blk ? B.filter((s) => s !== b && s.p === b.p && s.blk) : [];
      const shared = sibs.length ? (x, z) => sibs.some((s) => pointInFlatRing(x, z, s.o)) : null;
      addBuilding(w, bb, base[i], i + 1, { foot: foot[i], hf, passages: passages.get(root) || null, exterior, doors: doorsBy.get(root), colliders: extra, facade, abuts, shared });
    }
    const ii = infoOf.get(root);
    for (const [p, q, y0, y1] of extra) addCollider(p[0], p[1], q[0], q[1], y0, y1, ii);
    if ((b.p == null || b.solid) && !b.nc) {
      const ps = passages.get(i);
      const y0 = base[i] + (b.mh || 0) - 1, y1 = base[i] + topOf[i];
      // a ground-floor arcade: walk in under the floors above, up to the glass behind the columns
      const fz = facadeOf(b)?.zones;
      const arc = fz && fz[0].inset && !b.g ? resolveZones(fz, b.wt - (b.mh || 0))[0] : null;
      if (arc) {
        const ir = insetRing(toPts(b.o), arc.inset);
        for (let k = 0; k < ir.length; k++) addCollider(...ir[k], ...ir[(k + 1) % ir.length], y0, base[i] + arc.y1, ii);
        info[ii].arcades = [{ o: b.o, glass: ir.flat(), top: base[i] + arc.y1 }];
      }
      const yOut = arc ? base[i] + arc.y1 - 0.2 : y0;
      // blocks with an arcade of their own (the Engineering drum): walk in under it, up to its glass
      const arcs = [];
      if (b.blocks) for (const k of b.blocks) {
        const kf = facadeOf(b)?.blocks?.find((q) => q.id === k.id)?.fac;
        if (!kf?.zones?.[0]?.inset) continue;
        const top = base[i] + resolveZones(kf.zones, k.h)[0].y1;
        const others = b.blocks.filter((q) => q !== k);
        const L = arcadeLine(toPts(k.o), kf.zones[0].inset, (x, z) => others.some((q) => pointInFlatRing(x, z, q.o)));
        for (const E of L.edges) if (E.d > 0) addCollider(E.s[0], E.s[1], E.e[0], E.e[1], y0, top, ii);
        for (const C of L.close) addCollider(C.a[0], C.a[1], C.c[0], C.c[1], y0, top, ii);
        arcs.push({ o: k.o, top, glass: L.edges.flatMap((E) => [...E.s, ...E.e]) });
      }
      if (arcs.length) info[ii].arcades = arcs;
      const outFrom = (a, c) => {
        if (!arcs.length) return yOut;
        const mx = (a[0] + c[0]) / 2, mz = (a[1] + c[1]) / 2, l = Math.hypot(c[0] - a[0], c[1] - a[1]) || 1;
        const nx = (-(c[1] - a[1]) / l) * 0.3, nz = ((c[0] - a[0]) / l) * 0.3;
        const A = arcs.find((q) => pointInFlatRing(mx + nx, mz + nz, q.o) || pointInFlatRing(mx - nx, mz - nz, q.o));
        return A ? A.top - 0.2 : yOut;
      };
      for (const ring of [b.o, ...(b.ho || [])]) {
        const pts = toPts(ring);
        for (let k = 0; k < pts.length; k++) {
          const a = pts[k], c = pts[(k + 1) % pts.length];
          const ops = ring === b.o ? wallOpenings(a, c, ps, hf) : [];
          if (!ops.length) {
            addCollider(a[0], a[1], c[0], c[1], ring === b.o ? outFrom(a, c) : y0, y1, ii);
            continue;
          }
          // walk through archways: only the masonry above the opening blocks
          let t = 0;
          for (const o of ops.sort((p, q) => p.t0 - q.t0)) {
            const t0 = Math.max(0, o.t0), t1 = Math.min(1, o.t1);
            if (t0 > t) addCollider(...lerp2(a, c, t), ...lerp2(a, c, t0), y0, y1, ii);
            addCollider(...lerp2(a, c, t0), ...lerp2(a, c, t1), o.fy + o.P.spring + 0.3, y1, ii);
            t = Math.max(t, t1);
          }
          if (t < 1) addCollider(...lerp2(a, c, t), ...lerp2(a, c, 1), y0, y1, ii);
        }
      }
      // the passage's own side walls (and the back wall of a dead end)
      if (ps) for (const P of ps) {
        const run = P.run;
        for (let k = 0; k < run.length - 1; k++) {
          const A = run[k], Bp = run[k + 1];
          const L = Math.hypot(Bp[0] - A[0], Bp[1] - A[1]) || 1;
          const nL = [-(Bp[1] - A[1]) / L, (Bp[0] - A[0]) / L];
          const ring = toPts(b.o);
          for (const s of [-1, 1]) {
            const a = [A[0] + nL[0] * P.hw * s, A[1] + nL[1] * P.hw * s], c = [Bp[0] + nL[0] * P.hw * s, Bp[1] + nL[1] * P.hw * s];
            const span = clipSegToRing(a, c, ring);
            if (!span) continue;
            // left open where another passage joins this one
            let spans = [span];
            for (const [c0, c1] of insideOthers(a, c, ps.filter((Q) => Q !== P))) spans = spans.flatMap(([s0, s1]) => [[s0, Math.min(s1, c0)], [Math.max(s0, c1), s1]].filter(([x, y]) => y - x > 1e-3));
            for (const [s0, s1] of spans) addCollider(...lerp2(a, c, s0), ...lerp2(a, c, s1), y0, y1, ii);
          }
          for (const [end, E] of [[k === 0 && !P.open[0], A], [k === run.length - 2 && !P.open[1], Bp]]) {
            if (end) addCollider(E[0] - nL[0] * P.hw, E[1] - nL[1] * P.hw, E[0] + nL[0] * P.hw, E[1] + nL[1] * P.hw, y0, y1, ii);
          }
        }
      }
    }
  }

  const material = buildingMaterial();
  const group = new THREE.Group();
  group.name = 'buildings';
  for (const w of chunks.values()) {
    if (w.empty) continue;
    const m = new THREE.Mesh(w.build(), material);
    m.castShadow = m.receiveShadow = true;
    m.matrixAutoUpdate = false;
    group.add(m);
  }
  return { group, info, colliders, base, material };
}

/** Is (x, z) inside one of a building's archways or under its arcade (so the "stuck inside a building" rescue leaves you alone)? */
export function inPassage(b, x, z) {
  if (b.arcades?.some((A) => pointInFlatRing(x, z, A.o) && !pointInFlatRing(x, z, A.glass))) return true;
  if (!b.passages) return false;
  for (const P of b.passages) {
    const run = P.run;
    for (let k = 0; k < run.length - 1; k++) {
      const ax = run[k][0], az = run[k][1], dx = run[k + 1][0] - ax, dz = run[k + 1][1] - az, l2 = dx * dx + dz * dz;
      const t = l2 > 0 ? Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / l2)) : 0;
      if (Math.hypot(x - (ax + t * dx), z - (az + t * dz)) < P.hw + 0.3) return true;
    }
  }
  return false;
}
