import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { patch, U } from '../render/shaders.js';
import { distToSeg, toPts } from '../util/math.js';
import { Grid2D } from '../util/spatial.js';

// ------------------------------------------------------------------------------------------------ geometry kit
function part(geo, color, t = {}) {
  let g = geo.index ? geo.toNonIndexed() : geo;
  if (t.rx) g.rotateX(t.rx);
  if (t.ry) g.rotateY(t.ry);
  if (t.rz) g.rotateZ(t.rz);
  if (t.s) g.scale(...t.s);
  g.translate(t.x || 0, t.y || 0, t.z || 0);
  const c = new THREE.Color(color);
  const col = new Float32Array(g.attributes.position.count * 3);
  for (let i = 0; i < col.length; i += 3) (col[i] = c.r), (col[i + 1] = c.g), (col[i + 2] = c.b);
  g.setAttribute('color', new THREE.BufferAttribute(col, 3));
  for (const k of Object.keys(g.attributes)) if (!['position', 'normal', 'color'].includes(k)) g.deleteAttribute(k);
  return g;
}
const box = (w, h, d, color, t) => part(new THREE.BoxGeometry(w, h, d), color, t);
const cyl = (r0, r1, h, color, t, seg = 6) => part(new THREE.CylinderGeometry(r0, r1, h, seg, 1, seg < 7), color, t);
const sph = (r, color, t, d = 1) => part(new THREE.IcosahedronGeometry(r, d), color, t);
const merge = (parts) => mergeGeometries(parts);

const DARK = '#2f3336', METAL = '#6d7378', WOOD = '#8a6142', GREEN = '#2f4a37';

function lampWalk() {
  return merge([cyl(0.09, 0.12, 3.6, DARK, { y: 1.8 }), cyl(0.2, 0.14, 0.18, DARK, { y: 3.65 }), cyl(0.05, 0.2, 0.25, DARK, { y: 4.35 })]);
}
function lampStreet() {
  return merge([cyl(0.1, 0.15, 7.6, METAL, { y: 3.8 }), box(0.12, 0.12, 2.2, METAL, { y: 7.55, z: 1.05 }), box(0.34, 0.16, 0.7, METAL, { y: 7.5, z: 2.1 })]);
}
function bench() {
  const p = [box(1.8, 0.07, 0.5, WOOD, { y: 0.45 }), box(1.8, 0.4, 0.06, WOOD, { y: 0.75, z: -0.24, rx: -0.12 })];
  for (const x of [-0.75, 0.75]) p.push(box(0.07, 0.45, 0.45, DARK, { x, y: 0.22 }), box(0.07, 0.5, 0.07, DARK, { x, y: 0.72, z: -0.24 }));
  return merge(p);
}
function picnic() {
  const p = [box(1.9, 0.06, 0.8, WOOD, { y: 0.75 }), box(1.9, 0.05, 0.3, WOOD, { y: 0.45, z: 0.65 }), box(1.9, 0.05, 0.3, WOOD, { y: 0.45, z: -0.65 })];
  for (const x of [-0.75, 0.75]) p.push(box(0.08, 0.75, 1.4, WOOD, { x, y: 0.37, rx: 0 }));
  return merge(p);
}
function bin() {
  return merge([cyl(0.28, 0.25, 0.9, GREEN, { y: 0.45 }, 10), cyl(0.3, 0.3, 0.06, DARK, { y: 0.92 }, 10)]);
}
function rack() {
  const p = [];
  for (const x of [-0.9, -0.3, 0.3, 0.9]) p.push(part(new THREE.TorusGeometry(0.38, 0.03, 4, 10, Math.PI), METAL, { x, y: 0.1 }));
  return merge(p);
}
function shareDock() {
  const p = [box(3.6, 0.12, 0.3, '#24495f', { y: 0.06 }), box(0.18, 1.3, 0.25, '#24495f', { x: -1.95, y: 0.65 }), box(0.24, 0.3, 0.06, '#e8eef2', { x: -1.95, y: 1.15, z: 0.13 })];
  for (const x of [-1.2, -0.4, 0.4, 1.2]) {
    const c = '#1d86b5';
    p.push(part(new THREE.TorusGeometry(0.32, 0.04, 3, 10), '#222', { x, y: 0.36, z: 0.45, ry: Math.PI / 2 }));
    p.push(part(new THREE.TorusGeometry(0.32, 0.04, 3, 10), '#222', { x, y: 0.36, z: -0.55, ry: Math.PI / 2 }));
    p.push(box(0.06, 0.06, 1.0, c, { x, y: 0.62, z: -0.05 }), box(0.06, 0.5, 0.06, c, { x, y: 0.55, z: 0.3 }), box(0.5, 0.05, 0.05, DARK, { x, y: 0.95, z: 0.42 }), box(0.12, 0.06, 0.25, '#111', { x, y: 0.85, z: -0.35 }));
  }
  return merge(p);
}
function busStop() {
  return merge([cyl(0.05, 0.05, 2.8, METAL, { y: 1.4 }), box(0.5, 0.55, 0.04, '#e7ecef', { y: 2.55 }), box(0.46, 0.18, 0.05, '#1f5fa6', { y: 2.7 })]);
}
function postBox() {
  return merge([box(0.55, 1.05, 0.5, '#c8102e', { y: 0.55 }), part(new THREE.CylinderGeometry(0.275, 0.275, 0.5, 10, 1, false, 0, Math.PI), '#c8102e', { y: 1.08, rz: Math.PI / 2, ry: Math.PI / 2 }), box(0.3, 0.04, 0.02, '#222', { y: 0.85, z: 0.26 })]);
}
function flagPole() {
  return merge([cyl(0.06, 0.09, 9, '#d9dcdf', { y: 4.5 }), sph(0.12, '#c9a74a', { y: 9.05 }, 0)]);
}
function plinth(h = 1.1, w = 1.2) {
  return box(w, h, w, '#a9a59b', { y: h / 2 });
}
function figure(pose, bronze = '#7a5a3a') {
  // a stylised standing figure; pose 'raise' lifts both arms
  const p = [box(0.5, 0.75, 0.3, bronze, { y: 1.55 }), sph(0.16, bronze, { y: 2.12 }), box(0.18, 0.85, 0.2, bronze, { x: -0.13, y: 0.75 }), box(0.18, 0.85, 0.2, bronze, { x: 0.13, y: 0.75 })];
  if (pose === 'raise') p.push(box(0.12, 0.75, 0.12, bronze, { x: -0.35, y: 2.2, rz: 0.35 }), box(0.12, 0.75, 0.12, bronze, { x: 0.35, y: 2.2, rz: -0.35 }));
  else p.push(box(0.12, 0.7, 0.12, bronze, { x: -0.32, y: 1.5 }), box(0.12, 0.7, 0.12, bronze, { x: 0.32, y: 1.5 }));
  return p;
}
function eagle(x, y, z, s, ry, col) {
  return [box(0.7 * s, 0.08 * s, 0.18 * s, col, { x, y, z, ry, rz: 0.25 }), box(0.7 * s, 0.08 * s, 0.18 * s, col, { x, y, z, ry, rz: -0.25 }), box(0.14 * s, 0.14 * s, 0.4 * s, col, { x, y, z, ry })];
}
/**
 * Senator William McMaster (Zaso Hajdu, 2014) by University Hall: no plinth, a life-size bronze of the Senator in a
 * frock coat sitting at one end of a long dark park bench, legs crossed, one arm along the back, so you can sit with
 * him. On a small paved circle. Faces +z (the seat's front).
 */
