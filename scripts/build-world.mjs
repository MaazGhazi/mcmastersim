// Turns data-raw/osm.json + data-raw/dem/* into the game's world data:
//   public/data/world.json   buildings, roads, areas, water, trees, props, POIs, places
//   public/data/terrain.bin  Int16 heights in centimetres (inner grid, then outer grid)
// Usage: node scripts/build-world.mjs [--png]   (--png also writes data-raw/map.png for eyeballing)
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { BOUNDS, ELEV_BASE, INNER, ORIGIN, OUTER, project, unproject } from './config.mjs';
import { DEM } from './lib/dem.mjs';
import * as G from './lib/geom.mjs';
import { innerRange, outerCenter, outerRange } from './lib/tiles.mjs';

const t0 = Date.now();
const log = (...a) => console.log(`[${((Date.now() - t0) / 1000).toFixed(1).padStart(5)}s]`, ...a);

const osm = JSON.parse(readFileSync(new URL('../data-raw/osm.json', import.meta.url), 'utf8'));
const els = osm.elements;
log(`${els.length} OSM elements`);

const LAKE_LEVEL = 74.9 - ELEV_BASE; // Lake Ontario / Hamilton Harbour / Cootes Paradise surface

// ------------------------------------------------------------------------------------------------ world grid
const RES = INNER.res;
const minX = Math.floor(BOUNDS.minX / RES) * RES, minZ = Math.floor(BOUNDS.minZ / RES) * RES;
const NX = Math.floor((BOUNDS.maxX - minX) / RES) + 1, NZ = Math.floor((BOUNDS.maxZ - minZ) / RES) + 1;
const W = { minX, minZ, maxX: minX + (NX - 1) * RES, maxZ: minZ + (NZ - 1) * RES };
log(`world ${(W.maxX - W.minX).toFixed(0)} x ${(W.maxZ - W.minZ).toFixed(0)} m, grid ${NX} x ${NZ}`);
const inWorld = (x, z, m = 0) => x >= W.minX + m && x <= W.maxX - m && z >= W.minZ + m && z <= W.maxZ - m;

// ------------------------------------------------------------------------------------------------ helpers
const r1 = (v) => Math.round(v * 10) / 10;
const num = (s) => {
  if (s == null) return null;
  const v = parseFloat(String(s).replace(',', '.'));
  return Number.isFinite(v) ? v : null;
};
const flat = (ring) => ring.flatMap(([x, z]) => [r1(x), r1(z)]);
const wayPts = (w) => w.geometry.filter(Boolean).map((p) => project(p.lat, p.lon));
const isClosed = (w) => w.nodes && w.nodes.length > 3 && w.nodes[0] === w.nodes[w.nodes.length - 1];
const pick = (arr, rnd) => arr[Math.floor(rnd() * arr.length) % arr.length];
const seedOf = (e) => G.hashStr(e.type + e.id);

function assemble(members) {
  const key = (p) => p.lat.toFixed(7) + ',' + p.lon.toFixed(7);
  const segs = members.map((m) => m.geometry.filter(Boolean)).filter((s) => s.length >= 2);
  const used = new Uint8Array(segs.length);
  const byEnd = new Map();
  segs.forEach((s, i) => {
    for (const k of [key(s[0]), key(s[s.length - 1])]) {
      if (!byEnd.has(k)) byEnd.set(k, []);
      byEnd.get(k).push(i);
    }
  });
  const rings = [];
  for (let i = 0; i < segs.length; i++) {
    if (used[i]) continue;
    used[i] = 1;
    const ring = segs[i].slice();
    for (let guard = 0; key(ring[0]) !== key(ring[ring.length - 1]) && guard < 1e6; guard++) {
      const k = key(ring[ring.length - 1]);
      const j = (byEnd.get(k) || []).find((c) => !used[c]);
      if (j == null) break;
      used[j] = 1;
      let s = segs[j];
      if (key(s[0]) !== k) s = s.slice().reverse();
      for (let q = 1; q < s.length; q++) ring.push(s[q]);
    }
    if (ring.length >= 4 && key(ring[0]) === key(ring[ring.length - 1])) {
      ring.pop();
      rings.push(ring.map((p) => project(p.lat, p.lon)));
    }
  }
  return rings;
}

/** Polygons ({outer, holes}) of a closed way or multipolygon relation, oriented, cleaned, clipped. */
function polygonsOf(e, { clip = true, simplify = 0 } = {}) {
  let polys = [];
  if (e.type === 'way') {
    if (!isClosed(e)) return [];
    const pts = wayPts(e);
    pts.pop();
    polys = [{ outer: pts, holes: [] }];
  } else if (e.type === 'relation') {
    const ways = e.members.filter((m) => m.type === 'way' && m.geometry);
    const outers = assemble(ways.filter((m) => m.role !== 'inner'));
    const inners = assemble(ways.filter((m) => m.role === 'inner'));
    polys = outers.map((o) => ({ outer: o, holes: inners.filter((h) => G.pointInRing(h[0][0], h[0][1], o)) }));
  }
  const out = [];
  for (let { outer, holes } of polys) {
    if (simplify) {
      outer = G.simplifyRing(outer, simplify);
      holes = holes.map((h) => G.simplifyRing(h, simplify));
    }
    if (clip) {
      outer = G.clipRing(outer, W);
      holes = holes.map((h) => G.clipRing(h, W)).filter((h) => h.length >= 3);
    }
    outer = G.cleanRing(outer);
    if (outer.length < 3 || Math.abs(G.ringArea(outer)) < 0.5) continue;
    if (G.ringArea(outer) < 0) outer.reverse();
    holes = holes.map((h) => G.cleanRing(h)).filter((h) => h.length >= 3 && Math.abs(G.ringArea(h)) > 0.5);
    for (const h of holes) if (G.ringArea(h) > 0) h.reverse();
    out.push({ outer, holes });
  }
  return out;
}

// ------------------------------------------------------------------------------------------------ terrain
log('sampling DEM…');
const demIn = new DEM(innerRange());
const H = new Float32Array(NX * NZ);
for (let j = 0; j < NZ; j++) {
  for (let i = 0; i < NX; i++) {
    const [lat, lon] = unproject(W.minX + i * RES, W.minZ + j * RES);
    H[j * NX + i] = demIn.sample(lat, lon) - ELEV_BASE;
  }
}
function blur(A, nx, nz, passes) {
  const k = [1, 4, 6, 4, 1];
  const tmp = new Float32Array(A.length);
  for (let p = 0; p < passes; p++) {
    for (let j = 0; j < nz; j++)
      for (let i = 0; i < nx; i++) {
        let s = 0, w = 0;
        for (let o = -2; o <= 2; o++) {
          const ii = Math.min(nx - 1, Math.max(0, i + o));
          s += A[j * nx + ii] * k[o + 2];
          w += k[o + 2];
        }
        tmp[j * nx + i] = s / w;
      }
    for (let j = 0; j < nz; j++)
      for (let i = 0; i < nx; i++) {
        let s = 0, w = 0;
        for (let o = -2; o <= 2; o++) {
          const jj = Math.min(nz - 1, Math.max(0, j + o));
          s += tmp[jj * nx + i] * k[o + 2];
          w += k[o + 2];
        }
        A[j * nx + i] = s / w;
      }
  }
}
// Where the 1 m lidar survey covers (scripts/fetch-lidar.mjs), use it instead: box-filtered over each grid cell, so
// banks, ravine edges, road cuts and embankments keep their real shape. The coarse tiles fill in only off its edge.
const lidar = (() => {
  try {
    const m = JSON.parse(readFileSync(new URL('../data-raw/lidar/dtm.json', import.meta.url), 'utf8'));
    const b = readFileSync(new URL('../data-raw/lidar/dtm.f32', import.meta.url));
    return { ...m, h: new Float32Array(b.buffer, b.byteOffset, m.nx * m.nz) };
  } catch {
    return null;
  }
})();
if (lidar) {
  blur(H, NX, NZ, 1);
  const L = lidar, r = Math.floor(RES / 2);
  let used = 0;
  const lidarAt = (x, z) => {
    const ci = Math.round(x - L.minX), cj = Math.round(z - L.minZ);
    let s = 0, w = 0;
    for (let dj = -r; dj <= r; dj++)
      for (let di = -r; di <= r; di++) {
        const i = ci + di, j = cj + dj;
        if (i < 0 || j < 0 || i >= L.nx || j >= L.nz) continue;
        const v = L.h[j * L.nx + i];
        if (Number.isNaN(v)) continue;
        // half weight on the cell's edge so neighbouring nodes share it evenly
        const k = (Math.abs(di) === r ? 0.5 : 1) * (Math.abs(dj) === r ? 0.5 : 1);
        s += v * k;
        w += k;
      }
    return w > 1 ? s / w : NaN;
  };
  for (let j = 0; j < NZ; j++)
    for (let i = 0; i < NX; i++) {
      const v = lidarAt(W.minX + i * RES, W.minZ + j * RES);
      if (!Number.isNaN(v)) (H[j * NX + i] = v - ELEV_BASE), used++;
    }
  log(`lidar covers ${((100 * used) / (NX * NZ)).toFixed(1)}% of the grid`);
} else blur(H, NX, NZ, 1);
const terrainAt = (x, z) => {
  const fx = Math.max(0, Math.min(NX - 1.001, (x - W.minX) / RES)), fz = Math.max(0, Math.min(NZ - 1.001, (z - W.minZ) / RES));
  const i = Math.floor(fx), j = Math.floor(fz), u = fx - i, v = fz - j;
  const a = H[j * NX + i] * (1 - u) + H[j * NX + i + 1] * u;
  const b = H[(j + 1) * NX + i] * (1 - u) + H[(j + 1) * NX + i + 1] * u;
  return a * (1 - v) + b * v;
};

// ------------------------------------------------------------------------------------------------ classify
const BUILDINGS = [], PARTS = [];
const ROADS = [], AREAS = [], WATER = [], STREAMS = [], PLACES = [], BARRIERS = [];
const TREE_NODES = [], PROPS = { lamp: [], bench: [], bin: [], bikeRack: [], bikeShare: [], busStop: [], picnic: [], flag: [], post: [], art: [], hydrant: [], info: [], flowers: [], planters: [], racks: [] };
const POIS = [];

