import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { BPM, beatClock, Character, DANCES } from '../player/character.js';
import { mulberry32 } from '../util/math.js';
import { box, cyl, GOLD, MAROON } from './interior.js';
import { randomLook } from './life.js';

/**
 * DJ Mingz, live on BSB Field: a stage on the clear patch at the field's south-east corner, a crowd dancing in front of
 * it, more people wandering over to join, and anyone can walk into the crowd and dance (E). No sound: just the look of
 * it, everyone bouncing on the same beat (the beat comes off the wall clock, so it's the same beat in every game).
 *
 * The stage faces south. Its own frame: x across the front (east is +x), z out towards the crowd, the front edge of the
 * deck at z = 0. With the stage facing south that frame is the world's, moved to FRONT.
 */
const FRONT = [-124, 146];
const DW = 12, DD = 6, DH = 1.2, TH = 6.6; // deck width, depth, height; the truss's height above the deck
const CROWD = { x0: -9, x1: 9, z0: 3, z1: 17 }; // where the crowd stands
const N_DANCERS = 30;
const at = (lx, lz) => ({ x: FRONT[0] + lx, z: FRONT[1] + lz });
const local = (x, z) => ({ x: x - FRONT[0], z: z - FRONT[1] });

export const DJ = 'DJ Mingz';

/** Nothing on the map stands where the stage is: drop the trees and street furniture there. (Before the world is built.) */
export function addConcert(data) {
  const clear = (x, z) => {
    const p = local(x, z);
    return p.x > -DW / 2 - 3.5 && p.x < DW / 2 + 3.5 && p.z > -DD - 3 && p.z < 3;
  };
  const keep = [];
  for (let k = 0; k < data.trees.length; k += 4) if (!clear(data.trees[k], data.trees[k + 1])) keep.push(data.trees[k], data.trees[k + 1], data.trees[k + 2], data.trees[k + 3]);
  data.trees = keep;
  for (const key of Object.keys(data.props)) if (Array.isArray(data.props[key])) data.props[key] = data.props[key].filter((p) => !Array.isArray(p) || !clear(p[0], p[1]));
}

/** The big screen at the back of the stage: DJ MINGZ over colour that rolls along and flashes on the beat. */
function screenMaterial() {
  const c = document.createElement('canvas');
  c.width = 1024;
  c.height = 400;
  const g = c.getContext('2d');
  g.fillStyle = '#000';
  g.fillRect(0, 0, 1024, 400);
  g.fillStyle = '#fff';
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.font = '800 190px "Barlow Condensed", "Barlow", sans-serif';
  g.fillText('DJ MINGZ', 512, 170, 980);
  g.font = '700 54px "Barlow Condensed", "Barlow", sans-serif';
  g.fillText('LIVE ON BSB FIELD', 512, 320, 900);
  const tex = new THREE.CanvasTexture(c);
  return new THREE.ShaderMaterial({
    uniforms: { uText: { value: tex }, uTime: { value: 0 }, uPulse: { value: 0 } },
    vertexShader: /* glsl */ `varying vec2 vUv; void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
    fragmentShader: /* glsl */ `
      uniform sampler2D uText; uniform float uTime, uPulse; varying vec2 vUv;
      void main() {
        vec3 bg = 0.5 + 0.5 * cos(6.2832 * (vec3(0.0, 0.33, 0.67) + vUv.x * 0.7 - vUv.y * 0.3 + uTime * 0.18));
        bg *= 0.35 + 0.65 * smoothstep(0.35, 0.65, fract(vUv.x * 3.0 - uTime * 0.5 + vUv.y));
        float t = texture2D(uText, vUv).r;
        vec3 col = mix(bg * (0.55 + 0.6 * uPulse), vec3(1.0, 0.86, 0.55) * (1.1 + 0.5 * uPulse), t);
        vec2 dot = abs(fract(vUv * vec2(240.0, 94.0)) - 0.5);
        col *= 0.72 + 0.28 * step(max(dot.x, dot.y), 0.36); // the LED grid
        gl_FragColor = vec4(col * 1.6, 1.0);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  });
}

/** A name over someone's head. */
function nameSprite(text) {
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 64;
  const g = c.getContext('2d');
  g.font = '800 32px "Barlow Condensed", "Barlow", sans-serif';
  const w = Math.min(244, g.measureText(text).width + 30);
  g.fillStyle = 'rgba(122, 0, 60, 0.92)';
  g.beginPath();
  g.roundRect((256 - w) / 2, 10, w, 44, 12);
  g.fill();
  g.fillStyle = GOLD;
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.fillText(text, 128, 33, 230);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, transparent: true, depthWrite: false }));
  s.scale.set(1.7, 0.42, 1);
  s.position.y = 2.3;
  s.renderOrder = 10;
  return s;
}

