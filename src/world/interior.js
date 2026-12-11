import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { Character } from '../player/character.js';
import { randomLook } from './life.js';

/** What the inside of every building is made with: a small kit of parts, and the room itself (walls, seats, camera). */

export const CONC = '#b9b3a8', METAL = '#2c3033', STEEL = '#9da3a8', WOOD = '#b48d60', WOOD_D = '#7a583b', WHITE = '#e9e6df';
export const MAROON = '#7a003c', GOLD = '#fdbf57';

// ------------------------------------------------------------------------------------------------ geometry kit
/** A piece in one flat colour (position, normal, colour), moved into place. */
export function part(geo, color, t = {}) {
  const g = geo.index ? geo.toNonIndexed() : geo;
  if (t.rx) g.rotateX(t.rx);
  if (t.ry) g.rotateY(t.ry);
  if (t.rz) g.rotateZ(t.rz);
  g.translate(t.x || 0, t.y || 0, t.z || 0);
  const c = new THREE.Color(color);
  const col = new Float32Array(g.attributes.position.count * 3);
  for (let i = 0; i < col.length; i += 3) (col[i] = c.r), (col[i + 1] = c.g), (col[i + 2] = c.b);
  g.setAttribute('color', new THREE.BufferAttribute(col, 3));
  g.deleteAttribute('uv');
  return g;
}
export const box = (w, h, d, color, x, y, z, t) => part(new THREE.BoxGeometry(w, h, d), color, { x, y, z, ...t });
export const cyl = (r0, r1, h, color, x, y, z, seg = 12, t) => part(new THREE.CylinderGeometry(r0, r1, h, seg), color, { x, y, z, ...t });
export const ball = (r, color, x, y, z) => part(new THREE.IcosahedronGeometry(r, 1), color, { x, y, z });
/** Several pieces as one, turned (about the vertical) and moved. */
export function placed(parts, x, z, ry = 0) {
  const g = mergeGeometries(parts);
  if (ry) g.rotateY(ry);
  return g.translate(x, 0, z);
}

/** A textured box whose texture runs in metres (su × sv metres per repeat), whichever way each face looks. */
export function tbox(w, h, d, x, y, z, su, sv, uo = 0) {
  const g = new THREE.BoxGeometry(w, h, d).toNonIndexed();
  g.translate(x, y, z);
  return metreUV(g, su, sv, uo);
}

export function metreUV(g, su, sv, uo = 0) {
  const p = g.attributes.position, n = g.attributes.normal, uv = g.attributes.uv;
  for (let i = 0; i < p.count; i++) {
    const ax = Math.abs(n.getX(i)), ay = Math.abs(n.getY(i));
    if (ay > 0.5) uv.setXY(i, p.getX(i) / su, p.getZ(i) / sv);
    else if (ax > 0.5) uv.setXY(i, p.getZ(i) / su + uo, p.getY(i) / sv);
    else uv.setXY(i, p.getX(i) / su + uo, p.getY(i) / sv);
  }
  return g;
}

export function canvasTexture(w, h, draw) {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  draw(c.getContext('2d'), w, h);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.anisotropy = 4;
  return t;
}

/** A flat sign: lines of text on a coloured board. `glow` signs light themselves (menu boards, EXIT). */
export function sign(lines, { w, h, bg, fg = '#fff', glow = false }) {
  const cw = Math.min(2048, Math.max(512, Math.round(w * 230))), ch = Math.max(32, Math.round((cw * h) / w));
  const tex = canvasTexture(cw, ch, (g) => {
    g.fillStyle = bg;
    g.fillRect(0, 0, cw, ch);
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    const total = lines.reduce((s, l) => s + l.s * 1.2, 0);
    let y = (ch - total * ch) / 2;
    for (const l of lines) {
      const px = l.s * ch;
      g.font = `${l.b ?? 700} ${px}px "Barlow Condensed", "Barlow", sans-serif`;
      g.fillStyle = l.c || fg;
      g.fillText(l.t, cw / 2, y + px * 0.62, cw * 0.94);
      y += px * 1.2;
    }
  });
  tex.wrapS = tex.wrapT = THREE.ClampToEdgeWrapping;
  const mat = glow ? new THREE.MeshBasicMaterial({ map: tex }) : new THREE.MeshStandardMaterial({ map: tex, roughness: 0.75 });
  return new THREE.Mesh(new THREE.PlaneGeometry(w, h), mat);
}

