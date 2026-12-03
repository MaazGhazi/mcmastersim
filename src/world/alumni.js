import * as THREE from 'three';
import { Character } from '../player/character.js';

const LEASH = 75; // how far from home they wander (m)
export const MEET_RANGE = 3.2; // walk this close to meet them

/** A floating label: a gold star and "?" until you've met them, then their name. */
function label(text, met) {
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 64;
  const g = c.getContext('2d');
  const t = met ? `★ ${text}` : '★ ?';
  g.font = '700 30px "Barlow Condensed", "Barlow", sans-serif';
  const w = Math.min(244, g.measureText(t).width + 28);
  g.fillStyle = met ? 'rgba(122, 0, 60, 0.9)' : 'rgba(253, 191, 87, 0.96)';
  g.beginPath();
  g.roundRect((256 - w) / 2, 10, w, 44, 12);
  g.fill();
  g.fillStyle = met ? '#fdbf57' : '#24000f';
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.fillText(t, 128, 33, 230);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, transparent: true, depthWrite: false }));
  s.scale.set(1.6, 0.4, 1);
  s.position.y = 2.2;
  s.renderOrder = 10;
  return s;
}

/**
 * Famous alumni strolling around campus, each near "their" building, on the same walkways as everyone else
 * (they borrow the crowd's path network from Life).
 */
export class Alumni {
  constructor(world, life, list) {
    this.world = world;
    this.life = life;
    this.group = new THREE.Group();
    this.group.name = 'alumni';
    this.people = [];
    for (const a of list) {
      const b = world.named.find((x) => x.name === a.home);
      if (!b) continue;
      // start on the walkway vertex nearest their building
      let best = null, bd = Infinity;
      life.ways.forEach((w, wi) => {
        for (let i = 0; i < w.p.length; i += 2) {
          const d = Math.hypot(w.p[i] - b.cx, w.p[i + 1] - b.cz);
          if (d < bd && !world.buildingAt(w.p[i], w.p[i + 1], 0.5)) (bd = d), (best = { wi, vi: i / 2 });
        }
      });
      if (!best || bd > 120) continue;
      const w = life.ways[best.wi];
      const char = new Character(a.look, { bike: false, detail: 0.85 });
      const n = { way: best.wi, s: w.cum[best.vi], dir: 1, speed: 1.05, offset: 0, phase: 0, x: 0, z: 0, y: 0, heading: 0, pause: 0, char };
      life.stepWalker(n, 0);
      n.y = world.groundHeight(n.x, n.z);
      this.group.add(char.root);
      this.people.push({ ...a, n, char, hx: b.cx, hz: b.cz, tag: null, met: null, wasFar: true });
    }
  }

  /** Who (if anyone) is close enough to meet. */
  near(id, p) {
    const a = this.people.find((q) => q.id === id);
    return !!a && a.char.root.visible && Math.hypot(a.n.x - p.x, a.n.z - p.z) < MEET_RANGE && Math.abs(a.n.y - p.y) < 2.5;
  }

  /** Swap the "?" for their name once met. */
  setMet(id, met) {
    const a = this.people.find((q) => q.id === id);
    if (!a || a.met === met) return;
    a.met = met;
    if (a.tag) {
      a.tag.removeFromParent();
      a.tag.material.map.dispose();
      a.tag.material.dispose();
    }
    a.tag = label(a.name, met);
    a.char.root.add(a.tag);
  }

  update(dt, player, camera) {
    for (const a of this.people) {
      const n = a.n, c = a.char;
      // stop and face you when you come over
      const dp = Math.hypot(n.x - player.pos.x, n.z - player.pos.z);
      if (dp < MEET_RANGE + 1.5) {
        n.pause = 0.5;
        const want = Math.atan2(player.pos.x - n.x, player.pos.z - n.z);
        n.heading += Math.atan2(Math.sin(want - n.heading), Math.cos(want - n.heading)) * Math.min(1, dt * 4);
      } else {
        // don't stray too far from home
        const dh = Math.hypot(n.x - a.hx, n.z - a.hz);
        if (dh > LEASH && a.wasFar === false) n.dir *= -1;
        a.wasFar = dh > LEASH;
      }
      this.life.stepWalker(n, dt);
      const dc = Math.hypot(n.x - camera.position.x, n.z - camera.position.z);
      c.root.visible = dc < 140;
      if (!c.root.visible) continue;
      c.mesh.castShadow = dc < 45;
      c.root.position.set(n.x, n.y, n.z);
      c.root.rotation.y = n.heading;
      c.animate(dt, { speed: n.pause > 0 ? 0 : n.speed, mode: 'walk' });
    }
  }

  collide(pos) {
    for (const a of this.people) {
      const dx = pos.x - a.n.x, dz = pos.z - a.n.z, d = Math.hypot(dx, dz);
      if (d < 0.6 && d > 1e-4) {
        pos.x = a.n.x + (dx / d) * 0.6;
        pos.z = a.n.z + (dz / d) * 0.6;
      }
    }
  }
}