const AREA_KIND = (t) => {
  if (t.natural === 'water' || t.water || t.landuse === 'reservoir' || t.landuse === 'basin') return 'water';
  if (t.leisure === 'swimming_pool') return 'pool';
  if (t.natural === 'wood' || t.landuse === 'forest') return 'wood';
  if (t.natural === 'wetland') return 'wetland';
  if (t.natural === 'scrub' || t.natural === 'heath') return 'scrub';
  if (t.natural === 'sand' || t.natural === 'beach') return 'sand';
  if (t.landuse === 'meadow' || t.natural === 'grassland' || t.landuse === 'farmland' || t.landuse === 'village_green') return 'meadow';
  if (t.amenity === 'parking' && !['underground', 'multi-storey', 'rooftop'].includes(t.parking)) return 'parking';
  if (t.leisure === 'track') return 'track';
  if (t.leisure === 'pitch') {
    if (['climbing_adventure', 'climbing'].includes(t.sport)) return 'dirt';
    const s = t.surface || '';
    if (['tennis', 'basketball', 'pickleball', 'volleyball'].some((k) => (t.sport || '').includes(k)) || ['asphalt', 'acrylic', 'hard', 'concrete'].includes(s)) return 'court';
    if (s === 'artificial_turf') return 'turf';
    if (['clay', 'dirt', 'sand', 'gravel'].includes(s)) return 'dirt';
    return 'pitch';
  }
  if (t.leisure === 'playground') return 'playground';
  if (t.landuse === 'construction' || t.landuse === 'brownfield' || t.landuse === 'landfill') return 'dirt';
  if (t.highway === 'pedestrian' || t['area:highway'] || t.place === 'square' || (t.highway && t.area === 'yes') || t.amenity === 'bicycle_parking' || t.man_made === 'bridge' || t.highway === 'platform' || t.public_transport === 'platform') return 'plaza';
  if (t.leisure === 'garden' || t.man_made === 'planter') return 'garden';
  if (t.landuse === 'grass' || t.leisure === 'park' || t.landuse === 'recreation_ground' || t.landuse === 'cemetery' || t.leisure === 'common' || t.leisure === 'dog_park') return 'grass';
  if (['retail', 'commercial', 'industrial', 'railway'].includes(t.landuse) || t.amenity === 'fuel') return 'urban';
  return null;
};

// Lake relation members arrive as full geometry for the whole of Lake Ontario: assemble, then clip.
for (const e of els) {
  const t = e.tags || {};
  if (e.type === 'node') continue;
  if (t.building || t['building:part']) continue; // handled below
  const kind = AREA_KIND(t);
  if (!kind) continue;
  if (e.type === 'way' && !isClosed(e)) continue;
  const big = e.type === 'relation' && e.members.length > 50;
  const polys = polygonsOf(e, { simplify: big ? 0.8 : 0 });
  for (const p of polys) {
    const rec = { k: kind, o: flat(p.outer) };
    if (p.holes.length) rec.h = p.holes.map(flat);
    if (kind === 'water') {
      // Water connected to Lake Ontario sits at lake level; ponds sit just below their banks.
      const hs = p.outer.map(([x, z]) => terrainAt(x, z)).sort((a, b) => a - b);
      const bank = hs[Math.floor(hs.length * 0.1)];
      const lvl = e.id === 1206310 || bank < LAKE_LEVEL + 1.2 ? LAKE_LEVEL : bank - 0.35;
      rec.lvl = Math.round(lvl * 100) / 100;
      WATER.push({ ...rec, poly: p });
      continue;
    }
    if (kind === 'pitch' || kind === 'turf' || kind === 'track') {
      const b = G.obb(p.outer);
      if (b) rec.b = [r1(b.cx), r1(b.cz), Math.round(Math.atan2(b.uz, b.ux) * 1000) / 1000, r1(b.hl), r1(b.hw)];
      rec.sp = t.sport || '';
    }
    AREAS.push({ ...rec, poly: p, area: Math.abs(G.ringArea(p.outer)) });
  }
}
log(`${AREAS.length} areas, ${WATER.length} water polygons`);

// Named places for the "where am I" readout
for (const e of els) {
  const t = e.tags || {};
  if (!t.name || e.type === 'node' || t.building || t.highway || t['building:part']) continue;
  const k = t.leisure || t.amenity || t.landuse || t.natural || t.place || t.tourism;
  if (!k || ['parking_space', 'toilets'].includes(k)) continue;
  for (const p of polygonsOf(e, { simplify: 1.5 })) {
    PLACES.push({ n: t.name === 'Royal Botanical Gardens' ? 'Cootes Paradise (Royal Botanical Gardens)' : t.name, k, o: flat(p.outer), a: Math.round(Math.abs(G.ringArea(p.outer))) });
  }
}
for (const e of els) {
  const t = e.tags || {};
  if (e.type === 'node' && t.place && t.name) {
    const [x, z] = project(e.lat, e.lon);
    PLACES.push({ n: t.name, k: 'neighbourhood', x: r1(x), z: r1(z) });
  }
}

// ------------------------------------------------------------------------------------------------ buildings
const PAL = {
  brick: [0x9c5a46, 0xa4634c, 0x8f5442, 0xa86b52, 0x94604f, 0x8a4f3f],
  brown: [0x7f5a45, 0x86604a, 0x76563f],
  stone: [0xc4b393, 0xb9a887, 0xcbbd9e],
  concrete: [0xb9b5ac, 0xaca89f, 0xc4c0b6, 0xa19e97, 0xb3aea2],
  glass: [0x8ea5b4, 0x7d97a7, 0x9fb3bf],
  beige: [0xd6c8a8, 0xcdbf9f, 0xd9cdb2],
  white: [0xe8e5dd, 0xdedad0],
  metal: [0x9aa3a8, 0x8c9499],
  houseBrick: [0xa35a45, 0x9a4f3c, 0xad6a52, 0x8b4b3b, 0xb07050, 0x9b5e48],
  houseSiding: [0xe7e1d3, 0xd9ccb0, 0xcfd6dc, 0xe3d7a8, 0xb9c4b0, 0xd8c3b5, 0xf0ebe0, 0xc9b9a6, 0xa9b8c4, 0xd3dbc6],
  roofHouse: [0x4a4a4e, 0x57493f, 0x3f4650, 0x5d4c43, 0x6b3f36, 0x4d5248, 0x5a5a5a, 0x3b3b3e],
  roofFlat: [0x8e8b85, 0x9a968f, 0x7e7b76, 0xa3a09a, 0x86837d],
  roofSlate: [0x55595a, 0x4d5256],
};
const NAMED = {
  red: 0xa24e3b, brown: 0x8a5a44, white: 0xe9e6df, beige: 0xd9c9a3, grey: 0xa4a4a0, gray: 0xa4a4a0, lightgrey: 0xc4c4bf,
  lightgray: 0xc4c4bf, darkgrey: 0x6e6e6b, darkgray: 0x6e6e6b, silver: 0xbfc3c4, yellow: 0xe3c565, green: 0x8aa66b,
  blue: 0x6f8fb3, black: 0x3d3d3d, tan: 0xc8b08a, cream: 0xeee3c8, orange: 0xd08a4a, maroon: 0x7a2b35, pink: 0xe0b4b0,
};
const parseColour = (s) => {
  if (!s) return null;
  s = s.trim().toLowerCase();
  if (NAMED[s] != null) return NAMED[s];
  const m = /^#?([0-9a-f]{6})$/.exec(s) || /^#?([0-9a-f]{3})$/.exec(s);
  if (!m) return null;
  let h = m[1];
  if (h.length === 3) h = h.split('').map((c) => c + c).join('');
  return parseInt(h, 16);
};
const jitter = (c, rnd, amt = 0.05) => {
  const f = 1 + (rnd() * 2 - 1) * amt;
  const ch = (s) => Math.max(0, Math.min(255, Math.round(((c >> s) & 255) * f)));
  return (ch(16) << 16) | (ch(8) << 8) | ch(0);
};
const WS = { NONE: 0, OFFICE: 1, HOUSE: 2, GLASS: 3, GOTHIC: 4, PARKING: 5, INDUSTRIAL: 6, CHURCH: 7, TOWER: 8 };
const ROOF = { flat: 0, gabled: 1, hipped: 2, pyramidal: 3, skillion: 4, dome: 5, half_hipped: 2, gambrel: 1, mansard: 2, round: 1, onion: 5, cone: 3 };
// The 1930 originals (plus the Divinity College) in Collegiate Gothic stone. Edwards and Wallingford share the
// Gothic detailing (mullioned windows, hood moulds) but keep whatever wall material OpenStreetMap gives them.
const GOTHIC = new Set(['University Hall', 'Hamilton Hall', 'McMaster Divinity College', 'Refectory']);
const GOTHIC_STYLE = new Set([...GOTHIC, 'Edwards Hall', 'Wallingford Hall']);

let campusPoly = null;
for (const e of els) if (e.tags?.amenity === 'university' && e.tags.name === 'McMaster University') campusPoly = polygonsOf(e, { clip: false })[0];
const onCampus = (x, z) => campusPoly && G.pointInPoly(x, z, campusPoly);

for (const e of els) {
  let t = e.tags || {};
  if (t.leisure === 'bleachers' && !t.building) t = { ...t, building: 'grandstand', height: t.height || '4.5' };
  const isPart = !!t['building:part'] && !t.building;
  if (!t.building && !isPart) continue;
  if (t.building === 'no' || t['building:part'] === 'no') continue;
  const polys = polygonsOf(e, { clip: false });
  for (const p of polys) {
    const [cx, cz] = G.ringCentroid(p.outer);
    if (!inWorld(cx, cz, 2)) continue;
    (isPart ? PARTS : BUILDINGS).push({ e, t, p, cx, cz, area: Math.abs(G.ringArea(p.outer)) });
  }
}
// Parts → parent outline (Simple 3D Buildings: an outline with parts is not drawn itself)
{
  const grid = new Map(), C = 64;
  const cell = (x, z) => `${Math.floor(x / C)},${Math.floor(z / C)}`;
  BUILDINGS.forEach((b, i) => {
    b.bb = G.bboxOf(b.p.outer);
    for (let gx = Math.floor(b.bb.minX / C); gx <= Math.floor(b.bb.maxX / C); gx++)
      for (let gz = Math.floor(b.bb.minZ / C); gz <= Math.floor(b.bb.maxZ / C); gz++) {
        const k = `${gx},${gz}`;
        if (!grid.has(k)) grid.set(k, []);
        grid.get(k).push(i);
      }
  });
  for (const part of PARTS) {
    part.parent = -1;
    for (const i of grid.get(cell(part.cx, part.cz)) || []) {
      const b = BUILDINGS[i];
      if (G.pointInPoly(part.cx, part.cz, b.p)) {
        part.parent = i;
        b.hasParts = true;
        break;
      }
    }
  }
}

