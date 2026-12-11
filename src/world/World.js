import * as THREE from 'three';
import { distToSeg, flatBBox, pointInFlatRing } from '../util/math.js';
import { buildArchitecture } from './architecture.js';
import { buildAreas } from './areas.js';
import { buildBuildings, inPassage } from './buildings.js';
import { buildCars } from './cars.js';
import { buildGardens } from './gardens.js';
import { paintGround } from './groundTexture.js';
import { buildLandmarks } from './landmarks.js';
import { Heightfield } from './heightfield.js';
import { buildProps } from './props.js';
import { buildRoads } from './roads.js';
import { addShelbys, buildShelbys } from './shelbys.js';
import { addConcert } from './concert.js';
import { buildSigns } from './signs.js';
import { buildTransit } from './transit.js';
import { addPlaces, buildPlaces } from './places.js';
import { buildOuterTerrain, buildTerrain } from './terrain.js';
import { buildTrees } from './trees.js';
import { buildWater, heightTexture } from './water.js';

async function fetchWithProgress(url, onBytes) {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`${url}: HTTP ${res.status}`);
  const total = +res.headers.get('content-length') || 0;
  if (!res.body || !total) {
    const b = await res.arrayBuffer();
    onBytes(b.byteLength, b.byteLength);
    return b;
  }
  const reader = res.body.getReader();
  const chunks = [];
  let got = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    chunks.push(value);
    got += value.length;
    onBytes(got, Math.max(total, got));
  }
  const out = new Uint8Array(got);
  let o = 0;
  for (const c of chunks) out.set(c, o), (o += c.length);
  return out.buffer;
}

export async function loadWorldData(onProgress = () => {}) {
  const prog = [0, 0];
  const tot = [1.4e6, 0.95e6];
  const tick = () => onProgress(Math.min(1, (prog[0] + prog[1]) / (tot[0] + tot[1])));
  const [json, bin] = await Promise.all([
    fetchWithProgress('data/world.json', (g, t) => ((prog[0] = g), (tot[0] = t), tick())),
    fetchWithProgress('data/terrain.bin', (g, t) => ((prog[1] = g), (tot[1] = t), tick())),
  ]);
  return { data: JSON.parse(new TextDecoder().decode(json)), terrain: bin };
}

const nextFrame = () => new Promise((r) => requestAnimationFrame(() => r()));

export class World {
  /** step(label, fraction) is awaited between build phases so the loading screen can breathe. */
  static async create({ data, terrain }, opts = {}, step = async () => {}) {
    const w = new World();
    w.data = data;
    w.opts = opts;
    w.group = new THREE.Group();
    w.group.name = 'world';
    w.lakeLevel = data.lakeLevel;
    w.bounds = data.bounds;

    const ti = data.terrain.inner, to = data.terrain.outer;
    w.hf = new Heightfield(ti, new Int16Array(terrain, ti.offset, ti.nx * ti.nz));
    addPlaces(data);
    addShelbys(data);
    addConcert(data);
    await step('Surveying the terrain', 0.05);
    w.ground = paintGround(data, opts.groundSize || 4096);
    if (opts.anisotropy) w.ground.texture.anisotropy = opts.anisotropy;
    await step('Planting lawns', 0.15);
    const t = buildTerrain(w.hf, w.ground);
    w.terrainMaterial = t.material;
    w.terrainLod = t.updateLod;
    w.group.add(t.group);
    w.group.add(buildAreas(data, w.hf).group);
    const outer = buildOuterTerrain(to, new Int16Array(terrain, to.offset, to.nx * to.nz), data.lakeLevel);
    w.group.add(outer.mesh);
    await step('Paving paths', 0.3);
    const roads = buildRoads(data, w.hf);
    w.decks = roads.decks;
    w.group.add(roads.group);
    await step('Raising buildings', 0.45);
    const b = buildBuildings(data, w.hf);
    w.buildings = b.info;
    w.colliders = b.colliders;
    w.buildingMaterial = b.material;
    w.group.add(b.group);
    // doorways, and stairs you can walk up (their ramps join the bridge decks for ground height)
    w.group.add(buildArchitecture(data, w.hf, b.info, w.decks).group);
    await step('Filling Cootes Paradise', 0.65);
    w.hTex = heightTexture(w.hf);
    const water = buildWater(data, w.hf, to, w.hTex);
    w.group.add(water.group);
    await step('Growing 25,000 trees', 0.75);
    w.trees = buildTrees(data, w.hf, opts.season || 0);
    w.group.add(w.trees.group);
    await step('Setting out benches and lamps', 0.9);
    w.props = buildProps(data, w.hf, w);
    w.group.add(w.props.group);
    w.gardens = buildGardens(data, w.hf);
    w.gardens.setSeason(opts.season || 0);
    w.group.add(w.gardens.group);
    await step('Parking the cars', 0.95);
    const cars = buildCars(data, w.hf, w);
    w.carColliders = cars.colliders;
    w.group.add(cars.group);
    w.group.add(buildLandmarks(w).group);
    w.group.add(buildPlaces(w).group);
    w.group.add(buildShelbys(w).group);
    w.group.add((await buildSigns(w)).group);
    w.transit = buildTransit(data, w.hf, w);
    w.group.add(w.transit.group);

    // named places, smallest first so the most specific one wins
    w.places = data.places.filter((p) => p.o).map((p) => ({ ...p, bb: flatBBox(p.o) })).sort((a, b) => a.a - b.a);
    w.neighbourhoods = data.places.filter((p) => !p.o);
    w.named = w.buildings.filter((b) => b.name);
    w.roadNames = data.roads.filter((r) => r.n && r.c >= 4);
    await step('Opening the doors', 1);
    return w;
  }

