// 2D geometry helpers for the world builder. Points are [x, z] pairs in metres.
// Ring orientation: signed area > 0 for outer rings (outward wall normal = (dz, -dx)), < 0 for holes.

export function ringArea(r) {
  let a = 0;
  for (let i = 0, j = r.length - 1; i < r.length; j = i++) a += r[j][0] * r[i][1] - r[i][0] * r[j][1];
  return a / 2;
}

export function ringCentroid(r) {
  let a = 0, cx = 0, cz = 0;
  for (let i = 0, j = r.length - 1; i < r.length; j = i++) {
    const f = r[j][0] * r[i][1] - r[i][0] * r[j][1];
    a += f;
    cx += (r[j][0] + r[i][0]) * f;
    cz += (r[j][1] + r[i][1]) * f;
  }
  if (Math.abs(a) < 1e-9) {
    const n = r.length;
    return [r.reduce((s, p) => s + p[0], 0) / n, r.reduce((s, p) => s + p[1], 0) / n];
  }
  return [cx / (3 * a), cz / (3 * a)];
}

export function pointInRing(x, z, r) {
  let inside = false;
  for (let i = 0, j = r.length - 1; i < r.length; j = i++) {
    const xi = r[i][0], zi = r[i][1], xj = r[j][0], zj = r[j][1];
    if ((zi > z) !== (zj > z) && x < ((xj - xi) * (z - zi)) / (zj - zi) + xi) inside = !inside;
  }
  return inside;
}

export function pointInPoly(x, z, poly) {
  if (!pointInRing(x, z, poly.outer)) return false;
  for (const h of poly.holes) if (pointInRing(x, z, h)) return false;
  return true;
}

export function bboxOf(r) {
  let minX = Infinity, minZ = Infinity, maxX = -Infinity, maxZ = -Infinity;
  for (const [x, z] of r) {
    if (x < minX) minX = x;
    if (x > maxX) maxX = x;
    if (z < minZ) minZ = z;
    if (z > maxZ) maxZ = z;
  }
  return { minX, minZ, maxX, maxZ };
}

/** Removes duplicate and (nearly) collinear vertices. */
export function cleanRing(r, eps = 0.05) {
  let pts = r.filter((p, i) => {
    const q = r[(i + r.length - 1) % r.length];
    return Math.hypot(p[0] - q[0], p[1] - q[1]) > eps;
  });
  let changed = true;
  while (changed && pts.length > 3) {
    changed = false;
    for (let i = 0; i < pts.length; i++) {
      const a = pts[(i + pts.length - 1) % pts.length], b = pts[i], c = pts[(i + 1) % pts.length];
      const abx = b[0] - a[0], abz = b[1] - a[1], acx = c[0] - a[0], acz = c[1] - a[1];
      const len = Math.hypot(acx, acz);
      const dev = len > 1e-9 ? Math.abs(abx * acz - abz * acx) / len : 0;
      // b lies within eps of the line a-c and between them → redundant
      const t = len > 1e-9 ? (abx * acx + abz * acz) / (len * len) : 0;
      if (dev < eps && t > 0 && t < 1) {
        pts.splice(i, 1);
        changed = true;
        break;
      }
    }
  }
  return pts;
}

/** Douglas–Peucker on a closed ring. */
export function simplifyRing(r, tol) {
  if (r.length < 8) return r;
  const closed = [...r, r[0]];
  const keep = new Uint8Array(closed.length);
  keep[0] = keep[closed.length - 1] = 1;
  // split at the farthest point from the first so both halves are open polylines
  let far = 0, fd = -1;
  for (let i = 1; i < closed.length - 1; i++) {
    const d = Math.hypot(closed[i][0] - closed[0][0], closed[i][1] - closed[0][1]);
    if (d > fd) { fd = d; far = i; }
  }
  keep[far] = 1;
  const stack = [[0, far], [far, closed.length - 1]];
  while (stack.length) {
    const [s, e] = stack.pop();
    const ax = closed[s][0], az = closed[s][1], bx = closed[e][0], bz = closed[e][1];
    const len = Math.hypot(bx - ax, bz - az) || 1e-9;
    let idx = -1, md = tol;
    for (let i = s + 1; i < e; i++) {
      const d = Math.abs((bx - ax) * (az - closed[i][1]) - (ax - closed[i][0]) * (bz - az)) / len;
      if (d > md) { md = d; idx = i; }
    }
    if (idx >= 0) {
      keep[idx] = 1;
      stack.push([s, idx], [idx, e]);
    }
  }
  const out = [];
  for (let i = 0; i < closed.length - 1; i++) if (keep[i]) out.push(closed[i]);
  return out;
}

