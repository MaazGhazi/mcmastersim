import * as THREE from 'three';
import { clamp, damp, dampAngle, wrapAngle } from '../util/math.js';
import { Character, beatClock } from './character.js';

// default pace is a jog: the campus is big. Shift sprints.
const WALK = 5.2, RUN = 8.8, BIKE = 11, BIKE_FAST = 16, SWIM = 2.2;
const GRAVITY = 22, JUMP = 7;
const RADIUS = 0.34;

/** The player: movement, physics against the world, and the animated character. */
export class Player {
  constructor(world, look) {
    this.world = world;
    this.char = new Character(look);
    this.pos = new THREE.Vector3();
    this.vel = new THREE.Vector3();
    this.heading = 0;
    this.mode = 'walk'; // walk | bike | swim | sit
    this.grounded = true;
    this.speed = 0;
    this.turn = 0;
    this.sitting = null;
    this.events = { onStep: null, onLand: null, onSplash: null };
    this.stepPhase = 0;
  }

  get object() {
    return this.char.root;
  }

  place(x, z, heading = 0) {
    const y = this.world.groundHeight(x, z);
    this.pos.set(x, y, z);
    this.vel.set(0, 0, 0);
    this.heading = heading;
    this.mode = 'walk';
    this.sitting = null;
    this.sitLock = this.studyPose = this.working = false;
    this.world.collide(this.pos, RADIUS);
    this.pos.y = this.world.groundHeight(this.pos.x, this.pos.z, this.pos.y + 1);
    this.sync();
  }

  /** Knocked by a snowball or a shove: lurch that way and lose control for a moment. Off the bike if you were on one. */
  stumble(dx, dz, power) {
    if (this.mode === 'bike') (this.mode = 'walk'), (this.speed = 0);
    this.vel.x = dx * power;
    this.vel.z = dz * power;
    if (this.grounded) this.vel.y = 1.6;
    this.stumbleT = 0.75;
  }

  /** Stand at a lab bench and stay there: station = { wx, wz, rot }. (Whoever set it clears `working`.) */
  workAt(station) {
    this.place(station.wx, station.wz, station.rot);
    this.pos.x = station.wx;
    this.pos.z = station.wz;
    this.sync();
    this.working = true;
  }

  toggleBike() {
    if (this.mode === 'swim' || this.mode === 'sit') return false;
    this.mode = this.mode === 'bike' ? 'walk' : 'bike';
    return true;
  }

  sit(bench) {
    this.mode = 'sit';
    this.sitting = bench;
    this.vel.set(0, 0, 0);
    // benches face their path along +z of the bench; sit just in front of the backrest
    this.pos.set(bench.x + Math.sin(bench.rot) * 0.05, this.world.groundHeight(bench.x, bench.z), bench.z + Math.cos(bench.rot) * 0.05);
    this.heading = bench.rot;
  }

  /** Sit in a chair indoors: seat = { wx, wz, y, rot, back } (back: get up by pushing the chair back, not forwards into the desk). */
  sitAt(seat) {
    this.mode = 'sit';
    this.sitting = seat;
    this.vel.set(0, 0, 0);
    this.speed = 0;
    this.pos.set(seat.wx, seat.y, seat.wz);
    this.heading = seat.rot;
    this.sync();
  }

  stand() {
    if (this.mode !== 'sit') return;
    const k = this.sitting?.back ? -0.7 : 0.6;
    this.mode = 'walk';
    this.sitting = null;
    this.sitLock = this.studyPose = false;
    this.pos.x += Math.sin(this.heading) * k;
    this.pos.z += Math.cos(this.heading) * k;
  }