  /** Height of whatever you would stand on: terrain, or a bridge deck if you're on/above one. */
  groundHeight(x, z, yRef = Infinity) {
    let h = this.hf.sample(x, z);
    this.decks.query(x - 1, z - 1, x + 1, z + 1, (s) => {
      const dx = s.bx - s.ax, dz = s.bz - s.az, l2 = dx * dx + dz * dz;
      let t = l2 > 0 ? ((x - s.ax) * dx + (z - s.az) * dz) / l2 : 0;
      if (t < -0.02 || t > 1.02) return;
      t = Math.max(0, Math.min(1, t));
      const d = Math.hypot(x - (s.ax + t * dx), z - (s.az + t * dz));
      if (d > s.hw) return;
      const y = s.ay + (s.by - s.ay) * t + (s.o ?? 0.35);
      if (y > h && yRef > y - 1.4) h = y;
    });
    return h;
  }

  /** Water depth at a point (0 when dry). */
  waterDepth(x, z) {
    const g = this.hf.sample(x, z);
    const d = this.lakeLevel - g;
    return d > 0 ? d : 0;
  }

  /**
   * Pushes a standing circle (feet at pos.y, given height) out of building walls and tree trunks.
   * Returns true if it touched something.
   */
  collide(pos, radius, height = 1.8) {
    let hit = false;
    const r = radius;
    const inside = new Set();
    for (let iter = 0; iter < 3; iter++) {
      let moved = false;
      this.colliders.query(pos.x - r - 0.5, pos.z - r - 0.5, pos.x + r + 0.5, pos.z + r + 0.5, (s) => {
        if (pos.y + height < s.y0 || pos.y > s.y1 - 0.2) return;
        const dx = s.bx - s.ax, dz = s.bz - s.az, l2 = dx * dx + dz * dz;
        let t = l2 > 0 ? ((pos.x - s.ax) * dx + (pos.z - s.az) * dz) / l2 : 0;
        t = Math.max(0, Math.min(1, t));
        const cx = s.ax + t * dx, cz = s.az + t * dz;
        let ox = pos.x - cx, oz = pos.z - cz;
        const d = Math.hypot(ox, oz);
        if (d < r) {
          if (d < 1e-6) {
            const l = Math.sqrt(l2) || 1;
            ox = dz / l;
            oz = -dx / l;
          } else {
            ox /= d;
            oz /= d;
          }
          pos.x = cx + ox * r;
          pos.z = cz + oz * r;
          moved = hit = true;
        }
        inside.add(s.b);
      });
      // parked cars push you around too (but don't block the camera)
      this.carColliders?.query(pos.x - r - 0.5, pos.z - r - 0.5, pos.x + r + 0.5, pos.z + r + 0.5, (s) => {
        if (pos.y + height < s.y0 || pos.y > s.y1 - 0.2) return;
        const dx = s.bx - s.ax, dz = s.bz - s.az, l2 = dx * dx + dz * dz;
        const t = l2 > 0 ? Math.max(0, Math.min(1, ((pos.x - s.ax) * dx + (pos.z - s.az) * dz) / l2)) : 0;
        const cx = s.ax + t * dx, cz = s.az + t * dz;
        const ox = pos.x - cx, oz = pos.z - cz, d = Math.hypot(ox, oz);
        if (d < r && d > 1e-6) {
          pos.x = cx + (ox / d) * r;
          pos.z = cz + (oz / d) * r;
          moved = hit = true;
        }
      });
      this.trees.forEachNear(pos.x, pos.z, 2, (tx, tz, tr) => {
        const ox = pos.x - tx, oz = pos.z - tz, d = Math.hypot(ox, oz), m = r + tr;
        if (d < m && d > 1e-6) {
          pos.x = tx + (ox / d) * m;
          pos.z = tz + (oz / d) * m;
          moved = hit = true;
        }
      });
      if (!moved) break;
    }
    // if we somehow ended up inside a footprint (teleport, fast fall), step out through the nearest wall
    for (const bi of inside) {
      const b = this.buildings[bi];
      if (!b || pos.y > b.top - 0.2) continue;
      if (!pointInFlatRing(pos.x, pos.z, b.o) || (b.ho && b.ho.some((h) => pointInFlatRing(pos.x, pos.z, h)))) continue;
      if (inPassage(b, pos.x, pos.z)) continue; // walking through an archway
      this.ejectFrom(b, pos, r);
      hit = true;
    }
    return hit;
  }

