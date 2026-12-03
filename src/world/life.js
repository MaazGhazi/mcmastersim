import * as THREE from 'three';
import { Character, SKIN } from '../player/character.js';
import { clamp, mulberry32, wrapAngle } from '../util/math.js';

const SHIRTS = ['#7a003c', '#7a003c', '#7a003c', '#fdbf57', '#2e3338', '#ece8df', '#1f3b70', '#2f6b4f', '#b3262d', '#5b4a8a', '#d9772b', '#8fb3c9', '#1b1b1d', '#c7a98a', '#9a2f4e', '#4a6b8a'];
const PANTS = ['#2e3338', '#1f2a44', '#3a3a3a', '#5b4a3a', '#20232a', '#6b7a8a', '#c7b59a', '#2b3f66'];
const SHOES = ['#ece8df', '#ece8df', '#1b1b1d', '#7a003c', '#c7a98a', '#5c5c60', '#b3262d'];
const PACKS = ['#2e3338', '#1f3b70', '#7a003c', '#1b1b1d', '#5b4a3a', '#2f6b4f'];

/** A random student outfit. */
export function randomLook(rnd) {
  const pick = (a) => a[Math.floor(rnd() * a.length) % a.length];
  const r = rnd();
  const top = r < 0.42 ? 'hoodie' : r < 0.78 ? 'tee' : r < 0.96 ? 'jacket' : 'coveralls';
  return {
    skin: Math.floor(rnd() * SKIN.length),
    hair: pick(['short', 'short', 'buzz', 'long', 'long', 'bun', 'curly', 'ponytail', 'none']),
    hairCol: Math.floor(rnd() * 7),
    top,
    topCol: top === 'coveralls' ? '#b3262d' : pick(SHIRTS),
    pants: pick(PANTS),
    shoes: pick(SHOES),
    backpack: rnd() < 0.62,
    backpackCol: pick(PACKS),
    glasses: rnd() < 0.22,
    toque: rnd() < 0.08,
    toqueCol: pick(SHIRTS),
    headphones: rnd() < 0.14,
  };
}

export class Life {
  constructor(world, opts = {}) {
    this.world = world;
    this.group = new THREE.Group();
    this.group.name = 'life';
    this.max = opts.walkers ?? 40;
    this.rnd = mulberry32(1234);
    this.buildPaths();
    // a fixed cast of students, each with their own outfit, recycled as walkers come and go
    this.cast = [];
    const lookRnd = mulberry32(2024);
    for (let i = 0; i < this.max; i++) {
      const c = new Character(randomLook(lookRnd), { bike: false, detail: 0.7 });
      c.root.visible = false;
      c.scale = 0.93 + lookRnd() * 0.12;
      c.root.scale.setScalar(c.scale);
      this.group.add(c.root);
      this.cast.push(c);
    }
    this.walkers = [];
    this.frame = 0;
    this.m = new THREE.Matrix4();
    this.m2 = new THREE.Matrix4();
    this.q = new THREE.Quaternion();
    this.v = new THREE.Vector3();
    this.s = new THREE.Vector3(1, 1, 1);
    this.e = new THREE.Euler();
    this.c = new THREE.Color();
    this.buildGeese();
  }

  // ---------------------------------------------------------------- walkways
  buildPaths() {
    const ways = [];
    for (const r of this.world.data.roads) {
      if (r.c > 2 || r.m === 3 || r.t === 'steps') continue;
      const p = r.p, cum = [0];
      for (let i = 2; i < p.length; i += 2) cum.push(cum[cum.length - 1] + Math.hypot(p[i] - p[i - 2], p[i + 1] - p[i - 1]));
      if (cum[cum.length - 1] < 6) continue;
      ways.push({ p, cum, len: cum[cum.length - 1], w: r.w });
    }
    this.ways = ways;
    this.vgrid = new Map();
    ways.forEach((w, wi) => {
      for (let i = 0; i < w.p.length; i += 2) {
        const k = `${Math.floor(w.p[i] / 6)},${Math.floor(w.p[i + 1] / 6)}`;
        let a = this.vgrid.get(k);
        if (!a) this.vgrid.set(k, (a = []));
        a.push([wi, i / 2]);
      }
    });
  }