export function simplifyLine(pts, tol) {
  if (pts.length < 3) return pts;
  const keep = new Uint8Array(pts.length);
  keep[0] = keep[pts.length - 1] = 1;
  const stack = [[0, pts.length - 1]];
  while (stack.length) {
    const [s, e] = stack.pop();
    const ax = pts[s][0], az = pts[s][1], bx = pts[e][0], bz = pts[e][1];
    const len = Math.hypot(bx - ax, bz - az) || 1e-9;
    let idx = -1, md = tol;
    for (let i = s + 1; i < e; i++) {
      const d = Math.abs((bx - ax) * (az - pts[i][1]) - (ax - pts[i][0]) * (bz - az)) / len;
      if (d > md) { md = d; idx = i; }
    }
    if (idx >= 0) {
      keep[idx] = 1;
      stack.push([s, idx], [idx, e]);
    }
  }
  return pts.filter((_, i) => keep[i]);
}

/** Sutherland–Hodgman clip of a ring against an axis-aligned rectangle. */
export function clipRing(ring, b) {
  const ix = (a, c, x) => [x, a[1] + ((c[1] - a[1]) * (x - a[0])) / (c[0] - a[0])];
  const iz = (a, c, z) => [a[0] + ((c[0] - a[0]) * (z - a[1])) / (c[1] - a[1]), z];
  const planes = [
    [(p) => p[0] >= b.minX, (a, c) => ix(a, c, b.minX)],
    [(p) => p[0] <= b.maxX, (a, c) => ix(a, c, b.maxX)],
    [(p) => p[1] >= b.minZ, (a, c) => iz(a, c, b.minZ)],
    [(p) => p[1] <= b.maxZ, (a, c) => iz(a, c, b.maxZ)],
  ];
  let out = ring;
  for (const [inside, inter] of planes) {
    const inp = out;
    out = [];
    if (!inp.length) break;
    let prev = inp[inp.length - 1], pin = inside(prev);
    for (const cur of inp) {
      const cin = inside(cur);
      if (cin) {
        if (!pin) out.push(inter(prev, cur));
        out.push(cur);
      } else if (pin) out.push(inter(prev, cur));
      prev = cur;
      pin = cin;
    }
  }
  return out;
}

function clipSeg(a, c, b) {
  // Liang–Barsky
  let t0 = 0, t1 = 1;
  const dx = c[0] - a[0], dz = c[1] - a[1];
  const p = [-dx, dx, -dz, dz];
  const q = [a[0] - b.minX, b.maxX - a[0], a[1] - b.minZ, b.maxZ - a[1]];
  for (let i = 0; i < 4; i++) {
    if (p[i] === 0) {
      if (q[i] < 0) return null;
    } else {
      const t = q[i] / p[i];
      if (p[i] < 0) { if (t > t1) return null; if (t > t0) t0 = t; }
      else { if (t < t0) return null; if (t < t1) t1 = t; }
    }
  }
  return [[a[0] + t0 * dx, a[1] + t0 * dz], [a[0] + t1 * dx, a[1] + t1 * dz], t0 > 0, t1 < 1];
}

/** Clips a polyline to a rectangle; returns the pieces inside. */
export function clipLine(pts, b) {
  const pieces = [];
  let cur = null;
  for (let i = 0; i < pts.length - 1; i++) {
    const s = clipSeg(pts[i], pts[i + 1], b);
    if (!s) {
      if (cur) pieces.push(cur), (cur = null);
      continue;
    }
    if (cur && !s[2]) cur.push(s[1]);
    else {
      if (cur) pieces.push(cur);
      cur = [s[0], s[1]];
    }
    if (s[3]) pieces.push(cur), (cur = null);
  }
  if (cur) pieces.push(cur);
  return pieces.filter((p) => p.length >= 2 && lineLength(p) > 0.5);
}

export function lineLength(p) {
  let L = 0;
  for (let i = 1; i < p.length; i++) L += Math.hypot(p[i][0] - p[i - 1][0], p[i][1] - p[i - 1][1]);
  return L;
}

