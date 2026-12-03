import * as THREE from 'three';
import { PLACES } from '../data/places.js';
import { flatCentroid, hexToLinear, mulberry32, pointInFlatRing } from '../util/math.js';
import { buildingFrame } from './buildings.js';

// Hand-traced outdoor places (src/data/places.js): the Arts Quad's paving, grass bed, stone planter, trees, benches
// and lamps, and Edwards Arch with its garden wall. addPlaces() edits the map data before the world is built;
// buildPlaces() then builds the planters, the grasses in the beds and the stone walls, and makes them solid.

const ring = (o) => {
  const a = [];
  for (let i = 0; i < o.length; i += 2) a.push([o[i], o[i + 1]]);
  return a;
};
/** A quad (a, b, c, d in order); both faces when twoSided, so it reads from either side. */
const quadGeo = (a, b, c, d, twoSided = false) => {
  const pos = [...a, ...b, ...c, ...a, ...c, ...d];
  if (twoSided) pos.push(...a, ...c, ...b, ...a, ...d, ...c);
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.computeVertexNormals();
  return g;
};
/** An orthonormal basis whose Y axis runs along the unit vector d (to stand a cylinder along it). */
const basisAlong = (d) => {
  const ref = Math.abs(d.y) < 0.9 ? new THREE.Vector3(0, 1, 0) : new THREE.Vector3(1, 0, 0);
  const x = new THREE.Vector3().crossVectors(ref, d).normalize(), z = new THREE.Vector3().crossVectors(x, d).normalize();
  return [x, d, z];
};
const ellipse = ([cx, cz], [rx, rz], n = 28) => Array.from({ length: n }, (_, k) => [cx + rx * Math.cos((k / n) * Math.PI * 2), cz + rz * Math.sin((k / n) * Math.PI * 2)]);

/** Ron Joyce Stadium: the turf field, and the main stand turned to face it, in grey seats with a maroon middle. */
function addStadium(data) {
  const R = PLACES.ronJoyce, F = R.field, S = R.stand;
  data.areas.push({ k: 'turf', o: R.turf.flat() });
  // nothing stands on the turf: drop map trees and street furniture inside it
  const onTurf = (x, z) => pointInFlatRing(x, z, R.turf.flat());
  const keep = [];
  for (let k = 0; k < data.trees.length; k += 4) if (!onTurf(data.trees[k], data.trees[k + 1])) keep.push(data.trees[k], data.trees[k + 1], data.trees[k + 2], data.trees[k + 3]);
  data.trees = keep;
  for (const key of Object.keys(data.props)) if (Array.isArray(data.props[key])) data.props[key] = data.props[key].filter((p) => !Array.isArray(p) || !onTurf(p[0], p[1]));
  // the field with its markings, along z (the markings sit 2.5 m in from the edge of the area)
  const hl = F.len / 2 + 2.5, hw = F.wid / 2 + 2.5, [cx, cz] = F.c;
  data.areas.push({ k: 'pitch', sp: 'canadian_football', b: [cx, cz, Math.PI / 2, hl, hw], o: [cx - hw, cz - hl, cx + hw, cz - hl, cx + hw, cz + hl, cx - hw, cz + hl] });
  const i = data.buildings.findIndex((b) => b.k === 'grandstand' && b.p == null && Math.hypot(...flatCentroid(b.o).map((v, k) => v - S.near[k])) < 12);
  if (i < 0) return;
  const b = data.buildings[i];
  // the stand itself is built in buildPlaces (open underneath, rows of seats); the map's block stays only for its
  // name, info and collisions
  const [w0, e0, e1, w1] = ring(b.o); // north-west, north-east, south-east, south-west
  Object.assign(b, { n: S.name, hp: 1 });
  data._stand = { w0, e0, e1, w1, low: b.wt, top: b.h };
  // the press box on top of the stand, at the back of the maroon section
  const P = R.press;
  data.buildings.push({ o: P.o.flat(), mh: P.from, wt: P.top, h: P.top, r: 0, lv: 1, c: 0x8c9194, rc: 0x7f8386, ws: 3, k: 'university', p: i, fac: { c: 0x8c9194, m: 'metal', w: 3, t: 0xa9adb0, penthouse: false, relief: false } });
}

