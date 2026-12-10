import * as THREE from 'three';

// F throws a snowball where the camera looks; X shoves whoever is right in front of you. Anyone hit stumbles.
const SPEED = 19, LOFT = 4.2, GRAV = 11, LIFE = 3;
const THROW_EVERY = 0.45, PUSH_EVERY = 1.0;
const PUSH_REACH = 1.9;
const OUCH = ['Hey!', 'Hey!!', 'Rude.', 'Oi!', 'Watch it!', 'Really?', 'My notes!', 'Not cool.', 'Ha. Ha.', 'Okay, it’s on.'];
const pick = (a) => a[Math.floor(Math.random() * a.length)];

const ballGeo = new THREE.SphereGeometry(0.11, 10, 8);
const puffGeo = new THREE.SphereGeometry(0.05, 5, 4);
const snowMat = new THREE.MeshStandardMaterial({ color: 0xf6fbff, roughness: 0.9, emissive: 0x9fb4c8, emissiveIntensity: 0.15 });

/**
 * Snowballs and shoves. Each client decides whether *it* got hit (what you see is what counts), then tells everyone so
 * they can show the stumble. The computer-run students are local to each player, so hitting them is local too.
 */
export class Snowballs {
  constructor(game) {
    this.game = game;
    this.group = new THREE.Group();
    this.group.name = 'snowballs';
    game.scene.add(this.group);
    this.balls = [];
    this.puffs = [];
    this.wobbles = new Map(); // root → { t, dx, dz }
    this.throwT = 0;
    this.pushT = 0;
    this.inFrom = new Map();
    this.v = new THREE.Vector3();
  }

  // ------------------------------------------------------------------------------------------------ doing it
  throw() {
    const g = this.game, p = g.player;
    if (this.throwT > 0 || p.mode === 'swim' || p.stumbleT > 0) return;
    this.throwT = THROW_EVERY;
    const d = g.camera.getWorldDirection(this.v);
    const h = Math.hypot(d.x, d.z) || 1;
    // throw roughly where the camera looks, from about shoulder height, with a little arc
    const fx = d.x / h, fz = d.z / h;
    const from = [p.pos.x + fx * 0.55, p.pos.y + 1.55, p.pos.z + fz * 0.55];
    const vel = [d.x * SPEED, Math.max(-4, d.y * SPEED) + LOFT, d.z * SPEED];
    p.heading = Math.atan2(fx, fz);
    p.sync();
    this.spawn(from, vel, 'me');
    g.others?.send({ sb: [...from, ...vel].map((n) => Math.round(n * 100) / 100) });
  }

  push() {
    const g = this.game, p = g.player;
    if (this.pushT > 0 || p.mode !== 'walk' || p.stumbleT > 0) return;
    const fx = Math.sin(p.heading), fz = Math.cos(p.heading);
    let best = null, bd = PUSH_REACH;
    const consider = (x, z, y, what) => {
      const dx = x - p.pos.x, dz = z - p.pos.z, d = Math.hypot(dx, dz);
      if (d < bd && Math.abs(y - p.pos.y) < 1.5 && (dx * fx + dz * fz) / (d || 1) > 0.35) (bd = d), (best = { ...what, dx: dx / (d || 1), dz: dz / (d || 1) });
    };
    for (const [id, r] of g.others?.remote || []) consider(r.char.root.position.x, r.char.root.position.z, r.char.root.position.y, { id, r });
    for (const n of this.students()) consider(n.x, n.z, n.y ?? p.pos.y, { n });
    this.pushT = PUSH_EVERY;
    // a little lunge either way
    p.vel.x += fx * 3;
    p.vel.z += fz * 3;
    if (!best) return;
    if (best.r) {
      g.others.send({ push: best.id, d: [+best.dx.toFixed(2), +best.dz.toFixed(2)] });
      this.wobble(best.r.char.root, best.dx, best.dz);
    } else this.hitStudent(best.n, best.dx, best.dz, 1.4);
  }

