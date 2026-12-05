import * as THREE from 'three';
import { Character } from '../player/character.js';
import { distToSeg, mulberry32 } from '../util/math.js';
import { randomLook } from './life.js';

// A GO double-decker waiting at the McMaster bus terminal (Platform 4). Body: a rounded box; the livery, windows,
// lights and destination sign are painted onto canvases and laid over its flat faces.
const WID = 2.55, CLEAR = 0.3;
const GO_GREEN = '#0b7a3b', GO_LIME = '#8cc63f', WHITE = '#f4f4f1', GLASS = '#1c252c';
// the kinds of bus at the terminal: GO double-deckers and HSR single-deckers
const GO = { L: 12.9, H: 4.0, double: true, main: GO_GREEN, accent: GO_LIME, mark: goMark, brand: 'GO Transit', fleet: '8304' };
const HSR = { L: 12.2, H: 3.15, double: false, main: '#123a73', accent: '#f2b51b', mark: hsrMark, brand: 'Hamilton Street Railway', fleet: '1406' };
const PX = 100; // canvas pixels per metre

function canvas(w, h) {
  const c = document.createElement('canvas');
  c.width = Math.round(w * PX);
  c.height = Math.round(h * PX);
  return [c, c.getContext('2d')];
}
const font = (px, weight = 800) => `${weight} ${px}px "Barlow Condensed", "Arial Narrow", Arial, sans-serif`;

/** The GO mark: white letters in a green rounded square. */
function goMark(g, x, y, s) {
  g.fillStyle = GO_GREEN;
  g.beginPath();
  g.roundRect(x, y, s, s, s * 0.18);
  g.fill();
  g.fillStyle = '#ffffff';
  g.font = font(Math.round(s * 0.62));
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.fillText('GO', x + s / 2, y + s * 0.54);
}

/** The HSR mark: white letters on a navy rounded square. */
function hsrMark(g, x, y, s) {
  g.fillStyle = '#123a73';
  g.beginPath();
  g.roundRect(x, y, s, s, s * 0.18);
  g.fill();
  g.fillStyle = '#ffffff';
  g.font = font(Math.round(s * 0.42));
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.fillText('HSR', x + s / 2, y + s * 0.54);
}

/** One side: windows on both decks, the door (on the kerb side), the green skirt and the GO mark. */
function sideTexture(spec, doorSide) {
  const { L, H } = spec;
  const hgt = H - CLEAR - 0.3;
  const [c, g] = canvas(L, hgt);
  const Y = (y) => (H - 0.3 - y) * PX; // metres above the road → canvas row
  const Z = (z) => z * PX; // metres from the back → canvas column
  g.fillStyle = WHITE;
  g.fillRect(0, 0, c.width, c.height);
  // skirt, with a lime pinstripe, and a sweep between the decks
  g.fillStyle = spec.main;
  g.fillRect(0, Y(1.05), c.width, Y(CLEAR) - Y(1.05));
  g.fillStyle = spec.accent;
  g.fillRect(0, Y(1.12), c.width, 0.05 * PX);
  g.fillStyle = spec.main;
  if (spec.double) g.fillRect(Z(0.2), Y(2.43), Z(L - 0.4) - Z(0.2), 0.09 * PX);
  // glazing, with pillars every 1.6 m
  const band = (z0, z1, y0, y1) => {
    const grad = g.createLinearGradient(0, Y(y1), 0, Y(y0));
    grad.addColorStop(0, '#2e3c46');
    grad.addColorStop(1, GLASS);
    g.fillStyle = grad;
    g.beginPath();
    g.roundRect(Z(z0), Y(y1), Z(z1) - Z(z0), Y(y0) - Y(y1), 0.08 * PX);
    g.fill();
    g.fillStyle = '#121619';
    for (let z = z0 + 1.6; z < z1 - 0.3; z += 1.6) g.fillRect(Z(z) - 4, Y(y1), 8, Y(y0) - Y(y1));
  };
  const d0 = L - 2.3; // front door, just behind the front axle
  band(0.35, doorSide ? d0 - 0.25 : L - 0.35, 1.32, 2.22);
  if (spec.double) band(0.35, L - 0.3, 2.58, 3.48);
  if (doorSide) {
    // front door: two glass leaves
    g.fillStyle = '#10161a';
    g.fillRect(Z(d0), Y(2.3), Z(d0 + 1.45) - Z(d0), Y(0.38) - Y(2.3));
    g.fillStyle = '#2c3a44';
    g.fillRect(Z(d0 + 0.08), Y(2.22), 0.62 * PX, Y(0.48) - Y(2.22));
    g.fillRect(Z(d0 + 0.75), Y(2.22), 0.62 * PX, Y(0.48) - Y(2.22));
    band(d0 + 1.55, L - 0.3, 1.32, 2.22);
  }
  // wheel wells
  g.fillStyle = '#141414';
  for (const z of spec.double ? [2.35, 3.75, L - 2.6] : [2.6, L - 2.6]) {
    g.beginPath();
    g.arc(Z(z), Y(0.5), 0.6 * PX, Math.PI, 0);
    g.lineTo(Z(z) + 0.6 * PX, c.height);
    g.lineTo(Z(z) - 0.6 * PX, c.height);
    g.fill();
  }
  const mz = spec.double ? 6.1 : 4.4, my = spec.double ? 2.18 : 2.05;
  if (spec.double) spec.mark(g, Z(mz), Y(my), 0.78 * PX);
  g.fillStyle = spec.main;
  g.font = font(0.34 * PX, 700);
  g.textAlign = 'left';
  g.textBaseline = 'middle';
  g.fillText(spec.brand, spec.double ? Z(7.0) : Z(0.6), spec.double ? Y(1.78) : Y(0.68));
  // a hint of a fleet number
  g.fillStyle = '#ffffff';
  g.font = font(0.18 * PX, 700);
  g.fillText(spec.fleet, Z(spec.double ? 0.4 : L - 1.2), Y(0.8));
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  return t;
}