export class Concert {
  constructor(world) {
    this.world = world;
    this.group = new THREE.Group();
    this.group.name = 'concert';
    // the deck stands level at the highest ground under it
    const ys = [];
    for (const [x, z] of [[-DW / 2, -DD], [DW / 2, -DD], [-DW / 2, 0], [DW / 2, 0], [0, -DD / 2]]) {
      const p = at(x, z);
      ys.push(world.groundHeight(p.x, p.z));
    }
    this.base = Math.max(...ys);
    this.low = Math.min(...ys);
    this.group.position.set(FRONT[0], this.base, FRONT[1]);
    this.t = 0;
    this.build();
    this.solid();
    this.people();
    /** In front of the crowd, the way the announcement and the passport point to it ({ x, z, nx, nz } like a door). */
    const s = at(0, CROWD.z1 - 2);
    this.spot = { x: s.x, z: s.z, nx: 0, nz: 1 };
  }

  // ------------------------------------------------------------------------------------------------ the stage
  build() {
    const S = [], drop = this.base - this.low + 0.3;
    const BLACK = '#17181a', DECK = '#2a2c2f', ALU = '#b8bcc0';
    // the deck on its skirt, and steps up the back
    S.push(box(DW, 0.12, DD, DECK, 0, DH - 0.06, -DD / 2), box(DW - 0.1, DH + drop, DD - 0.1, BLACK, 0, (DH - drop) / 2 - 0.06, -DD / 2));
    S.push(box(DW + 0.02, 0.05, 0.03, GOLD, 0, DH - 0.03, 0.01));
    for (let i = 0; i < 4; i++) S.push(box(1.4, 0.3 * (i + 1), 0.34, BLACK, DW / 2 - 1.2, (0.3 * (i + 1) - drop) / 2, -DD - 0.17 - (3 - i) * 0.34));
    // the truss: four towers and a frame across the top
    const rail = (len, x, y, z, axis) => S.push(box(axis === 'x' ? len : 0.05, axis === 'y' ? len : 0.05, axis === 'z' ? len : 0.05, ALU, x, y, z));
    const tower = (x, z) => {
      for (const dx of [-0.15, 0.15]) for (const dz of [-0.15, 0.15]) rail(TH, x + dx, DH + TH / 2, z + dz, 'y');
      for (let y = DH + 0.3; y < DH + TH; y += 0.6) for (const d of [-0.15, 0.15]) rail(0.3, x, y, z + d, 'x'), rail(0.3, x + d, y, z, 'z');
    };
    const beam = (x0, z0, x1, z1) => {
      const axis = x0 === x1 ? 'z' : 'x', len = Math.hypot(x1 - x0, z1 - z0), cx = (x0 + x1) / 2, cz = (z0 + z1) / 2;
      for (const dy of [-0.15, 0.15]) for (const d of [-0.15, 0.15]) rail(len, axis === 'x' ? cx : cx + d, DH + TH + dy, axis === 'x' ? cz + d : cz, axis);
      for (let s = -len / 2 + 0.3; s < len / 2; s += 0.6) rail(0.3, axis === 'x' ? cx + s : cx, DH + TH, axis === 'x' ? cz : cz + s, axis === 'x' ? 'z' : 'x');
    };
    const TX = DW / 2 + 0.2;
    for (const x of [-TX, TX]) for (const z of [0.1, -DD + 0.3]) tower(x, z);
    beam(-TX, 0.1, TX, 0.1);
    beam(-TX, -DD + 0.3, TX, -DD + 0.3);
    beam(-TX, 0.1, -TX, -DD + 0.3);
    beam(TX, 0.1, TX, -DD + 0.3);
    // a banner along the front
    this.banner = new THREE.Mesh(new THREE.PlaneGeometry(7, 0.75), new THREE.MeshBasicMaterial({ map: bannerTexture() }));
    this.banner.position.set(0, DH + TH - 0.7, 0.32);
    this.group.add(this.banner);
    // the screen at the back, in its frame
    S.push(box(9.4, 4.2, 0.3, BLACK, 0, DH + 2.55, -DD + 0.15));
    this.screen = new THREE.Mesh(new THREE.PlaneGeometry(9, 3.8), screenMaterial());
    this.screen.position.set(0, DH + 2.55, -DD + 0.31);
    this.group.add(this.screen);
    // the speakers, stacked either side of the deck on the grass, and subs along the front
    const cab = (x, y, z, w, h) => {
      S.push(box(w, h, 0.9, BLACK, x, y + h / 2, z));
      const cones = h > 0.9 ? [[0, h * 0.68, 0.22], [0, h * 0.3, 0.3]] : [[-w / 4, h / 2, 0.26], [w / 4, h / 2, 0.26]];
      for (const [cx, cy, r] of cones) S.push(cyl(r, r, 0.04, '#2e3134', x + cx, y + cy, z + 0.45, 18, { rx: Math.PI / 2 }), cyl(r * 0.3, r * 0.3, 0.05, '#55595d', x + cx, y + cy, z + 0.46, 10, { rx: Math.PI / 2 }));
    };
    for (const s of [-1, 1]) {
      const x = s * (DW / 2 + 1.3), g = -drop + 0.3;
      cab(x, g, -0.6, 1.3, 1.1);
      cab(x, g + 1.1, -0.6, 1.3, 1.1);
      cab(x, g + 2.2, -0.6, 1.1, 1.6);
      S.push(box(1.4, 0.2, 1.1, BLACK, x, g + 0.1 - 0.2, -0.6));
    }
    // a crowd barrier
    for (let x = -DW / 2 - 2.6; x < DW / 2 + 2.7; x += 2.2) {
      S.push(box(2.1, 0.06, 0.06, ALU, x + 1.05, 1.1 - drop + 0.3, 1.6), box(2.1, 0.06, 0.06, ALU, x + 1.05, 0.25 - drop + 0.3, 1.6));
      for (let k = 0.2; k < 2.1; k += 0.18) S.push(box(0.025, 0.85, 0.025, ALU, x + k, 0.68 - drop + 0.3, 1.6));
      S.push(box(0.05, 1.1, 0.5, ALU, x, 0.55 - drop + 0.3, 1.6));
    }
    // the DJ booth: a table with a maroon front, two decks and a mixer, and a laptop
    S.push(box(2.8, 1.0, 0.9, BLACK, 0, DH + 0.5, -2.6), box(2.84, 0.04, 0.94, '#3a3d40', 0, DH + 1.02, -2.6));
    S.push(box(2.0, 0.6, 0.02, MAROON, 0, DH + 0.55, -2.14), box(2.0, 0.05, 0.022, GOLD, 0, DH + 0.88, -2.138));
    S.push(box(0.42, 0.06, 0.32, '#1f2124', 0, DH + 1.07, -2.65));
    for (let i = 0; i < 6; i++) S.push(box(0.025, 0.02, 0.12, '#cfd3d6', -0.15 + i * 0.06, DH + 1.11, -2.62));
    S.push(box(0.34, 0.012, 0.24, '#8f959b', 0, DH + 1.04, -2.92), box(0.34, 0.22, 0.012, '#8f959b', 0, DH + 1.15, -3.04, { rx: 0.25 }));
    this.platters = [];
    for (const s of [-1, 1]) {
      S.push(box(0.5, 0.08, 0.4, '#26282b', s * 0.75, DH + 1.08, -2.62));
      const pl = new THREE.Mesh(mergeGeometries([cyl(0.15, 0.15, 0.02, '#111213', 0, 0, 0, 24), box(0.04, 0.022, 0.04, '#d6d9dc', 0.09, 0.002, 0), cyl(0.05, 0.05, 0.023, '#b3262d', 0, 0, 0, 12)]), this.flatMat());
      pl.position.set(s * 0.72, DH + 1.13, -2.62);
      this.platters.push(pl);
      this.group.add(pl);
    }
    const stage = new THREE.Mesh(mergeGeometries(S), this.flatMat());
    stage.castShadow = stage.receiveShadow = true;
    this.group.add(stage);
    this.lights();
  }