// ------------------------------------------------------------------------------------------------ measured heights
// The lidar survey's surface model (roofs) minus its bare ground gives every building's real height (2021). Where a
// big outline clearly holds a taller section (a tower on a podium, a high wing), it is split into parts of their own
// heights, cut in the outline's own axes. Buildings whose look facades.js builds by hand keep their own massing.
const dsm = (() => {
  try {
    const m = JSON.parse(readFileSync(new URL('../data-raw/lidar/dsm.json', import.meta.url), 'utf8'));
    const b = readFileSync(new URL('../data-raw/lidar/dsm.f32', import.meta.url));
    return lidar ? { ...m, h: new Float32Array(b.buffer, b.byteOffset, m.nx * m.nz) } : null;
  } catch {
    return null;
  }
})();
const { FACADES } = await import('../src/data/facades.js');
const handMade = (name) => {
  const f = FACADES[name];
  return !!f && !!(f.blocks || f.lattice || f.terrace || f.annexes || f.sites || f.roof);
};
const surfaceAt = (x, z) => {
  const i = Math.round(x - dsm.minX), j = Math.round(z - dsm.minZ);
  if (i < 0 || j < 0 || i >= dsm.nx || j >= dsm.nz) return NaN;
  return dsm.h[j * dsm.nx + i];
};
const groundRef = (ring) => {
  const hs = [];
  for (let k = 0; k < ring.length; k++) {
    const a = ring[k], c = ring[(k + 1) % ring.length], n = Math.max(1, Math.ceil(Math.hypot(c[0] - a[0], c[1] - a[1]) / 2));
    for (let t = 0; t < n; t++) {
      const x = a[0] + ((c[0] - a[0]) * t) / n, z = a[1] + ((c[1] - a[1]) * t) / n;
      const i = Math.round(x - lidar.minX), j = Math.round(z - lidar.minZ);
      const v = lidar.h[j * lidar.nx + i];
      if (!Number.isNaN(v)) hs.push(v);
    }
  }
  hs.sort((p, q) => p - q);
  return hs.length ? hs[Math.floor(hs.length * 0.2)] : NaN;
};
/** Roof heights (above the building's own ground) on a 1 m grid inside the outline, away from its walls. */
function roofSamples(p) {
  const ring = p.outer, bb = G.bboxOf(ring), g = groundRef(ring);
  if (Number.isNaN(g)) return null;
  const out = [];
  const near = (x, z) => {
    for (const r of [ring, ...p.holes])
      for (let k = 0; k < r.length; k++) {
        const a = r[k], c = r[(k + 1) % r.length];
        if (G.distToSeg(x, z, a[0], a[1], c[0], c[1]) < 1.2) return true;
      }
    return false;
  };
  for (let z = Math.ceil(bb.minZ); z <= bb.maxZ; z++)
    for (let x = Math.ceil(bb.minX); x <= bb.maxX; x++) {
      if (!G.pointInPoly(x, z, p) || near(x, z)) continue;
      const i = Math.round(x - dsm.minX), j = Math.round(z - dsm.minZ);
      if (i < 0 || j < 0 || i >= dsm.nx || j >= dsm.nz) continue;
      const s = dsm.h[j * dsm.nx + i];
      if (Number.isNaN(s)) continue;
      out.push([x, z, s - g]);
    }
  return out;
}
const pct = (a, q) => a[Math.min(a.length - 1, Math.floor(a.length * q))];

/** Splits a big outline into a low part over the whole footprint plus rectangles where it stands clearly taller. */
function splitByHeight(rec, S) {
  const ob = G.obb(rec.p.outer);
  if (!ob) return null;
  // 2-means on the roof heights (ignoring open courtyards)
  const hs = S.map((s) => s[2]).filter((h) => h > 2).sort((a, b) => a - b);
  if (hs.length < 200) return null;
  let lo = pct(hs, 0.2), hi = pct(hs, 0.9);
  for (let it = 0; it < 12; it++) {
    const mid = (lo + hi) / 2;
    let sl = 0, nl = 0, sh = 0, nh = 0;
    for (const h of hs) h < mid ? ((sl += h), nl++) : ((sh += h), nh++);
    if (!nl || !nh) return null;
    (lo = sl / nl), (hi = sh / nh);
  }
  const cut = (lo + hi) / 2;
  const nHigh = hs.filter((h) => h >= cut).length;
  if (hi - lo < 4.5 || nHigh < Math.max(80, hs.length * 0.08) || nHigh > hs.length * 0.92) return null;
  // the taller cells, in the outline's own (u, v) grid, cleaned of specks (roof plant, treetops)
  const U = (x, z) => (x - ob.cx) * ob.ux + (z - ob.cz) * ob.uz, V = (x, z) => -(x - ob.cx) * ob.uz + (z - ob.cz) * ob.ux;
  const nu = Math.ceil(ob.hl * 2) + 3, nv = Math.ceil(ob.hw * 2) + 3, u0 = -ob.hl - 1, v0 = -ob.hw - 1;
  const cell = new Float32Array(nu * nv).fill(NaN);
  for (let a = 0; a < nu; a++)
    for (let b = 0; b < nv; b++) {
      const u = u0 + a + 0.5, v = v0 + b + 0.5;
      const x = ob.cx + u * ob.ux - v * ob.uz, z = ob.cz + u * ob.uz + v * ob.ux;
      if (!G.pointInPoly(x, z, rec.p)) continue;
      cell[b * nu + a] = surfaceAt(x, z) - (rec.gref ?? 0);
    }
  let high = new Uint8Array(nu * nv);
  for (let k = 0; k < nu * nv; k++) high[k] = cell[k] >= cut ? 1 : 0;
  for (let pass = 0; pass < 2; pass++) {
    const nxt = new Uint8Array(nu * nv);
    for (let b = 1; b < nv - 1; b++)
      for (let a = 1; a < nu - 1; a++) {
        let s = 0, n = 0;
        for (let db = -1; db <= 1; db++)
          for (let da = -1; da <= 1; da++) {
            const k = (b + db) * nu + a + da;
            if (Number.isNaN(cell[k])) continue;
            s += high[k];
            n++;
          }
        nxt[b * nu + a] = n && s * 2 > n ? 1 : 0;
      }
    high = nxt;
  }
  // greedy rectangles over the taller cells
  const rects = [];
  const used = new Uint8Array(nu * nv);
  for (;;) {
    let best = null;
    for (let b = 0; b < nv; b++)
      for (let a = 0; a < nu; a++) {
        if (!high[b * nu + a] || used[b * nu + a]) continue;
        // widest run from here, then grow downwards while the run stays full
        let w = 0;
        while (a + w < nu && high[b * nu + a + w] && !used[b * nu + a + w]) w++;
        let bestHere = { a, b, w, d: 1 };
        let ww = w;
        for (let d = 1; b + d < nv; d++) {
          let k = 0;
          while (k < ww && high[(b + d) * nu + a + k] && !used[(b + d) * nu + a + k]) k++;
          ww = k;
          if (!ww) break;
          if (ww * (d + 1) > bestHere.w * bestHere.d) bestHere = { a, b, w: ww, d: d + 1 };
        }
        if (!best || bestHere.w * bestHere.d > best.w * best.d) best = bestHere;
      }
    if (!best || best.w * best.d < 40 || Math.min(best.w, best.d) < 4) break;
    for (let d = 0; d < best.d; d++) for (let k = 0; k < best.w; k++) used[(best.b + d) * nu + best.a + k] = 1;
    const own = [];
    for (let d = 0; d < best.d; d++) for (let k = 0; k < best.w; k++) own.push(cell[(best.b + d) * nu + best.a + k]);
    own.sort((p, q) => p - q);
    // reach out to the outside wall where the rectangle touches it
    const edge = (a, b) => a < 0 || b < 0 || a >= nu || b >= nv || Number.isNaN(cell[b * nu + a]);
    const out = (side) => {
      for (let t = 0; t < (side < 2 ? best.d : best.w); t++) {
        const [a, b] = side === 0 ? [best.a - 1, best.b + t] : side === 1 ? [best.a + best.w, best.b + t] : side === 2 ? [best.a + t, best.b - 1] : [best.a + t, best.b + best.d];
        if (edge(a, b)) return 1.5;
      }
      return 0;
    };
    const ua = u0 + best.a - out(0), ub = u0 + best.a + best.w + out(1), va = v0 + best.b - out(2), vb = v0 + best.b + best.d + out(3);
    const W = (u, v) => [ob.cx + u * ob.ux - v * ob.uz, ob.cz + u * ob.uz + v * ob.ux];
    const box = [W(ua, va), W(ub, va), W(ub, vb), W(ua, vb)];
    const ring = G.cleanRing(clipConvex(rec.p.outer, box));
    if (ring.length < 3 || Math.abs(G.ringArea(ring)) < 30) continue;
    rects.push({ ring, h: Math.max(cut, pct(own, 0.85)) });
  }
  if (!rects.length) return null;
  // pieces of one tall section measure a metre or two apart: give them one roof
  const hsR = rects.map((r) => r.h).sort((p, q) => p - q), med = hsR[Math.floor(hsR.length / 2)];
  for (const r of rects) if (Math.abs(r.h - med) < 3) r.h = med;
  const low = hs.filter((h) => h < cut);
  return { low: pct(low, 0.8), rects };
}
/** Sutherland–Hodgman: subject ring clipped by a convex ring. */
function clipConvex(subject, clip) {
  let out = subject;
  const s = Math.sign(G.ringArea(clip)) || 1;
  for (let i = 0; i < clip.length && out.length; i++) {
    const a = clip[i], b = clip[(i + 1) % clip.length];
    const inside = (p) => s * ((b[0] - a[0]) * (p[1] - a[1]) - (b[1] - a[1]) * (p[0] - a[0])) >= 0;
    const hit = (p, q) => {
      const d1 = (b[0] - a[0]) * (p[1] - a[1]) - (b[1] - a[1]) * (p[0] - a[0]), d2 = (b[0] - a[0]) * (q[1] - a[1]) - (b[1] - a[1]) * (q[0] - a[0]);
      const t = d1 / (d1 - d2);
      return [p[0] + (q[0] - p[0]) * t, p[1] + (q[1] - p[1]) * t];
    };
    const inp = out;
    out = [];
    for (let k = 0; k < inp.length; k++) {
      const p = inp[k], q = inp[(k + 1) % inp.length];
      if (inside(q)) {
        if (!inside(p)) out.push(hit(p, q));
        out.push(q);
      } else if (inside(p)) out.push(hit(p, q));
    }
  }
  return out;
}
if (dsm) {
  let measured = 0, split = 0;
  const LIDAR_SKIP = new Set(['roof', 'carport', 'bridge', 'grandstand', 'construction']);
  for (const rec of [...BUILDINGS, ...PARTS]) {
    const t = rec.t;
    const type = t.building || t['building:part'] || 'yes';
    if (LIDAR_SKIP.has(type) || num(t.min_height) > 0.5 || num(t['building:min_level']) > 0) continue;
    const S = roofSamples(rec.p);
    if (!S || S.length < 12) continue;
    const hs = S.map((s) => s[2]).sort((a, b) => a - b);
    rec.lidar = { p50: pct(hs, 0.5), p80: pct(hs, 0.8), p92: pct(hs, 0.92), n: hs.length };
    rec.gref = groundRef(rec.p.outer);
    measured++;
    // split big campus outlines that stand at two clearly different heights
    const name = t.name || '';
    if (PARTS.includes(rec) || rec.hasParts || rec.area < 500 || handMade(name) || GOTHIC_STYLE.has(name) || !onCampus(rec.cx, rec.cz)) continue;
    const sp = splitByHeight(rec, S);
    if (!sp) continue;
    rec.hasParts = true;
    rec.autoSplit = true;
    const base = { e: rec.e, t: { ...t, name: undefined, building: undefined, 'building:part': 'yes', height: String(sp.low.toFixed(1)) }, p: rec.p, cx: rec.cx, cz: rec.cz, area: rec.area, parent: BUILDINGS.indexOf(rec), auto: 1 };
    PARTS.push(base);
    for (const r of sp.rects) {
      const [cx, cz] = G.ringCentroid(r.ring);
      PARTS.push({ e: rec.e, t: { ...base.t, height: String(r.h.toFixed(1)) }, p: { outer: r.ring, holes: [] }, cx, cz, area: Math.abs(G.ringArea(r.ring)), parent: base.parent, auto: 1 });
    }
    split++;
  }
  log(`lidar heights for ${measured} buildings; ${split} split into parts by height`);
}

