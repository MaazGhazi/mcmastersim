import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { U } from '../render/shaders.js';
import { mulberry32 } from '../util/math.js';
import { ball, box, canvasTexture, chairGeo, cyl, Interior, part, WHITE } from './interior.js';

/**
 * What every library you can study in shares (Mills and the Health Sciences Library; Thode came first and has its own
 * copy): seats you sit down in and start a focus timer at, a laptop in front of everyone with a session on, the regulars
 * with their heads down, ceiling light plus daylight through one wall of windows, and a view out of them.
 *
 * Subclasses set `door` (the doorway, in the room's own metres, and which wall: 'n' | 'w') and build the room in build(),
 * pushing flat-colour pieces into this.S and calling the helpers below.
 */
export class LibraryInterior extends Interior {
  constructor(game, o) {
    super(game, o);
    this.study = true; // sitting at a desk here starts the study card
    this.short = o.short; // "Mills · Study"
    this.breakTip = o.breakTip;
    this.desk = o.desk; // { x, z, title, blurb }: the service desk's info card
    this.win = o.win; // the wall the windows are in: 'e' | 'w'
    this.doorAt = o.at;
    this.doorWall = o.wall; // 'n' | 'w'
    this.extras = []; // more things E can do: { x, z, r, item }
    this.laptops = [];
    this.S = []; // flat-colour pieces
    this.books = []; // faces of books
    this.glass = [];
    this.glow = []; // things that light themselves
    this.chairs = [chairGeo('#3b4147'), chairGeo('#6a2440'), chairGeo('#34505f')];
    this.chairN = 0;
    this.shells = {};
    this.build();
    this.light();
    this.populate();
  }

  /** Just inside the doors, facing the room. */
  spawn() {
    const { x, z } = this.doorAt;
    return this.doorWall === 'n' ? { x: this.ox + x, z: this.oz + z + 1.7, heading: 0 } : { x: this.ox + x + 1.7, z: this.oz + z, heading: Math.PI / 2 };
  }

  // ---------------------------------------------------------------------------------------------- the kit
  /** A chair you can sit in (the seat is pulled up to a desk in front of it unless o.desk is false). */
  chair(x, z, rot, o, shell) {
    const n = this.chairN++;
    const g = (shell != null ? (this.shells[shell] ||= chairGeo(shell)) : this.chairs[n % 7 === 3 ? 1 : n % 5 === 0 ? 2 : 0]).clone();
    this.S.push(g.rotateY(rot).translate(x, 0, z));
    return this.seat(x, z, rot, o);
  }

  /** A table for six, long side along x (or z with `alongZ`), with a chair at each place. */
  table(x, z, { alongZ = false, top = '#b48d60', under = '#7a583b', lamps = null, len = 2.5, shell } = {}) {
    const S = this.S, lw = alongZ ? 1.1 : len, ld = alongZ ? len : 1.1;
    S.push(box(lw, 0.05, ld, top, x, 0.72, z), box(lw - 0.2, 0.08, ld - 0.2, under, x, 0.66, z));
    for (const k of [-1, 1]) {
      if (alongZ) S.push(box(0.7, 0.66, 0.05, '#555a5f', x, 0.33, z + k * (len / 2 - 0.2)));
      else S.push(box(0.05, 0.66, 0.7, '#555a5f', x + k * (len / 2 - 0.2), 0.33, z));
    }
    this.solid(x - lw / 2, z - ld / 2, x + lw / 2, z + ld / 2, 0.75);
    for (const k of [-0.8, 0, 0.8]) {
      if (alongZ) {
        this.chair(x - 0.88, z + k, Math.PI / 2, undefined, shell);
        this.chair(x + 0.88, z + k, -Math.PI / 2, undefined, shell);
      } else {
        this.chair(x + k, z - 0.88, 0, undefined, shell);
        this.chair(x + k, z + 0.88, Math.PI, undefined, shell);
      }
    }
    // reading lamps down the middle: green banker's lamps, or white task lights
    if (lamps) for (const k of [-0.8, 0.8]) this.lamp(alongZ ? x : x + k, alongZ ? z + k : z, lamps, alongZ);
  }