function senatorBench() {
  const IRON = '#2c2e30', BZ = '#5b4631', BZD = '#4a3827';
  const p = [cyl(2.5, 2.5, 0.08, '#a8a398', { y: 0.04 }, 18)];
  const L = 3.0;
  // the bench: slats on the seat and back, cast-iron ends with arms
  for (let k = 0; k < 5; k++) p.push(box(L, 0.04, 0.075, IRON, { y: 0.46, z: -0.12 + k * 0.105 }));
  for (let k = 0; k < 4; k++) p.push(box(L, 0.075, 0.035, IRON, { y: 0.62 + k * 0.12, z: -0.24 - k * 0.025, rx: -0.2 }));
  for (const x of [-L / 2, L / 2]) {
    p.push(box(0.06, 0.46, 0.06, IRON, { x, y: 0.23, z: 0.3 }), box(0.06, 0.95, 0.06, IRON, { x, y: 0.48, z: -0.28, rx: -0.15 }));
    p.push(box(0.07, 0.05, 0.62, IRON, { x, y: 0.72, z: 0.04 }), box(0.06, 0.28, 0.05, IRON, { x, y: 0.58, z: 0.32 }));
  }
  // the Senator, at the right-hand end
  const X = 0.82;
  p.push(box(0.44, 0.2, 0.46, BZ, { x: X, y: 0.57, z: 0.1 })); // seat of the coat
  p.push(box(0.46, 0.62, 0.27, BZ, { x: X, y: 0.95, z: -0.06, rx: -0.1 })); // body in the frock coat
  p.push(box(0.5, 0.36, 0.08, BZD, { x: X, y: 0.62, z: -0.2, rx: 0.15 })); // coat tails over the seat back
  p.push(box(0.16, 0.06, 0.04, '#6b543b', { x: X, y: 1.17, z: 0.08 })); // collar and tie
  p.push(cyl(0.065, 0.075, 0.1, BZ, { x: X, y: 1.31, z: -0.04 }, 8));
  p.push(sph(0.125, BZ, { x: X, y: 1.45, z: -0.03, s: [0.9, 1.1, 1] }, 1)); // head
  p.push(sph(0.09, BZD, { x: X, y: 1.37, z: 0.02, s: [1.1, 0.7, 0.9] }, 1)); // beard along the jaw
  // legs, the right crossed over the left
  p.push(box(0.15, 0.15, 0.48, BZD, { x: X - 0.11, y: 0.56, z: 0.38 })); // left thigh
  p.push(box(0.13, 0.5, 0.13, BZD, { x: X - 0.11, y: 0.3, z: 0.6 })); // left shin
  p.push(box(0.12, 0.08, 0.26, IRON, { x: X - 0.11, y: 0.08, z: 0.66 }));
  p.push(box(0.15, 0.15, 0.5, BZD, { x: X - 0.02, y: 0.69, z: 0.38, ry: -0.25 })); // right thigh, over the left knee
  p.push(box(0.13, 0.46, 0.13, BZD, { x: X - 0.12, y: 0.52, z: 0.7, rx: 0.5 })); // right shin, swinging down
  p.push(box(0.12, 0.08, 0.26, IRON, { x: X - 0.12, y: 0.31, z: 0.86, rx: 0.5 }));
  // the left arm along the back of the bench, the right hand on his knee
  p.push(box(0.12, 0.12, 0.3, BZ, { x: X - 0.27, y: 1.08, z: -0.12, rx: 0.3 }));
  p.push(box(0.45, 0.1, 0.1, BZ, { x: X - 0.55, y: 1.0, z: -0.27 }));
  p.push(sph(0.055, BZ, { x: X - 0.8, y: 1.0, z: -0.27 }, 0));
  p.push(box(0.12, 0.38, 0.12, BZ, { x: X + 0.27, y: 0.95, z: -0.02, rz: -0.1 }));
  p.push(box(0.11, 0.11, 0.36, BZ, { x: X + 0.2, y: 0.76, z: 0.22, ry: 0.35 }));
  p.push(sph(0.055, BZ, { x: X + 0.1, y: 0.76, z: 0.42 }, 0));
  return merge(p);
}

