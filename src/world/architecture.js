import * as THREE from 'three';
import { GeoWriter } from '../render/shaders.js';
import { hexToLinear, mulberry32, toPts } from '../util/math.js';

// Doorways (from OpenStreetMap entrance nodes) and real stairs (highway=steps), with handrails.
const ATTRS = { position: 3, normal: 3, color: 3 };
const UP = [0, 1, 0];
const lin = (hex, k = 1) => hexToLinear(hex, [0, 0, 0], k);

const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const norm = (v) => {
  const l = Math.hypot(v[0], v[1], v[2]) || 1;
  return [v[0] / l, v[1] / l, v[2] / l];
};

/** A planar polygon wound to face n. */
function face(w, P, n, col) {
  const ids = P.map((p) => w.v({ position: p, normal: n, color: col }));
  let g = [0, 0, 0];
  for (let i = 1; i + 1 < P.length; i++) {
    const c = cross(sub(P[i], P[0]), sub(P[i + 1], P[0]));
    g = [g[0] + c[0], g[1] + c[1], g[2] + c[2]];
  }
  const flip = dot(g, n) < 0;
  for (let i = 1; i + 1 < ids.length; i++) flip ? w.tri(ids[0], ids[i + 1], ids[i]) : w.tri(ids[0], ids[i], ids[i + 1]);
}

/** Box centred at c with orthonormal axes a, b, e and half sizes [ha, hb, he]. */
function obox(w, c, a, b, e, [ha, hb, he], col, { skipBottom = false } = {}) {
  const P = (sa, sb, se) => [c[0] + a[0] * ha * sa + b[0] * hb * sb + e[0] * he * se, c[1] + a[1] * ha * sa + b[1] * hb * sb + e[1] * he * se, c[2] + a[2] * ha * sa + b[2] * hb * sb + e[2] * he * se];
  const F = (n, pts) => face(w, pts.map((s) => P(...s)), n, col);
  F(a, [[1, -1, -1], [1, 1, -1], [1, 1, 1], [1, -1, 1]]);
  F(a.map((v) => -v), [[-1, -1, -1], [-1, 1, -1], [-1, 1, 1], [-1, -1, 1]]);
  F(b, [[-1, 1, -1], [1, 1, -1], [1, 1, 1], [-1, 1, 1]]);
  F(b.map((v) => -v), [[-1, -1, -1], [1, -1, -1], [1, -1, 1], [-1, -1, 1]]);
  F(e, [[-1, -1, 1], [1, -1, 1], [1, 1, 1], [-1, 1, 1]]);
  if (!skipBottom) F(e.map((v) => -v), [[-1, -1, -1], [1, -1, -1], [1, 1, -1], [-1, 1, -1]]);
}

/** Opening outline in wall coordinates (u across, y up from the threshold), counter-clockwise. */
function openingShape(wd, h, pointed, grow = 0) {
  const hw = wd / 2;
  if (!pointed) return [[-hw - grow, -grow * 0.1], [hw + grow, -grow * 0.1], [hw + grow, h + grow], [-hw - grow, h + grow]];
  const R = hw * 1.25;
  const spring = h - Math.sqrt(R * R - (R - hw) * (R - hw));
  const out = [[-hw - grow, -grow * 0.1], [hw + grow, -grow * 0.1], [hw + grow, spring]];
  const Rg = R + grow;
  // right arc (centre on the left of the opening), up to the apex; then the left arc down
  const cR = hw - R, cL = -hw + R;
  const apex = spring + Math.sqrt(Math.max(0, Rg * Rg - cL * cL));
  const steps = 8;
  for (let k = 1; k <= steps; k++) {
    const u = hw + grow - ((hw + grow) * k) / steps;
    out.push([u, spring + Math.sqrt(Math.max(0, Rg * Rg - (u - cR) * (u - cR)))]);
  }
  out[out.length - 1] = [0, apex];
  for (let k = 1; k < steps; k++) {
    const u = -((hw + grow) * k) / steps;
    out.push([u, spring + Math.sqrt(Math.max(0, Rg * Rg - (u - cL) * (u - cL)))]);
  }
  out.push([-hw - grow, spring]);
  return out;
}

// ------------------------------------------------------------------------------------------------ doors
const WOODS = [0x7a5236, 0x6a4a33, 0x8a5e3c, 0x4f5d6b, 0x7a2e2e];
const SERVICE = [0x6b7176, 0x5c2030, 0x58616a, 0x3d4a40];