  // ------------------------------------------------------------------------------------------------ from the network
  /** Someone else's snowball, to fly the same way on our screen (and maybe hit us). */
  onBall(id, a) {
    if (!Array.isArray(a) || a.length !== 6 || !a.every(Number.isFinite)) return;
    const now = performance.now(), last = this.inFrom.get(id) || 0;
    if (now - last < 200 || this.balls.length > 60) return; // at most a few a second each
    this.inFrom.set(id, now);
    const p = this.game.player.pos;
    if (this.game.inside) return; // no snowball fights in the library
    if (Math.hypot(a[0] - p.x, a[2] - p.z) > 150) return; // too far away to matter
    if (Math.hypot(a[3], a[4], a[5]) > SPEED + LOFT + 6) return;
    this.spawn(a.slice(0, 3), a.slice(3), id);
  }

  /** Someone shoved us. Only counts if they're actually next to us. */
  onPush(id, r, d) {
    const g = this.game, p = g.player;
    if (!r || !Array.isArray(d) || !d.every(Number.isFinite) || g.inside) return;
    // (where we draw them lags a little behind where they say they are: either will do)
    if (Math.min(r.char.root.position.distanceTo(p.pos), r.to.distanceTo(p.pos)) > PUSH_REACH + 2.5) return;
    const l = Math.hypot(d[0], d[1]) || 1;
    if (this.knock(d[0] / l, d[1] / l, 5.5, id)) g.hud.toast(`${r.name} pushed you!`, 1800);
  }

  /** Someone else stumbled (they tell us, so we can show it). `by` is who did it. */
  onStumble(id, r, m) {
    if (!r || !Array.isArray(m.st) || !m.st.every(Number.isFinite)) return;
    this.wobble(r.char.root, m.st[0], m.st[1]);
    if (m.by === this.game.others?.id) this.game.hud.toast(m.k === 'push' ? `You pushed ${r.name}` : `Direct hit on ${r.name}!`, 1500);
  }

  // ------------------------------------------------------------------------------------------------ hits
  /** Knock the player over a bit. Returns false if it didn't take (sitting, just got up, mid-countdown...). */
  knock(dx, dz, power, by, kind = 'push') {
    const g = this.game, p = g.player;
    if (g.state !== 'play' || p.mode === 'sit' || p.mode === 'swim' || p.stumbleT > -0.8) return false;
    if (g.missions?.active?.kind === 'race' && g.missions.active.phase === 'count') return false; // no false starts by snowball
    p.stumble(dx, dz, power);
    this.wobble(p.char.root, dx, dz);
    g.others?.send({ st: [+dx.toFixed(2), +dz.toFixed(2)], by, k: kind });
    return true;
  }

  hitStudent(n, dx, dz, power = 1) {
    this.wobble(n.char.root, dx, dz, power);
    n.pause = Math.max(n.pause || 0, 1.4);
    if (n.x != null && n.base == null) (n.x += dx * 0.4 * power), (n.z += dz * 0.4 * power);
    if (!(n.ouchT > performance.now())) {
      n.ouchT = performance.now() + 4000;
      this.game.life.say(n.char, pick(OUCH), 2.5);
    }
  }

  /** Everyone the computer is walking around (and the ones standing in groups) that's drawn right now. */
  students() {
    const L = this.game.life;
    const standing = L.groups ? L.groups.flatMap((gr) => gr.members) : [];
    return [...L.walkers, ...standing].filter((n) => n.char?.root.visible);
  }

  wobble(root, dx, dz, power = 1) {
    this.wobbles.set(root, { t: 0, dx, dz, a: 0.5 * Math.min(1.4, power) });
  }

  // ------------------------------------------------------------------------------------------------ per frame
  spawn(from, vel, owner) {
    const mesh = new THREE.Mesh(ballGeo, snowMat);
    mesh.position.set(from[0], from[1], from[2]);
    this.group.add(mesh);
    this.balls.push({ mesh, vel: new THREE.Vector3(vel[0], vel[1], vel[2]), owner, life: LIFE });
  }