/** The front: two windscreens, the destination sign, headlights over the green bumper. */
function frontTexture(spec, sign) {
  const { H } = spec;
  const hgt = H - CLEAR - 0.3;
  const [c, g] = canvas(WID, hgt);
  const [ce, ge] = canvas(WID, hgt); // what glows
  const Y = (y) => (H - 0.3 - y) * PX, X = (x) => x * PX;
  g.fillStyle = WHITE;
  g.fillRect(0, 0, c.width, c.height);
  ge.fillStyle = '#000';
  ge.fillRect(0, 0, ce.width, ce.height);
  const glass = (x0, x1, y0, y1) => {
    const grad = g.createLinearGradient(0, Y(y1), 0, Y(y0));
    grad.addColorStop(0, '#3b4b56');
    grad.addColorStop(1, '#151c21');
    g.fillStyle = grad;
    g.beginPath();
    g.roundRect(X(x0), Y(y1), X(x1) - X(x0), Y(y0) - Y(y1), 0.1 * PX);
    g.fill();
  };
  glass(0.08, 2.47, 1.12, spec.double ? 2.42 : H - 0.75);
  if (spec.double) glass(0.08, 2.47, 2.98, 3.62);
  // destination sign
  const sy = spec.double ? 2.69 : H - 0.53;
  g.fillStyle = '#0b0b0b';
  g.fillRect(X(0.16), Y(sy + 0.19), X(2.39) - X(0.16), 0.38 * PX);
  for (const ctx of [g, ge]) {
    ctx.fillStyle = '#ffb200';
    ctx.font = font(0.27 * PX, 700);
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(sign, X(WID / 2), Y(sy), X(2.15));
  }
  // bumper, headlights, the GO mark
  g.fillStyle = spec.main;
  g.fillRect(0, Y(1.0), c.width, Y(CLEAR) - Y(1.0));
  for (const [x0, x1] of [[0.14, 0.62], [1.93, 2.41]]) {
    for (const ctx of [g, ge]) {
      ctx.fillStyle = '#fffbe8';
      ctx.beginPath();
      ctx.roundRect(X(x0), Y(0.82), X(x1) - X(x0), Y(0.62) - Y(0.82), 0.05 * PX);
      ctx.fill();
    }
  }
  spec.mark(g, X(1.0), Y(0.95), 0.55 * PX);
  const map = new THREE.CanvasTexture(c), glow = new THREE.CanvasTexture(ce);
  map.colorSpace = glow.colorSpace = THREE.SRGBColorSpace;
  return { map, glow };
}