function describeBuilding(rec, isPart) {
  const { t, p, area, cx, cz } = rec;
  const rnd = G.mulberry32(seedOf(rec.e));
  const type = (isPart ? t['building:part'] : t.building) || 'yes';
  const campus = onCampus(cx, cz);
  const ob = G.obb(p.outer);
  const narrow = ob ? ob.hw * 2 : 8;
  const houseLike = ['house', 'detached', 'semidetached_house', 'terrace', 'bungalow', 'garage', 'shed', 'hut', 'cabin', 'garages'].includes(type) ||
    (!campus && ['yes', 'residential'].includes(type) && area < 260);
  const small = area < 45;

  let levels = num(t['building:levels']);
  let height = num(t.height);
  let minH = num(t.min_height);
  if (minH == null && num(t['building:min_level']) != null) minH = num(t['building:min_level']) * (houseLike ? 3 : 3.5);
  minH = minH || 0;
  let roof = ROOF[t['roof:shape']] ?? null;
  let roofH = num(t['roof:height']);
  const floorH = houseLike ? 2.9 : ['university', 'school', 'college', 'hospital', 'commercial', 'office'].includes(type) || campus ? 3.7 : 3.3;

  if (type === 'grandstand') {
    roof = ROOF.skillion;
    let best = null, bd = Infinity;
    for (const a of AREAS) {
      if (!['pitch', 'turf', 'track'].includes(a.k) || !a.b) continue;
      const d = Math.hypot(a.b[0] - cx, a.b[1] - cz);
      if (d < bd) (bd = d), (best = a);
    }
    if (best && bd < 160 && ob) {
      // rows run along the stand's long side; the seats step down towards the field
      let dx = -ob.uz, dz = ob.ux;
      if (dx * (best.b[0] - cx) + dz * (best.b[1] - cz) < 0) (dx = -dx), (dz = -dz);
      rec.seatDir = (Math.atan2(dx, -dz) * 180) / Math.PI;
    }
  }
  if (roof == null) {
    if (houseLike) roof = small ? (rnd() < 0.5 ? ROOF.gabled : ROOF.flat) : rnd() < 0.55 ? ROOF.gabled : ROOF.hipped;
    else roof = ROOF.flat;
    if (holeCount(p) > 0) roof = ROOF.flat;
  }
  if (roof !== ROOF.flat && roofH == null) {
    if (roof === ROOF.pyramidal) roofH = Math.min(8, Math.max(1.5, narrow * 0.6));
    else if (roof === ROOF.skillion) roofH = type === 'grandstand' ? null : Math.min(3, Math.max(0.8, narrow * 0.25));
    else roofH = Math.min(houseLike ? 4 : 6, Math.max(1.4, narrow * 0.38));
  }
  if (roof === ROOF.flat) roofH = 0;

  if (height == null) {
    if (levels != null) height = Math.max(minH + 2, levels * floorH + roofH + (roof === ROOF.flat ? 0.6 : 0));
    else if (type === 'roof' || type === 'carport') height = 4;
    else if (type === 'bridge') height = (minH || 4.5) + 4;
    else if (type === 'grandstand') height = 10;
    else if (type === 'church' || type === 'synagogue' || type === 'chapel') height = 13 + roofH;
    else if (small) height = 2.8 + roofH;
    else if (houseLike) {
      levels = rnd() < 0.25 ? 1.5 : 2;
      height = levels * floorH + 0.5 + roofH;
    } else if (type === 'university' || campus) height = 14.5;
    else if (['apartments', 'dormitory', 'hotel'].includes(type)) height = 14;
    else if (['retail', 'commercial', 'supermarket'].includes(type)) height = area > 1500 ? 7.5 : 6;
    else if (['industrial', 'warehouse', 'service'].includes(type)) height = 7;
    else height = area > 1200 ? 11 : area > 400 ? 9 : 7;
  }
  // the lidar's measured height wins over levels and guesses (a flat roof at its deck, a pitched one near the ridge);
  // a building far lower than its tagged levels was still going up in 2021, so it keeps its levels
  if (rec.lidar && num(t.height) == null) {
    const flatRoof = roof === ROOF.flat, meas = (flatRoof ? rec.lidar.p50 * 0.5 + rec.lidar.p80 * 0.5 : rec.lidar.p92) + (flatRoof ? 0.2 : 0);
    const tagged = num(t['building:levels']) != null;
    if (meas > 2.2 && !(tagged && meas < height * 0.45)) {
      height = Math.max(minH + 2.2, meas);
      if (!tagged) levels = null;
    }
  }
  if (type === 'grandstand') roofH = Math.max(1.2, height - minH - 1.4);
  if (type === 'roof' && minH === 0) minH = height - 0.6;
  if (type === 'bridge' && minH === 0) minH = 4.5;
  if (roofH > (height - minH) * 0.7 && type !== 'grandstand') roofH = (height - minH) * 0.7;
  const wallTop = height - roofH;
  if (levels == null) levels = Math.max(1, Math.round((wallTop - minH) / floorH));

  // colours: building parts inherit their outline's look unless they say otherwise
  const parent = isPart && rec.parent >= 0 ? BUILDINGS[rec.parent] : null;
  const pt = parent ? parent.t : {};
  const name = t.name || pt.name || '';
  const mat = (t['building:material'] || pt['building:material'] || '').toLowerCase();
  let wall = parseColour(t['building:colour']);
  const sameMaterial = !t['building:material'] || t['building:material'] === pt['building:material'] || GOTHIC.has(name);
  if (wall == null && parent?.desc && sameMaterial) wall = parent.desc.wallBase;
  if (wall == null) {
    if (type === 'grandstand') wall = pick(PAL.concrete, rnd);
    else if (GOTHIC.has(name)) wall = pick(PAL.stone, rnd);
    else if (mat === 'brick') wall = pick(campus ? PAL.brick : PAL.houseBrick, rnd);
    else if (mat === 'stone' || mat === 'sandstone' || mat === 'limestone') wall = pick(PAL.stone, rnd);
    else if (mat === 'concrete') wall = pick(PAL.concrete, rnd);
    else if (mat === 'glass') wall = pick(PAL.glass, rnd);
    else if (mat === 'metal') wall = pick(PAL.metal, rnd);
    else if (mat === 'wood') wall = pick(PAL.brown, rnd);
    else if (mat === 'stucco' || mat === 'plaster') wall = pick(PAL.beige, rnd);
    else if (houseLike) wall = rnd() < 0.45 ? pick(PAL.houseBrick, rnd) : pick(PAL.houseSiding, rnd);
    else if (campus) wall = rnd() < 0.55 ? pick(PAL.brick, rnd) : pick(PAL.concrete, rnd);
    else wall = rnd() < 0.4 ? pick(PAL.brick, rnd) : rnd() < 0.5 ? pick(PAL.beige, rnd) : pick(PAL.concrete, rnd);
  } else if (mat === 'brick' && wall === NAMED.brown) wall = pick(PAL.brown, rnd);
  const wallBase = wall;
  wall = parent?.desc && wall === parent.desc.wallBase ? parent.desc.wall : jitter(wall, rnd, 0.04);
  let roofCol = parseColour(t['roof:colour']);
  if (roofCol == null && parent?.desc && (roof === ROOF.flat) === (parent.desc.roof === ROOF.flat)) roofCol = parent.desc.roofCol;
  if (roofCol == null && type === 'grandstand') roofCol = 0x7a003c; // maroon seats
  if (roofCol == null) roofCol = roof === ROOF.flat ? pick(PAL.roofFlat, rnd) : GOTHIC.has(name) ? pick(PAL.roofSlate, rnd) : pick(PAL.roofHouse, rnd);
  if (!(parent?.desc && roofCol === parent.desc.roofCol)) roofCol = jitter(roofCol, rnd, 0.05);

  let ws;
  if (type === 'grandstand') ws = 9;
  else if (['roof', 'bridge', 'carport', 'shed', 'garages', 'hut', 'wall'].includes(type) || small) ws = WS.NONE;
  else if (GOTHIC_STYLE.has(name)) ws = WS.GOTHIC;
  else if (['church', 'synagogue', 'chapel', 'cathedral'].includes(type)) ws = WS.CHURCH;
  else if (/parking/i.test(name) || type === 'parking') ws = WS.PARKING;
  else if (mat === 'glass') ws = WS.GLASS;
  else if (houseLike) ws = WS.HOUSE;
  else if (['industrial', 'warehouse', 'service', 'greenhouse'].includes(type)) ws = WS.INDUSTRIAL;
  else if (['apartments', 'dormitory', 'hotel', 'hospital'].includes(type) || (campus && /Hall$|Residence/.test(name) && levels >= 4)) ws = WS.TOWER;
  else ws = WS.OFFICE;
  if (type === 'greenhouse' || /Greenhouse/.test(name)) ws = WS.GLASS;
  if (parent?.desc && type === 'yes' && ws !== WS.NONE && !GOTHIC_STYLE.has(name)) ws = parent.desc.ws;

  return { minH, wallTop, height, roof, roofH, levels, wall, wallBase, roofCol, ws, type, houseLike };
}
function holeCount(p) { return p.holes.length; }