  splat(pos) {
    for (let i = 0; i < 7; i++) {
      const m = new THREE.Mesh(puffGeo, snowMat);
      m.position.copy(pos);
      this.group.add(m);
      this.puffs.push({ m, v: new THREE.Vector3((Math.random() - 0.5) * 3, 1 + Math.random() * 2.5, (Math.random() - 0.5) * 3), t: 0.5 });
    }
  }

  update(dt) {
    const g = this.game, inp = g.input, p = g.player, w = g.world;
    this.throwT -= dt;
    this.pushT -= dt;
    if (g.state === 'play' && inp && !g.inside) {
      if (inp.hit('KeyF')) this.throw();
      if (inp.hit('KeyX')) this.push();
    }
    if (this.balls.length) {
      const students = this.students();
      const others = g.others?.remote || new Map();
      // small steps, so a fast ball (or a slow frame) can't skip clean through someone
      const steps = Math.min(10, Math.ceil((Math.min(dt, 0.25) * (SPEED + LOFT)) / 0.3));
      for (let s = 0; s < steps; s++) this.stepBalls(Math.min(dt, 0.25) / steps, students, others, p, w);
    }
    this.puffs = this.puffs.filter((f) => {
      f.t -= dt;
      f.v.y -= GRAV * dt;
      f.m.position.addScaledVector(f.v, dt);
      f.m.scale.setScalar(Math.max(0.01, f.t * 2));
      if (f.t > 0) return true;
      f.m.removeFromParent();
      return false;
    });
    // stumbles: a lurch in the direction of the hit, a wobble back, then upright
    for (const [root, s] of this.wobbles) {
      s.t += dt;
      const T = 0.9;
      if (s.t >= T || !root.parent) {
        root.rotation.x = root.rotation.z = 0;
        this.wobbles.delete(root);
        continue;
      }
      const k = s.a * Math.exp(-s.t * 4) * Math.cos(s.t * 13);
      const h = root.rotation.y, fx = Math.sin(h), fz = Math.cos(h);
      root.rotation.order = 'YXZ';
      root.rotation.x = k * (s.dx * fx + s.dz * fz); // forward/back
      root.rotation.z = -k * (s.dx * fz - s.dz * fx); // side to side
    }
  }

  stepBalls(dt, students, others, p, w) {
    const g = this.game;
    const hitAt = (x, y, z, bx, by, bz, h = 1.85) => Math.hypot(bx - x, bz - z) < 0.5 && by > y - 0.1 && by < y + h;
    this.balls = this.balls.filter((b) => {
      b.life -= dt;
      b.vel.y -= GRAV * dt;
      const P = b.mesh.position;
      P.addScaledVector(b.vel, dt);
      const dir = Math.hypot(b.vel.x, b.vel.z) || 1, dx = b.vel.x / dir, dz = b.vel.z / dir;
      let hit = b.life <= 0 || P.y < w.groundHeight(P.x, P.z, P.y + 1) || !!w.buildingAt(P.x, P.z, 0);
      // me (only someone else's snowball can hit me)
      if (!hit && b.owner !== 'me' && hitAt(p.pos.x, p.pos.y, p.pos.z, P.x, P.y, P.z)) {
        hit = true;
        const r = others.get(b.owner);
        if (this.knock(dx, dz, 3.2, b.owner, 'snow') && r) g.hud.toast(`${r.name} got you with a snowball!`, 1800);
      }
      // other players: just the splat here; they decide for themselves and tell everyone
      if (!hit) for (const [id, r] of others) if (id !== b.owner && hitAt(r.char.root.position.x, r.char.root.position.y, r.char.root.position.z, P.x, P.y, P.z)) hit = true;
      // students
      if (!hit) for (const n of students) {
        const rp = n.char.root.position;
        if (hitAt(rp.x, rp.y, rp.z, P.x, P.y, P.z, 1.8 * (n.char.scale || 1))) {
          hit = true;
          this.hitStudent(n, dx, dz);
          break;
        }
      }
      if (!hit) return true;
      if (b.life > 0) this.splat(P);
      b.mesh.removeFromParent();
      return false;
    });
  }
}