  update(dt, input, camYaw) {
    const w = this.world;
    // stumbling: no say in where you go for a moment (stumbleT runs on below zero: a short grace before the next one)
    this.stumbleT = (this.stumbleT ?? -9) - dt;
    const stun = this.stumbleT > 0;
    const ax = stun ? { x: 0, z: 0 } : input.axis();
    const moving = Math.hypot(ax.x, ax.z) > 0.05;
    if (this.working) {
      this.speed = 0;
      this.char.animate(dt, { speed: 0, mode: 'walk', lab: true });
      return;
    }
    // dancing (at the concert): any move or jump stops it
    if (this.dancing) {
      if (moving || input.hit('Space') || this.mode !== 'walk' || stun) this.dancing = null;
      else {
        this.speed = 0;
        this.vel.set(0, 0, 0);
        this.sync();
        this.char.animate(dt, { mode: 'dance', style: this.dancing.style, beat: beatClock() });
        return;
      }
    }
    if (this.mode === 'sit') {
      // (sitLock: a focus session is running, and a stray key shouldn't end it)
      if ((moving || input.hit('Space')) && !this.sitLock) this.stand();
      else {
        this.speed = 0;
        this.sync();
        this.char.animate(dt, { speed: 0, mode: 'sit', study: this.studyPose });
        return;
      }
    }

    // camera-relative wish direction (camera looks along (-sin yaw, -cos yaw))
    const fx = -Math.sin(camYaw), fz = -Math.cos(camYaw);
    const rx = Math.cos(camYaw), rz = -Math.sin(camYaw);
    let wx = fx * ax.z + rx * ax.x, wz = fz * ax.z + rz * ax.x;
    const wl = Math.hypot(wx, wz);
    if (wl > 1e-4) (wx /= wl), (wz /= wl);

    const depth = w.waterDepth(this.pos.x, this.pos.z);
    const wasSwim = this.mode === 'swim';
    if (depth > 1.15 && this.pos.y < w.lakeLevel + 0.3) this.mode = 'swim';
    else if (this.mode === 'swim' && depth < 0.9) this.mode = 'walk';
    if (this.mode === 'swim' && !wasSwim) this.events.onSplash?.();

    const sprint = input.held('Shift');
    let target = 0;
    if (this.mode === 'bike') target = sprint ? BIKE_FAST : BIKE;
    else if (this.mode === 'swim') target = SWIM * (sprint ? 1.5 : 1);
    else target = sprint ? RUN : WALK;
    target *= Math.min(1, Math.hypot(ax.x, ax.z));

    if (this.mode === 'bike') {
      // bikes steer: heading turns towards the wish direction at a limited rate
      if (moving) {
        const want = Math.atan2(wx, wz);
        const diff = wrapAngle(want - this.heading);
        const rate = 2.6 + 1.5 / (1 + this.speed * 0.2);
        const step = clamp(diff, -rate * dt, rate * dt);
        this.heading += step;
        this.turn = damp(this.turn, step / Math.max(dt, 1e-3) / rate, 8, dt);
      } else this.turn = damp(this.turn, 0, 8, dt);
      const fwd = Math.abs(wrapAngle(Math.atan2(wx, wz) - this.heading)) < 1.9 ? target : target * 0.3;
      this.speed = damp(this.speed, moving ? fwd : 0, moving ? 1.6 : 1.2, dt);
      this.vel.x = Math.sin(this.heading) * this.speed;
      this.vel.z = Math.cos(this.heading) * this.speed;
    } else {
      const accel = stun ? 2.5 : this.grounded || this.mode === 'swim' ? 14 : 3;
      const tvx = wx * target, tvz = wz * target;
      this.vel.x = damp(this.vel.x, tvx, accel * 0.6, dt);
      this.vel.z = damp(this.vel.z, tvz, accel * 0.6, dt);
      this.speed = Math.hypot(this.vel.x, this.vel.z);
      const prevHeading = this.heading;
      if (moving) this.heading = dampAngle(this.heading, Math.atan2(wx, wz), 12, dt);
      this.turnRate = damp(this.turnRate || 0, clamp(wrapAngle(this.heading - prevHeading) / Math.max(dt, 1e-3) / 4, -1, 1), 8, dt);
      this.turn = 0;
    }

    // vertical
    if (this.mode === 'swim') {
      const surface = w.lakeLevel - 1.15;
      this.pos.y = damp(this.pos.y, surface, 6, dt);
      this.vel.y = 0;
      this.grounded = false;
    } else {
      if (stun) {
        /* can't jump while you're stumbling */
      } else if (this.grounded && input.hit('Space') && this.mode === 'walk') {
        this.vel.y = JUMP;
        this.grounded = false;
      } else if (this.grounded && input.hit('Space') && this.mode === 'bike' && this.speed > 2) {
        this.vel.y = 4.2; // bunny hop
        this.grounded = false;
      }
      this.vel.y -= GRAVITY * dt;
    }

    const steps = Math.ceil((this.speed * dt) / 0.25) || 1;
    const sdt = dt / steps;
    const prevGround = this.grounded;
    for (let s = 0; s < steps; s++) {
      this.pos.x += this.vel.x * sdt;
      this.pos.z += this.vel.z * sdt;
      if (this.mode !== 'swim') this.pos.y += this.vel.y * sdt;
      if (w.collide(this.pos, this.mode === 'bike' ? 0.45 : RADIUS)) {
        if (this.mode === 'bike') this.speed *= 0.92;
      }
      this.extraCollide?.(this.pos);
      const B = w.bounds;
      this.pos.x = clamp(this.pos.x, B.minX + 4, B.maxX - 4);
      this.pos.z = clamp(this.pos.z, B.minZ + 4, B.maxZ - 4);
      if (this.mode !== 'swim') {
        const g = w.groundHeight(this.pos.x, this.pos.z, this.pos.y + 0.8);
        const snap = prevGround && this.vel.y <= 0 ? 0.5 + this.speed * 0.06 : 0;
        if (this.pos.y <= g + snap) {
          if (!this.grounded && this.vel.y < -6) {
            this.landed = -this.vel.y;
            this.events.onLand?.(-this.vel.y);
          }
          this.pos.y = g;
          this.vel.y = Math.max(0, this.vel.y);
          this.grounded = true;
        } else this.grounded = false;
      }
    }
    if (this.mode === 'swim' && this.pos.y > w.lakeLevel) this.pos.y = w.lakeLevel - 1.15;
    this.airTime = this.grounded ? 0 : (this.airTime || 0) + dt;

    // footsteps
    if (this.grounded && this.mode === 'walk' && this.speed > 0.5) {
      const before = Math.floor(this.stepPhase);
      this.stepPhase += dt * (1.6 + this.speed * 0.55);
      if (Math.floor(this.stepPhase) !== before) this.events.onStep?.(this.speed);
    }

    this.sync();
    this.char.animate(dt, {
      speed: this.speed,
      mode: this.mode === 'walk' && !this.grounded && this.airTime > 0.12 ? 'air' : this.mode,
      turn: this.mode === 'bike' ? this.turn : this.turnRate,
      vy: this.vel.y,
      landed: this.landed,
    });
    this.landed = 0;
  }

  sync() {
    this.char.root.position.copy(this.pos);
    this.char.root.rotation.y = this.heading;
  }
}