const OUT_BUILDINGS = [];
for (const [list, isPart] of [[BUILDINGS, false], [PARTS, true]]) {
  for (const rec of list) {
    const d = describeBuilding(rec, isPart);
    rec.desc = d;
    const t = rec.t;
    const o = {
      o: flat(rec.p.outer),
      mh: r1(d.minH),
      wt: r1(d.wallTop),
      h: r1(d.height),
      r: d.roof,
      lv: d.levels,
      c: d.wall,
      rc: d.roofCol,
      ws: d.ws,
    };
    if (rec.p.holes.length) o.ho = rec.p.holes.map(flat);
    if (t.name && !isPart) o.n = t.name;
    const code = t.short_name || t.ref || (t.alt_name && t.alt_name.length <= 6 ? t.alt_name : null);
    if (code && !isPart) o.code = code.split(';')[0].trim();
    if (isPart) o.p = rec.parent; // index into buildings (outlines come first, so indices are stable)
    if (!isPart && rec.hasParts) o.hp = 1;
    if (d.type === 'roof' || d.type === 'bridge' || d.minH > 2.2) o.nc = 1; // no ground collision
    if (t['roof:direction'] != null) o.rd = num(t['roof:direction']);
    if (rec.seatDir != null) o.rd = Math.round(rec.seatDir);
    if (t['roof:orientation'] === 'across') o.ra = 1;
    if (isPart && rec.parent === -1) delete o.p;
    o.k = d.houseLike ? 'house' : d.type;
    const gName = t.name || (isPart && rec.parent >= 0 ? BUILDINGS[rec.parent].t.name : '');
    if (GOTHIC_STYLE.has(gName)) o.g = 1;
    OUT_BUILDINGS.push(o);
  }
}
log(`${BUILDINGS.length} buildings + ${PARTS.length} parts`);

// ------------------------------------------------------------------------------------------------ entrances & passages
// Doors: entrance nodes on building outlines → [x, z, outward nx, nz, kind (0 door, 1 main, 2 service, 3 open), building]
const ENTRANCES = [];
{
  const owner = new Map();
  BUILDINGS.forEach((rec, i) => {
    if (rec.e.type === 'way') for (const n of rec.e.nodes) if (!owner.has(n)) owner.set(n, i);
  });
  for (const e of els) {
    const t = e.tags;
    if (e.type !== 'node' || !t?.entrance || t.entrance === 'no') continue;
    if ((num(t.level) ?? 0) < 0 || t.indoor === 'yes') continue;
    const bi = owner.get(e.id);
    if (bi == null) continue;
    const ring = BUILDINGS[bi].p.outer;
    let [x, z] = project(e.lat, e.lon);
    let best = Infinity, bk = -1;
    for (let k = 0, j = ring.length - 1; k < ring.length; j = k++) {
      const d = G.distToSeg(x, z, ring[j][0], ring[j][1], ring[k][0], ring[k][1]);
      if (d < best) (best = d), (bk = k);
    }
    if (bk < 0 || best > 1.5) continue;
    const n = ring.length;
    let a = ring[(bk + n - 1) % n], c = ring[bk];
    // a door sitting on a corner moves a little way along the longer of the two walls
    const nearVert = (p) => Math.hypot(p[0] - x, p[1] - z) < 0.6;
    if (nearVert(a) || nearVert(c)) {
      const v = nearVert(a) ? a : c;
      const vi = ring.indexOf(v);
      const prev = ring[(vi + n - 1) % n], next = ring[(vi + 1) % n];
      const lp = Math.hypot(v[0] - prev[0], v[1] - prev[1]), ln = Math.hypot(next[0] - v[0], next[1] - v[1]);
      if (Math.max(lp, ln) < 2.6) continue;
      if (ln >= lp) (a = v), (c = next), (x = v[0] + ((next[0] - v[0]) / ln) * 1.3), (z = v[1] + ((next[1] - v[1]) / ln) * 1.3);
      else (a = prev), (c = v), (x = v[0] + ((prev[0] - v[0]) / lp) * 1.3), (z = v[1] + ((prev[1] - v[1]) / lp) * 1.3);
    }
    const dx = c[0] - a[0], dz = c[1] - a[1], l = Math.hypot(dx, dz);
    if (l < 1.2) continue;
    // snap onto the wall line
    const tt = Math.max(0, Math.min(1, ((x - a[0]) * dx + (z - a[1]) * dz) / (l * l)));
    x = a[0] + dx * tt;
    z = a[1] + dz * tt;
    const kind = t.door === 'no' ? 3 : t.entrance === 'main' ? 1 : ['service', 'emergency', 'exit', 'garage'].includes(t.entrance) ? 2 : 0;
    ENTRANCES.push([r1(x * 10) / 10, r1(z * 10) / 10, Math.round((dz / l) * 1000) / 1000, Math.round((-dx / l) * 1000) / 1000, kind, bi]);
  }
}
log(`${ENTRANCES.length} entrances`);