  nearbyVertices(x, z, r) {
    const out = [];
    const gi = Math.floor(x / 6), gj = Math.floor(z / 6);
    for (let a = -1; a <= 1; a++)
      for (let b = -1; b <= 1; b++)
        for (const [wi, vi] of this.vgrid.get(`${gi + a},${gj + b}`) || []) {
          const w = this.ways[wi];
          if (Math.hypot(w.p[vi * 2] - x, w.p[vi * 2 + 1] - z) < r) out.push([wi, vi]);
        }
    return out;
  }

  spawnWalker(px, pz, minR, maxR) {
    for (let tries = 0; tries < 30; tries++) {
      const wi = Math.floor(this.rnd() * this.ways.length), w = this.ways[wi];
      const vi = Math.floor(this.rnd() * (w.p.length / 2));
      const x = w.p[vi * 2], z = w.p[vi * 2 + 1], d = Math.hypot(x - px, z - pz);
      if (d < minR || d > maxR) continue;
      const rnd = this.rnd;
      return {
        way: wi,
        s: w.cum[vi],
        dir: rnd() < 0.5 ? 1 : -1,
        speed: 1.15 + rnd() * 0.5,
        offset: (rnd() - 0.5) * Math.min(1.4, w.w * 0.6),
        phase: rnd() * 10,
        x, z, y: 0, heading: 0, pause: 0,
      };
    }
    return null;
  }

  stepWalker(n, dt) {
    let w = this.ways[n.way];
    if (n.pause > 0) {
      n.pause -= dt;
      return;
    }
    n.s += n.dir * n.speed * dt;
    if (n.s < 0 || n.s > w.len) {
      // at the end of this walkway: hop onto a connecting one, or turn back
      const endV = n.s < 0 ? 0 : w.p.length / 2 - 1;
      const ex = w.p[endV * 2], ez = w.p[endV * 2 + 1];
      const opts = this.nearbyVertices(ex, ez, 2.5).filter(([wi]) => wi !== n.way);
      if (opts.length && this.rnd() < 0.92) {
        const [wi, vi] = opts[Math.floor(this.rnd() * opts.length)];
        const nw = this.ways[wi];
        n.way = wi;
        n.s = nw.cum[vi];
        n.dir = vi === 0 ? 1 : vi === nw.p.length / 2 - 1 ? -1 : this.rnd() < 0.5 ? 1 : -1;
        w = nw;
      } else {
        n.dir *= -1;
        n.s = clamp(n.s, 0, w.len);
        if (this.rnd() < 0.3) n.pause = 1 + this.rnd() * 3;
      }
    }
    // position along the polyline
    const s = clamp(n.s, 0, w.len);
    let i = 0;
    while (i < w.cum.length - 2 && w.cum[i + 1] < s) i++;
    const t = (s - w.cum[i]) / Math.max(1e-6, w.cum[i + 1] - w.cum[i]);
    const ax = w.p[i * 2], az = w.p[i * 2 + 1], bx = w.p[i * 2 + 2], bz = w.p[i * 2 + 3];
    const dx = bx - ax, dz = bz - az, l = Math.hypot(dx, dz) || 1;
    const nx = -dz / l, nz = dx / l;
    const off = n.offset * n.dir;
    n.x = ax + dx * t + nx * off;
    n.z = az + dz * t + nz * off;
    const want = Math.atan2(dx * n.dir, dz * n.dir);
    if (dt === 0) n.heading = want;
    else n.heading += wrapAngle(want - n.heading) * Math.min(1, dt * 6);
    n.y = this.world.groundHeight(n.x, n.z, n.y + 1);
  }