function backTexture(spec) {
  const { H } = spec;
  const hgt = H - CLEAR - 0.3;
  const [c, g] = canvas(WID, hgt);
  const Y = (y) => (H - 0.3 - y) * PX, X = (x) => x * PX;
  g.fillStyle = WHITE;
  g.fillRect(0, 0, c.width, c.height);
  g.fillStyle = spec.main;
  g.fillRect(0, Y(1.05), c.width, Y(CLEAR) - Y(1.05));
  g.fillStyle = GLASS;
  g.beginPath();
  g.roundRect(X(0.35), Y(H - 0.55), X(2.2) - X(0.35), 0.8 * PX, 0.1 * PX);
  g.fill();
  g.fillStyle = '#3a3d40'; // engine grille
  for (let k = 0; k < 6; k++) g.fillRect(X(0.6), Y(H - 1.75) + k * 0.13 * PX, X(1.95) - X(0.6), 0.06 * PX);
  g.fillStyle = '#b3141c';
  for (const x0 of [0.1, 2.15]) g.fillRect(X(x0), Y(1.7), X(0.3), Y(1.05) - Y(1.7));
  spec.mark(g, X(1.0), Y(1.0), 0.55 * PX);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

function busModel(spec, sign) {
  const { L, H } = spec;
  const bus = new THREE.Group();
  // body: a rounded rectangle in section, run the length of the bus
  const s = new THREE.Shape();
  const w = WID / 2, r = 0.3, rb = 0.06;
  s.moveTo(-w + rb, CLEAR);
  s.lineTo(w - rb, CLEAR);
  s.quadraticCurveTo(w, CLEAR, w, CLEAR + rb);
  s.lineTo(w, H - r);
  s.quadraticCurveTo(w, H, w - r, H);
  s.lineTo(-w + r, H);
  s.quadraticCurveTo(-w, H, -w, H - r);
  s.lineTo(-w, CLEAR + rb);
  s.quadraticCurveTo(-w, CLEAR, -w + rb, CLEAR);
  const body = new THREE.ExtrudeGeometry(s, { depth: L, bevelEnabled: false, curveSegments: 6 });
  body.translate(0, 0, -L / 2);
  const paint = new THREE.MeshStandardMaterial({ color: WHITE, roughness: 0.32, metalness: 0.1 });
  const shell = new THREE.Mesh(body, paint);
  bus.add(shell);
  // livery panels over the flat faces
  const hgt = H - CLEAR - 0.3, yc = CLEAR + hgt / 2;
  const panel = (tex, wdt, x, z, ry, extra = {}) => {
    const m = new THREE.Mesh(new THREE.PlaneGeometry(wdt, hgt), new THREE.MeshStandardMaterial({ map: tex, roughness: 0.3, metalness: 0.05, ...extra }));
    m.position.set(x, yc, z);
    m.rotation.y = ry;
    bus.add(m);
    return m;
  };
  // facing +z the bus's right-hand (kerb) side is -x: that's where the door is
  panel(sideTexture(spec, true), L, -w - 0.006, 0, -Math.PI / 2);
  panel(sideTexture(spec, false), L, w + 0.006, 0, Math.PI / 2);
  const f = frontTexture(spec, sign);
  panel(f.map, WID, 0, L / 2 + 0.006, 0, { emissiveMap: f.glow, emissive: 0xffffff, emissiveIntensity: 1.4 });
  panel(backTexture(spec), WID, 0, -L / 2 - 0.006, Math.PI);
  // wheels: front axle and a rear tandem
  const tyre = new THREE.MeshStandardMaterial({ color: 0x151515, roughness: 0.9 });
  const hub = new THREE.MeshStandardMaterial({ color: 0xb8bcc0, roughness: 0.35, metalness: 0.7 });
  const tyreGeo = new THREE.CylinderGeometry(0.5, 0.5, 0.3, 20).rotateZ(Math.PI / 2);
  const hubGeo = new THREE.CylinderGeometry(0.26, 0.26, 0.31, 14).rotateZ(Math.PI / 2);
  for (const z of spec.double ? [L / 2 - 2.6, -L / 2 + 3.75, -L / 2 + 2.35] : [L / 2 - 2.6, -L / 2 + 2.6])
    for (const sx of [-1, 1]) {
      const t = new THREE.Mesh(tyreGeo, tyre);
      t.position.set(sx * (w - 0.1), 0.5, z);
      const h = new THREE.Mesh(hubGeo, hub);
      h.position.copy(t.position);
      bus.add(t, h);
    }
  // mirrors hanging off the front corners
  const dark = new THREE.MeshStandardMaterial({ color: 0x1b1b1b, roughness: 0.6 });
  for (const sx of [-1, 1]) {
    const arm = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.06, 0.5), dark);
    arm.position.set(sx * (w + 0.1), Math.min(2.35, H - 0.8), L / 2 + 0.15);
    arm.rotation.y = sx * 0.5;
    const glass = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.42, 0.24), dark);
    glass.position.set(sx * (w + 0.22), Math.min(2.05, H - 1.1), L / 2 + 0.38);
    bus.add(arm, glass);
  }
  bus.traverse((o) => {
    if (o.isMesh) o.castShadow = o.receiveShadow = true;
  });
  return bus;
}