/** t along a→b where it crosses segment c→d (or -1). */
function segCross(a, b, c, d) {
  const rx = b[0] - a[0], rz = b[1] - a[1], sx = d[0] - c[0], sz = d[1] - c[1];
  const den = rx * sz - rz * sx;
  if (Math.abs(den) < 1e-9) return -1;
  const qx = c[0] - a[0], qz = c[1] - a[1];
  const t = (qx * sz - qz * sx) / den, u = (qx * rz - qz * rx) / den;
  return u >= 0 && u <= 1 ? t : -1;
}
const distToRing = (x, z, ring) => {
  let m = Infinity;
  for (let k = 0, j = ring.length - 1; k < ring.length; j = k++) m = Math.min(m, G.distToSeg(x, z, ring[j][0], ring[j][1], ring[k][0], ring[k][1]));
  return m;
};
/** The pieces of a polyline that run inside a ring, with whether each end opens onto the outside. */
function polylineInRing(pts, ring) {
  const out = [];
  let cur = null;
  for (let i = 0; i < pts.length - 1; i++) {
    const a = pts[i], b = pts[i + 1];
    const ts = [0, 1];
    for (let k = 0, j = ring.length - 1; k < ring.length; j = k++) {
      const t = segCross(a, b, ring[j], ring[k]);
      if (t > 1e-6 && t < 1 - 1e-6) ts.push(t);
    }
    ts.sort((p, q) => p - q);
    for (let m = 0; m < ts.length - 1; m++) {
      const t0 = ts[m], t1 = ts[m + 1];
      if (t1 - t0 < 1e-6) continue;
      const at = (t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
      const mid = at((t0 + t1) / 2);
      if (G.pointInRing(mid[0], mid[1], ring)) {
        if (!cur) cur = [at(t0)];
        cur.push(at(t1));
      } else if (cur) out.push(cur), (cur = null);
    }
  }
  if (cur) out.push(cur);
  return out
    .filter((p) => G.lineLength(p) > 1)
    .map((p) => ({ pts: p, open0: distToRing(p[0][0], p[0][1], ring) < 0.4, open1: distToRing(p[p.length - 1][0], p[p.length - 1][1], ring) < 0.4 }));
}
// Passages through buildings (archways, undercrofts): stored on the outline as
// [half width, clear height, arch (0 flat, 2 pointed), open0, open1, x0, z0, x1, z1, …]
{
  let n = 0;
  for (const e of els) {
    const t = e.tags || {};
    if (e.type !== 'way' || t.tunnel !== 'building_passage' || !t.highway) continue;
    if ((num(t.level) ?? 0) < 0 || (num(t.layer) ?? 0) < 0) continue;
    const pts = wayPts(e);
    const service = t.highway === 'service';
    for (let i = 0; i < BUILDINGS.length; i++) {
      const rec = BUILDINGS[i];
      if (!rec.bb || pts.every(([x, z]) => x < rec.bb.minX - 1 || x > rec.bb.maxX + 1 || z < rec.bb.minZ - 1 || z > rec.bb.maxZ + 1)) continue;
      for (const piece of polylineInRing(pts, rec.p.outer)) {
        const o = OUT_BUILDINGS[i];
        const gothic = !!o.g;
        const hw = t.service === 'parking_aisle' ? 3.2 : service ? 2.6 : gothic ? 1.9 : 1.7;
        const h = service ? 4.6 : gothic ? 4.4 : 3.4;
        // keep the opening below the eaves and above anything hanging over it
        const clear = Math.min(h, Math.max(2.6, o.wt - 1.2));
        (o.ps = o.ps || []).push([hw, r1(clear), gothic ? 2 : 0, piece.open0 ? 1 : 0, piece.open1 ? 1 : 0, ...piece.pts.flatMap(([x, z]) => [r1(x), r1(z)])]);
        n++;
      }
    }
  }
  log(`${n} passages through buildings`);
}

// ------------------------------------------------------------------------------------------------ roads & paths
const ROAD_W = {
  motorway: 12, trunk: 12, primary: 14, secondary: 11, tertiary: 9, unclassified: 7, residential: 7.5, living_street: 6,
  motorway_link: 6, trunk_link: 6, primary_link: 6.5, secondary_link: 6, tertiary_link: 6,
  service: 5, track: 3, pedestrian: 5, footway: 2.4, path: 1.7, cycleway: 2.6, bridleway: 2, steps: 2.6, platform: 3,
};
const SERVICE_W = { parking_aisle: 6, driveway: 3.2, alley: 4, 'drive-through': 3.5, emergency_access: 4 };
const ROAD_CLASS = {
  motorway: 9, trunk: 9, primary: 8, secondary: 7, tertiary: 6, unclassified: 5, residential: 5, living_street: 4,
  motorway_link: 7, trunk_link: 7, primary_link: 7, secondary_link: 6, tertiary_link: 6, service: 3, track: 1,
  pedestrian: 2, footway: 1, path: 0, cycleway: 1, bridleway: 0, steps: 1, platform: 2,
};
for (const e of els) {
  const t = e.tags || {};
  if (e.type !== 'way' || !t.highway) continue;
  const hw = t.highway;
  if (ROAD_W[hw] == null) continue;
  if (t.area === 'yes' || (hw === 'pedestrian' && isClosed(e) && t.area !== 'no') || hw === 'platform' && isClosed(e)) continue; // drawn as plaza areas
  if (t.tunnel === 'yes' || t.tunnel === 'culvert' || t.indoor === 'yes' || t.level && num(t.level) < 0) continue;
  let w = num(t.width);
  if (w == null || w < 1 || w > 40) {
    const lanes = num(t.lanes);
    if (lanes && ROAD_CLASS[hw] >= 4) w = lanes * 3.4 + 1;
    else w = hw === 'service' && SERVICE_W[t.service] ? SERVICE_W[t.service] : hw === 'footway' && t.footway === 'sidewalk' ? 1.9 : hw === 'footway' && t.footway === 'crossing' ? 3 : ROAD_W[hw];
  }
  if (hw === 'motorway' && !num(t.lanes)) w = 12.5;
  const surf = t.surface || '';
  let s;
  if (['dirt', 'ground', 'mud', 'earth', 'grass', 'woodchips', 'sand'].includes(surf)) s = 'd';
  else if (['gravel', 'fine_gravel', 'compacted', 'pebblestone'].includes(surf)) s = 'g';
  else if (['paving_stones', 'sett', 'cobblestone', 'bricks', 'unhewn_cobblestone'].includes(surf)) s = 'p';
  else if (surf === 'concrete' || surf === 'concrete:plates' || surf === 'concrete:lanes') s = ROAD_CLASS[hw] >= 3 ? 'a' : 'c';
  else if (surf === 'asphalt' || surf === 'paved') s = ROAD_CLASS[hw] >= 3 || hw === 'cycleway' ? 'a' : 'c';
  else if (['path', 'track', 'bridleway'].includes(hw)) s = 'd';
  else if (['footway', 'pedestrian', 'steps', 'platform'].includes(hw)) s = 'c';
  else s = 'a';
  if (hw === 'footway' && s === 'a') s = 'c';
  let m = 0;
  if (hw === 'steps') m = 4;
  else if (t.footway === 'crossing' || hw === 'footway' && t.crossing) m = ['unmarked', 'no'].includes(t.crossing) || t['crossing:markings'] === 'no' ? 0 : 3;
  else if (['primary', 'secondary', 'trunk'].includes(hw)) m = t.oneway === 'yes' ? 5 : 2;
  else if (['tertiary', 'unclassified'].includes(hw) || hw.endsWith('_link')) m = t.oneway === 'yes' ? 0 : 1;
  else if (hw === 'motorway') m = 5;
  const pieces = G.clipLine(wayPts(e), W);
  for (const piece of pieces) {
    const pts = G.simplifyLine(piece, 0.15);
    const rec = { t: hw, w: r1(w), s, p: flat(pts), c: ROAD_CLASS[hw] };
    if (m) rec.m = m;
    if (t.name) rec.n = t.name;
    if (t.bridge && t.bridge !== 'no') rec.b = 1;
    if (t.layer) rec.l = num(t.layer);
    if (t.oneway === 'yes') rec.ow = 1;
    if (hw === 'steps') {
      // real stairs: step count, which way is up along the way, and handrails (bit 1 left, bit 2 right)
      const sc = num(t.step_count);
      if (sc) rec.sc = sc;
      if (t.incline === 'up' || t.incline === 'down') rec.inc = t.incline === 'up' ? 1 : -1;
      const hr = (t.handrail === 'yes' ? 3 : 0) | (t['handrail:left'] === 'yes' ? 1 : 0) | (t['handrail:right'] === 'yes' ? 2 : 0);
      if (hr) rec.hr = hr;
    }
    if (t.tunnel === 'building_passage') rec.bp = 1;
    ROADS.push(rec);
  }
}
log(`${ROADS.length} road/path pieces`);

for (const e of els) {
  const t = e.tags || {};
  if (e.type !== 'way' || !t.waterway || t.tunnel) continue;
  const w = num(t.width) || { river: 8, canal: 6, stream: 2.4, brook: 1.5, ditch: 1.2, drain: 1.2 }[t.waterway];
  if (!w) continue;
  for (const piece of G.clipLine(wayPts(e), W)) STREAMS.push({ w, p: piece, n: t.name });
}

for (const e of els) {
  const t = e.tags || {};
  if (e.type !== 'way' || !t.barrier || !['fence', 'wall', 'hedge', 'retaining_wall'].includes(t.barrier)) continue;
  for (const piece of G.clipLine(wayPts(e), W)) BARRIERS.push({ k: t.barrier, p: flat(G.simplifyLine(piece, 0.2)), h: num(t.height) });
}

// ------------------------------------------------------------------------------------------------ carve water & streams
const waterLvl = new Float32Array(NX * NZ).fill(NaN);
for (const wtr of WATER) {
  G.rasterize([wtr.poly.outer, ...wtr.poly.holes], W.minX, W.minZ, RES, NX, NZ, (i, j) => {
    const k = j * NX + i;
    H[k] = Math.min(H[k], wtr.lvl - 1.6);
    waterLvl[k] = wtr.lvl;
  });
}
// shore: pull land vertices next to water down towards the water line so banks meet it cleanly
for (let j = 1; j < NZ - 1; j++)
  for (let i = 1; i < NX - 1; i++) {
    const k = j * NX + i;
    if (!Number.isNaN(waterLvl[k])) continue;
    let L = NaN;
    for (const n of [k - 1, k + 1, k - NX, k + NX, k - NX - 1, k - NX + 1, k + NX - 1, k + NX + 1]) if (!Number.isNaN(waterLvl[n])) L = waterLvl[n];
    if (!Number.isNaN(L)) H[k] = Math.min(H[k], L + 0.3 + Math.max(0, H[k] - L) * 0.4);
  }
for (const s of STREAMS) {
  const half = s.w / 2 + 2.5;
  for (let q = 0; q < s.p.length - 1; q++) {
    const [ax, az] = s.p[q], [bx, bz] = s.p[q + 1];
    const i0 = Math.max(0, Math.floor((Math.min(ax, bx) - half - W.minX) / RES)), i1 = Math.min(NX - 1, Math.ceil((Math.max(ax, bx) + half - W.minX) / RES));
    const j0 = Math.max(0, Math.floor((Math.min(az, bz) - half - W.minZ) / RES)), j1 = Math.min(NZ - 1, Math.ceil((Math.max(az, bz) + half - W.minZ) / RES));
    for (let j = j0; j <= j1; j++)
      for (let i = i0; i <= i1; i++) {
        const d = G.distToSeg(W.minX + i * RES, W.minZ + j * RES, ax, az, bx, bz);
        if (d < half) {
          const k = j * NX + i;
          const depth = 1.1 * (1 - (d / half) ** 2);
          if (!s.carved) s.carved = new Map();
          const prev = s.carved.get(k) || 0;
          if (depth > prev) {
            H[k] -= depth - prev;
            s.carved.set(k, depth);
          }
        }
      }
  }
}

// ------------------------------------------------------------------------------------------------ tree & clearance mask (1 m)
log('building clearance mask…');
const MX = Math.ceil(W.maxX - W.minX) + 1, MZ = Math.ceil(W.maxZ - W.minZ) + 1;
const mask = new Uint8Array(MX * MZ); // 1 = blocked for trees
const markPoly = (rings, v = 1) => G.rasterize(rings, W.minX, W.minZ, 1, MX, MZ, (i, j) => (mask[j * MX + i] = v));
for (const rec of [...BUILDINGS, ...PARTS]) markPoly([rec.p.outer, ...rec.p.holes]);
for (const a of AREAS) if (['parking', 'pitch', 'turf', 'court', 'track', 'plaza', 'playground', 'pool', 'dirt', 'urban'].includes(a.k)) markPoly([a.poly.outer, ...a.poly.holes]);
for (const wtr of WATER) markPoly([wtr.poly.outer, ...wtr.poly.holes]);
const markLine = (pts, half) => {
  for (let q = 0; q < pts.length - 1; q++) {
    const [ax, az] = pts[q], [bx, bz] = pts[q + 1];
    const i0 = Math.max(0, Math.floor(Math.min(ax, bx) - half - W.minX)), i1 = Math.min(MX - 1, Math.ceil(Math.max(ax, bx) + half - W.minX));
    const j0 = Math.max(0, Math.floor(Math.min(az, bz) - half - W.minZ)), j1 = Math.min(MZ - 1, Math.ceil(Math.max(az, bz) + half - W.minZ));
    for (let j = j0; j <= j1; j++)
      for (let i = i0; i <= i1; i++) if (G.distToSeg(W.minX + i, W.minZ + j, ax, az, bx, bz) < half) mask[j * MX + i] = 1;
  }
};
const roadPts = (r) => { const a = []; for (let i = 0; i < r.p.length; i += 2) a.push([r.p[i], r.p[i + 1]]); return a; };
for (const r of ROADS) markLine(roadPts(r), r.w / 2 + (r.c >= 3 ? 1.2 : 0.8));
for (const s of STREAMS) markLine(s.p, s.w / 2 + 1);
const blocked = (x, z) => {
  const i = Math.round(x - W.minX), j = Math.round(z - W.minZ);
  return i < 0 || j < 0 || i >= MX || j >= MZ || mask[j * MX + i] === 1;
};
const clear = (x, z, r) => {
  if (blocked(x, z)) return false;
  for (let a = 0; a < 8; a++) if (blocked(x + Math.cos(a * 0.785) * r, z + Math.sin(a * 0.785) * r)) return false;
  return true;
};

// ------------------------------------------------------------------------------------------------ trees
// kinds: 0 round broadleaf, 1 conifer, 2 shrub, 3 tall broadleaf, 4 birch-ish small
const TREES = [];
const occ = new Map();
const occKey = (x, z) => `${Math.floor(x / 3)},${Math.floor(z / 3)}`;
const nearTree = (x, z, r) => {
  const gx = Math.floor(x / 3), gz = Math.floor(z / 3), n = Math.ceil(r / 3);
  for (let a = -n; a <= n; a++) for (let b = -n; b <= n; b++) for (const [tx, tz] of occ.get(`${gx + a},${gz + b}`) || []) if (Math.hypot(tx - x, tz - z) < r) return true;
  return false;
};
const addTree = (x, z, kind, scale) => {
  TREES.push(r1(x), r1(z), kind, Math.round(scale * 100));
  const k = occKey(x, z);
  if (!occ.has(k)) occ.set(k, []);
  occ.get(k).push([x, z]);
};
for (const e of els) {
  if (e.type !== 'node' || e.tags?.natural !== 'tree') continue;
  const [x, z] = project(e.lat, e.lon);
  if (!inWorld(x, z, 1) || blocked(x, z)) continue;
  const rnd = G.mulberry32(seedOf(e));
  const lt = e.tags.leaf_type;
  addTree(x, z, lt === 'needleleaved' ? 1 : rnd() < 0.2 ? 3 : 0, 0.85 + rnd() * 0.4);
}
for (const e of els) {
  if (e.type !== 'way' || e.tags?.natural !== 'tree_row') continue;
  const pts = wayPts(e), rnd = G.mulberry32(seedOf(e));
  for (let q = 0; q < pts.length - 1; q++) {
    const L = Math.hypot(pts[q + 1][0] - pts[q][0], pts[q + 1][1] - pts[q][1]);
    for (let d = 0; d < L; d += 8) {
      const x = pts[q][0] + ((pts[q + 1][0] - pts[q][0]) * d) / L, z = pts[q][1] + ((pts[q + 1][1] - pts[q][1]) * d) / L;
      if (inWorld(x, z, 1) && !blocked(x, z) && !nearTree(x, z, 4)) addTree(x, z, 0, 0.8 + rnd() * 0.4);
    }
  }
}
function scatter(poly, spacing, prob, kindFn, scaleFn, clearR, minSep, seed) {
  const rnd = G.mulberry32(seed);
  const bb = G.bboxOf(poly.outer);
  for (let z = Math.max(W.minZ, bb.minZ); z < Math.min(W.maxZ, bb.maxZ); z += spacing)
    for (let x = Math.max(W.minX, bb.minX); x < Math.min(W.maxX, bb.maxX); x += spacing) {
      const px = x + (rnd() - 0.5) * spacing * 0.9, pz = z + (rnd() - 0.5) * spacing * 0.9;
      const r = rnd();
      if (r > prob) continue;
      if (!G.pointInPoly(px, pz, poly) || !clear(px, pz, clearR) || nearTree(px, pz, minSep)) continue;
      addTree(px, pz, kindFn(rnd), scaleFn(rnd));
    }
}
const broadOrConifer = (p) => (rnd) => (rnd() < p ? 1 : rnd() < 0.25 ? 3 : 0);
let seedN = 1;
for (const a of AREAS) {
  if (a.k === 'wood') scatter(a.poly, 6.5, 0.92, broadOrConifer(0.22), (r) => 0.85 + r() * 0.55, 1.5, 4, seedN++);
  else if (a.k === 'wetland') scatter(a.poly, 9, 0.55, (r) => (r() < 0.6 ? 2 : 4), (r) => 0.6 + r() * 0.5, 1, 3, seedN++);
  else if (a.k === 'scrub') scatter(a.poly, 5, 0.8, () => 2, (r) => 0.7 + r() * 0.5, 1, 2.5, seedN++);
  else if (a.k === 'meadow') scatter(a.poly, 18, 0.25, (r) => (r() < 0.5 ? 2 : 4), (r) => 0.7 + r() * 0.4, 2, 5, seedN++);
  else if (a.k === 'grass' || a.k === 'garden') scatter(a.poly, 15, 0.42, broadOrConifer(0.15), (r) => 0.8 + r() * 0.45, 3.5, 8, seedN++);
}
// open lawns all over campus
if (campusPoly) scatter(campusPoly, 15, 0.38, broadOrConifer(0.16), (r) => 0.8 + r() * 0.45, 4.5, 9, 777);
// Westdale and Ainslie Wood: street trees on both sides of residential streets, plus backyards
{
  const rnd = G.mulberry32(4242);
  for (const r of ROADS) {
    if (!['residential', 'tertiary', 'unclassified', 'living_street', 'secondary'].includes(r.t)) continue;
    const pts = roadPts(r);
    for (let q = 0; q < pts.length - 1; q++) {
      const [ax, az] = pts[q], [bx, bz] = pts[q + 1];
      const L = Math.hypot(bx - ax, bz - az);
      if (L < 1) continue;
      const nx = -(bz - az) / L, nz = (bx - ax) / L;
      for (let d = 4 + rnd() * 6; d < L - 3; d += 10 + rnd() * 6) {
        for (const side of [-1, 1]) {
          if (rnd() > 0.7) continue;
          const off = r.w / 2 + 2.3 + rnd() * 1.2;
          const x = ax + ((bx - ax) * d) / L + nx * off * side, z = az + ((bz - az) * d) / L + nz * off * side;
          if (!inWorld(x, z, 1) || !clear(x, z, 1.6) || nearTree(x, z, 6) || onCampus(x, z)) continue;
          addTree(x, z, rnd() < 0.08 ? 1 : rnd() < 0.3 ? 3 : 0, 0.85 + rnd() * 0.5);
        }
      }
    }
  }
  const rnd2 = G.mulberry32(99);
  for (let z = W.minZ + 4; z < W.maxZ - 4; z += 13)
    for (let x = W.minX + 4; x < W.maxX - 4; x += 13) {
      const px = x + (rnd2() - 0.5) * 11, pz = z + (rnd2() - 0.5) * 11;
      if (rnd2() > 0.33 || onCampus(px, pz)) continue;
      if (!clear(px, pz, 3.2) || nearTree(px, pz, 7)) continue;
      addTree(px, pz, rnd2() < 0.12 ? 1 : rnd2() < 0.2 ? 2 : 0, 0.8 + rnd2() * 0.5);
    }
}
// foundation planting: low shrubs along the walls of campus buildings, clear of doors and paths
{
  const rnd = G.mulberry32(5150);
  const doors = ENTRANCES.map((e) => [e[0], e[1]]);
  const nearDoor = (x, z, r) => doors.some(([dx, dz]) => Math.abs(dx - x) < r && Math.abs(dz - z) < r);
  let n = 0;
  for (const rec of BUILDINGS) {
    if (!onCampus(rec.cx, rec.cz) || rec.area < 150) continue;
    const ring = rec.p.outer;
    for (let k = 0; k < ring.length; k++) {
      const a = ring[k], c = ring[(k + 1) % ring.length];
      const dx = c[0] - a[0], dz = c[1] - a[1], L = Math.hypot(dx, dz);
      if (L < 4) continue;
      const nx = dz / L, nz = -dx / L;
      for (let d = 1.6; d < L - 1.6; d += 1.8 + rnd() * 0.9) {
        if (rnd() < 0.3) continue;
        const off = 1.05 + rnd() * 0.35;
        const x = a[0] + (dx * d) / L + nx * off, z = a[1] + (dz * d) / L + nz * off;
        if (!inWorld(x, z, 2) || blocked(x, z) || blocked(x + nx * 0.8, z + nz * 0.8) || nearDoor(x, z, 3.2) || nearTree(x, z, 1.3)) continue;
        addTree(x, z, 2, 0.36 + rnd() * 0.24);
        n++;
      }
    }
  }
  log(`${n} foundation shrubs`);
}
// flower beds either side of the main doors on campus: [x, z, angle (centiradians), length, depth, raised]
{
  const rnd = G.mulberry32(808);
  for (const e of ENTRANCES) {
    const [x, z, nx, nz, kind, bi] = e;
    const rec = BUILDINGS[bi];
    if (kind !== 1 || !onCampus(x, z)) continue;
    const gothic = GOTHIC_STYLE.has(rec.t.name || '');
    for (const side of [-1, 1]) {
      const len = 2.2 + rnd() * 1.2, dep = 0.9 + rnd() * 0.3;
      const along = side * (gothic ? 3.3 : 2.9) + side * len * 0.5;
      const out = (gothic ? 2.2 : 1.4) + dep * 0.5;
      const cx = x - nz * along + nx * out, cz = z + nx * along + nz * out;
      if (blocked(cx, cz) || blocked(cx - nz * len * 0.4, cz + nx * len * 0.4) || blocked(cx + nz * len * 0.4, cz - nx * len * 0.4)) continue;
      PROPS.flowers.push([r1(cx), r1(cz), Math.round(Math.atan2(nx, -nz) * 100), r1(len), r1(dep), gothic ? 1 : 0]);
    }
  }
}
// ---------------------------------------------------------------- campus furniture: planters, benches, bike racks
{
  const bmask = new Uint8Array(MX * MZ);
  for (const rec of [...BUILDINGS, ...PARTS]) G.rasterize([rec.p.outer, ...rec.p.holes], W.minX, W.minZ, 1, MX, MZ, (i, j) => (bmask[j * MX + i] = 1));
  const inBuilding = (x, z, r = 0) => {
    for (const [ox, oz] of [[0, 0], [r, 0], [-r, 0], [0, r], [0, -r], [r * 0.7, r * 0.7], [-r * 0.7, -r * 0.7], [r * 0.7, -r * 0.7], [-r * 0.7, r * 0.7]]) {
      const i = Math.round(x + ox - W.minX), j = Math.round(z + oz - W.minZ);
      if (i < 0 || j < 0 || i >= MX || j >= MZ || bmask[j * MX + i]) return true;
    }
    return false;
  };
  const segs = new Map();
  const cell = (x, z) => `${Math.floor(x / 12)},${Math.floor(z / 12)}`;
  for (const r of ROADS) {
    const pts = roadPts(r);
    for (let q = 0; q < pts.length - 1; q++) {
      const s = { a: pts[q], b: pts[q + 1], hw: r.w / 2 };
      const xs = [s.a[0], s.b[0]], zs = [s.a[1], s.b[1]];
      for (let gx = Math.floor(Math.min(...xs) / 12) - 1; gx <= Math.floor(Math.max(...xs) / 12) + 1; gx++)
        for (let gz = Math.floor(Math.min(...zs) / 12) - 1; gz <= Math.floor(Math.max(...zs) / 12) + 1; gz++) {
          const k = `${gx},${gz}`;
          if (!segs.has(k)) segs.set(k, []);
          segs.get(k).push(s);
        }
    }
  }
  const clearOfWays = (x, z, pad) => {
    for (const s of segs.get(cell(x, z)) || []) if (G.distToSeg(x, z, s.a[0], s.a[1], s.b[0], s.b[1]) < s.hw + pad) return false;
    return true;
  };
  const rnd = G.mulberry32(2718);
  // raised concrete planters with a tree and shrubs, out in the plazas
  const planted = [];
  for (const a of AREAS) {
    if (a.k !== 'plaza' || a.area < 450 || !onCampus(...G.ringCentroid(a.poly.outer))) continue;
    const bb = G.bboxOf(a.poly.outer);
    for (let z = bb.minZ + 6; z < bb.maxZ - 4; z += 13)
      for (let x = bb.minX + 6; x < bb.maxX - 4; x += 13) {
        const r = 2.2 + rnd() * 1.1;
        const px = x + (rnd() - 0.5) * 4, pz = z + (rnd() - 0.5) * 4;
        if (rnd() < 0.35 || !G.pointInPoly(px, pz, a.poly)) continue;
        let inside = true;
        for (let k = 0; k < 8 && inside; k++) inside = G.pointInPoly(px + Math.cos(k * 0.785) * (r + 0.6), pz + Math.sin(k * 0.785) * (r + 0.6), a.poly);
        if (!inside || !clearOfWays(px, pz, r + 1.4) || inBuilding(px, pz, r + 2.5) || planted.some(([qx, qz, qr]) => Math.hypot(qx - px, qz - pz) < qr + r + 5)) continue;
        planted.push([px, pz, r]);
        PROPS.planters.push([r1(px), r1(pz), r1(r)]);
        addTree(px, pz, rnd() < 0.35 ? 1 : rnd() < 0.5 ? 3 : 0, 0.75 + rnd() * 0.3);
        const ns = 3 + Math.floor(rnd() * 3);
        for (let k = 0; k < ns; k++) {
          const ang = (k / ns) * 6.28 + rnd();
          addTree(px + Math.cos(ang) * r * 0.62, pz + Math.sin(ang) * r * 0.62, 2, 0.32 + rnd() * 0.15);
        }
      }
  }
  // benches (and a bin by every other one) along the main campus walks
  const benches = PROPS.bench.map(([x, z]) => [x, z]);
  let nb = 0;
  for (const r of ROADS) {
    if (!['footway', 'pedestrian', 'path', 'cycleway'].includes(r.t) || r.w < 2 || r.m || r.b) continue;
    const pts = roadPts(r);
    let acc = 12 + rnd() * 10, side = rnd() < 0.5 ? 1 : -1;
    for (let q = 0; q < pts.length - 1; q++) {
      const [ax, az] = pts[q], [bx, bz] = pts[q + 1];
      const L = Math.hypot(bx - ax, bz - az);
      if (L < 0.5) continue;
      const nx = -(bz - az) / L, nz = (bx - ax) / L;
      while (acc < L) {
        const off = r.w / 2 + 0.85;
        const x = ax + ((bx - ax) * acc) / L + nx * off * side, z = az + ((bz - az) * acc) / L + nz * off * side;
        if (onCampus(x, z) && !inBuilding(x, z, 1.6) && clearOfWays(x, z, 0.45) && !benches.some(([qx, qz]) => Math.hypot(qx - x, qz - z) < 16) && rnd() < 0.75) {
          PROPS.bench.push([r1(x), r1(z)]);
          benches.push([x, z]);
          if (nb++ % 2 === 0) {
            const tx = (bx - ax) / L, tz = (bz - az) / L;
            const bx2 = x + tx * 1.5, bz2 = z + tz * 1.5;
            if (!inBuilding(bx2, bz2, 0.8)) PROPS.bin.push([r1(bx2), r1(bz2)]);
          }
        }
        side = -side;
        acc += 34 + rnd() * 16;
      }
      acc -= L;
    }
  }
  // bike racks (with bikes) beside the main doors on campus: [x, z, angle of the rack line (centiradians)]
  for (const e of ENTRANCES) {
    const [x, z, nx, nz, kind] = e;
    if (kind !== 1 || !onCampus(x, z)) continue;
    for (const [out, side] of [[4.6, -5.6], [4.6, 5.8], [6.5, -7]]) {
      const rx = x + nx * out - nz * side, rz = z + nz * out + nx * side;
      if (inBuilding(rx, rz, 1.8) || !clearOfWays(rx, rz, 1.2)) continue;
      PROPS.racks.push([r1(rx), r1(rz), Math.round(Math.atan2(nx, -nz) * 100)]);
      break;
    }
  }
  log(`${PROPS.planters.length} plaza planters, ${nb} benches along the walks, ${PROPS.racks.length} bike racks`);
}
log(`${TREES.length / 4} trees, ${PROPS.flowers.length} flower beds`);

// ------------------------------------------------------------------------------------------------ props & POIs
const NODE_PROP = (t) => {
  if (t.highway === 'street_lamp') return 'lamp';
  if (t.amenity === 'bench') return 'bench';
  if (t.leisure === 'picnic_table') return 'picnic';
  if (t.amenity === 'waste_basket' || t.amenity === 'recycling' || t.amenity === 'waste_basket;recycling') return 'bin';
  if (t.amenity === 'bicycle_parking') return 'bikeRack';
  if (t.amenity === 'bicycle_rental') return 'bikeShare';
  if (t.highway === 'bus_stop') return 'busStop';
  if (t.man_made === 'flagpole') return 'flag';
  if (t.amenity === 'post_box') return 'post';
  if (t.tourism === 'artwork' || t.historic === 'monument' || t.historic === 'memorial') return 'art';
  if (t.emergency === 'fire_hydrant') return 'hydrant';
  if (t.tourism === 'information' && t.information === 'board') return 'info';
  return null;
};
for (const e of els) {
  if (e.type !== 'node' || !e.tags) continue;
  const t = e.tags;
  const [x, z] = project(e.lat, e.lon);
  if (!inWorld(x, z, 1)) continue;
  const k = NODE_PROP(t);
  if (k) {
    const rec = [r1(x), r1(z)];
    if (k === 'busStop' || k === 'art' || k === 'bikeShare') rec.push(t.name || '');
    if (k === 'art') rec.push(t.artwork_type || t.historic || '');
    if (k === 'bench' && t.direction) rec.push(num(t.direction));
    PROPS[k].push(rec);
  }
  const poiKind = t.amenity || (t.shop && 'shop') || t.leisure || t.tourism || (t.office && 'office') || t.historic;
  if (t.name && poiKind && !['bicycle_rental', 'bicycle_parking', 'bench', 'waste_basket', 'post_box', 'parking_entrance', 'charging_station', 'car_sharing', 'telephone', 'atm', 'loading_dock', 'vending_machine'].includes(poiKind)) {
    if (t.entrance || t.highway) continue;
    POIS.push({ n: t.name, k: poiKind, x: r1(x), z: r1(z), ...(t.cuisine ? { cu: t.cuisine } : {}), ...(t.artwork_type ? { at: t.artwork_type } : {}) });
  }
}
// extra lamps along streets and campus walkways that OpenStreetMap doesn't have lamps for yet
{
  const lampGrid = new Map();
  const lk = (x, z) => `${Math.floor(x / 20)},${Math.floor(z / 20)}`;
  const addLamp = (x, z) => {
    const k = lk(x, z);
    if (!lampGrid.has(k)) lampGrid.set(k, []);
    lampGrid.get(k).push([x, z]);
  };
  const nearLamp = (x, z, r) => {
    const gx = Math.floor(x / 20), gz = Math.floor(z / 20);
    for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) for (const [px, pz] of lampGrid.get(`${gx + a},${gz + b}`) || []) if (Math.hypot(px - x, pz - z) < r) return true;
    return false;
  };
  for (const [x, z] of PROPS.lamp) addLamp(x, z);
  const rnd = G.mulberry32(31337);
  for (const r of ROADS) {
    const road = r.c >= 4, walk = (r.t === 'footway' && !r.m) || r.t === 'pedestrian' || r.t === 'cycleway';
    if (!road && !walk) continue;
    const spacing = road ? 38 : 26, pts = roadPts(r);
    let acc = spacing * 0.5, side = 1;
    for (let q = 0; q < pts.length - 1; q++) {
      const [ax, az] = pts[q], [bx, bz] = pts[q + 1];
      const L = Math.hypot(bx - ax, bz - az);
      const nx = -(bz - az) / L, nz = (bx - ax) / L;
      while (acc < L) {
        const off = (r.w / 2 + (road ? 1.2 : 0.7)) * side;
        const x = ax + ((bx - ax) * acc) / L + nx * off, z = az + ((bz - az) * acc) / L + nz * off;
        if (inWorld(x, z, 2) && !blocked(x, z) && !nearLamp(x, z, spacing * 0.6) && (walk ? onCampus(x, z) || rnd() < 0.3 : true)) {
          PROPS.lamp.push([r1(x), r1(z)]);
          addLamp(x, z);
        }
        side = road ? -side : side;
        acc += spacing;
      }
      acc -= L;
    }
  }
}
log(`props: ${Object.entries(PROPS).map(([k, v]) => `${k} ${v.length}`).join(', ')}; ${POIS.length} POIs`);