function addDoor(W, e, b, hf, decks, rnd) {
  const [x, z, nx, nz, kind] = e;
  const T = [-nz, nx]; // along the wall
  const gothic = !!b?.gothic;
  const house = b?.kind === 'house';
  const main = kind === 1;
  let spec;
  if (kind === 2) spec = { wd: 1.0, h: 2.15, fw: 0.07, dep: 0.08, frame: lin(0x8d9296), leaf: 'metal', leafCol: lin(SERVICE[Math.floor(rnd() * SERVICE.length)]) };
  else if (kind === 3) spec = { wd: 1.7, h: 2.5, fw: 0.12, dep: 0.16, frame: lin(0x6c6f72), leaf: 'open' };
  else if (gothic) spec = main ? { wd: 1.9, h: 3.25, fw: 0.42, dep: 0.4, pointed: true, leaf: 'wood', stoop: 0.34 } : { wd: 1.15, h: 2.6, fw: 0.3, dep: 0.28, pointed: true, leaf: 'wood' };
  else if (house) spec = { wd: 0.95, h: 2.1, fw: 0.1, dep: 0.1, frame: lin(0xe4e0d8), leaf: 'wood', leafCol: lin(WOODS[Math.floor(rnd() * 3)]) };
  else spec = main ? { wd: 2.2, h: 2.55, fw: 0.14, dep: 0.2, frame: lin(0x5d6266), leaf: 'glass', double: true, canopy: true } : { wd: 1.05, h: 2.3, fw: 0.1, dep: 0.15, frame: lin(0x5d6266), leaf: 'glass' };
  const wall = b ? lin(b.wall) : lin(0xa0a0a0);
  const trim = b?.trim != null ? lin(b.trim) : wall.map((v) => v * 1.12);
  if (gothic) spec.frame = trim;
  if (spec.leaf === 'wood' && !spec.leafCol) spec.leafCol = lin(0x6e4a2e); // old oak

  // threshold: just above the ground outside (a few stone steps up for the big Gothic doors)
  const gWall = hf.sample(x + nx * 0.25, z + nz * 0.25);
  const gOut = hf.sample(x + nx * 1.6, z + nz * 1.6);
  const y0 = Math.max(gWall, gOut) + 0.04 + (spec.stoop || 0);
  const P = (u, y, d) => [x + T[0] * u + nx * d, y0 + y, z + T[1] * u + nz * d];
  const N3 = [nx, 0, nz];

  // surround: a frame (or moulded stone arch) standing proud of the wall, with the opening through it
  const hole = openingShape(spec.wd, spec.h, spec.pointed);
  const outer = spec.pointed ? openingShape(spec.wd, spec.h, true, spec.fw) : openingShape(spec.wd, spec.h, false, spec.fw);
  {
    const v2 = (p) => new THREE.Vector2(p[0], p[1]);
    let faces = [];
    try {
      faces = THREE.ShapeUtils.triangulateShape(outer.map(v2), [hole.map(v2)]);
    } catch {
      faces = [];
    }
    const all = [...outer, ...hole];
    for (const f of faces) face(W.solid, f.map((i) => P(all[i][0], all[i][1], spec.dep)), N3, spec.frame);
    const ring = (pts, d0, d1, inward, col) => {
      let cu = 0, cy = 0;
      for (const p of pts) (cu += p[0] / pts.length), (cy += p[1] / pts.length);
      for (let i = 0; i < pts.length; i++) {
        const a = pts[i], c = pts[(i + 1) % pts.length];
        if (Math.abs(a[1]) < 0.2 && Math.abs(c[1]) < 0.2) continue; // the sill line
        const du = c[0] - a[0], dy = c[1] - a[1], l = Math.hypot(du, dy) || 1;
        let n2 = [-dy / l, du / l];
        const mu = (a[0] + c[0]) / 2 - cu, my = (a[1] + c[1]) / 2 - cy;
        if ((n2[0] * mu + n2[1] * my > 0) === inward) n2 = [-n2[0], -n2[1]];
        const n3 = [T[0] * n2[0], n2[1], T[1] * n2[0]];
        face(W.solid, [P(a[0], a[1], d0), P(c[0], c[1], d0), P(c[0], c[1], d1), P(a[0], a[1], d1)], n3, col);
      }
    };
    ring(hole, 0.02, spec.dep, true, spec.frame.map((v) => v * 0.82));
    ring(outer, 0.0, spec.dep, false, spec.frame.map((v) => v * 0.95));
  }
  // the door itself, set back in the opening
  const leafPts = hole.map(([u, y]) => P(u, y, 0.035));
  if (spec.leaf === 'glass') {
    face(W.glass, leafPts, N3, lin(0x4a6474));
    const fr = spec.frame, t = 0.06, dd = 0.06;
    const bar = (u0, y0b, u1, y1b) => {
      const c = P((u0 + u1) / 2, (y0b + y1b) / 2, dd);
      obox(W.solid, c, [T[0], 0, T[1]], N3, UP, [Math.max(t, Math.abs(u1 - u0)) / 2, 0.025, Math.max(t, Math.abs(y1b - y0b)) / 2], fr);
    };
    const hw = spec.wd / 2;
    bar(-hw, 0, -hw + t, spec.h);
    bar(hw - t, 0, hw, spec.h);
    bar(-hw, spec.h - t, hw, spec.h);
    bar(-hw, 0, hw, 0.12);
    if (spec.double) bar(-t / 2, 0, t / 2, spec.h);
    // push bars
    for (const s of spec.double ? [-1, 1] : [1]) bar(s * hw * 0.15, 1.0, s * hw * 0.8, 1.05);
  } else if (spec.leaf === 'open') {
    face(W.solid, leafPts, N3, lin(0x0c0c0d));
  } else {
    face(W.solid, leafPts, N3, spec.leafCol);
    // planks, iron straps and a ring pull on the old oak doors; a kick plate on metal ones
    const hw = spec.wd / 2;
    if (spec.leaf === 'wood') {
      const planks = Math.max(3, Math.round(spec.wd / 0.18));
      // height of the leaf at u (under the arch for pointed doors)
      const topAt = (u) => {
        let best = spec.h;
        for (let i = 0; i < hole.length; i++) {
          const a = hole[i], c = hole[(i + 1) % hole.length];
          if (a[1] < 0.2 && c[1] < 0.2) continue;
          if ((a[0] - u) * (c[0] - u) > 0 || a[0] === c[0]) continue;
          best = Math.min(best, a[1] + ((c[1] - a[1]) * (u - a[0])) / (c[0] - a[0]));
        }
        return best;
      };
      for (let k = 1; k < planks; k++) {
        const u = -hw + (spec.wd * k) / planks;
        const top = topAt(u) - 0.06;
        obox(W.solid, P(u, top / 2, 0.04), [T[0], 0, T[1]], N3, UP, [0.008, 0.008, top / 2], spec.leafCol.map((v) => v * 0.6));
      }
      if (gothic) for (const y of [0.55, spec.h * 0.62]) obox(W.metal, P(0, y, 0.05), [T[0], 0, T[1]], N3, UP, [hw * 0.92, 0.012, 0.035], lin(0x1d1d1e));
      obox(W.metal, P(spec.double || spec.wd > 1.5 ? 0.18 : hw * 0.7, 1.05, 0.06), [T[0], 0, T[1]], N3, UP, [0.03, 0.03, 0.05], lin(0x2a2a2a));
    } else {
      obox(W.metal, P(hw * 0.75, 1.02, 0.06), [T[0], 0, T[1]], N3, UP, [0.06, 0.03, 0.015], lin(0x9a9ea2));
    }
  }
  // Gothic: a square hood mould over the arch
  if (spec.pointed && main) {
    const top = Math.max(...outer.map((p) => p[1])) + 0.08;
    const hl = spec.wd / 2 + spec.fw + 0.18;
    obox(W.solid, P(0, top + 0.1, (spec.dep + 0.12) / 2), [T[0], 0, T[1]], N3, UP, [hl, (spec.dep + 0.12) / 2, 0.1], spec.frame);
    for (const s of [-1, 1]) obox(W.solid, P(s * (hl - 0.1), top - 0.25, (spec.dep + 0.12) / 2), [T[0], 0, T[1]], N3, UP, [0.1, (spec.dep + 0.12) / 2, 0.3], spec.frame);
  }
  // canopy over modern main doors
  if (spec.canopy) {
    const cw = spec.wd / 2 + 1.3, cd = 1.9;
    obox(W.solid, P(0, spec.h + 0.62, cd / 2), [T[0], 0, T[1]], N3, UP, [cw, cd / 2, 0.16], lin(0xc9c7c1));
    obox(W.metal, P(0, spec.h + 0.62, cd + 0.02), [T[0], 0, T[1]], N3, UP, [cw, 0.03, 0.12], lin(0x8a8e92));
  }
  // landing, and steps down to the ground if the door sits above it
  const lw = spec.wd / 2 + spec.fw + 0.45;
  const stone = gothic ? trim.map((v) => v * 0.94) : lin(0xb3afa6);
  const drop = y0 - gOut;
  const landD = spec.dep + 0.85;
  obox(W.solid, P(0, -0.2, landD / 2), [T[0], 0, T[1]], N3, UP, [lw, landD / 2, 0.2], stone, { skipBottom: true });
  if (drop > 0.12) {
    const n = Math.max(1, Math.ceil(drop / 0.17)), r = drop / n;
    for (let k = 1; k <= n; k++) {
      const d0 = landD + (k - 1) * 0.33, top = -k * r;
      const bot = Math.min(top - 0.2, gOut - y0 - 0.3);
      obox(W.solid, P(0, (top + bot) / 2, d0 + 0.165), [T[0], 0, T[1]], N3, UP, [lw + k * 0.04, 0.165, (top - bot) / 2], stone.map((v) => v * (1 - k * 0.02)), { skipBottom: true });
    }
    const far = landD + n * 0.33;
    const L = Math.hypot(far, 0);
    decks.push({ ax: x + nx * far, az: z + nz * far, ay: gOut, bx: x + nx * 0.2, bz: z + nz * 0.2, by: y0, hw: lw, o: 0, len: L });
  } else if (drop > -0.3) {
    decks.push({ ax: x + nx * (landD + 0.05), az: z + nz * (landD + 0.05), ay: y0, bx: x + nx * 0.2, bz: z + nz * 0.2, by: y0, hw: lw, o: 0 });
  }
}

