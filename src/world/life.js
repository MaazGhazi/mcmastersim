import * as THREE from 'three';
import { Character, SKIN } from '../player/character.js';
import { clamp, mulberry32, wrapAngle } from '../util/math.js';
import { bubble, freeSprite } from '../game/multiplayer.js';
import { GREET, GROUP_TALK, LINE_TALK, PASS_BY } from '../data/chatter.js';

const pickOf = (a) => a[Math.floor(Math.random() * a.length)];
const HANG_CAST = 12, HANG_NEAR = 95, HANG_FAR = 130;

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
    this.rush = 1;
    this.frame = 0;
    this.m = new THREE.Matrix4();
    this.m2 = new THREE.Matrix4();
    this.q = new THREE.Quaternion();
    this.v = new THREE.Vector3();
    this.s = new THREE.Vector3(1, 1, 1);
    this.e = new THREE.Euler();
    this.c = new THREE.Color();
    this.bubbles = [];
    this.buildGeese();
    this.buildHangouts();
  }

  /** A speech bubble over a student's head for a few seconds. */
  say(char, text, secs = 4.5) {
    for (const b of this.bubbles) if (b.char === char) (freeSprite(b.sprite), (b.t = 0));
    const s = bubble(text);
    s.position.y /= char.scale || 1;
    char.root.add(s);
    this.bubbles.push({ char, sprite: s, t: secs });
  }

  stepBubbles(dt) {
    this.bubbles = this.bubbles.filter((b) => {
      if ((b.t -= dt) > 0 && b.char.root.visible) return true;
      freeSprite(b.sprite);
      return false;
    });
  }

  // ---------------------------------------------------------------- people hanging out
  /** Spots where a few students stand around talking (outside entrances), and the line at the Willy Dog cart. */
  buildHangouts() {
    const W = this.world, spots = [];
    const clear = (x, z) => !W.buildingAt(x, z, 1.4) && W.waterDepth(x, z) <= 0;
    (W.data.entrances || []).forEach((e, i) => {
      const [x, z, nx, nz] = e;
      // only some entrances get a group, always the same ones
      if (mulberry32(i * 7919 + 3)() > 0.55) return;
      for (const d of [4.5, -4.5]) {
        const cx = x + nx * d, cz = z + nz * d;
        if (clear(cx, cz) && clear(cx + 1, cz) && clear(cx - 1, cz) && clear(cx, cz + 1) && clear(cx, cz - 1)) return void spots.push({ kind: 'circle', x: cx, z: cz, seed: i + 1 });
      }
    });
    const wd = (W.data.pois || []).find((p) => p.n === 'Willy Dog');
    if (wd) {
      // the line runs away from the cart, whichever way is open
      for (const a of [0, Math.PI / 2, Math.PI, -Math.PI / 2]) {
        const dx = Math.sin(a), dz = Math.cos(a);
        if ([1.6, 2.5, 3.4, 4.3].every((s) => clear(wd.x + dx * s, wd.z + dz * s))) {
          spots.push({ kind: 'line', x: wd.x, z: wd.z, dx, dz, seed: 999 });
          break;
        }
      }
    }
    this.spots = spots;
    this.groups = [];
    this.hcast = [];
    const lookRnd = mulberry32(31337);
    for (let i = 0; i < HANG_CAST; i++) {
      const c = new Character(randomLook(lookRnd), { bike: false, detail: 0.7 });
      c.root.visible = false;
      c.scale = 0.93 + lookRnd() * 0.12;
      c.root.scale.setScalar(c.scale);
      this.group.add(c.root);
      this.hcast.push(c);
    }
    this.hangT = 0;
  }

  /** Fill the nearest spots with people (fewer at night), and let groups far behind go. */
  placeHangouts(px, pz, night, camera) {
    const want = night > 0.6 ? 1 : 4;
    const nearest = this.spots
      .map((s) => ({ s, d: Math.hypot(s.x - px, s.z - pz) }))
      .filter((o) => o.d < HANG_NEAR)
      .sort((a, b) => a.d - b.d)
      .slice(0, want)
      .map((o) => o.s);
    // keep the groups at the nearest spots; any other group stays only while it's close enough to see it vanish
    this.groups = this.groups.filter((g) => {
      const seen = Math.hypot(g.spot.x - camera.position.x, g.spot.z - camera.position.z) < 70 && Math.hypot(g.spot.x - px, g.spot.z - pz) < HANG_FAR;
      if (nearest.includes(g.spot) || seen) return true;
      for (const m of g.members) m.char.root.visible = false;
      return false;
    });
    for (const s of nearest) {
      if (this.groups.some((g) => g.spot === s)) continue;
      const free = this.hcast.filter((c) => !this.groups.some((g) => g.members.some((m) => m.char === c)));
      const rnd = mulberry32(s.seed * 131);
      const n = Math.min(free.length, s.kind === 'line' ? 3 + Math.floor(rnd() * 2) : 2 + Math.floor(rnd() * 3));
      if (n < 2) break;
      const members = [];
      for (let k = 0; k < n; k++) {
        let x, z, heading;
        if (s.kind === 'line') {
          const d = 1.6 + k * 0.9;
          x = s.x + s.dx * d + (rnd() - 0.5) * 0.15;
          z = s.z + s.dz * d + (rnd() - 0.5) * 0.15;
          heading = Math.atan2(-s.dx, -s.dz);
        } else {
          const a = rnd() * 0.5 + (k / n) * Math.PI * 2, r = 0.7 + n * 0.08;
          x = s.x + Math.sin(a) * r;
          z = s.z + Math.cos(a) * r;
          heading = Math.atan2(s.x - x, s.z - z) + (rnd() - 0.5) * 0.3;
        }
        const char = free[k];
        char.root.position.set(x, this.world.groundHeight(x, z), z);
        char.root.rotation.y = heading;
        members.push({ char, x, z, heading, base: heading, t: rnd() * 10 });
      }
      this.groups.push({ spot: s, members, talkT: 2 + rnd() * 4, greetT: 0 });
    }
  }

  updateHangouts(dt, player, camera) {
    if ((this.hangT -= dt) < 0) {
      this.hangT = 1;
      this.placeHangouts(player.pos.x, player.pos.z, this.night, camera);
    }
    const px = player.pos.x, pz = player.pos.z;
    for (const g of this.groups) {
      const d = Math.hypot(g.spot.x - px, g.spot.z - pz);
      const line = g.spot.kind === 'line';
      // chatter while you're around to hear it
      if (d < 22 && (g.talkT -= dt) < 0) {
        g.talkT = 4 + Math.random() * 6;
        const m = pickOf(g.members);
        this.say(m.char, pickOf(line ? LINE_TALK : GROUP_TALK));
        m.t = 0;
      }
      // walk right up to them and someone says hi
      g.greetT -= dt;
      for (const m of g.members) {
        const dm = Math.hypot(m.x - px, m.z - pz);
        if (dm < 2.4 && g.greetT < 0 && !line) {
          g.greetT = 18;
          m.look = 3;
          this.say(m.char, pickOf(GREET));
        }
        // turn to look at you for a moment, then back to the group; shift about a little while talking
        m.look = Math.max(0, (m.look || 0) - dt);
        m.t += dt;
        const want = m.look > 0 ? Math.atan2(px - m.x, pz - m.z) : m.base + Math.sin(m.t * 0.7) * 0.12;
        m.heading += wrapAngle(want - m.heading) * Math.min(1, dt * 4);
        const c = m.char;
        const dc = Math.hypot(m.x - camera.position.x, m.z - camera.position.z);
        c.root.visible = dc < 110;
        c.mesh.castShadow = dc < 40;
        if (!c.root.visible) continue;
        c.root.rotation.y = m.heading;
        c.animate(dt, { speed: 0, mode: 'walk' });
      }
    }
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
    n.s += n.dir * n.speed * this.rush * dt;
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

  /** Someone walking alongside a friend: keep to their side, half a step back. */
  stepFollower(f) {
    const L = f.lead, h = L.heading;
    f.x = L.x + Math.cos(h) * f.side - Math.sin(h) * f.back;
    f.z = L.z - Math.sin(h) * f.side - Math.cos(h) * f.back;
    f.heading = L.heading;
    f.pause = L.pause;
    f.speed = L.speed;
    f.y = this.world.groundHeight(f.x, f.z, L.y + 1);
  }

  /**
   * Classes at Mac start at half past and end at twenty past, so in the daytime the paths fill up for a few minutes around
   * each half hour and everyone walks a bit faster. Quieter in between, and quieter still at night.
   */
  crowd(hours, night) {
    const min = ((hours % 1) + 1) % 1 * 60, day = hours >= 8 && hours < 19;
    const rush = day && min >= 14 && min <= 34;
    this.rush = rush ? 1.25 : 1;
    return Math.round(this.max * (night > 0.6 ? 0.3 : rush ? 1 : day ? 0.8 : 0.6));
  }

  update(dt, player, night, camera, hours = 12) {
    const px = player.pos.x, pz = player.pos.z;
    this.night = night;
    const target = this.crowd(hours, night);
    // recycle walkers that wandered off (and the friends walking with them), top up the crowd out of sight
    const gone = new Set();
    for (const n of this.walkers) if (!n.lead && Math.hypot(n.x - px, n.z - pz) >= 230) gone.add(n);
    // trim back to the target when it drops (the rush ends), starting with whoever is furthest away
    if (this.walkers.length > target + 2 && (this.trimT = (this.trimT || 0) - dt) < 0) {
      this.trimT = 2;
      const far = this.walkers.filter((n) => !n.lead && Math.hypot(n.x - camera.position.x, n.z - camera.position.z) > 110).sort((a, b) => Math.hypot(b.x - px, b.z - pz) - Math.hypot(a.x - px, a.z - pz))[0];
      if (far) gone.add(far);
    }
    this.walkers = this.walkers.filter((n) => {
      const keep = !gone.has(n) && !(n.lead && gone.has(n.lead));
      if (!keep) n.char.root.visible = false;
      return keep;
    });
    let guard = 0;
    const freeCast = () => this.cast.filter((c) => !this.walkers.some((w) => w.char === c));
    while (this.walkers.length < target && guard++ < 4) {
      const free = freeCast();
      if (!free.length) break;
      const n = this.spawnWalker(px, pz, this.walkers.length < target * 0.5 && !this.seeded ? 8 : 90, 190);
      if (!n) break;
      n.char = free[0];
      this.stepWalker(n, 0);
      this.walkers.push(n);
      // about a third walk with a friend or two
      const friends = this.rnd() < 0.35 ? (this.rnd() < 0.7 ? 1 : 2) : 0;
      for (let k = 0; k < friends && k + 1 < free.length && this.walkers.length < target + 2; k++) {
        const f = { lead: n, side: k === 0 ? 0.75 : -0.75, back: 0.1 + this.rnd() * 0.35, char: free[k + 1], x: n.x, z: n.z, y: n.y, heading: n.heading, pause: 0, speed: n.speed };
        this.stepFollower(f);
        this.walkers.push(f);
      }
    }
    for (const c of this.cast) if (!this.walkers.some((w) => w.char === c)) c.root.visible = false;
    if (this.walkers.length >= target) this.seeded = true;

    this.frame++;
    for (const n of this.walkers) {
      // step aside for the player
      const dpx = n.x - px, dpz = n.z - pz, dp = Math.hypot(dpx, dpz);
      if (dp < 1.2 && player.mode !== 'swim' && !n.lead) {
        n.offset = clamp(n.offset + Math.sign(n.offset || 1) * dt * 2, -1.6, 1.6);
        if (dp < 0.65) n.pause = 0.3;
      }
      // squeezing past you: now and then they say so
      if (dp < 1.3 && player.mode === 'walk' && !(n.sayCool > 0) && (this.passT = (this.passT || 0) - dt) < 0) {
        n.sayCool = 30;
        this.passT = 6;
        if (Math.random() < 0.4) this.say(n.char, pickOf(PASS_BY), 2.5);
      }
      if (n.sayCool > 0) n.sayCool -= dt;
      if (n.lead) this.stepFollower(n);
      else this.stepWalker(n, dt);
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
        c.animate(n.acc, { speed: n.pause > 0 ? 0 : (n.speed * this.rush) / c.scale, mode: 'walk' });
        n.acc = 0;
      }
    }
    this.updateHangouts(dt, player, camera);
    this.stepBubbles(dt);
    this.updateGeese(dt, player);
  }

  /** Push the player out of walkers' personal space. */
  collide(pos) {
    const standing = this.groups ? this.groups.flatMap((g) => g.members) : [];
    for (const n of [...this.walkers, ...standing]) {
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