  flatMat() {
    return (this._mat ||= new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.7, metalness: 0.15 }));
  }

  /** Moving heads along the front truss, throwing coloured beams that sweep about. */
  lights() {
    this.heads = [];
    const cone = new THREE.CylinderGeometry(0.06, 1.1, 11, 18, 1, true).translate(0, -5.5, 0);
    const n = 6;
    for (let i = 0; i < n; i++) {
      const pivot = new THREE.Group();
      pivot.position.set(-DW / 2 + 1 + (i * (DW - 2)) / (n - 1), DH + TH - 0.3, 0.1);
      const body = new THREE.Mesh(new THREE.BoxGeometry(0.28, 0.34, 0.28), new THREE.MeshStandardMaterial({ color: '#1b1c1e', roughness: 0.5 }));
      body.position.y = -0.17;
      const beam = new THREE.Mesh(cone, new THREE.MeshBasicMaterial({ color: '#ffffff', transparent: true, opacity: 0.16, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide, fog: false }));
      beam.renderOrder = 5;
      pivot.add(body, beam);
      this.group.add(pivot);
      this.heads.push({ pivot, beam, i });
    }
  }

  /** The stage, the speaker stacks and the barrier stand in the way. */
  solid() {
    const cc = this.world.carColliders;
    if (!cc) return;
    const y0 = this.low - 0.5, y1 = this.base + DH + TH;
    const seg = (ax, az, bx, bz) => {
      const A = at(ax, az), B = at(bx, bz), s = { ax: A.x, az: A.z, bx: B.x, bz: B.z, y0, y1 };
      cc.insert(s, Math.min(s.ax, s.bx), Math.min(s.az, s.bz), Math.max(s.ax, s.bx), Math.max(s.az, s.bz));
    };
    const rect = (x0, z0, x1, z1) => (seg(x0, z0, x1, z0), seg(x1, z0, x1, z1), seg(x1, z1, x0, z1), seg(x0, z1, x0, z0));
    rect(-DW / 2 - 2.6, -DD - 1.6, DW / 2 + 2.6, 1.6); // the deck, the stacks, the steps, and the barrier along the front
  }

  // ------------------------------------------------------------------------------------------------ the people
  people() {
    const rnd = (this.rnd = mulberry32(Math.floor(Date.now() / 864e5) * 131 + 7));
    // DJ Mingz behind the decks, headphones on
    const dj = (this.dj = new Character({ skin: 3, hair: 'short', hairCol: 0, top: 'hoodie', topCol: '#141517', pants: '#1b1b1d', shoes: '#ece8df', backpack: false, glasses: false, toque: false }, { bike: false, detail: 0.9 }));
    dj.root.position.set(0, DH, -3.3);
    const phones = new THREE.Mesh(
      mergeGeometries([
        new THREE.TorusGeometry(0.135, 0.016, 6, 20, Math.PI).toNonIndexed().translate(0, 0.115, 0.0), // the band, ear to ear over the top
        new THREE.CylinderGeometry(0.055, 0.055, 0.045, 14).toNonIndexed().rotateZ(Math.PI / 2).translate(0.13, 0.1, 0.01),
        new THREE.CylinderGeometry(0.055, 0.055, 0.045, 14).toNonIndexed().rotateZ(Math.PI / 2).translate(-0.13, 0.1, 0.01),
      ].map((g) => (g.deleteAttribute('uv'), g))),
      new THREE.MeshStandardMaterial({ color: '#1d1e20', roughness: 0.4 }),
    );
    dj.B.head.add(phones);
    dj.root.add(nameSprite('DJ MINGZ'));
    this.group.add(dj.root);
    // the crowd: spots spread over the area, closer together near the front
    this.dancers = [];
    for (let i = 0; i < N_DANCERS; i++) {
      const c = new Character(randomLook(rnd), { bike: false, detail: 0.7 });
      c.root.scale.setScalar(0.94 + rnd() * 0.1);
      const z = CROWD.z0 + Math.pow(rnd(), 1.4) * (CROWD.z1 - CROWD.z0), w = 4 + (z - CROWD.z0) * 0.45;
      const home = { x: (rnd() * 2 - 1) * Math.min(w, CROWD.x1), z };
      const d = { c, home, x: home.x, z: home.z, style: Math.floor(rnd() * DANCES), lag: (rnd() - 0.5) * 0.5, state: 'dance', t: 20 + rnd() * 90, from: null, acc: 0, y: 0 };
      // a few of them are still on their way over
      if (i % 6 === 5) this.goOut(d, true);
      this.place(d);
      this.group.add(c.root);
      this.dancers.push(d);
    }
  }

  /** Somewhere off across the field, where people come from and go back to. */
  edge() {
    const r = this.rnd, a = (r() - 0.5) * 2.2;
    return { x: Math.sin(a) * 42, z: CROWD.z0 + 6 + Math.cos(a) * 36 };
  }

  goOut(d, arriving = false) {
    const e = this.edge();
    if (arriving) {
      // start out on the edge and walk in
      Object.assign(d, { x: e.x, z: e.z, state: 'in' });
    } else Object.assign(d, { state: 'out', to: e });
  }

  place(d) {
    const p = at(d.x, d.z);
    d.y = this.world.groundHeight(p.x, p.z) - this.base;
    d.c.root.position.set(d.x, d.y, d.z);
  }

  /** Every frame (outside). */
  update(dt, camera, player) {
    this.t += dt;
    const beat = beatClock(), b = beat * (BPM / 60);
    const cam = local(camera.position.x, camera.position.z), dc = Math.hypot(cam.x, cam.z + 6);
    const on = dc < 260;
    this.group.visible = on;
    if (!on) return;
    // the screen, the beams, the decks
    const u = this.screen.material.uniforms;
    u.uTime.value = this.t;
    u.uPulse.value = Math.exp(-(b % 1) * 5);
    for (const pl of this.platters) pl.rotation.y -= dt * 3.5;
    const hue = (this.t * 0.05) % 1;
    for (const h of this.heads) {
      const k = h.i - 2.5;
      h.pivot.rotation.x = -0.75 - Math.sin(this.t * 0.7 + h.i) * 0.3; // (negative: out over the crowd)
      h.pivot.rotation.z = Math.sin(this.t * 0.9 + h.i * 1.3) * 0.6 + k * 0.08;
      h.beam.material.color.setHSL((hue + h.i / 12 + (Math.floor(b / 8) % 2) * 0.5) % 1, 1, 0.55);
      h.beam.material.opacity = 0.06 + 0.08 * Math.exp(-(b % 1) * 4);
    }
    const near = dc < 150;
    this.dj.root.visible = near;
    if (near) this.dj.animate(dt, { mode: 'dj', beat });
    // the crowd: dancing, or walking over, or wandering off
    for (const d of this.dancers) {
      if (d.state === 'gone') {
        if ((d.t -= dt) < 0) {
          d.c.setLook(randomLook(this.rnd));
          d.style = Math.floor(this.rnd() * DANCES);
          this.goOut(d, true);
          d.c.root.visible = true;
        }
        continue;
      }
      let speed = 0;
      if (d.state === 'dance') {
        if ((d.t -= dt) < 0) this.goOut(d);
        // face the stage
        d.c.root.rotation.y = Math.atan2(-d.x * 0.6, -(d.z + 3));
      } else {
        const to = d.state === 'in' ? d.home : d.to, dx = to.x - d.x, dz = to.z - d.z, L = Math.hypot(dx, dz);
        if (L < 0.2) {
          if (d.state === 'in') (d.state = 'dance'), (d.t = 40 + this.rnd() * 100), this.place(d);
          else (d.state = 'gone'), (d.t = 4 + this.rnd() * 18), (d.c.root.visible = false);
        } else {
          speed = 1.35;
          const s = Math.min(L, speed * dt);
          d.x += (dx / L) * s;
          d.z += (dz / L) * s;
          d.c.root.rotation.y = Math.atan2(dx, dz);
          if ((d.acc += dt) > 0.25) (d.acc = 0), this.place(d);
          d.c.root.position.set(d.x, d.y, d.z);
        }
      }
      // far away: hide them; middling: animate every other frame
      const far = Math.hypot(d.x - cam.x, d.z - cam.z);
      d.c.root.visible = d.state !== 'gone' && far < 150;
      if (!d.c.root.visible) continue;
      d.c.mesh.castShadow = far < 45;
      d.skip = far > 70 ? !d.skip : false;
      if (d.skip) continue;
      const step = far > 70 ? dt * 2 : dt;
      d.c.animate(step, d.state === 'dance' ? { mode: 'dance', style: d.style, beat, lag: d.lag } : { mode: 'walk', speed });
    }
  }

  /** Bump into the people in the crowd like anyone else. */
  collide(pos) {
    const p = local(pos.x, pos.z);
    if (Math.abs(p.x) > 50 || p.z < -20 || p.z > 60) return;
    for (const d of this.dancers) {
      if (d.state === 'gone') continue;
      const dx = p.x - d.x, dz = p.z - d.z, L = Math.hypot(dx, dz);
      if (L < 0.5 && L > 1e-4) {
        pos.x = FRONT[0] + d.x + (dx / L) * 0.5;
        pos.z = FRONT[1] + d.z + (dz / L) * 0.5;
      }
    }
  }

  /** In the crowd (or near enough to it) to dance. */
  inCrowd(pos) {
    const p = local(pos.x, pos.z);
    return p.x > CROWD.x0 - 4 && p.x < CROWD.x1 + 4 && p.z > 1.8 && p.z < CROWD.z1 + 5;
  }

  /** Close enough to the front to read about the DJ. */
  nearStage(pos) {
    const p = local(pos.x, pos.z);
    return Math.abs(p.x) < 5 && p.z > 1.6 && p.z < 4.5;
  }

  /** Where to stand to look at the DJ (for the info card). */
  get anchor() {
    const p = at(0, 2);
    return { x: p.x, z: p.z, r: 25 };
  }
}

function bannerTexture() {
  const c = document.createElement('canvas');
  c.width = 1024;
  c.height = 110;
  const g = c.getContext('2d');
  g.fillStyle = MAROON;
  g.fillRect(0, 0, 1024, 110);
  g.fillStyle = GOLD;
  g.fillRect(0, 0, 1024, 7);
  g.fillRect(0, 103, 1024, 7);
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.font = '800 62px "Barlow Condensed", "Barlow", sans-serif';
  g.fillText('BSB FIELD  ·  DJ MINGZ  ·  LIVE', 512, 58, 990);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}