  update(dt, player, night, camera) {
    const px = player.pos.x, pz = player.pos.z;
    const target = Math.round(this.max * (night > 0.6 ? 0.3 : 1));
    // recycle walkers that wandered off, top up the crowd out of sight
    this.walkers = this.walkers.filter((n) => {
      const keep = Math.hypot(n.x - px, n.z - pz) < 230;
      if (!keep) n.char.root.visible = false;
      return keep;
    });
    let guard = 0;
    while (this.walkers.length < target && guard++ < 4) {
      const free = this.cast.find((c) => !this.walkers.some((w) => w.char === c));
      if (!free) break;
      const n = this.spawnWalker(px, pz, this.walkers.length < target * 0.5 && !this.seeded ? 8 : 90, 190);
      if (!n) break;
      n.char = free;
      this.stepWalker(n, 0);
      this.walkers.push(n);
    }
    for (const c of this.cast) if (!this.walkers.some((w) => w.char === c)) c.root.visible = false;
    if (this.walkers.length >= target) this.seeded = true;

    this.frame++;
    for (const n of this.walkers) {
      // step aside for the player
      const dpx = n.x - px, dpz = n.z - pz, dp = Math.hypot(dpx, dpz);
      if (dp < 1.2 && player.mode !== 'swim') {
        n.offset = clamp(n.offset + Math.sign(n.offset || 1) * dt * 2, -1.6, 1.6);
        if (dp < 0.65) n.pause = 0.3;
      }
      this.stepWalker(n, dt);
      const c = n.char;
      const dc = Math.hypot(n.x - camera.position.x, n.z - camera.position.z);
      c.root.visible = dc < 110;
      c.mesh.castShadow = dc < 40;
      if (!c.root.visible) continue;
      c.root.position.set(n.x, n.y, n.z);
      c.root.rotation.y = n.heading;
      // full-rate animation up close, every third frame further away
      const every = dc < 90 ? 1 : 3;
      n.acc = (n.acc || 0) + dt;
      if (this.frame % every === 0) {
        c.animate(n.acc, { speed: n.pause > 0 ? 0 : n.speed / c.scale, mode: 'walk' });
        n.acc = 0;
      }
    }
    this.updateGeese(dt, player);
  }

  /** Push the player out of walkers' personal space. */
  collide(pos) {
    for (const n of this.walkers) {
      const dx = pos.x - n.x, dz = pos.z - n.z, d = Math.hypot(dx, dz);
      if (d < 0.6 && d > 1e-4) {
        pos.x = n.x + (dx / d) * 0.6;
        pos.z = n.z + (dz / d) * 0.6;
      }
    }
  }

  // ---------------------------------------------------------------- Canada geese
  buildGeese() {
    const W = this.world;
    const spots = [];
    // lawns near the water and the big campus fields
    for (const a of W.data.areas) {
      if (!['grass', 'pitch', 'meadow'].includes(a.k)) continue;
      let cx = 0, cz = 0, n = a.o.length / 2;
      for (let i = 0; i < a.o.length; i += 2) (cx += a.o[i]), (cz += a.o[i + 1]);
      cx /= n;
      cz /= n;
      const area = Math.abs(polyArea(a.o));
      if (area < 1500) continue;
      const nearWater = W.hf.sample(cx, cz) - W.lakeLevel < 12;
      spots.push({ x: cx, z: cz, score: area * (nearWater ? 3 : 1) });
    }
    spots.sort((a, b) => b.score - a.score);
    const rnd = mulberry32(77);
    this.geese = [];
    for (const sp of spots.slice(0, 7)) {
      const flock = 3 + Math.floor(rnd() * 4);
      for (let i = 0; i < flock; i++) {
        const x = sp.x + (rnd() - 0.5) * 14, z = sp.z + (rnd() - 0.5) * 14;
        if (W.buildingAt(x, z, 1) || W.waterDepth(x, z) > 0.2) continue;
        this.geese.push({ x, z, y: W.hf.sample(x, z), heading: rnd() * 6.28, home: [sp.x, sp.z], tx: x, tz: z, wait: rnd() * 4, peck: 0, phase: rnd() * 9, flee: 0 });
      }
    }
    const body = new THREE.MeshStandardMaterial({ color: 0x8a7a68, roughness: 0.9 });
    const black = new THREE.MeshStandardMaterial({ color: 0x1c1c1c, roughness: 0.8 });
    const white = new THREE.MeshStandardMaterial({ color: 0xefece6, roughness: 0.8 });
    const n = Math.max(1, this.geese.length);
    const mk = (geo, mat) => {
      const im = new THREE.InstancedMesh(geo, mat, n);
      im.castShadow = true;
      im.frustumCulled = false;
      im.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      this.group.add(im);
      return im;
    };
    this.gParts = {
      body: mk(new THREE.SphereGeometry(1, 10, 8).scale(0.2, 0.17, 0.36).translate(0, 0.38, 0), body),
      chest: mk(new THREE.SphereGeometry(1, 8, 6).scale(0.16, 0.13, 0.16).translate(0, 0.38, 0.22), body),
      tail: mk(new THREE.SphereGeometry(1, 6, 4).scale(0.1, 0.06, 0.12).translate(0, 0.42, -0.35), white),
      neck: mk(new THREE.CylinderGeometry(0.045, 0.06, 0.42, 6).translate(0, 0.21, 0), black),
      head: mk(new THREE.SphereGeometry(0.075, 8, 6).scale(0.9, 0.95, 1.3), black),
      cheek: mk(new THREE.SphereGeometry(0.06, 6, 4).scale(0.95, 0.7, 1.0), white),
      legs: mk(new THREE.BoxGeometry(0.16, 0.3, 0.03).translate(0, 0.15, 0.02), black),
    };
  }