  lamp(x, z, kind, alongZ) {
    const S = this.S;
    if (kind === 'green') {
      S.push(box(0.14, 0.02, 0.1, '#8a6a2c', x, 0.76, z), cyl(0.012, 0.012, 0.26, '#b08d3c', x, 0.89, z, 6));
      S.push(part(new THREE.CylinderGeometry(0.035, 0.09, 0.09, 12, 1, true, 0, Math.PI), '#1f5a3a', { ry: alongZ ? Math.PI / 2 : 0, x, y: 1.03, z }));
      this.glow.push(box(alongZ ? 0.03 : 0.17, 0.015, alongZ ? 0.17 : 0.03, '#ffffff', x, 0.985, z));
    } else {
      S.push(cyl(0.06, 0.07, 0.02, '#d8d5cf', x, 0.755, z), cyl(0.01, 0.01, 0.38, '#d8d5cf', x, 0.95, z, 6), box(0.3, 0.025, 0.06, '#d8d5cf', x, 1.14, z, { ry: alongZ ? Math.PI / 2 : 0 }));
    }
  }

  /** A double-sided range of shelves, `len` long along x (or z with `alongZ`), full of books. */
  stacks(x, z, len, { alongZ = false, h = 2.25, shelf = WHITE, k = 0 } = {}) {
    const S = this.S;
    const w = alongZ ? 0.66 : len, d = alongZ ? len : 0.66;
    S.push(box(w, 0.05, d, shelf, x, h, z), box(alongZ ? 0.62 : len, 0.1, alongZ ? len : 0.62, '#57534d', x, 0.05, z));
    for (const s of [-1, 1]) S.push(alongZ ? box(0.66, h, 0.05, shelf, x, h / 2, z + s * len / 2) : box(0.05, h, 0.66, shelf, x + s * len / 2, h / 2, z));
    S.push(box(alongZ ? 0.44 : len - 0.06, h - 0.15, alongZ ? len - 0.06 : 0.44, '#191715', x, h / 2 + 0.03, z));
    for (const s of [-1, 1]) {
      const g = alongZ ? new THREE.BoxGeometry(0.02, h - 0.15, len - 0.06) : new THREE.BoxGeometry(len - 0.06, h - 0.15, 0.02);
      g.translate(alongZ ? x + s * 0.23 : x, h / 2 + 0.03, alongZ ? z : z + s * 0.23);
      this.books.push(bookUV(g, k * 0.37 + (s > 0 ? 0.5 : 0)));
    }
    this.solid(x - w / 2 - 0.03, z - d / 2 - 0.03, x + w / 2 + 0.03, z + d / 2 + 0.03, h);
  }

  /** A round table with four chairs round it. */
  roundTable(x, z, top = '#efe9dc', shell) {
    this.S.push(cyl(0.6, 0.6, 0.04, top, x, 0.73, z, 24), cyl(0.05, 0.05, 0.7, '#2c3033', x, 0.36, z, 8), cyl(0.3, 0.32, 0.03, '#2c3033', x, 0.015, z, 14));
    this.solid(x - 0.42, z - 0.42, x + 0.42, z + 0.42, 0.75);
    for (let k = 0; k < 4; k++) {
      const a = (k * Math.PI) / 2 + Math.PI / 4, cx = x - Math.sin(a) * 0.98, cz = z - Math.cos(a) * 0.98;
      const s = this.chair(cx, cz, a, undefined, shell);
      s.desk = { x: cx + Math.sin(a) * 0.5, z: cz + Math.cos(a) * 0.5 };
    }
  }

  planter(x, z, s = 1) {
    this.S.push(cyl(0.3 * s, 0.24 * s, 0.55, '#d9d4c8', x, 0.275, z), cyl(0.27 * s, 0.27 * s, 0.03, '#4a3a2c', x, 0.55, z));
    for (const [dx, dy, dz, r] of [[0, 0.55, 0, 0.42], [0.2, 0.3, 0.1, 0.3], [-0.18, 0.35, -0.12, 0.32], [0.05, 0.95, -0.05, 0.3]]) this.S.push(ball(r * s, dy > 0.5 ? '#3f6b45' : '#4d7a4c', x + dx * s, 0.75 + dy * s, z + dz * s));
    this.solid(x - 0.3, z - 0.3, x + 0.3, z + 0.3, 1.2);
  }

  column(x, z, s = 0.6, color = '#b9b3a8') {
    this.S.push(box(s, this.H, s, color, x, this.H / 2, z));
    this.solid(x - s / 2, z - s / 2, x + s / 2, z + s / 2, this.H);
  }