// ------------------------------------------------------------------------------------------------ stairs
const STAIR_COL = { c: [0xaeaaa1, 0x8f8b83], a: [0x77777a, 0x5f5f62], p: [0x9f958a, 0x857b70], g: [0x9c9488, 0x7f786d], d: [0x8a7357, 0x6e5640] };

function addStairs(W, r, hf, decks) {
  const pts = toPts(r.p);
  if (pts.length < 2) return;
  const hw = Math.max(0.7, r.w / 2);
  const cum = [0];
  for (let i = 1; i < pts.length; i++) cum.push(cum[i - 1] + Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]));
  const Lt = cum[cum.length - 1];
  if (Lt < 0.4) return;
  const h0 = hf.sample(pts[0][0], pts[0][1]), h1 = hf.sample(pts[pts.length - 1][0], pts[pts.length - 1][1]);
  const dTer = h1 - h0;
  // which way is up: the ground if it clearly slopes, else the incline tag
  const dir = Math.abs(dTer) > 0.45 ? Math.sign(dTer) : r.inc || Math.sign(dTer) || 1;
  let rise = Math.abs(dTer);
  if (r.sc) rise = r.sc * 0.165;
  else if (rise < 0.33) rise = 0.5;
  // anchor the bottom of the flight on the ground
  const yStart = dir > 0 ? h0 : h1 + rise;
  const yEnd = dir > 0 ? h0 + rise : h1;
  const yAt = (s) => yStart + ((yEnd - yStart) * s) / Lt;
  const [ct, cr] = (STAIR_COL[r.s] || STAIR_COL.c).map((h) => lin(h));
  const timber = r.s === 'd';
  const paved = !timber && r.s !== 'g';
  const rails = r.hr || (paved && rise > 1.3 ? 3 : 0);
  // long flights, and any that climb a real slope, follow the ground: a riser wherever it has climbed a step
  if (!r.sc && (Math.abs(dTer) >= 0.33 || Lt > 10)) return terrainSteps(W, pts, cum, hw, hf, decks, ct, cr, timber, paved, rails);

  for (let i = 0; i < pts.length - 1; i++) {
    const A = pts[i], B = pts[i + 1];
    const ya = yAt(cum[i]), yb = yAt(cum[i + 1]);
    const L = cum[i + 1] - cum[i];
    if (L < 0.05) continue;
    const up = yb >= ya;
    const PL = up ? A : B, PH = up ? B : A;
    const yL = Math.min(ya, yb), yH = Math.max(ya, yb);
    const D = [(PH[0] - PL[0]) / L, (PH[1] - PL[1]) / L];
    const nL = [-D[1], D[0]];
    const D3 = [D[0], 0, D[1]], N3 = [nL[0], 0, nL[1]];
    const at = (s, l, y) => [PL[0] + D[0] * s + nL[0] * l, y, PL[1] + D[1] * s + nL[1] * l];
    const dy = yH - yL;
    const n = Math.max(1, Math.round(dy / 0.165));
    const rr = dy / n;
    // paved stairs keep a natural going (~0.33 m a tread) with level landings either side; trail steps spread out
    const natural = n * 0.33;
    const run = !timber && L > natural * 1.35 ? natural : L;
    const f0 = (L - run) / 2, f1 = f0 + run;
    const tread = run / n;
    const ground = (s) => Math.min(hf.sample(...[PL[0] + D[0] * s, PL[1] + D[1] * s]), yL) - 0.3;
    const landing = (sa, sb, y) => {
      if (sb - sa < 0.05) return;
      const g = Math.min(ground(sa), ground(sb));
      const c = at((sa + sb) / 2, 0, (y + g) / 2);
      obox(W.solid, c, D3, N3, UP, [(sb - sa) / 2, hw, (y - g) / 2], ct, { skipBottom: true });
    };
    if (dy < 0.06) {
      landing(0, L, yH);
      continue;
    }
    landing(0, f0, yL);
    landing(f1, L, yH);
    if (f0 > 0.05) decks.push({ ax: PL[0], az: PL[1], ay: yL, bx: at(f0, 0, 0)[0], bz: at(f0, 0, 0)[2], by: yL, hw, o: 0 });
    if (L - f1 > 0.05) decks.push({ ax: at(f1, 0, 0)[0], az: at(f1, 0, 0)[2], ay: yH, bx: PH[0], bz: PH[1], by: yH, hw, o: 0 });
    for (let k = 0; k < n; k++) {
      const s0 = f0 + k * tread, s1 = f0 + (k + 1) * tread;
      const top = yL + (k + 1) * rr;
      const bot = Math.min(ground(s0), ground(s1), top - 0.25);
      // tread, riser and sides of one solid step
      face(W.solid, [at(s0, -hw, top), at(s1, -hw, top), at(s1, hw, top), at(s0, hw, top)], UP, ct);
      face(W.solid, [at(s0, -hw, bot), at(s0, hw, bot), at(s0, hw, top), at(s0, -hw, top)], [-D[0], 0, -D[1]], timber ? lin(0x6b4e35) : cr);
      for (const s of [-1, 1]) face(W.solid, [at(s0, s * hw, bot), at(s1, s * hw, bot), at(s1, s * hw, top), at(s0, s * hw, top)], [nL[0] * s, 0, nL[1] * s], cr);
      if (k === n - 1) face(W.solid, [at(s1, -hw, bot), at(s1, hw, bot), at(s1, hw, top), at(s1, -hw, top)], D3, cr);
      // a lighter nosing line on concrete steps
      if (paved) face(W.solid, [at(s0, -hw, top + 0.004), at(s0 + 0.05, -hw, top + 0.004), at(s0 + 0.05, hw, top + 0.004), at(s0, hw, top + 0.004)], UP, ct.map((v) => v * 1.18));
    }
    const P0 = at(f0, 0, 0), P1 = at(f1, 0, 0);
    decks.push({ ax: P0[0], az: P0[2], ay: yL + rr * 0.5, bx: P1[0], bz: P1[2], by: yH + rr * 0.3, hw, o: 0 });
    const cheeks = !timber && paved && dy > 0.45;
    if (cheeks) {
      // low concrete cheek walls along both sides of the flight
      for (const s of [-1, 1]) {
        const l0 = s * hw, l1 = s * (hw + 0.18);
        const bl = Math.min(ground(f0), yL - 0.3), bh = Math.min(ground(f1), yL - 0.3);
        const tl = yL + rr + 0.3, th = yH + 0.3;
        face(W.solid, [at(f0, l1, bl), at(f1, l1, bh), at(f1, l1, th), at(f0, l1, tl)], [nL[0] * s, 0, nL[1] * s], cr);
        face(W.solid, [at(f0, l0, bl), at(f1, l0, bh), at(f1, l0, th), at(f0, l0, tl)], [-nL[0] * s, 0, -nL[1] * s], cr);
        const tn = norm([-D[0] * (th - tl), run, -D[1] * (th - tl)]);
        face(W.solid, [at(f0, l0, tl), at(f1, l0, th), at(f1, l1, th), at(f0, l1, tl)], tn, ct);
        face(W.solid, [at(f0, l0, bl), at(f0, l1, bl), at(f0, l1, tl), at(f0, l0, tl)], [-D[0], 0, -D[1]], cr);
        face(W.solid, [at(f1, l0, bh), at(f1, l1, bh), at(f1, l1, th), at(f1, l0, th)], D3, cr);
      }
    }
    // handrails: posts and a sloping rail (bit 1 = left of the way's direction, bit 2 = right)
    if (rails) {
      const wayD = [B[0] - A[0], B[1] - A[1]];
      const leftOfWay = [wayD[1], -wayD[0]];
      for (const s of [-1, 1]) {
        const isLeft = (nL[0] * s * leftOfWay[0] + nL[1] * s * leftOfWay[1]) > 0;
        if (!(rails & (isLeft ? 1 : 2))) continue;
        const off = s * (cheeks ? hw + 0.09 : hw - 0.08);
        const baseY = (q) => yL + rr + (dy - rr) * ((q - f0) / run) + (cheeks ? 0.3 : 0);
        const posts = Math.max(2, Math.ceil(run / 1.5) + 1);
        for (let k = 0; k < posts; k++) {
          const q = f0 + (run * k) / (posts - 1);
          const yb0 = baseY(q);
          obox(W.metal, at(q, off, yb0 + 0.46), D3, N3, UP, [0.025, 0.025, 0.48], lin(0x2c2f33));
        }
        const a3 = at(f0, off, baseY(f0) + 0.92), b3 = at(f1, off, baseY(f1) + 0.92);
        const ax = norm(sub(b3, a3));
        const ex = norm(cross(ax, N3));
        const len = Math.hypot(...sub(b3, a3));
        obox(W.metal, [(a3[0] + b3[0]) / 2, (a3[1] + b3[1]) / 2, (a3[2] + b3[2]) / 2], ax, N3, ex[1] < 0 ? ex.map((v) => -v) : ex, [len / 2 + 0.05, 0.03, 0.025], lin(0x2c2f33));
      }
    }
  }
}