  ejectFrom(b, pos, r = 0.4) {
    let best = Infinity, bx = 0, bz = 0;
    const o = b.o;
    for (let i = 0; i < o.length; i += 2) {
      const j = (i + 2) % o.length;
      const ax = o[i], az = o[i + 1], cx = o[j], cz = o[j + 1];
      const dx = cx - ax, dz = cz - az, l2 = dx * dx + dz * dz;
      let t = l2 > 0 ? ((pos.x - ax) * dx + (pos.z - az) * dz) / l2 : 0;
      t = Math.max(0, Math.min(1, t));
      const px = ax + t * dx, pz = az + t * dz, d = Math.hypot(pos.x - px, pos.z - pz);
      if (d < best) {
        const l = Math.sqrt(l2) || 1;
        best = d;
        bx = px + (dz / l) * (r + 0.05);
        bz = pz + (-dx / l) * (r + 0.05);
      }
    }
    pos.x = bx;
    pos.z = bz;
  }

  /** Is there a building between a and b (camera occlusion)? Returns the clear fraction along a→b. */
  rayClear(a, b, pad = 0.35, skip = null) {
    let best = 1;
    const minX = Math.min(a.x, b.x) - 1, maxX = Math.max(a.x, b.x) + 1, minZ = Math.min(a.z, b.z) - 1, maxZ = Math.max(a.z, b.z) + 1;
    const rx = b.x - a.x, rz = b.z - a.z;
    this.colliders.query(minX, minZ, maxX, maxZ, (s) => {
      if (skip && this.buildings[s.b] === skip) return;
      const sx = s.bx - s.ax, sz = s.bz - s.az;
      const den = rx * sz - rz * sx;
      if (Math.abs(den) < 1e-9) return;
      const qx = s.ax - a.x, qz = s.az - a.z;
      const t = (qx * sz - qz * sx) / den, u = (qx * rz - qz * rx) / den;
      if (t < 0 || t > 1 || u < 0 || u > 1) return;
      const y = a.y + (b.y - a.y) * t;
      if (y < s.y0 || y > s.y1) return;
      const len = Math.hypot(rx, rz) || 1;
      best = Math.min(best, Math.max(0, t - pad / len));
    });
    return best;
  }

  buildingAt(x, z, margin = 0) {
    let found = null;
    this.colliders.query(x - margin - 1, z - margin - 1, x + margin + 1, z + margin + 1, (s) => {
      const b = this.buildings[s.b];
      if (found === b) return;
      if (pointInFlatRing(x, z, b.o)) found = b;
      else if (margin > 0 && distToSeg(x, z, s.ax, s.az, s.bx, s.bz) < margin && !found) found = b;
    });
    return found;
  }

  /** Human-readable "where am I": nearby named building, else the smallest named area, else a street. */
  describe(x, z) {
    const b = this.buildingAt(x, z, 6);
    if (b && b.name) return { title: b.name, sub: b.code || '', kind: 'building', ref: b };
    for (const p of this.places) {
      if (x < p.bb.minX || x > p.bb.maxX || z < p.bb.minZ || z > p.bb.maxZ) continue;
      if (pointInFlatRing(x, z, p.o)) return { title: p.n, sub: '', kind: p.k, ref: p };
    }
    let best = null, bd = 14;
    for (const r of this.roadNames) {
      const pp = r.p;
      for (let i = 0; i + 3 < pp.length; i += 2) {
        if (Math.abs(pp[i] - x) > 80 && Math.abs(pp[i + 2] - x) > 80) continue;
        const d = distToSeg(x, z, pp[i], pp[i + 1], pp[i + 2], pp[i + 3]);
        if (d < bd) (bd = d), (best = r);
      }
    }
    if (best) return { title: best.n, sub: '', kind: 'street' };
    let nb = null, nd = Infinity;
    for (const p of this.neighbourhoods) {
      const d = Math.hypot(p.x - x, p.z - z);
      if (d < nd) (nd = d), (nb = p);
    }
    return { title: nb && nd < 900 ? nb.n : 'Hamilton', sub: '', kind: 'area' };
  }

  update(dt, focus, camPos) {
    this.trees.update(focus.x, focus.z);
    this.props.update?.(dt, focus);
    this.transit?.update?.(dt, focus);
    if (camPos) {
      this.terrainLod(camPos);
      this.trees.updateFar(camPos);
    }
  }
}