  /** Lawn, trees and the buildings across the way, seen through the windows on side `win` (unlit: dimmed by the hour). */
  outsideView(seed, blocks) {
    const { W, D } = this, east = this.win === 'e', OUT = [], leaves = [];
    const sx = east ? 1 : -1, edge = east ? W : 0;
    this.lawn = new THREE.Mesh(new THREE.PlaneGeometry(90, 140).rotateX(-Math.PI / 2).translate(edge + sx * 45, -0.25, D / 2), new THREE.MeshBasicMaterial());
    this.root.add(this.lawn);
    OUT.push(box(4, 0.02, 140, '#a9a59c', edge + sx * 8, -0.2, D / 2));
    for (const [x, z, w, h, d, c] of blocks) {
      OUT.push(box(w, h, d, c, edge + sx * x, h / 2, z));
      for (let y = 2.4; y < h - 1; y += 3.4) OUT.push(box(0.1, 1.5, d - 3, '#39424a', edge + sx * (x - w / 2) - sx * 0.06, y, z));
    }
    const rnd = mulberry32(seed);
    for (let i = 0; i < 14; i++) {
      const x = edge + sx * (6 + rnd() * 28), z = -25 + rnd() * (D + 50), s = 0.8 + rnd() * 0.6;
      OUT.push(cyl(0.16 * s, 0.22 * s, 3 * s, '#4f4136', x, 1.5 * s, z, 6));
      for (const [dx, dy, dz] of [[0, 0, 0], [0.9, -0.5, 0.3], [-0.8, -0.4, -0.5], [0.1, 0.9, -0.2]]) leaves.push(ball(1.7 * s, '#ffffff', x + dx * s, (4 + dy) * s, z + dz * s));
    }
    this.outside = new THREE.Mesh(mergeGeometries(OUT), new THREE.MeshBasicMaterial({ vertexColors: true }));
    this.leaves = new THREE.Mesh(mergeGeometries(leaves), new THREE.MeshBasicMaterial());
    this.root.add(this.outside, this.leaves);
  }