/** Adds the places to the map data (call once, before the ground, areas, trees and props are built). */
export function addPlaces(data) {
  if (data._places) return;
  data._places = true;
  const q = PLACES.artsQuad;
  data.areas.push({ k: 'plaza', o: q.plaza.flat() });
  for (const p of q.paving || []) data.areas.push({ k: 'plaza', o: p.flat() });
  // map stairs inside a sunken stairwell would be built climbing up out of the paving: the stairwell replaces them
  const drop = (q.stairwells || []).flatMap((s) => s.drop || []);
  for (let i = data.roads.length - 1; i >= 0 && drop.length; i--) {
    const r = data.roads[i];
    if (r.t === 'steps' && drop.some(([x, z]) => Math.hypot(r.p[0] - x, r.p[1] - z) < 0.6)) data.roads.splice(i, 1);
  }
  for (const b of q.beds) {
    const a = data.areas.find((s) => {
      const [x, z] = flatCentroid(s.o);
      return Math.hypot(x - b.replace[0], z - b.replace[1]) < 3;
    });
    if (a) {
      a.k = 'bed';
      a.tufts = b.tufts;
    }
  }
  for (const b of q.newBeds || []) data.areas.push({ k: 'bed', o: b.o.flat(), tufts: b.tufts });
  // walkways through buildings and doors the map misses, on the buildings they belong to
  const byName = (n) => data.buildings.findIndex((b) => b.n === n && b.p == null);
  for (const P of q.passages || []) {
    const i = byName(P.b);
    if (i >= 0) data.buildings[i].ps = [...(data.buildings[i].ps || []), P.p];
  }
  data.entrances ||= [];
  for (const [x, z, nx, nz, kind, name] of [...(q.doors || []), ...(PLACES.northQuad.doors || [])]) {
    const i = byName(name);
    if (i >= 0) data.entrances.push([x, z, nx, nz, kind, i]);
  }
  for (const [x, z] of q.mainDoors || []) {
    const e = data.entrances.find((d) => Math.hypot(d[0] - x, d[1] - z) < 0.5);
    if (e) e[4] = 1;
  }
  addStadium(data);
  for (const t of q.trees) data.trees.push(...t);
  data.props.bench.push(...q.benches);
  data.props.lamp.push(...q.lamps);
}

/** Coursed rubble: buff stones of mixed sizes in rough courses with pale mortar. */
function rubbleCanvas() {
  const c = document.createElement('canvas');
  c.width = c.height = 256;
  const g = c.getContext('2d');
  g.fillStyle = '#cfc6b2';
  g.fillRect(0, 0, 256, 256);
  const rnd = mulberry32(77);
  for (let y = 0; y < 256; ) {
    const h = 18 + rnd() * 16;
    for (let x = -rnd() * 30; x < 256; ) {
      const w = 26 + rnd() * 44, s = 0.78 + rnd() * 0.3;
      g.fillStyle = `rgb(${Math.round(196 * s)}, ${Math.round(182 * s)}, ${Math.round(150 * s)})`;
      g.fillRect(x + 2, y + 2, w - 4, h - 4);
      x += w;
    }
    y += h;
  }
  return c;
}

/** A box between two ground points, with its uvs in metres along the wall and up. */
function wallBox(a, c, y0, y1, thick, colour, out) {
  const dx = c[0] - a[0], dz = c[1] - a[1], L = Math.hypot(dx, dz);
  if (L < 0.05) return;
  const geo = new THREE.BoxGeometry(L, y1 - y0, thick);
  geo.rotateY(-Math.atan2(dz, dx));
  geo.translate((a[0] + c[0]) / 2, (y0 + y1) / 2, (a[1] + c[1]) / 2);
  const p = geo.attributes.position, uv = geo.attributes.uv;
  for (let i = 0; i < p.count; i++) uv.setXY(i, ((p.getX(i) - a[0]) * dx + (p.getZ(i) - a[1]) * dz) / L / 1.6 + p.getX(i) * 0.03, p.getY(i) / 1.6);
  out.push([geo, colour]);
}