  updateGeese(dt, player) {
    const G = this.geese, P = this.gParts, W = this.world;
    if (!G || !G.length) return;
    const m = this.m, q = this.q, v = this.v, s = this.s, m2 = this.m2;
    G.forEach((g, i) => {
      const dx = g.x - player.pos.x, dz = g.z - player.pos.z, d = Math.hypot(dx, dz);
      let speed = 0;
      if (d < 4.5 && player.mode !== 'sit') {
        // they don't like you
        g.flee = 1.5;
        g.tx = g.x + (dx / (d || 1)) * 6;
        g.tz = g.z + (dz / (d || 1)) * 6;
      }
      if (g.flee > 0) g.flee -= dt;
      const tdx = g.tx - g.x, tdz = g.tz - g.z, td = Math.hypot(tdx, tdz);
      if (td > 0.3) {
        speed = g.flee > 0 ? 2.6 : 0.5;
        g.heading += wrapAngle(Math.atan2(tdx, tdz) - g.heading) * Math.min(1, dt * (g.flee > 0 ? 8 : 3));
        const nx = g.x + Math.sin(g.heading) * speed * dt, nz = g.z + Math.cos(g.heading) * speed * dt;
        if (!W.buildingAt(nx, nz, 0.4) && W.waterDepth(nx, nz) < 0.3) (g.x = nx), (g.z = nz);
        else (g.tx = g.x), (g.tz = g.z);
      } else if ((g.wait -= dt) < 0) {
        g.wait = 2 + Math.random() * 6;
        g.tx = g.home[0] + (Math.random() - 0.5) * 20;
        g.tz = g.home[1] + (Math.random() - 0.5) * 20;
      }
      if (speed === 0 && Math.random() < dt * 0.4) g.peck = 1.2;
      g.peck = Math.max(0, g.peck - dt);
      g.phase += dt * (speed > 0 ? 7 + speed * 3 : 0);
      g.y = W.hf.sample(g.x, g.z);
      const waddle = speed > 0 ? Math.sin(g.phase) * 0.12 : 0;
      q.setFromEuler(this.e.set(0, g.heading, waddle));
      const root = m.compose(v.set(g.x, g.y, g.z), q, s.set(1, 1, 1));
      for (const k of ['body', 'chest', 'tail', 'legs']) P[k].setMatrixAt(i, root);
      // neck: upright, or bent down when pecking
      const bend = g.peck > 0 ? 1.7 * Math.sin(Math.min(1, g.peck) * Math.PI) : g.flee > 0 ? -0.25 : 0;
      m2.makeRotationX(bend);
      m2.setPosition(0, 0.48, 0.24);
      m2.premultiply(root);
      P.neck.setMatrixAt(i, m2);
      const hx = 0, hy = 0.48 + Math.cos(bend) * 0.42, hz = 0.24 + Math.sin(bend) * 0.42;
      m2.makeRotationX(bend * 0.5);
      m2.setPosition(hx, hy, hz + 0.03);
      m2.premultiply(root);
      P.head.setMatrixAt(i, m2);
      m2.makeRotationX(bend * 0.5);
      m2.setPosition(hx, hy - 0.03, hz - 0.01);
      m2.premultiply(root);
      P.cheek.setMatrixAt(i, m2);
    });
    for (const im of Object.values(P)) im.instanceMatrix.needsUpdate = true;
  }
}

const Y = new THREE.Vector3(0, 1, 0);
function polyArea(r) {
  let a = 0;
  for (let i = 0, j = r.length - 2; i < r.length; j = i, i += 2) a += r[j] * r[i + 1] - r[i] * r[j + 1];
  return a / 2;
}