  /** Everything pushed so far, merged by material. Called at the end of build(). */
  finish({ booksTex, extra = [] }) {
    this.solidMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.82 });
    if (this.books.length) {
      const books = new THREE.Mesh(mergeGeometries(this.books), new THREE.MeshStandardMaterial({ map: booksTex, roughness: 0.85 }));
      books.receiveShadow = true;
      this.root.add(books);
    }
    if (this.glass.length) {
      const glass = new THREE.Mesh(mergeGeometries(this.glass), new THREE.MeshStandardMaterial({ vertexColors: true, transparent: true, opacity: 0.2, roughness: 0.08, depthWrite: false }));
      glass.renderOrder = 2;
      this.root.add(glass);
    }
    if (this.glow.length) this.root.add(new THREE.Mesh(mergeGeometries(this.glow), new THREE.MeshBasicMaterial({ color: new THREE.Color(2.1, 1.95, 1.7) })));
    for (const m of extra) this.root.add(m);
    this.laptopGeo = laptopGeo();
  }

  light() {
    const s = this.scene, { W, D, H } = this, F = this.floor;
    this.ambient(0.45);
    this.hemi = new THREE.HemisphereLight(0xfff1dc, 0x6a5a4c, 0.85);
    s.add(this.hemi);
    const cx = this.ox + W / 2, cz = this.oz + D / 2;
    // the ceiling lights, as one light straight down from just under them (see Thode)
    const down = (this.down = new THREE.DirectionalLight(0xfff0dc, 1.35));
    down.position.set(cx, F + H - 0.55, cz + 0.02);
    down.target.position.set(cx, F, cz);
    const dc = down.shadow.camera;
    dc.left = -W / 2 - 1;
    dc.right = W / 2 + 1;
    dc.top = D / 2 + 1;
    dc.bottom = -D / 2 - 1;
    dc.near = 0.02;
    dc.far = H;
    down.shadow.mapSize.set(2048, 2048);
    down.shadow.bias = -0.0006;
    down.shadow.normalBias = 0.02;
    // daylight slanting in through the windows
    const sx = this.win === 'e' ? 1 : -1, sun = (this.sun = new THREE.DirectionalLight(0xfff4e2, 2.4));
    sun.position.set(cx + sx * 45, F + 26, cz + 13);
    sun.target.position.set(cx, F + 1.2, cz);
    const sc = sun.shadow.camera, r = Math.max(W, D) * 0.75 + 4;
    sc.left = -r;
    sc.right = r;
    sc.top = r * 0.6;
    sc.bottom = -r * 0.6;
    sc.near = 5;
    sc.far = 95;
    sun.shadow.mapSize.set(2048, 1024);
    sun.shadow.bias = -0.0006;
    sun.shadow.normalBias = 0.03;
    s.add(down, down.target, sun, sun.target);
  }

  /** The regulars: students with their heads down (the same crowd for everyone, a different one each day), and `staff` standing about. */
  populate() {
    const S = this.S, sp = this.spawn(), lx = sp.x - this.ox, lz = sp.z - this.oz;
    const day = Math.floor(Date.now() / 864e5);
    const rnd = mulberry32(day * 7919 + this.code.charCodeAt(0) * 31);
    const pool = this.seats.filter((s) => Math.hypot(s.x - lx, s.z - lz) > 5);
    for (let k = 0; k < (this.regulars || 10) && pool.length; k++) {
      const s = pool.splice(Math.floor(rnd() * pool.length), 1)[0];
      const n = this.person(rnd, s.x, s.z, s.rot, { speed: 0, mode: 'sit', study: !!s.desk });
      n.seat = s;
      s.npc = n;
      if (!s.desk) continue;
      const rot = s.rot + (rnd() - 0.5) * 0.25;
      n.prop = (rnd() < 0.62 ? this.laptopGeo.clone() : bookGeo(['#6e2f2a', '#2f4a66', '#3d5a45'][k % 3])).rotateY(rot + Math.PI).translate(s.desk.x, 0.748, s.desk.z);
      S.push(n.prop);
      if (rnd() < 0.5) S.push(cyl(0.04, 0.035, 0.11, '#f3efe4', s.desk.x + Math.cos(s.rot) * 0.3, 0.8, s.desk.z - Math.sin(s.rot) * 0.3, 8));
    }
    for (const [x, z, rot, st] of this.staff || []) this.person(rnd, x, z, rot, { speed: 0, mode: 'walk', ...st });
    const mesh = new THREE.Mesh(mergeGeometries(S), this.solidMat);
    mesh.castShadow = mesh.receiveShadow = true;
    this.root.add(mesh);
    this.S = null;
  }

  /** What E would do from here. */
  interaction(pos) {
    const lx = pos.x - this.ox, lz = pos.z - this.oz;
    let best = null, bd = Infinity;
    const consider = (d, it) => {
      if (d < bd) (bd = d), (best = it);
    };
    const { x, z } = this.doorAt, dd = Math.hypot(lx - (this.doorWall === 'w' ? x + 0.9 : x), lz - (this.doorWall === 'n' ? z + 0.9 : z));
    if (dd < 2.3) consider(dd - 1.4, { type: 'leave', text: `Leave ${this.name}` });
    for (const s of this.seats) {
      const d = Math.hypot(lx - s.x, lz - s.z);
      if (d < 1.25 && d < bd + 0.5 && !this.taken(s)) consider(d - 0.5, { type: 'seat', seat: s, text: s.desk ? 'Sit down and study' : 'Sit down' });
    }
    const at = (x, z) => ({ x: this.ox + x, z: this.oz + z, r: 6 });
    const k = this.desk, ds = Math.hypot(lx - k.x, lz - k.z);
    if (ds < 2.2) consider(ds + 0.6, { type: 'info', text: 'Ask at the service desk', info: { title: k.title, meta: 'Service desk', blurb: k.blurb, anchor: at(k.x, k.z) } });
    for (const e of this.extras) {
      const d = Math.hypot(lx - e.x, lz - e.z);
      if (d < e.r) consider(d + 0.6, { ...e.item, info: e.item.info && { ...e.item.info, anchor: at(e.x, e.z) } });
    }
    return best;
  }

  /** Every frame while you're inside. `studying`: the seats of everyone with a session on, to give them a laptop. */
  update(dt, studying) {
    const day = 1 - U.uNight.value, un = this.game.sky.uniforms;
    this.sun.intensity = 2.4 * day;
    this.hemi.intensity = 0.75 + 0.2 * day;
    this.bg.copy(un.uHorizon.value).lerp(un.uZenith.value, 0.3);
    const dim = 0.06 + 0.94 * day, season = U.uSeason.value;
    this.lawn.material.color.set(season === 2 ? '#dfe5ea' : season === 1 ? '#8a8a4e' : '#6f8f4f').multiplyScalar(dim);
    this.outside.material.color.setScalar(dim);
    this.leaves.visible = season !== 2;
    this.leaves.material.color.set(season === 1 ? '#c2772e' : '#4c7741').multiplyScalar(dim);
    this.updatePeople(dt);
    let k = 0;
    for (const s of studying) {
      if (!s?.desk) continue;
      let m = this.laptops[k];
      if (!m) {
        m = this.laptops[k] = new THREE.Mesh(this.laptopGeo, this.solidMat);
        m.castShadow = true;
        this.root.add(m);
      }
      m.visible = true;
      m.position.set(s.desk.x, 0.748, s.desk.z);
      m.rotation.y = s.rot + Math.PI;
      k++;
    }
    for (; k < this.laptops.length; k++) this.laptops[k].visible = false;
  }
}