export function chairGeo(shell) {
  const p = [box(0.44, 0.05, 0.44, shell, 0, 0.435, 0), box(0.44, 0.4, 0.04, shell, 0, 0.74, -0.215, { rx: -0.1 })];
  for (const x of [-0.19, 0.19]) for (const z of [-0.19, 0.19]) p.push(box(0.03, 0.42, 0.03, METAL, x, 0.21, z));
  for (const x of [-0.19, 0.19]) p.push(box(0.03, 0.2, 0.03, METAL, x, 0.52, -0.2));
  return mergeGeometries(p);
}

// ------------------------------------------------------------------------------------------------ a room
/**
 * The inside of a building: its own small scene (the campus isn't drawn while you're in it), laid out in the building's
 * real spot, x east and z south, so everyone's position stays an ordinary map position inside the building's outline.
 * Subclasses set the size and build the furniture, lights and people; this has what they all share.
 */
export class Interior {
  /**
   * code: the letter other players' games know it by. door: the map's entrance { x, z, nx, nz }. size: { W, D, H } in
   * metres. at: where that door is in the room's own metres. floor: the height you stand at.
   */
  constructor(game, { code, name, door, size, at, floor }) {
    this.game = game;
    this.code = code;
    this.name = name; // "Leave <name>"
    this.door = door;
    Object.assign(this, size);
    this.ox = door.x - at.x;
    this.oz = door.z - at.z;
    this.floor = floor;
    this.scene = new THREE.Scene();
    this.scene.name = name;
    this.root = new THREE.Group();
    this.root.position.set(this.ox, floor, this.oz);
    this.scene.add(this.root);
    this.boxes = []; // things in the way: { x0, x1, z0, z1, h } in the room's own metres (y0: it hangs, its underside is there)
    this.planes = []; // slanting walls: { nx, nz, d, z1 }, inside is nx·x + nz·z > d, for spots north of z1
    this.seats = [];
    this.npcs = [];
    this.bg = new THREE.Color();
    this.scene.background = this.bg;
    const F = floor, world = game.world;
    // what the player and the camera need from a "world" while they're in here
    this.physics = {
      bounds: world.bounds,
      lakeLevel: -1e6,
      hf: { smooth: () => F },
      waterDepth: () => 0,
      groundHeight: (x, z, yRef = Infinity) => this.groundHeight(x, z, yRef),
      collide: (pos, r) => this.collide(pos, r),
      rayClear: (a, b, pad) => this.rayClear(a, b, pad),
    };
  }

  // ---------------------------------------------------------------------------------------------- building it
  solid(x0, z0, x1, z1, h, y0 = 0) {
    this.boxes.push({ x0, x1, z0, z1, h, y0 });
  }

  seat(x, z, rot, o = {}) {
    const desk = o.desk === false ? null : { x: x + Math.sin(rot) * 0.56, z: z + Math.cos(rot) * 0.56 };
    const s = { i: this.seats.length, x, z, wx: this.ox + x, wz: this.oz + z, y: this.floor, rot, desk, back: o.back !== false, kind: o.kind || 'chair', npc: null };
    this.seats.push(s);
    return s;
  }

  addSign(lines, o, x, y, z, ry) {
    const m = sign(lines, o);
    m.position.set(x, y, z);
    m.rotation.y = ry;
    this.root.add(m);
    return m;
  }

  /** Soft light from all round, for reflections and the corners no lamp reaches. */
  ambient(k) {
    const pm = new THREE.PMREMGenerator(this.game.renderer);
    this.scene.environment = pm.fromScene(new RoomEnvironment(), 0.04).texture;
    pm.dispose();
    this.scene.environmentIntensity = k;
  }

  /** One of the people who are always here. */
  person(rnd, x, z, rot, state, coat = 0) {
    const c = new Character({ ...randomLook(rnd) }, { bike: false, detail: 0.7 });
    if (coat) c.setCoat(coat);
    c.root.scale.setScalar(0.94 + rnd() * 0.1);
    c.root.position.set(x, 0, z);
    c.root.rotation.y = rot;
    this.root.add(c.root);
    const n = { char: c, state, seat: null };
    this.npcs.push(n);
    return n;
  }

  /** Shadows follow the graphics setting (none on Low). */
  setQuality(q) {
    const on = q !== 'low';
    if (this.down.castShadow !== on) this.down.castShadow = this.sun.castShadow = on;
  }

  // ---------------------------------------------------------------------------------------------- physics
  groundHeight(x, z, yRef) {
    const lx = x - this.ox, lz = z - this.oz, F = this.floor;
    let h = F;
    for (const b of this.boxes) {
      if (b.y0 || b.h > 1.2 || lx < b.x0 || lx > b.x1 || lz < b.z0 || lz > b.z1) continue;
      if (F + b.h > h && yRef > F + b.h - 0.25) h = F + b.h; // you can hop up onto the tables (please don't, people are studying)
    }
    return h;
  }