/** Steps that follow the terrain: treads every ~0.33 m, levels quantised to whole risers, no floating platforms. */
function terrainSteps(W, pts, cum, hw, hf, decks, ct, cr, timber, paved, rails) {
  const Lt = cum[cum.length - 1];
  const RISE = 0.165;
  const n = Math.max(2, Math.round(Lt / (timber ? 0.9 : 0.34)));
  const at = (s) => {
    let i = 1;
    while (i < cum.length - 1 && cum[i] < s) i++;
    const t = (s - cum[i - 1]) / Math.max(1e-6, cum[i] - cum[i - 1]);
    const A = pts[i - 1], B = pts[i];
    const L = cum[i] - cum[i - 1] || 1;
    return { x: A[0] + (B[0] - A[0]) * t, z: A[1] + (B[1] - A[1]) * t, d: [(B[0] - A[0]) / L, (B[1] - A[1]) / L] };
  };
  // quantised level of each tread
  const S = [], level = [];
  let q = null;
  for (let k = 0; k <= n; k++) {
    const s = (Lt * k) / n;
    const p = at(Math.min(s, Lt - 1e-4));
    S.push({ s, ...p, h: hf.sample(p.x, p.z) });
  }
  for (let k = 0; k < n; k++) {
    const h = (S[k].h + S[k + 1].h) / 2;
    if (q == null) q = h;
    const steps = Math.round((h - q) / RISE);
    if (steps) q += steps * RISE;
    level.push(q + 0.02);
  }
  const P = (k, l, y) => {
    const p = S[k], d = p.d;
    return [p.x - d[1] * l, y, p.z + d[0] * l];
  };
  for (let k = 0; k < n; k++) {
    const y = level[k];
    const bot = Math.min(S[k].h, S[k + 1].h) - 0.35;
    const d = S[k].d, N3 = [-d[1], 0, d[0]];
    face(W.solid, [P(k, -hw, y), P(k + 1, -hw, y), P(k + 1, hw, y), P(k, hw, y)], UP, ct);
    for (const s of [-1, 1]) face(W.solid, [P(k, s * hw, bot), P(k + 1, s * hw, bot), P(k + 1, s * hw, y), P(k, s * hw, y)], N3.map((v) => v * s), cr);
    // riser (or a drop) between this tread and the previous one
    const prev = k > 0 ? level[k - 1] : bot;
    if (Math.abs(prev - y) > 0.01) {
      const up = y > prev;
      const n3 = up ? [-d[0], 0, -d[1]] : [d[0], 0, d[1]];
      face(W.solid, [P(k, -hw, Math.min(prev, y)), P(k, hw, Math.min(prev, y)), P(k, hw, Math.max(prev, y)), P(k, -hw, Math.max(prev, y))], n3, timber ? lin(0x6b4e35) : cr);
      if (paved && up) face(W.solid, [P(k, -hw, y + 0.004), P(k, hw, y + 0.004), [P(k, hw, 0)[0] + d[0] * 0.05, y + 0.004, P(k, hw, 0)[2] + d[1] * 0.05], [P(k, -hw, 0)[0] + d[0] * 0.05, y + 0.004, P(k, -hw, 0)[2] + d[1] * 0.05]], UP, ct.map((v) => v * 1.18));
    }
    if (k === n - 1) face(W.solid, [P(n, -hw, bot), P(n, hw, bot), P(n, hw, y), P(n, -hw, y)], [d[0], 0, d[1]], cr);
    decks.push({ ax: S[k].x, az: S[k].z, ay: y, bx: S[k + 1].x, bz: S[k + 1].z, by: y, hw, o: 0 });
  }
  if (rails) {
    for (const s of [-1, 1]) {
      if (!(rails & (s > 0 ? 2 : 1))) continue;
      const off = s * (hw - 0.08);
      // the rail runs smoothly with the slope; posts stand on the treads
      const railY = (k) => S[k].h + 0.97;
      for (let k = 0; k <= n; k += Math.max(1, Math.round(1.5 / (Lt / n)))) {
        const y = level[Math.min(k, n - 1)], top = railY(k);
        obox(W.metal, P(k, off, (y + top) / 2), [S[k].d[0], 0, S[k].d[1]], [-S[k].d[1], 0, S[k].d[0]], UP, [0.025, 0.025, Math.max(0.1, (top - y) / 2)], lin(0x2c2f33));
      }
      for (let k = 0; k < n; k++) {
        const a3 = P(k, off, railY(k)), b3 = P(k + 1, off, railY(k + 1));
        const ax = norm(sub(b3, a3));
        const lat = [-S[k].d[1], 0, S[k].d[0]];
        const ex = norm(cross(ax, lat));
        obox(W.metal, [(a3[0] + b3[0]) / 2, (a3[1] + b3[1]) / 2, (a3[2] + b3[2]) / 2], ax, lat, ex[1] < 0 ? ex.map((v) => -v) : ex, [Math.hypot(...sub(b3, a3)) / 2 + 0.02, 0.03, 0.025], lin(0x2c2f33));
      }
    }
  }
}