export function buildPlaces(world) {
  const group = new THREE.Group();
  group.name = 'places';
  const hf = world.hf, data = world.data;
  const solid = [];
  const segs = (pts, y0, y1, closed) => {
    for (let k = 0; k < pts.length - (closed ? 0 : 1); k++) solid.push({ a: pts[k], c: pts[(k + 1) % pts.length], y0, y1 });
  };
  const plain = [], stone = [], trim = [];
  const ground = (pts) => pts.map((p) => hf.sample(p[0], p[1]));

  // ---- the Arts Quad: raised planters of dark stone, soil inside
  const q = PLACES.artsQuad;
  for (const P of q.planters) {
    const outer = ellipse(P.c, P.r), inner = ellipse(P.c, [P.r[0] - 0.32, P.r[1] - 0.32]);
    const gs = ground(outer), base = Math.min(...gs) - 0.25, top = Math.max(...gs) + P.h;
    const shape = new THREE.Shape(outer.map(([x, z]) => new THREE.Vector2(x, -z)));
    shape.holes.push(new THREE.Path(inner.map(([x, z]) => new THREE.Vector2(x, -z)).reverse()));
    const wall = new THREE.ExtrudeGeometry(shape, { depth: top - base, bevelEnabled: false, curveSegments: 1 });
    wall.rotateX(-Math.PI / 2);
    wall.translate(0, base, 0);
    plain.push([wall, P.colour]);
    const soil = new THREE.ShapeGeometry(new THREE.Shape(inner.map(([x, z]) => new THREE.Vector2(x, -z))));
    soil.rotateX(-Math.PI / 2);
    soil.translate(0, top - 0.12, 0);
    plain.push([soil, 0x3a2b20]);
    segs(outer, base, top, true);
  }

  // ---- square granite planter boxes, soil inside (their shrubs are in the tree layer)
  for (const [x, z, len, dep, deg] of q.boxes || []) {
    const a = (deg * Math.PI) / 180, tx = Math.cos(a), tz = Math.sin(a);
    const C = (u, v) => [x + tx * u - tz * v, z + tz * u + tx * v];
    const hl = len / 2, hd = dep / 2, rim = 0.16;
    const corners = [C(-hl, -hd), C(hl, -hd), C(hl, hd), C(-hl, hd)];
    const gs = ground(corners), base = Math.min(...gs) - 0.2, top = Math.max(...gs) + 0.78;
    const box = new THREE.BoxGeometry(len, top - base, dep);
    box.rotateY(-a);
    box.translate(x, (base + top) / 2, z);
    plain.push([box, q.boxColour]);
    const soil = new THREE.PlaneGeometry(len - rim * 2, dep - rim * 2);
    soil.rotateX(-Math.PI / 2);
    soil.rotateY(-a);
    soil.translate(x, top + 0.01, z);
    plain.push([soil, 0x3a2b20]);
    segs(corners, base, top, true);
  }

  // ---- dark paver bands laid in the paving
  const ribbon = (pts, width, colour, lift) => {
    for (let k = 0; k + 1 < pts.length; k++) {
      const p = pts[k], c = pts[k + 1], L = Math.hypot(c[0] - p[0], c[1] - p[1]);
      if (L < 0.05) continue;
      const geo = new THREE.PlaneGeometry(L + width * 0.6, width);
      geo.rotateX(-Math.PI / 2);
      geo.rotateY(-Math.atan2(c[1] - p[1], c[0] - p[0]));
      const m = [(p[0] + c[0]) / 2, (p[1] + c[1]) / 2];
      geo.translate(m[0], hf.sample(m[0], m[1]) + lift, m[1]);
      plain.push([geo, colour]);
    }
  };
  for (const s of q.stripes || []) {
    // smooth the band through its points (Catmull-Rom) so it curves like the real one
    const curve = new THREE.CatmullRomCurve3(s.map(([x, z]) => new THREE.Vector3(x, 0, z)));
    ribbon(curve.getPoints(s.length * 6).map((v) => [v.x, v.z]), 0.42, 0x505357, 0.07);
  }

  // ---- sunken stairwells: low concrete walls round three sides and a flight of steps that seems to drop away
  // below the paving (the ground can't be cut, so the steps are drawn shading darker as they "descend")
  for (const S of q.stairwells || []) {
    const [x0, x1, z0, z1] = S.at, t = 0.22;
    const gs = ground([[x0, z0], [x1, z0], [x0, z1], [x1, z1]]), g = Math.min(...gs), top = Math.max(...gs) + 1.05;
    const along = S.open === 'x+' || S.open === 'x-';
    const sides = along
      ? [[[x0, z0], [x1, z0]], [[x0, z1], [x1, z1]], S.open === 'x+' ? [[x0, z0], [x0, z1]] : [[x1, z0], [x1, z1]]]
      : [[[x0, z0], [x0, z1]], [[x1, z0], [x1, z1]], S.open === 'z+' ? [[x0, z0], [x1, z0]] : [[x0, z1], [x1, z1]]];
    for (const [a, c] of sides) {
      wallBox(a, c, g - 0.3, top, t, S.c, trim);
      solid.push({ a, c, y0: g - 0.3, y1: top });
    }
    // you can't walk down into it (there's no basement to walk into), so its open end blocks the way too
    const openEnd = S.open === 'x+' ? [[x1, z0], [x1, z1]] : S.open === 'x-' ? [[x0, z0], [x0, z1]] : S.open === 'z+' ? [[x0, z1], [x1, z1]] : [[x0, z0], [x1, z0]];
    solid.push({ a: openEnd[0], c: openEnd[1], y0: g - 0.3, y1: top });
    // the steps: treads stepping from paving grey at the top to near-black at the bottom, with pale nosings
    const n = 9, len = along ? x1 - x0 : z1 - z0, wid = (along ? z1 - z0 : x1 - x0) - t * 2;
    for (let k = 0; k < n; k++) {
      const f = k / n, d = len - t - (k + 0.5) * ((len - t) / n);
      const sgn = S.open === 'x+' || S.open === 'z+' ? 1 : -1;
      const s0 = sgn > 0 ? (along ? x0 : z0) + t : (along ? x1 : z1) - t;
      const c = s0 + sgn * d, mid = along ? (z0 + z1) / 2 : (x0 + x1) / 2;
      const geo = new THREE.PlaneGeometry(along ? (len - t) / n : wid, along ? wid : (len - t) / n);
      geo.rotateX(-Math.PI / 2);
      const [cx, cz] = along ? [c, mid] : [mid, c];
      geo.translate(cx, g + 0.03, cz);
      const v = Math.round(0xa0 * (1 - f * 0.85));
      plain.push([geo, (v << 16) | (v << 8) | v]);
      const nose = new THREE.PlaneGeometry(along ? 0.05 : wid, along ? wid : 0.05);
      nose.rotateX(-Math.PI / 2);
      const e = c + sgn * ((len - t) / n / 2);
      nose.translate(along ? e : mid, g + 0.035, along ? mid : e);
      plain.push([nose, 0xd8d4cc]);
    }
  }

  // ---- pale wall panels (a recessed bay round a door)
  for (const P of q.panels || []) {
    // round the doorway (main doors: 2.2 m wide, 2.55 m high plus frame), so the doors still show
    const [x, z] = P.at, [nx, nz] = P.n, g0 = hf.sample(x + nx, z + nz) - 0.1, tx = -nz, tz = nx;
    const hw = P.w / 2, dw = 1.27, dh = 2.8;
    for (const [u0, u1, y0, y1] of [[-hw, -dw, 0, P.h], [dw, hw, 0, P.h], [-dw, dw, dh, P.h]]) {
      const geo = new THREE.BoxGeometry(u1 - u0, y1 - y0, 0.1);
      geo.rotateY(Math.atan2(nx, nz));
      const u = (u0 + u1) / 2;
      geo.translate(x + tx * u + nx * 0.04, g0 + (y0 + y1) / 2, z + tz * u + nz * 0.04);
      plain.push([geo, P.c]);
    }
  }

  // ---- grass beds: a dark paver edge, and clumps of ornamental grasses in the mulch
  const tufts = [];
  const rnd = mulberry32(4242);
  for (const a of data.areas) {
    if (a.k !== 'bed') continue;
    const pts = ring(a.o);
    // the edging, a ribbon along the outline
    for (let k = 0; k < pts.length; k++) {
      const p = pts[k], c = pts[(k + 1) % pts.length], L = Math.hypot(c[0] - p[0], c[1] - p[1]);
      if (L < 0.05) continue;
      const geo = new THREE.PlaneGeometry(L + 0.3, 0.45);
      geo.rotateX(-Math.PI / 2);
      geo.rotateY(-Math.atan2(c[1] - p[1], c[0] - p[0]));
      const m = [(p[0] + c[0]) / 2, (p[1] + c[1]) / 2];
      geo.translate(m[0], hf.sample(m[0], m[1]) + 0.075, m[1]);
      plain.push([geo, 0x55575a]);
    }
    if (!a.tufts) continue;
    const xs = pts.map((p) => p[0]), zs = pts.map((p) => p[1]);
    const [x0, x1, z0, z1] = [Math.min(...xs), Math.max(...xs), Math.min(...zs), Math.max(...zs)];
    const n = Math.round((x1 - x0) * (z1 - z0) * a.tufts);
    for (let k = 0; k < n; k++) {
      const x = x0 + rnd() * (x1 - x0), z = z0 + rnd() * (z1 - z0);
      if (!pointInFlatRing(x, z, a.o)) continue;
      tufts.push([x, hf.sample(x, z) + 0.04, z, 0.6 + rnd() * 0.6, rnd()]);
    }
  }
  if (tufts.length) {
    // a clump of ornamental grass: thin blades fanning out and arching over
    const pos = [], rb = mulberry32(9);
    for (let k = 0; k < 14; k++) {
      const a = (k / 14) * Math.PI * 2 + rb() * 0.4, lean = 0.15 + rb() * 0.35, h = 0.55 + rb() * 0.4, w = 0.035;
      const ca = Math.cos(a), sa = Math.sin(a), tx = -sa * w, tz = ca * w;
      const mx = ca * lean * 0.45, my = h * 0.6, mz = sa * lean * 0.45, ex = ca * lean, ez = sa * lean;
      pos.push(-tx, 0, -tz, tx, 0, tz, mx + tx * 0.7, my, mz + tz * 0.7);
      pos.push(-tx, 0, -tz, mx + tx * 0.7, my, mz + tz * 0.7, mx - tx * 0.7, my, mz - tz * 0.7);
      pos.push(mx - tx * 0.7, my, mz - tz * 0.7, mx + tx * 0.7, my, mz + tz * 0.7, ex, h, ez);
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    geo.computeVertexNormals();
    const mesh = new THREE.InstancedMesh(geo, new THREE.MeshStandardMaterial({ roughness: 0.95, side: THREE.DoubleSide }), tufts.length);
    const M = new THREE.Matrix4(), col = new THREE.Color();
    const tones = ['#b8a46a', '#c7b47c', '#8f9a55', '#a3a35f', '#d1c08a'];
    tufts.forEach(([x, y, z, s, t], i) => {
      M.makeScale(s, s * (0.8 + t * 0.5), s).setPosition(x, y, z);
      mesh.setMatrixAt(i, M);
      mesh.setColorAt(i, col.set(tones[Math.floor(t * tones.length)]));
    });
    mesh.castShadow = mesh.receiveShadow = true;
    group.add(mesh);
  }

  // ---- Edwards Arch: the rubble garden wall and its limestone gateway
  const E = PLACES.edwardsArch;
  const G = E.gate;
  for (const line of E.walls) {
    for (let k = 0; k + 1 < line.length; k++) {
      const a = line[k], c = line[k + 1], gs = ground([a, c]);
      const base = Math.min(...gs) - 0.3, top = Math.max(...gs) + G.h;
      wallBox(a, c, base, top, 0.45, E.colour, stone);
      wallBox(a, c, top, top + 0.12, 0.58, E.trim, trim);
      solid.push({ a, c, y0: base, y1: top + 0.12 });
    }
  }
  {
    const [ax, az] = G.along, l = Math.hypot(ax, az), X = new THREE.Vector3(ax / l, 0, az / l);
    const Y = new THREE.Vector3(0, 1, 0), Z = new THREE.Vector3().crossVectors(X, Y);
    const hw = G.w / 2, ho = G.open / 2, crown = G.spring + G.open * 0.866;
    const s = new THREE.Shape();
    s.moveTo(-hw, -0.3);
    s.lineTo(-ho, -0.3);
    s.lineTo(-ho, G.spring);
    // a pointed (equilateral) arch: two arcs, each centred on the opposite springing
    for (let k = 1; k <= 8; k++) {
      const t = Math.PI - (k / 8) * (Math.PI / 3);
      s.lineTo(ho + G.open * Math.cos(t), G.spring + G.open * Math.sin(t));
    }
    for (let k = 7; k >= 0; k--) {
      const t = (k / 8) * (Math.PI / 3);
      s.lineTo(-ho + G.open * Math.cos(t), G.spring + G.open * Math.sin(t));
    }
    s.lineTo(ho, -0.3);
    s.lineTo(hw, -0.3);
    s.lineTo(hw, G.top);
    s.lineTo(0, G.apex);
    s.lineTo(-hw, G.top);
    s.closePath();
    const geo = new THREE.ExtrudeGeometry(s, { depth: 0.62, bevelEnabled: false });
    geo.translate(0, 0, -0.31);
    const g0 = hf.sample(G.at[0], G.at[1]);
    geo.applyMatrix4(new THREE.Matrix4().makeBasis(X, Y, Z).setPosition(G.at[0], g0, G.at[1]));
    trim.push([geo, E.trim]);
    // a stone coping up the gable
    for (const sg of [-1, 1]) {
      const cop = new THREE.BoxGeometry(Math.hypot(hw + 0.08, G.apex - G.top), 0.14, 0.74);
      cop.rotateZ(-sg * Math.atan2(G.apex - G.top, hw));
      cop.translate((sg * (hw + 0.08)) / 2, (G.top + G.apex) / 2 + 0.07, 0);
      cop.applyMatrix4(new THREE.Matrix4().makeBasis(X, Y, Z).setPosition(G.at[0], g0, G.at[1]));
      trim.push([cop, 0xe0d8c4]);
    }
    // the piers either side of the opening block the way; the opening doesn't
    const P = (t) => [G.at[0] + X.x * t, G.at[1] + X.z * t];
    solid.push({ a: P(-hw), c: P(-ho), y0: g0 - 0.3, y1: g0 + G.apex }, { a: P(ho), c: P(hw), y0: g0 - 0.3, y1: g0 + G.apex });
  }

  // ---- details on buildings: canopies, lettering and curved roofs, in the building's frame
  const signs = [];
  for (const D of PLACES.details || []) {
    const b = data.buildings.find((o) => o.n === D.b && o.p == null);
    const F = b && buildingFrame(b.o);
    if (!F) continue;
    const W = (u, v) => F.toW(u, v);
    const g0 = (u, v) => hf.sample(...W(u, v));
    for (const S of D.slabs || []) {
      const [u0, u1, v0, v1] = S.at, g = g0((u0 + u1) / 2, (v0 + v1) / 2);
      const foot = [W(u0, v0), W(u1, v0), W(u1, v1), W(u0, v1)];
      const shape = new THREE.Shape(foot.map(([x, z]) => new THREE.Vector2(x, -z)));
      const geo = new THREE.ExtrudeGeometry(shape, { depth: S.y1 - S.y0, bevelEnabled: false });
      geo.rotateX(-Math.PI / 2);
      geo.translate(0, g + S.y0, 0);
      trim.push([geo, S.c]);
      segs(foot, g + S.y0, g + S.y1, true);
    }
    for (const L of D.signs || []) {
      const dir = { 'u+': [F.ux, F.uz], 'u-': [-F.ux, -F.uz], 'v+': [-F.uz, F.ux], 'v-': [F.uz, -F.ux] }[L.n];
      const [x, z] = W(L.u, L.v), g = g0(L.u, L.v);
      const geo = new THREE.PlaneGeometry(L.w, L.h);
      geo.rotateY(Math.atan2(dir[0], dir[1]));
      geo.translate(x, g + L.y, z);
      signs.push({ geo, L });
    }
    for (const V of D.vaults || []) {
      // an arch across v (a circular segment), pushed along u
      const [u0, u1, v0, v1] = V.at, span = v1 - v0, R = (span * span / 4 + V.rise * V.rise) / (2 * V.rise);
      const pts = [], n = 18;
      for (let k = 0; k <= n; k++) {
        const x = -span / 2 + (span * k) / n;
        pts.push(new THREE.Vector2(x + span / 2, Math.sqrt(Math.max(0, R * R - x * x)) - (R - V.rise)));
      }
      const geo = new THREE.ExtrudeGeometry(new THREE.Shape(pts), { depth: u1 - u0, bevelEnabled: false, curveSegments: 1 });
      // shape x runs along v, y up, and the extrusion along -u from the u1 end (a right-handed frame)
      const [ox, oz] = W(u1, v0), g = b.base ?? Math.min(g0(u0, v0), g0(u1, v1), g0(u0, v1), g0(u1, v0));
      geo.applyMatrix4(new THREE.Matrix4().makeBasis(new THREE.Vector3(-F.uz, 0, F.ux), new THREE.Vector3(0, 1, 0), new THREE.Vector3(-F.ux, 0, -F.uz)).setPosition(ox, g + V.y, oz));
      geo.computeVertexNormals();
      trim.push([geo, V.c]);
    }
  }

  // ---- Ron Joyce Stadium: maroon end zones laid on the turf, lettering, goals, floodlight masts and the main stand
  const dom0 = typeof document !== 'undefined', decals = [], nets = [];
  {
    const R = PLACES.ronJoyce, F = R.field, [cx, cz] = F.c, hw = F.wid / 2, goal = F.len / 2 - F.endZone;
    for (const s of [-1, 1]) {
      const z0 = cz + s * goal, z1 = cz + s * (F.len / 2), nz = 6, nx = 8;
      const geo = new THREE.PlaneGeometry(F.wid, Math.abs(z1 - z0), nx, nz);
      geo.rotateX(-Math.PI / 2);
      geo.translate(cx, 0, (z0 + z1) / 2);
      const p = geo.attributes.position;
      for (let k = 0; k < p.count; k++) p.setY(k, hf.sample(p.getX(k), p.getZ(k)) + 0.085);
      geo.computeVertexNormals();
      plain.push([geo, F.colour]);
    }
    // MARAUDERS across each end zone, reading from the field
    if (dom0) {
      for (const s of [-1, 1]) {
        const zc = cz + s * (goal + F.endZone / 2), w = F.wid * 0.8, d = F.endZone * 0.5;
        const geo = new THREE.PlaneGeometry(w, d);
        geo.rotateX(-Math.PI / 2);
        if (s > 0) geo.rotateY(Math.PI); // the south one is read looking south
        geo.translate(cx, hf.sample(cx, zc) + 0.1, zc);
        decals.push(geo);
      }
    }
    // the goals at each goal line: a yellow single-post (slingshot) football upright standing behind the line with
    // its crossbar over it, and a white soccer goal with a net reaching back into the end zone
    for (const s of [-1, 1]) {
      const zg = cz + s * goal, g = hf.sample(cx, zg), back = s; // +s points out of the field
      const post = (x0, y0, z0, x1, y1, z1, r, col, list) => {
        const a = new THREE.Vector3(x0, y0, z0), b = new THREE.Vector3(x1, y1, z1), L = a.distanceTo(b);
        const c = new THREE.CylinderGeometry(r, r, L, 8);
        c.applyMatrix4(new THREE.Matrix4().makeBasis(...basisAlong(b.clone().sub(a).normalize())).setPosition(a.clone().add(b).multiplyScalar(0.5)));
        list.push([c, col]);
      };
      // football: base post 1.8 m behind the line, gooseneck forward, crossbar at 3.05 m, uprights 5.64 m apart, 6 m tall
      const zb = zg + back * 1.8, Y = 0xf2c81e;
      post(cx, g, zb, cx, g + 2.6, zb, 0.13, Y, trim);
      post(cx, g + 2.6, zb, cx, g + 3.05, zg, 0.1, Y, trim);
      post(cx - 2.82, g + 3.05, zg, cx + 2.82, g + 3.05, zg, 0.08, Y, trim);
      for (const sx of [-1, 1]) post(cx + sx * 2.82, g + 3.05, zg, cx + sx * 2.82, g + 9.1, zg, 0.06, Y, trim);
      // soccer: 7.32 m by 2.44 m, a white frame with the net sloping back 2 m
      const hwG = 3.66, H = 2.44, dz = back * 2.0, W = 0xf4f4f2;
      for (const sx of [-1, 1]) {
        post(cx + sx * hwG, g, zg, cx + sx * hwG, g + H, zg, 0.06, W, trim);
        post(cx + sx * hwG, g + H, zg, cx + sx * hwG, g + H * 0.75, zg + dz * 0.5, 0.03, W, trim);
        post(cx + sx * hwG, g + H * 0.75, zg + dz * 0.5, cx + sx * hwG, g, zg + dz, 0.03, W, trim);
      }
      post(cx - hwG, g + H, zg, cx + hwG, g + H, zg, 0.06, W, trim);
      post(cx - hwG, g, zg + dz, cx + hwG, g, zg + dz, 0.03, W, trim);
      // the net: a roof sloping back, the back, and the two sides
      const P3 = (x, y, z) => [x, y, z];
      const T = [cx - hwG, g + H, zg], U = [cx + hwG, g + H, zg], Vb = [cx + hwG, g + H * 0.75, zg + dz * 0.5], Wb = [cx - hwG, g + H * 0.75, zg + dz * 0.5];
      nets.push(quadGeo(T, U, Vb, Wb), quadGeo(Wb, Vb, P3(cx + hwG, g, zg + dz), P3(cx - hwG, g, zg + dz)));
      for (const sx of [-1, 1]) {
        const x = cx + sx * hwG;
        nets.push(quadGeo(P3(x, g, zg), P3(x, g + H, zg), P3(x, g + H * 0.75, zg + dz * 0.5), P3(x, g, zg + dz)));
      }
    }
    for (const [x, z] of R.masts) {
      const g = hf.sample(x, z), H = 26;
      const pole = new THREE.CylinderGeometry(0.22, 0.42, H, 10);
      pole.translate(x, g + H / 2, z);
      trim.push([pole, 0x8d9295]);
      // the bank of lamps, turned to face the middle of the field
      const bank = new THREE.BoxGeometry(5.2, 2.6, 0.5);
      bank.rotateX(-0.35);
      bank.rotateY(Math.atan2(cx - x, cz - z));
      bank.translate(x, g + H + 1.1, z);
      trim.push([bank, 0x5c6063]);
      const sq = [[x - 0.4, z - 0.4], [x + 0.4, z - 0.4], [x + 0.4, z + 0.4], [x - 0.4, z + 0.4]];
      segs(sq, g - 0.3, g + H, true);
    }
    // the main stand: rows of seats rising from a low wall at the field to the back, open underneath to a glass
    // concourse, on slim columns along the back, closed at the ends by grey metal walls
    const St = data._stand, Sd = R.stand;
    if (St) {
      const { w0, e0, e1, w1 } = St;
      const lerp = (p, q, t) => [p[0] + (q[0] - p[0]) * t, p[1] + (q[1] - p[1]) * t];
      const edgeAt = (p, q, z) => lerp(p, q, (z - p[1]) / (q[1] - p[1]));
      // a point t of the way back (0 at the field wall, 1 at the back) at z
      const at = (t, z) => lerp(edgeAt(w0, w1, z), edgeAt(e0, e1, z), t);
      const g0 = Math.min(...[w0, e0, e1, w1].map((p) => hf.sample(p[0], p[1])));
      const low = g0 + St.low, top = g0 + St.top, N = 26, rise = (top - low) / N;
      const zN = Math.max(w0[1], e0[1]), zS = Math.min(w1[1], e1[1]);
      const Q = (t0, t1, y0, y1, za, zb, col, list = plain) => {
        const a = at(t0, za), b = at(t0, zb), c = at(t1, zb), d = at(t1, za);
        list.push([quadGeo([a[0], y0, a[1]], [b[0], y0, b[1]], [c[0], y1, c[1]], [d[0], y1, d[1]], true), col]);
      };
      const V = (t, y0, y1, za, zb, col) => Q(t, t, y0, y1, za, zb, col);
      const [m0, m1] = Sd.centre, cuts = [[zN, m0, Sd.seats], [m0, m1, Sd.centreSeats], [m1, zS, Sd.seats]];
      for (const [za, zb, seat] of cuts) {
        for (let k = 0; k < N; k++) {
          const t0 = k / N, t1 = (k + 1) / N, y = low + (k + 1) * rise;
          V(t0, y - rise, y, za, zb, 0x9c9a95); // the riser
          Q(t0, t1, y, y, za, zb, 0xb3b1ab); // the tread
          // a row of seats: seat backs and the seat in front of them
          V(t0 + (t1 - t0) * 0.62, y, y + 0.42, za, zb, seat);
          Q(t0 + (t1 - t0) * 0.3, t0 + (t1 - t0) * 0.62, y + 0.42 * 0.55, y + 0.42 * 0.55, za, zb, seat);
        }
      }
      // the wall along the field, the underside of the rake, and the back edge
      V(0, g0 - 0.3, low, zN, zS, 0x8e9396);
      Q(0, 1, low - 0.35, top - 0.35, zN, zS, 0x9a9b98);
      V(1, top - 1.2, top + 0.9, zN, zS, 0x8c9194);
      // the concourse under the rake: glass, then grey panels up to the underside
      const tc = 0.62, yc = low - 0.35 + (top - low) * tc;
      V(tc, g0 - 0.2, g0 + 3.6, zN, zS, 0x3f4c54);
      V(tc, g0 + 3.6, yc, zN, zS, 0x8c9194);
      // columns along the back carrying the top of the rake
      for (let z = zN + 4; z < zS - 2; z += 9.2) {
        const p = at(0.985, z), h = top - 0.4 - g0;
        const col = new THREE.CylinderGeometry(0.28, 0.32, h, 10);
        col.translate(p[0], g0 + h / 2, p[1]);
        trim.push([col, 0x8d9295]);
      }
      // the end walls, sloping with the rake
      for (const z of [zN, zS]) {
        const a = at(0, z), b = at(1, z);
        const pts = [[a[0], g0 - 0.3, a[1]], [b[0], g0 - 0.3, b[1]], [b[0], top + 0.9, b[1]], [a[0], low + 0.9, a[1]]];
        plain.push([quadGeo(...pts, true), 0x8c9194]);
      }
    }
  }

  // ---- meshes
  const dom = typeof document !== 'undefined';
  const merge = (list, mat) => {
    if (!list.length) return;
    const parts = list.map(([geo, hex]) => {
      const g = geo.index ? geo.toNonIndexed() : geo;
      if (!g.attributes.uv) g.setAttribute('uv', new THREE.Float32BufferAttribute(new Float32Array(g.attributes.position.count * 2), 2));
      const c = hexToLinear(hex), col = new Float32Array(g.attributes.position.count * 3);
      for (let i = 0; i < col.length; i += 3) col.set(c, i);
      g.setAttribute('color', new THREE.BufferAttribute(col, 3));
      return g;
    });
    const out = mergeAll(parts);
    const m = new THREE.Mesh(out, mat);
    m.castShadow = m.receiveShadow = true;
    group.add(m);
  };
  merge(plain, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.9, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -4 }));
  let rubble = null;
  if (dom) {
    rubble = new THREE.CanvasTexture(rubbleCanvas());
    rubble.wrapS = rubble.wrapT = THREE.RepeatWrapping;
    rubble.colorSpace = THREE.SRGBColorSpace;
  }
  merge(stone, new THREE.MeshStandardMaterial({ vertexColors: true, map: rubble, roughness: 0.95 }));
  merge(trim, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.85 }));
  // the stadium's end-zone lettering and the soccer nets
  if (dom && decals.length) {
    const cv = document.createElement('canvas');
    cv.width = 1024;
    cv.height = 160;
    const x = cv.getContext('2d');
    x.fillStyle = '#ffffff';
    x.font = 'bold 128px Arial, sans-serif';
    x.textAlign = 'center';
    x.textBaseline = 'middle';
    x.fillText('MARAUDERS', 512, 84);
    const tex = new THREE.CanvasTexture(cv);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.anisotropy = 4;
    const m = new THREE.Mesh(mergeAll(decals), new THREE.MeshStandardMaterial({ map: tex, transparent: true, alphaTest: 0.3, roughness: 0.9, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -6 }));
    m.receiveShadow = true;
    group.add(m);
  }
  for (const { geo, L } of dom ? signs : []) {
    const cv = document.createElement('canvas');
    cv.width = 2048;
    cv.height = Math.max(32, Math.round((2048 * L.h) / L.w));
    const x = cv.getContext('2d');
    let size = cv.height * 0.8;
    x.font = `bold ${size}px Arial, sans-serif`;
    const fit = (cv.width * 0.98) / x.measureText(L.text).width;
    if (fit < 1) x.font = `bold ${(size *= fit)}px Arial, sans-serif`;
    x.fillStyle = L.c || '#ffffff';
    x.textAlign = 'center';
    x.textBaseline = 'middle';
    x.fillText(L.text, cv.width / 2, cv.height / 2 + size * 0.05);
    const tex = new THREE.CanvasTexture(cv);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.anisotropy = 4;
    group.add(new THREE.Mesh(geo, new THREE.MeshStandardMaterial({ map: tex, transparent: true, alphaTest: 0.3, roughness: 0.6, metalness: 0.3, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -4 })));
  }
  if (dom && nets.length) {
    const cv = document.createElement('canvas');
    cv.width = cv.height = 64;
    const x = cv.getContext('2d');
    x.strokeStyle = '#ffffff';
    x.lineWidth = 6;
    x.strokeRect(0, 0, 64, 64);
    const tex = new THREE.CanvasTexture(cv);
    tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
    const parts = nets.map((g) => {
      // tile the mesh about every 12 cm, measured in world metres along the quad's two directions
      const p = g.attributes.position, uv = new Float32Array(p.count * 2);
      for (let i = 0; i < p.count; i++) uv.set([(p.getX(i) + p.getZ(i)) / 0.12, p.getY(i) / 0.12], i * 2);
      g.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
      return g;
    });
    const m = new THREE.Mesh(mergeAll(parts), new THREE.MeshStandardMaterial({ map: tex, transparent: true, alphaTest: 0.4, side: THREE.DoubleSide, roughness: 0.9 }));
    group.add(m);
  }

  // ---- the walls and planters block the way like any wall
  if (world.carColliders) {
    for (const s of solid) {
      const seg = { ax: s.a[0], az: s.a[1], bx: s.c[0], bz: s.c[1], y0: s.y0, y1: s.y1 };
      world.carColliders.insert(seg, Math.min(seg.ax, seg.bx), Math.min(seg.az, seg.bz), Math.max(seg.ax, seg.bx), Math.max(seg.az, seg.bz));
    }
  }
  return { group };
}

/** Joins non-indexed geometries with position, normal, uv and color into one. */
function mergeAll(list) {
  const names = ['position', 'normal', 'uv', 'color'];
  // indexed geometries are unrolled; a missing uv or colour is filled in (no texture offset, white)
  list = list.map((g) => {
    if (g.index) g = g.toNonIndexed();
    const c = g.attributes.position.count;
    if (!g.attributes.uv) g.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(c * 2), 2));
    if (!g.attributes.color) g.setAttribute('color', new THREE.BufferAttribute(new Float32Array(c * 3).fill(1), 3));
    return g;
  });
  const out = new THREE.BufferGeometry();
  for (const n of names) {
    const size = list[0].attributes[n].itemSize, total = list.reduce((s, g) => s + g.attributes[n].count, 0);
    const arr = new Float32Array(total * size);
    let o = 0;
    for (const g of list) {
      arr.set(g.attributes[n].array, o);
      o += g.attributes[n].count * size;
    }
    out.setAttribute(n, new THREE.BufferAttribute(arr, size));
  }
  return out;
}