// ------------------------------------------------------------------------------------------------ pieces
/** UVs for a face of books: one repeat of the texture is 2.56 m wide and 2.1 m tall. */
function bookUV(g, uo) {
  const p = g.attributes.position, n = g.attributes.normal, uv = g.attributes.uv;
  for (let i = 0; i < p.count; i++) {
    const ax = Math.abs(n.getX(i));
    uv.setXY(i, (ax > 0.5 ? p.getZ(i) : p.getX(i)) / 2.56 + uo, p.getY(i) / 2.1);
  }
  return g;
}

export function laptopGeo() {
  return mergeGeometries([
    box(0.32, 0.016, 0.22, '#8f959b', 0, 0.008, 0),
    box(0.27, 0.004, 0.1, '#3a3f44', 0, 0.018, 0.03),
    box(0.32, 0.21, 0.012, '#8f959b', 0, 0.115, -0.135, { rx: -0.25 }),
    box(0.29, 0.18, 0.004, '#cfe6f7', 0, 0.116, -0.127, { rx: -0.25 }),
  ]);
}

export function bookGeo(cover) {
  return mergeGeometries([
    box(0.17, 0.02, 0.24, cover, -0.088, 0.012, 0, { rz: 0.06 }),
    box(0.17, 0.02, 0.24, cover, 0.088, 0.012, 0, { rz: -0.06 }),
    box(0.155, 0.012, 0.22, '#f1ece0', -0.086, 0.028, 0, { rz: 0.06 }),
    box(0.155, 0.012, 0.22, '#f1ece0', 0.086, 0.028, 0, { rz: -0.06 }),
    box(0.2, 0.012, 0.26, '#d9d2c2', 0.34, 0.006, 0.02, { ry: 0.2 }),
  ]);
}

/** Shelves of books, spines out, with call-number labels: one repeat is 2.56 m wide, five shelves. */
export const booksTexture = (seed = 42, pal = ['#6e2f2a', '#2f4a66', '#3d5a45', '#8a7648', '#2b2b30', '#c9c0aa', '#7b3f57', '#40607a', '#a35c33', '#56506e', '#31403a', '#93392f']) =>
  canvasTexture(512, 512, (g, w, h) => {
    const rnd = mulberry32(seed);
    g.fillStyle = '#191715';
    g.fillRect(0, 0, w, h);
    const rh = h / 5;
    for (let r = 0; r < 5; r++) {
      const floor = (r + 1) * rh - 9;
      g.fillStyle = '#8d877c';
      g.fillRect(0, floor, w, 9);
      for (let x = 0; x < w; ) {
        const bw = 7 + rnd() * 11;
        if (rnd() < 0.045) {
          x += bw * 2.2;
          continue;
        }
        const bh = rh * (0.56 + rnd() * 0.3);
        g.fillStyle = pal[Math.floor(rnd() * pal.length)];
        g.fillRect(x, floor - bh, bw - 1, bh);
        g.fillStyle = 'rgba(255,255,255,0.08)';
        g.fillRect(x, floor - bh, 1.5, bh);
        if (rnd() < 0.85) {
          g.fillStyle = '#e6e1d4';
          g.fillRect(x + 1.5, floor - 17, bw - 4, 9);
        }
        x += bw;
      }
    }
  });

/** A carpet of half-metre tiles in `base` colours with the odd `accent` one: one repeat is 4 m × 4 m. */
export const tileCarpet = (seed, base, accents = []) =>
  canvasTexture(512, 512, (g, w, h) => {
    const rnd = mulberry32(seed), s = w / 8;
    for (let r = 0; r < 8; r++) for (let c = 0; c < 8; c++) {
      const k = rnd(), a = accents.find((q) => k < q[1]);
      g.fillStyle = a ? a[0] : base[Math.floor(rnd() * base.length)];
      g.fillRect(c * s, r * s, s, s);
      g.fillStyle = 'rgba(0,0,0,0.14)';
      g.fillRect(c * s, r * s, s, 1);
      g.fillRect(c * s, r * s, 1, s);
    }
    for (let i = 0; i < 9000; i++) {
      g.fillStyle = rnd() < 0.5 ? 'rgba(255,255,255,0.05)' : 'rgba(0,0,0,0.07)';
      g.fillRect(rnd() * w, rnd() * h, 1.5, 1.5);
    }
  });