function artwork(name, type) {
  const n = (name || '').toLowerCase();
  if (n.includes('william mcmaster')) return senatorBench();
  if (n.includes('eagles')) {
    const p = [plinth(1.4, 1.6)].concat(figure('raise').map((g) => g.translate(0, 1.4, 0)));
    p.push(...eagle(0.5, 4.6, 0.1, 1.2, 0.4, '#6e5236'), ...eagle(-0.6, 5.1, -0.2, 1.0, -0.6, '#6e5236'), ...eagle(0.1, 5.6, 0.3, 0.9, 1.2, '#6e5236'));
    return merge(p);
  }
  if (n.includes('mcmaster') || type === 'statue') return merge([plinth(1.6, 1.3), ...figure('stand', '#5d4a35').map((g) => g.translate(0, 1.6, 0))]);
  if (n.includes('iron ring')) return merge([plinth(0.8, 1.6), part(new THREE.TorusGeometry(0.9, 0.12, 8, 24), '#5b5f63', { y: 1.8 })]);
  if (n.includes('bird')) return merge([cyl(0.5, 0.25, 0.9, '#9c968b', { y: 0.45 }, 10), cyl(0.75, 0.6, 0.18, '#9c968b', { y: 0.95 }, 12), ...eagle(0.2, 1.15, 0, 0.6, 0.3, '#59616a')]);
  // abstract piece
  const h = name.length % 3;
  if (h === 0) return merge([plinth(0.6, 1.4), box(0.5, 2.2, 0.5, '#7b6a55', { y: 1.7, rz: 0.15 }), box(0.9, 0.4, 0.4, '#7b6a55', { y: 2.4, x: 0.3 })]);
  if (h === 1) return merge([plinth(0.5, 1.6), part(new THREE.TorusKnotGeometry(0.55, 0.14, 48, 6), '#8a7558', { y: 1.6 })]);
  return merge([plinth(0.5, 1.4), sph(0.7, '#6f777d', { y: 1.3 }, 1), cyl(0.12, 0.12, 1.2, '#6f777d', { y: 2.2 })]);
}