// ------------------------------------------------------------------------------------------------ outer terrain
log('outer terrain…');
const demOut = new DEM(outerRange());
const [ocx, ocz] = outerCenter();
const ON = Math.round((OUTER.halfSize * 2) / OUTER.res) + 1;
const oMinX = Math.round((ocx - OUTER.halfSize) / OUTER.res) * OUTER.res, oMinZ = Math.round((ocz - OUTER.halfSize) / OUTER.res) * OUTER.res;
const HO = new Float32Array(ON * ON);
for (let j = 0; j < ON; j++)
  for (let i = 0; i < ON; i++) {
    const x = oMinX + i * OUTER.res, z = oMinZ + j * OUTER.res;
    const [lat, lon] = unproject(x, z);
    let h = demOut.sample(lat, lon) - ELEV_BASE;
    if (h < LAKE_LEVEL + 0.3) h = LAKE_LEVEL - 2.5;
    // tuck the outer ring under the playable terrain
    if (x > W.minX + 2 && x < W.maxX - 2 && z > W.minZ + 2 && z < W.maxZ - 2) h = Math.min(h, terrainAt(x, z)) - 6;
    HO[j * ON + i] = h;
  }

// ------------------------------------------------------------------------------------------------ write
const outDir = new URL('../public/data/', import.meta.url);
mkdirSync(outDir, { recursive: true });
const toI16 = (A) => {
  const o = new Int16Array(A.length);
  for (let i = 0; i < A.length; i++) o[i] = Math.max(-32767, Math.min(32767, Math.round(A[i] * 100)));
  return o;
};
const i16In = toI16(H), i16Out = toI16(HO);
const bin = Buffer.concat([Buffer.from(i16In.buffer), Buffer.from(i16Out.buffer)]);
writeFileSync(new URL('terrain.bin', outDir), bin);