  collide(pos, r) {
    const { ox, oz, W, D } = this, feet = pos.y - this.floor;
    let hit = false;
    for (let iter = 0; iter < 3; iter++) {
      let moved = false;
      let lx = pos.x - ox, lz = pos.z - oz;
      const cx = Math.min(W - r, Math.max(r, lx)), cz = Math.min(D - r, Math.max(r, lz));
      if (cx !== lx || cz !== lz) (lx = cx), (lz = cz), (moved = true);
      for (const p of this.planes) {
        if (lz > p.z1) continue;
        const d = p.nx * lx + p.nz * lz - p.d - r;
        if (d < -1e-6) (lx -= p.nx * d), (lz -= p.nz * d), (moved = true);
      }
      for (const b of this.boxes) {
        if (b.y0 || feet > b.h - 0.2 || lx < b.x0 - r || lx > b.x1 + r || lz < b.z0 - r || lz > b.z1 + r) continue;
        const px = Math.min(b.x1, Math.max(b.x0, lx)), pz = Math.min(b.z1, Math.max(b.z0, lz));
        const dx = lx - px, dz = lz - pz, d = Math.hypot(dx, dz);
        if (d >= r) continue;
        if (d > 1e-6) {
          lx = px + (dx / d) * r;
          lz = pz + (dz / d) * r;
        } else {
          // right inside it: out through the nearest side
          const e = [lx - b.x0, b.x1 - lx, lz - b.z0, b.z1 - lz], m = Math.min(...e);
          if (m === e[0]) lx = b.x0 - r;
          else if (m === e[1]) lx = b.x1 + r;
          else if (m === e[2]) lz = b.z0 - r;
          else lz = b.z1 + r;
        }
        moved = true;
      }
      if (!moved) break;
      pos.x = lx + ox;
      pos.z = lz + oz;
      hit = true;
    }
    return hit;
  }

  /** How far along a→b the camera can go before a wall, the ceiling or something tall is in the way (0..1). */
  rayClear(a, b, pad = 0.35) {
    const ax = a.x - this.ox, az = a.z - this.oz, ay = a.y - this.floor;
    const dx = b.x - a.x, dy = b.y - a.y, dz = b.z - a.z;
    const len = Math.hypot(dx, dy, dz) || 1;
    let best = 1;
    const out = (p, d, lo, hi) => {
      if (d > 1e-9) best = Math.min(best, (hi - p) / d);
      else if (d < -1e-9) best = Math.min(best, (lo - p) / d);
    };
    out(ax, dx, 0.12, this.W - 0.12);
    out(az, dz, 0.12, this.D - 0.12);
    out(ay, dy, 0.15, this.H - 0.5);
    for (const p of this.planes) {
      const v = p.nx * dx + p.nz * dz;
      if (v > -1e-9) continue;
      const t = (p.d + 0.12 - p.nx * ax - p.nz * az) / v;
      if (az + dz * t < p.z1) best = Math.min(best, t);
    }
    for (const q of this.boxes) {
      if (q.h < 1.4) continue;
      let t0 = 0, t1 = best, ok = true;
      for (const [p, d, lo, hi] of [[ax, dx, q.x0, q.x1], [az, dz, q.z0, q.z1], [ay, dy, q.y0 || -1, q.h]]) {
        if (Math.abs(d) < 1e-9) {
          if (p < lo || p > hi) ok = false;
        } else {
          const u = (lo - p) / d, v = (hi - p) / d;
          t0 = Math.max(t0, Math.min(u, v));
          t1 = Math.min(t1, Math.max(u, v));
        }
        if (!ok || t0 > t1) {
          ok = false;
          break;
        }
      }
      if (ok) best = Math.min(best, t0);
    }
    return Math.max(0, Math.min(1, best - pad / len));
  }

  // ---------------------------------------------------------------------------------------------- using it
  /** Is someone (one of the regulars, or another player) already in this seat? */
  taken(seat) {
    if (seat.npc && seat.npc.char.root.visible) return true;
    for (const r of this.game.others.remote.values()) {
      if (r.inside === this.code && r.mode === 'sit' && Math.hypot(r.to.x - seat.wx, r.to.z - seat.wz) < 0.45) return true;
    }
    return false;
  }

  /** The people who are always here move a little, and give up their seat if another player has it. */
  updatePeople(dt) {
    const sitters = [];
    for (const r of this.game.others.remote.values()) if (r.inside === this.code && r.mode === 'sit') sitters.push(r.to);
    for (const n of this.npcs) {
      if (n.seat) n.char.root.visible = !sitters.some((q) => Math.hypot(q.x - n.seat.wx, q.z - n.seat.wz) < 0.45);
      if (n.char.root.visible) n.char.animate(dt, n.state);
    }
  }
}