function convexHull(points) {
  const p = points.slice().sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  if (p.length < 3) return p;
  const cross = (o, a, b) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
  const lower = [], upper = [];
  for (const q of p) {
    while (lower.length >= 2 && cross(lower[lower.length - 2], lower[lower.length - 1], q) <= 0) lower.pop();
    lower.push(q);
  }
  for (let i = p.length - 1; i >= 0; i--) {
    const q = p[i];
    while (upper.length >= 2 && cross(upper[upper.length - 2], upper[upper.length - 1], q) <= 0) upper.pop();
    upper.push(q);
  }
  upper.pop();
  lower.pop();
  return lower.concat(upper);
}

/** Minimum-area oriented bounding box: centre, unit long axis, half length, half width. */
export function obb(r) {
  const hull = convexHull(r);
  let best = null;
  for (let i = 0; i < hull.length; i++) {
    const a = hull[i], b = hull[(i + 1) % hull.length];
    let ux = b[0] - a[0], uz = b[1] - a[1];
    const l = Math.hypot(ux, uz);
    if (l < 1e-6) continue;
    ux /= l;
    uz /= l;
    let minU = Infinity, maxU = -Infinity, minV = Infinity, maxV = -Infinity;
    for (const p of hull) {
      const u = p[0] * ux + p[1] * uz, v = -p[0] * uz + p[1] * ux;
      if (u < minU) minU = u;
      if (u > maxU) maxU = u;
      if (v < minV) minV = v;
      if (v > maxV) maxV = v;
    }
    const area = (maxU - minU) * (maxV - minV);
    if (!best || area < best.area) best = { area, ux, uz, minU, maxU, minV, maxV };
  }
  if (!best) return null;
  let { ux, uz, minU, maxU, minV, maxV } = best;
  const cu = (minU + maxU) / 2, cv = (minV + maxV) / 2;
  const cx = cu * ux - cv * uz, cz = cu * uz + cv * ux;
  let hl = (maxU - minU) / 2, hw = (maxV - minV) / 2;
  if (hw > hl) {
    // make u the long axis
    [hl, hw] = [hw, hl];
    [ux, uz] = [-uz, ux];
  }
  return { cx, cz, ux, uz, hl, hw, area: best.area };
}

/**
 * Scanline rasterisation (even–odd over all rings) onto a grid whose cell (i, j) centre or node is at
 * (x0 + i*res, z0 + j*res). Calls fn(i, j) for every node inside.
 */
export function rasterize(rings, x0, z0, res, nx, nz, fn) {
  let minZ = Infinity, maxZ = -Infinity;
  for (const r of rings) for (const p of r) { if (p[1] < minZ) minZ = p[1]; if (p[1] > maxZ) maxZ = p[1]; }
  const j0 = Math.max(0, Math.ceil((minZ - z0) / res)), j1 = Math.min(nz - 1, Math.floor((maxZ - z0) / res));
  const xs = [];
  for (let j = j0; j <= j1; j++) {
    const z = z0 + j * res;
    xs.length = 0;
    for (const r of rings) {
      for (let a = 0, b = r.length - 1; a < r.length; b = a++) {
        const za = r[a][1], zb = r[b][1];
        if ((za > z) !== (zb > z)) xs.push(r[a][0] + ((z - za) / (zb - za)) * (r[b][0] - r[a][0]));
      }
    }
    xs.sort((p, q) => p - q);
    for (let k = 0; k + 1 < xs.length; k += 2) {
      const i0 = Math.max(0, Math.ceil((xs[k] - x0) / res)), i1 = Math.min(nx - 1, Math.floor((xs[k + 1] - x0) / res));
      for (let i = i0; i <= i1; i++) fn(i, j);
    }
  }
}

/** Distance from point to segment. */
export function distToSeg(px, pz, ax, az, bx, bz) {
  const dx = bx - ax, dz = bz - az;
  const l2 = dx * dx + dz * dz;
  let t = l2 > 0 ? ((px - ax) * dx + (pz - az) * dz) / l2 : 0;
  t = Math.max(0, Math.min(1, t));
  return Math.hypot(px - (ax + t * dx), pz - (az + t * dz));
}

/** Deterministic PRNG. */
export function mulberry32(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function hashStr(s) {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}
