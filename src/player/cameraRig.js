import * as THREE from 'three';
import { clamp, damp, dampAngle } from '../util/math.js';

/**
 * Third-person orbit camera (drag to look, wheel to zoom) with building occlusion,
 * plus first-person, a scripted title flyover and a portrait framing for the student card.
 */
export class CameraRig {
  constructor(camera, world) {
    this.camera = camera;
    this.world = world;
    this.mode = 'third';
    this.yaw = Math.PI;
    this.pitch = 0.22;
    this.dist = 6.5;
    this.curDist = 6.5;
    this.target = new THREE.Vector3();
    this.smoothTarget = new THREE.Vector3();
    this.idle = 0;
    this.fly = { t: 0, center: new THREE.Vector3(), radius: 330, height: 150 };
    this.portrait = null;
  }

  snapBehind(heading) {
    this.yaw = heading + Math.PI;
  }

  update(dt, input, player) {
    const cam = this.camera;
    if (this.mode === 'title') return this.updateTitle(dt);
    if (this.mode === 'portrait') return this.updatePortrait(dt, player);

    const look = input.takeLook();
    const wheel = input.takeWheel();
    this.yaw -= look.dx * 0.0042;
    this.pitch = clamp(this.pitch + look.dy * 0.0036, this.mode === 'first' ? -1.3 : -0.35, this.mode === 'first' ? 1.35 : 1.25);
    if (look.dx || look.dy) this.idle = 0;
    else this.idle += dt;

    if (this.mode === 'first') {
      const head = player.pos.y + (player.mode === 'sit' ? 1.15 : player.mode === 'swim' ? 0.45 : 1.62);
      cam.position.set(player.pos.x, head, player.pos.z);
      const dir = new THREE.Vector3(-Math.sin(this.yaw) * Math.cos(this.pitch), -Math.sin(this.pitch), -Math.cos(this.yaw) * Math.cos(this.pitch));
      cam.lookAt(cam.position.clone().add(dir));
      player.char.setVisible(false);
      if (wheel < 0) {
        this.mode = 'third';
        this.dist = 3;
      }
      return;
    }
    player.char.setVisible(true);
    this.dist = clamp(this.dist * Math.pow(1.12, wheel), 1.6, 40);
    if (this.dist <= 1.62 && wheel < 0) this.mode = 'first';

    // gently swing behind the player while moving and the mouse is idle
    if (this.idle > 1.6 && player.speed > 1.5 && player.mode !== 'sit') this.yaw = dampAngle(this.yaw, player.heading + Math.PI, player.mode === 'bike' ? 1.6 : 0.6, dt);

    const h = player.mode === 'swim' ? 0.6 : player.mode === 'sit' ? 1.2 : 1.55;
    this.target.set(player.pos.x, player.pos.y + h, player.pos.z);
    if (this.smoothTarget.lengthSq() === 0) this.smoothTarget.copy(this.target);
    this.smoothTarget.x = damp(this.smoothTarget.x, this.target.x, 20, dt);
    this.smoothTarget.y = damp(this.smoothTarget.y, this.target.y, 10, dt);
    this.smoothTarget.z = damp(this.smoothTarget.z, this.target.z, 20, dt);

    const cp = Math.cos(this.pitch), sp = Math.sin(this.pitch);
    const want = new THREE.Vector3(Math.sin(this.yaw) * cp, sp, Math.cos(this.yaw) * cp).multiplyScalar(this.dist).add(this.smoothTarget);
    // keep the camera out of buildings and above ground
    const clear = this.world.rayClear(this.smoothTarget, want, 0.4);
    let d = this.dist * clear;
    if (d < this.curDist) this.curDist = d;
    else this.curDist = damp(this.curDist, d, 4, dt);
    const pos = new THREE.Vector3(Math.sin(this.yaw) * cp, sp, Math.cos(this.yaw) * cp).multiplyScalar(this.curDist).add(this.smoothTarget);
    const g = this.world.hf.smooth(pos.x, pos.z) + 0.45;
    if (pos.y < g) pos.y = g;
    cam.position.copy(pos);
    cam.lookAt(this.smoothTarget);
  }

  startTitle(center) {
    this.mode = 'title';
    this.fly.center.copy(center);
    this.fly.t = Math.random() * Math.PI * 2;
  }

  updateTitle(dt) {
    const f = this.fly;
    f.t += dt * 0.025;
    const r = f.radius + Math.sin(f.t * 1.7) * 40;
    const x = f.center.x + Math.sin(f.t) * r, z = f.center.z + Math.cos(f.t) * r;
    const y = Math.max(this.world.hf.smooth(x, z) + 60, f.center.y + f.height + Math.sin(f.t * 0.9) * 25);
    this.camera.position.set(x, y, z);
    this.camera.lookAt(f.center.x, f.center.y + 8, f.center.z);
  }

  /** Frames the character like a portrait (used on the student card screen). */
  updatePortrait(dt, player) {
    const p = player.pos;
    const ang = player.heading;
    const want = new THREE.Vector3(p.x + Math.sin(ang) * 3.6 + Math.cos(ang) * 1.25, p.y + 1.25, p.z + Math.cos(ang) * 3.6 - Math.sin(ang) * 1.25);
    this.camera.position.lerp(want, 1 - Math.exp(-6 * dt));
    this.camera.lookAt(p.x + Math.cos(ang) * 0.9, p.y + 1.05, p.z - Math.sin(ang) * 0.9);
    player.char.setVisible(true);
  }
}