const world = {
  version: 1,
  origin: ORIGIN,
  elevBase: ELEV_BASE,
  lakeLevel: LAKE_LEVEL,
  bounds: W,
  terrain: {
    inner: { nx: NX, nz: NZ, minX: W.minX, minZ: W.minZ, res: RES, offset: 0 },
    outer: { nx: ON, nz: ON, minX: oMinX, minZ: oMinZ, res: OUTER.res, offset: i16In.byteLength },
  },
  buildings: OUT_BUILDINGS,
  entrances: ENTRANCES,
  roads: ROADS,
  areas: AREAS.map(({ poly, area, ...r }) => r),
  water: WATER.map(({ poly, ...r }) => r),
  streams: STREAMS.map((s) => ({ w: s.w, p: flat(s.p), ...(s.n ? { n: s.n } : {}) })),
  barriers: BARRIERS,
  trees: TREES,
  props: PROPS,
  pois: POIS,
  places: PLACES,
  campus: campusPoly ? flat(campusPoly.outer) : null,
};
const json = JSON.stringify(world);
writeFileSync(new URL('world.json', outDir), json);
log(`wrote world.json (${(json.length / 1e6).toFixed(2)} MB) and terrain.bin (${(bin.length / 1e6).toFixed(2)} MB)`);

if (process.argv.includes('--png')) {
  const { renderMap } = await import('./lib/render-map.mjs');
  renderMap(world, H, new URL('../data-raw/map.png', import.meta.url));
  log('wrote data-raw/map.png');
}