// What waits at the McMaster University Bus Terminal: the GO 40 with its famous line, the GO 17 to Waterloo, and
// HSR buses at their platforms, each with people queueing at the kerb.
const BAYS = [
  { platform: 4, spec: GO, sign: '40  RICHMOND HILL', queue: 70, seed: 4040 },
  { platform: 5, spec: GO, sign: '17  WATERLOO', queue: 16, seed: 1717 },
  { platform: 1, spec: HSR, sign: '51  UNIVERSITY', queue: 11, seed: 5151 },
  { platform: 2, spec: HSR, sign: '10  B-LINE  EASTGATE', queue: 14, seed: 1010 },
  // on Sterling Street by Divinity College: two HSR buses nose to tail at the stop, a line for the front one
  { near: [-63.2, 197.8], spec: HSR, sign: '51  UNIVERSITY', queue: 9, seed: 5152 },
  { near: [-63.2, 197.8], slot: 1, spec: HSR, sign: '5  DELAWARE', queue: 0, seed: 5050 },
];

const addBox = (world, x, z, tx, tz, hw, hl, y0, y1) => {
  if (!world.carColliders) return;
  const c4 = [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([p, q]) => [x + -tz * p * hw + tx * q * hl, z + tx * p * hw + tz * q * hl]);
  for (let k = 0; k < 4; k++) {
    const sg = { ax: c4[k][0], az: c4[k][1], bx: c4[(k + 1) % 4][0], bz: c4[(k + 1) % 4][1], y0, y1 };
    world.carColliders.insert(sg, Math.min(sg.ax, sg.bx), Math.min(sg.az, sg.bz), Math.max(sg.ax, sg.bx), Math.max(sg.az, sg.bz));
  }
};