function canadaFlagTexture() {
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 128;
  const g = c.getContext('2d');
  g.fillStyle = '#d52b1e';
  g.fillRect(0, 0, 256, 128);
  g.fillStyle = '#ffffff';
  g.fillRect(64, 0, 128, 128);
  g.fillStyle = '#d52b1e';
  g.translate(128, 66);
  g.scale(0.52, 0.52);
  const leaf = [[0, -88], [14, -60], [32, -68], [26, -24], [56, -48], [64, -36], [90, -42], [80, -14], [96, -6], [56, 24], [62, 44], [8, 36], [8, 82], [-8, 82], [-8, 36], [-62, 44], [-56, 24], [-96, -6], [-80, -14], [-90, -42], [-64, -36], [-56, -48], [-26, -24], [-32, -68], [-14, -60]];
  g.beginPath();
  leaf.forEach(([x, y], i) => (i ? g.lineTo(x, y) : g.moveTo(x, y)));
  g.closePath();
  g.fill();
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

function glowTexture() {
  const c = document.createElement('canvas');
  c.width = c.height = 64;
  const g = c.getContext('2d');
  const grd = g.createRadialGradient(32, 32, 0, 32, 32, 32);
  grd.addColorStop(0, 'rgba(255,235,200,1)');
  grd.addColorStop(0.25, 'rgba(255,200,130,0.55)');
  grd.addColorStop(1, 'rgba(255,170,90,0)');
  g.fillStyle = grd;
  g.fillRect(0, 0, 64, 64);
  return new THREE.CanvasTexture(c);
}

// ------------------------------------------------------------------------------------------------ build
export function buildProps(data, hf, world) {
  const group = new THREE.Group();
  group.name = 'props';
  const mat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.75, metalness: 0.1 });

  // nearest path direction, for facing benches and street lamps
  const roadGrid = new Grid2D(24);
  for (const r of data.roads) {
    const p = r.p;
    for (let i = 0; i + 3 < p.length; i += 2) {
      const s = { ax: p[i], az: p[i + 1], bx: p[i + 2], bz: p[i + 3], c: r.c, w: r.w };
      roadGrid.insert(s, Math.min(s.ax, s.bx), Math.min(s.az, s.bz), Math.max(s.ax, s.bx), Math.max(s.az, s.bz));
    }
  }
  const nearestRoad = (x, z, r = 18) => {
    let best = null, bd = r;
    roadGrid.query(x - r, z - r, x + r, z + r, (s) => {
      const d = distToSeg(x, z, s.ax, s.az, s.bx, s.bz);
      if (d < bd) (bd = d), (best = s);
    });
    return best ? { s: best, d: bd } : null;
  };
  const faceRoad = (x, z) => {
    const n = nearestRoad(x, z);
    if (!n) return Math.random() * Math.PI * 2;
    const { s } = n;
    const dx = s.bx - s.ax, dz = s.bz - s.az, l2 = dx * dx + dz * dz;
    const t = Math.max(0, Math.min(1, ((x - s.ax) * dx + (z - s.az) * dz) / l2));
    const px = s.ax + t * dx, pz = s.az + t * dz;
    return Math.atan2(px - x, pz - z); // +z of the prop points at the road
  };

  const instanced = (geo, items, place, shadow = true) => {
    if (!items.length) return null;
    const im = new THREE.InstancedMesh(geo, mat, items.length);
    const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), p = new THREE.Vector3(), s = new THREE.Vector3(1, 1, 1), y = new THREE.Vector3(0, 1, 0);
    items.forEach((it, i) => {
      const [x, z] = it;
      const rot = place ? place(it) : 0;
      m4.compose(p.set(x, hf.sample(x, z), z), q.setFromAxisAngle(y, rot), s);
      im.setMatrixAt(i, m4);
    });
    im.castShadow = shadow;
    im.receiveShadow = true;
    im.computeBoundingSphere();
    group.add(im);
    return im;
  };

  // the map sometimes drops a pole or a bin inside a building's outline (the flagpole in University Hall's archway)
  const P = world?.buildingAt ? Object.fromEntries(Object.entries(data.props).map(([k, list]) => [k, list.filter((it) => !world.buildingAt(it[0], it[1]))])) : data.props;
  // lamps: tall cobra-heads by streets, post-top lanterns on walkways
  const street = [], walk = [];
  for (const l of P.lamp) {
    const n = nearestRoad(l[0], l[1], 9);
    (n && n.s.c >= 4 ? street : walk).push(l);
  }
  instanced(lampWalk(), walk, null, false);
  instanced(lampStreet(), street, (it) => faceRoad(it[0], it[1]), false);
  instanced(bench(), P.bench, (it) => faceRoad(it[0], it[1]));
  instanced(picnic(), P.picnic, (it) => faceRoad(it[0], it[1]) + Math.PI / 2);
  instanced(bin(), P.bin, null, false);
  instanced(rack(), P.bikeRack, (it) => faceRoad(it[0], it[1]) + Math.PI / 2, false);
  instanced(shareDock(), P.bikeShare, (it) => faceRoad(it[0], it[1]), false);
  instanced(busStop(), P.busStop, (it) => faceRoad(it[0], it[1]), false);
  instanced(postBox(), P.post, (it) => faceRoad(it[0], it[1]), false);
  instanced(flagPole(), P.flag);

  // waving flags
  if (P.flag.length) {
    const fg = new THREE.PlaneGeometry(1.8, 0.9, 16, 6).translate(0.9, 0, 0);
    const fm = new THREE.MeshStandardMaterial({ map: canadaFlagTexture(), side: THREE.DoubleSide, roughness: 0.8 });
    patch(fm, {
      key: 'flag',
      instanced: true,
      vertexBegin: /* glsl */ `
        float fx = transformed.x / 1.8;
        float ph = instanceMatrix[3][0] * 0.3 + instanceMatrix[3][2] * 0.2;
        transformed.z += sin(uTime * 5.0 - fx * 6.0 + ph) * 0.14 * fx * uWind;
        transformed.y -= fx * fx * 0.1;`,
    });
    const flags = new THREE.InstancedMesh(fg, fm, P.flag.length);
    const m4 = new THREE.Matrix4();
    P.flag.forEach(([x, z], i) => {
      m4.compose(new THREE.Vector3(x + 0.08, hf.sample(x, z) + 8.35, z), new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), -0.6), new THREE.Vector3(1, 1, 1));
      flags.setMatrixAt(i, m4);
    });
    flags.castShadow = true;
    group.add(flags);
  }

  // artworks: each its own little model
  const art = [];
  for (const a of P.art) {
    const [x, z, name, type] = a;
    const g = artwork(name || '', type);
    const m = new THREE.Mesh(g, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.45, metalness: 0.35 }));
    m.position.set(x, hf.sample(x, z), z);
    m.rotation.y = faceRoad(x, z);
    m.castShadow = m.receiveShadow = true;
    group.add(m);
    art.push({ name: name || 'Untitled artwork', x, z });
  }

  // lamp light at night: glowing bulbs + warm pools on the ground
  const lamps = [...walk.map(([x, z]) => [x, z, 4.35]), ...street.map((it) => {
    const r = faceRoad(it[0], it[1]);
    return [it[0] + Math.sin(r) * 2.1, it[1] + Math.cos(r) * 2.1, 7.4];
  })];
  const gp = new Float32Array(lamps.length * 3);
  lamps.forEach(([x, z, h], i) => gp.set([x, hf.sample(x, z) + h, z], i * 3));
  const glowGeo = new THREE.BufferGeometry();
  glowGeo.setAttribute('position', new THREE.BufferAttribute(gp, 3));
  const glowMat = new THREE.PointsMaterial({ map: glowTexture(), size: 2.6, sizeAttenuation: true, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, color: 0xffd7a0, opacity: 0 });
  const glow = new THREE.Points(glowGeo, glowMat);
  glow.frustumCulled = false;
  group.add(glow);
  const poolGeo = new THREE.CircleGeometry(1, 20).rotateX(-Math.PI / 2);
  const poolMat = new THREE.MeshBasicMaterial({ map: glowTexture(), transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, color: 0xffb46a, opacity: 0, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -8 });
  const pools = new THREE.InstancedMesh(poolGeo, poolMat, lamps.length);
  const m4 = new THREE.Matrix4();
  lamps.forEach(([x, z, h], i) => {
    const r = h > 5 ? 7.5 : 5;
    m4.compose(new THREE.Vector3(x, hf.sample(x, z) + 0.25, z), new THREE.Quaternion(), new THREE.Vector3(r, 1, r));
    pools.setMatrixAt(i, m4);
  });
  pools.renderOrder = 8;
  group.add(pools);

  function update() {
    const n = U.uNight.value;
    glowMat.opacity = n;
    poolMat.opacity = n * 0.55;
    glow.visible = pools.visible = n > 0.02;
  }

  const benches = P.bench.map(([x, z]) => ({ x, z, rot: faceRoad(x, z) }));
  const shares = P.bikeShare.map(([x, z, name]) => ({ x, z, name }));
  return { group, update, art, benches, shares, busStops: P.busStop.map(([x, z, name]) => ({ x, z, name })) };
}