// ------------------------------------------------------------------------------------------------ public
export function buildArchitecture(world, hf, buildings, deckGrid) {
  const W = { solid: new GeoWriter(ATTRS), glass: new GeoWriter(ATTRS), metal: new GeoWriter(ATTRS) };
  const decks = [];
  const byIndex = new Map(buildings.map((b) => [b.index, b]));
  const rnd = mulberry32(77);
  for (const e of world.entrances || []) addDoor(W, e, byIndex.get(e[5]), hf, decks, rnd);
  for (const r of world.roads) if (r.t === 'steps') addStairs(W, r, hf, decks);
  for (const s of decks) {
    deckGrid.insert(s, Math.min(s.ax, s.bx) - s.hw, Math.min(s.az, s.bz) - s.hw, Math.max(s.ax, s.bx) + s.hw, Math.max(s.az, s.bz) + s.hw);
  }

  const group = new THREE.Group();
  group.name = 'architecture';
  const mats = {
    solid: new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.82, metalness: 0 }),
    glass: new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.06, metalness: 0.25 }),
    metal: new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.45, metalness: 0.6 }),
  };
  for (const k of ['solid', 'glass', 'metal']) {
    if (W[k].empty) continue;
    const m = new THREE.Mesh(W[k].build(), mats[k]);
    m.castShadow = k !== 'glass';
    m.receiveShadow = true;
    m.matrixAutoUpdate = false;
    group.add(m);
  }
  return { group };
}