/** One bay: the bus stopped with its front door at the platform, and the line for it along the kerb. */
function placeBay(bay, data, hf, world, taken) {
  const { spec } = bay, { L, H } = spec;
  const stop = bay.near
    ? data.props.busStop.reduce((a, s) => (!a || Math.hypot(s[0] - bay.near[0], s[1] - bay.near[1]) < Math.hypot(a[0] - bay.near[0], a[1] - bay.near[1]) ? s : a), null)
    : data.props.busStop.find((s) => new RegExp(`Bus Terminal Platform ${bay.platform}$`).test(s[2] || ''));
  if (!stop || (bay.near && Math.hypot(stop[0] - bay.near[0], stop[1] - bay.near[1]) > 3)) return null;
  const [sx, sz] = stop;
  let best = null;
  for (const r of data.roads) {
    if (r.c < 2) continue;
    for (let i = 0; i + 3 < r.p.length; i += 2) {
      const d = distToSeg(sx, sz, r.p[i], r.p[i + 1], r.p[i + 2], r.p[i + 3]);
      if (!best || d < best.d) best = { d, r, i };
    }
  }
  if (!best || best.d > 15) return null;
  const { r, i } = best;
  const ax = r.p[i], az = r.p[i + 1], dx = r.p[i + 2] - ax, dz = r.p[i + 3] - az, len = Math.hypot(dx, dz) || 1;
  let tx = dx / len, tz = dz / len;
  const t = Math.max(0, Math.min(1, ((sx - ax) * dx + (sz - az) * dz) / (len * len)));
  let nx = -tz, nz = tx;
  if ((sx - ax) * nx + (sz - az) * nz < 0) (nx = -nx), (nz = -nz);
  // at a street stop, the bus drives on the right, so the kerb is on its right-hand side
  if (bay.near && nx * -tz + nz * tx < 0) (tx = -tx), (tz = -tz);
  const side = Math.min(1.1, r.w / 2 - WID / 2 + 0.2);
  // a second bus at the same stop (slot 1) waits right behind the first
  const back0 = L / 2 - 1.3 + (bay.slot ?? 0) * (L + 1.6);
  const cx = ax + dx * t - tx * back0 + nx * side, cz = az + dz * t - tz * back0 + nz * side;
  // two bays on one lane can't share the kerb: skip a bus that would sit on another
  if (taken.some((b) => Math.hypot(b.x - cx, b.z - cz) < (L + b.L) / 2 + 0.5)) return null;
  taken.push({ x: cx, z: cz, L });
  const group = new THREE.Group();
  const bus = busModel(spec, bay.sign);
  bus.position.set(cx, hf.sample(cx, cz), cz);
  bus.rotation.y = Math.atan2(tx, tz);
  group.add(bus);
  addBox(world, cx, cz, tx, tz, WID / 2, L / 2, bus.position.y - 1, bus.position.y + H);
  // the line, starting at the front door and running back along the kerb
  const people = [];
  const rnd = mulberry32(bay.seed);
  const hw = r.w / 2;
  const s0x = ax + dx * t, s0z = az + dz * t;
  let back = 0.3, lat = hw + 1.35;
  for (let k = 0; k < bay.queue; k++) {
    back += 0.62 + rnd() * 0.28;
    let x = 0, z = 0, ok = false;
    for (const extra of [0, 0.6, 1.2, -0.4, 1.8]) {
      const off = lat + extra + (rnd() - 0.5) * 0.25;
      x = s0x - tx * back + nx * off;
      z = s0z - tz * back + nz * off;
      if (!world.buildingAt(x, z, 0.4) && !taken.some((b) => b.people?.some((q) => Math.hypot(q[0] - x, q[1] - z) < 0.5))) {
        ok = true;
        lat += extra * 0.5; // let the line drift round whatever was in the way
        break;
      }
    }
    if (!ok) continue;
    const look = randomLook(rnd);
    const phone = rnd() < 0.6;
    if (phone) look.phone = true;
    const c = new Character(look, { bike: false, detail: 0.6 });
    c.scale = 0.92 + rnd() * 0.14;
    c.root.scale.setScalar(c.scale);
    c.root.position.set(x, world.groundHeight(x, z), z);
    c.root.rotation.y = Math.atan2(tx, tz) + (rnd() - 0.5) * 0.5;
    c.state = { speed: 0, mode: 'walk', phone, lookYaw: phone ? 0 : (rnd() < 0.5 ? -1 : 1) * (0.5 + rnd() * 0.6) * (rnd() < 0.55 ? 1 : 0) };
    c.animate(0.016, c.state);
    group.add(c.root);
    people.push(c);
    addBox(world, x, z, 1, 0, 0.24, 0.24, c.root.position.y - 1, c.root.position.y + 1.7);
  }
  taken[taken.length - 1].people = people.map((c) => [c.root.position.x, c.root.position.z]);
  return { group, bus, people, x: cx, z: cz };
}

/** The bus terminal: buses at their platforms and the lines waiting for them. */
export function buildTransit(data, hf, world) {
  const group = new THREE.Group();
  group.name = 'transit';
  if (typeof document === 'undefined') return { group };
  const taken = [], bays = [];
  for (const bay of BAYS) {
    const b = placeBay(bay, data, hf, world, taken);
    if (b) bays.push(b), group.add(b.group);
  }
  if (!bays.length) return { group };
  const people = bays.flatMap((b) => b.people);
  let acc = 0;
  for (const b of bays) b.near = true;
  return {
    group,
    bus: bays[0].bus,
    people,
    /** Only animate (and draw) the lines when you're near enough to see them. */
    update(dt, focus) {
      // each stop's line only shows (and moves) when you're near enough to see it
      let any = false;
      for (const b of bays) {
        const n = Math.hypot(focus.x - b.x, focus.z - b.z) < 170;
        if (n !== b.near) {
          b.near = n;
          for (const c of b.people) c.root.visible = n;
        }
        any ||= n;
      }
      if (!any) return;
      acc += dt;
      if (acc < 1 / 30) return; // idling people don't need 60 updates a second
      for (const b of bays) if (b.near) for (const c of b.people) c.animate(acc, c.state);
      acc = 0;
    },
  };
}
