import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { mulberry32 } from '../util/math.js';

// Flower beds by the main doors: a mulch bed (or a stone planter at the Gothic buildings) packed with leafy clumps
// and flower heads. Summer flowers, mums in the fall, bare mulch under the snow in winter.
const SUMMER = ['#c8233a', '#e8e4dc', '#f2c335', '#d9578f', '#8a4fb5', '#e8742a', '#c8233a', '#f4f0e8'];
const FALL = ['#c9762a', '#b8402a', '#e0a530', '#8c2f3a', '#d9b04a'];

function box(w, h, d, color, x, y, z, ry) {
  const g = new THREE.BoxGeometry(w, h, d).toNonIndexed();
  g.rotateY(ry);
  g.translate(x, y, z);
  const c = new THREE.Color(color);
  const col = new Float32Array(g.attributes.position.count * 3);
  for (let i = 0; i < col.length; i += 3) (col[i] = c.r), (col[i + 1] = c.g), (col[i + 2] = c.b);
  g.setAttribute('color', new THREE.BufferAttribute(col, 3));
  g.deleteAttribute('uv');
  return g;
}

export function buildGardens(data, hf) {
  const group = new THREE.Group();
  group.name = 'gardens';
  const beds = data.props.flowers || [];
  if (!beds.length && !(data.props.racks || []).length) return { group, setSeason() {} };
  const rnd = mulberry32(1931);
  const bases = [];
  const leaves = [], flowers = [];
  for (const [x, z, a100, len, dep, raised] of beds) {
    const ang = a100 / 100;
    const tx = Math.cos(ang), tz = Math.sin(ang);
    const ry = -ang;
    const g = hf.sample(x, z);
    const top = raised ? 0.48 : 0.1;
    if (raised) {
      // stone planter: four walls and soil
      const rim = 0.14;
      bases.push(box(len, top + 0.3, rim, '#b9b0a0', x - tz * (dep / 2 - rim / 2), g + (top - 0.3) / 2, z + tx * (dep / 2 - rim / 2), ry));
      bases.push(box(len, top + 0.3, rim, '#b9b0a0', x + tz * (dep / 2 - rim / 2), g + (top - 0.3) / 2, z - tx * (dep / 2 - rim / 2), ry));
      bases.push(box(rim, top + 0.3, dep, '#b9b0a0', x + tx * (len / 2 - rim / 2), g + (top - 0.3) / 2, z + tz * (len / 2 - rim / 2), ry));
      bases.push(box(rim, top + 0.3, dep, '#b9b0a0', x - tx * (len / 2 - rim / 2), g + (top - 0.3) / 2, z - tz * (len / 2 - rim / 2), ry));
      bases.push(box(len - rim, 0.1, dep - rim, '#3b2a1e', x, g + top - 0.08, z, ry));
    } else {
      bases.push(box(len + 0.2, 0.3, dep + 0.2, '#4a3526', x, g - 0.1, z, ry));
    }
    // clumps on a jittered grid
    const nu = Math.max(2, Math.round(len / 0.32)), nv = Math.max(2, Math.round(dep / 0.32));
    const colour = SUMMER[Math.floor(rnd() * SUMMER.length)];
    for (let i = 0; i < nu; i++)
      for (let j = 0; j < nv; j++) {
        const u = ((i + 0.5) / nu - 0.5) * (len - 0.3) + (rnd() - 0.5) * 0.12;
        const v = ((j + 0.5) / nv - 0.5) * (dep - 0.3) + (rnd() - 0.5) * 0.12;
        const px = x + tx * u - tz * v, pz = z + tz * u + tx * v;
        const s = 0.15 + rnd() * 0.07;
        leaves.push({ x: px, y: g + top + s * 0.4, z: pz, s, c: rnd() });
        if (rnd() < 0.85) flowers.push({ x: px + (rnd() - 0.5) * 0.08, y: g + top + s * 0.95, z: pz + (rnd() - 0.5) * 0.08, s: 0.07 + rnd() * 0.035, c: rnd() < 0.8 ? colour : SUMMER[Math.floor(rnd() * SUMMER.length)], f: FALL[Math.floor(rnd() * FALL.length)] });
      }
  }
  const baseMesh = new THREE.Mesh(bases.length ? mergeGeometries(bases) : new THREE.BufferGeometry(), new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.95 }));
  baseMesh.receiveShadow = true;
  baseMesh.castShadow = true;
  group.add(baseMesh);

  const m = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler(), col = new THREE.Color();
  const leafMesh = new THREE.InstancedMesh(new THREE.IcosahedronGeometry(1, 1), new THREE.MeshStandardMaterial({ roughness: 0.85 }), leaves.length);
  leaves.forEach((l, i) => {
    m.compose(new THREE.Vector3(l.x, l.y, l.z), q.setFromEuler(e.set(0, l.c * 6.28, 0)), new THREE.Vector3(l.s, l.s * 0.7, l.s));
    leafMesh.setMatrixAt(i, m);
    leafMesh.setColorAt(i, col.set(l.c < 0.5 ? '#3f6e2a' : '#4d7d31'));
  });
  const flowerMesh = new THREE.InstancedMesh(new THREE.IcosahedronGeometry(1, 0), new THREE.MeshStandardMaterial({ roughness: 0.7 }), flowers.length);
  flowers.forEach((f, i) => {
    m.compose(new THREE.Vector3(f.x, f.y, f.z), q.setFromEuler(e.set(i, i * 2.1, 0)), new THREE.Vector3(f.s, f.s * 0.75, f.s));
    flowerMesh.setMatrixAt(i, m);
    flowerMesh.setColorAt(i, col.set(f.c));
  });
  for (const x of [leafMesh, flowerMesh]) {
    x.receiveShadow = true;
    x.computeBoundingSphere();
    group.add(x);
  }
  // raised concrete planters (the tree and shrubs in them are part of the tree layer)
  const extra = [];
  for (const [x, z, r] of data.props.planters || []) {
    const g = hf.sample(x, z);
    const ring = new THREE.CylinderGeometry(r + 0.22, r + 0.22, 0.8, 28, 1, true).toNonIndexed();
    ring.translate(x, g + 0.15, z);
    const inner = new THREE.CylinderGeometry(r, r, 0.8, 28, 1, true).toNonIndexed();
    inner.scale(-1, 1, 1); // faces inward
    inner.translate(x, g + 0.15, z);
    const lip = new THREE.RingGeometry(r, r + 0.22, 28).toNonIndexed();
    lip.rotateX(-Math.PI / 2);
    lip.translate(x, g + 0.55, z);
    const soil = new THREE.CircleGeometry(r, 28).toNonIndexed();
    soil.rotateX(-Math.PI / 2);
    soil.translate(x, g + 0.45, z);
    for (const [geo, hex] of [[ring, '#bdb8ae'], [inner, '#a8a39a'], [lip, '#cfcac0'], [soil, '#3b2b1f']]) {
      geo.deleteAttribute('uv');
      const c = new THREE.Color(hex), col = new Float32Array(geo.attributes.position.count * 3);
      for (let i = 0; i < col.length; i += 3) (col[i] = c.r), (col[i + 1] = c.g), (col[i + 2] = c.b);
      geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
      extra.push(geo);
    }
  }
  // bike racks by the doors, with bikes parked in them
  const bikes = [];
  for (const [x, z, a100] of data.props.racks || []) {
    const ang = a100 / 100, tx = Math.cos(ang), tz = Math.sin(ang);
    const g = hf.sample(x, z);
    for (let k = -2; k <= 2; k++) {
      const px = x + tx * k * 0.75, pz = z + tz * k * 0.75;
      extra.push(box(0.05, 0.75, 0.6, '#3d4246', px, g + 0.38, pz, -ang));
      if (rnd() < 0.7) bikes.push({ x: px + tx * 0.18, z: pz + tz * 0.18, y: g, yaw: -ang + (rnd() - 0.5) * 0.1, c: ['#1d1d1f', '#7a003c', '#2a4f7a', '#b9b9b5', '#2f5a3a', '#a33a2a'][Math.floor(rnd() * 6)] });
    }
  }
  // Willy Dog, the hot dog cart
  const wd = (data.pois || []).find((p) => /Willy Dog/.test(p.n));
  if (wd) {
    const g = hf.sample(wd.x, wd.z);
    extra.push(box(2.0, 0.95, 1.0, '#c1272d', wd.x, g + 0.75, wd.z, 0.4));
    extra.push(box(2.1, 0.06, 1.1, '#e8e2d4', wd.x, g + 1.25, wd.z, 0.4));
    extra.push(box(0.05, 1.5, 0.05, '#cfcfcf', wd.x, g + 2.0, wd.z, 0.4));
    const um = new THREE.ConeGeometry(1.5, 0.55, 10, 1, true).toNonIndexed();
    um.translate(wd.x, g + 2.95, wd.z);
    um.deleteAttribute('uv');
    const uc = new THREE.Color('#f2c335'), ucol = new Float32Array(um.attributes.position.count * 3);
    for (let i = 0; i < ucol.length; i += 3) (ucol[i] = uc.r), (ucol[i + 1] = uc.g), (ucol[i + 2] = uc.b);
    um.setAttribute('color', new THREE.BufferAttribute(ucol, 3));
    extra.push(um);
    for (const s of [-1, 1]) {
      const w = new THREE.CylinderGeometry(0.28, 0.28, 0.08, 12).toNonIndexed();
      w.rotateX(Math.PI / 2);
      w.rotateY(0.4);
      w.translate(wd.x + Math.cos(0.4) * 0.7 * s, g + 0.28, wd.z - Math.sin(0.4) * 0.7 * s);
      w.deleteAttribute('uv');
      const cc = new Float32Array(w.attributes.position.count * 3).fill(0.04);
      w.setAttribute('color', new THREE.BufferAttribute(cc, 3));
      extra.push(w);
    }
    extra.push(box(1.2, 0.05, 0.6, '#f2c335', wd.x - 2.0, g + 0.75, wd.z + 0.9, 0.4));
  }
  if (extra.length) {
    const em = new THREE.Mesh(mergeGeometries(extra), new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.8, side: THREE.DoubleSide }));
    em.castShadow = em.receiveShadow = true;
    group.add(em);
  }
  if (bikes.length) {
    const parts = [];
    const tube = (len, r, x, y, z, rx, hex) => {
      const t = new THREE.CylinderGeometry(r, r, len, 5).toNonIndexed();
      t.rotateX(rx);
      t.translate(x, y, z);
      t.deleteAttribute('uv');
      const c = new THREE.Color(hex), col = new Float32Array(t.attributes.position.count * 3);
      for (let i = 0; i < col.length; i += 3) (col[i] = c.r), (col[i + 1] = c.g), (col[i + 2] = c.b);
      t.setAttribute('color', new THREE.BufferAttribute(col, 3));
      return t;
    };
    for (const zc of [0.52, -0.52]) {
      const w = new THREE.TorusGeometry(0.33, 0.025, 4, 16).toNonIndexed();
      w.rotateY(Math.PI / 2);
      w.translate(0, 0.35, zc);
      w.deleteAttribute('uv');
      w.setAttribute('color', new THREE.BufferAttribute(new Float32Array(w.attributes.position.count * 3).fill(0.03), 3));
      parts.push(w);
    }
    // frame in white (tinted per bike), seat and bars dark
    parts.push(tube(0.75, 0.02, 0, 0.62, 0.05, Math.PI / 2 - 0.25, '#ffffff'), tube(0.55, 0.02, 0, 0.6, -0.25, 0.45, '#ffffff'), tube(0.5, 0.02, 0, 0.55, 0.38, -0.35, '#ffffff'));
    parts.push(tube(0.5, 0.015, 0, 1.0, 0.45, 0, '#202020'), tube(0.18, 0.04, 0, 0.9, -0.28, Math.PI / 2, '#202020'));
    const bikeGeo = mergeGeometries(parts);
    const im = new THREE.InstancedMesh(bikeGeo, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.5, metalness: 0.3 }), bikes.length);
    const mm = new THREE.Matrix4(), qq = new THREE.Quaternion(), ee = new THREE.Euler(), cc = new THREE.Color();
    bikes.forEach((b, i) => {
      mm.compose(new THREE.Vector3(b.x, b.y, b.z), qq.setFromEuler(ee.set(0, b.yaw, 0.05)), new THREE.Vector3(1, 1, 1));
      im.setMatrixAt(i, mm);
      im.setColorAt(i, cc.set(b.c));
    });
    im.castShadow = true;
    im.computeBoundingSphere();
    group.add(im);
  }
  return {
    group,
    setSeason(s) {
      leafMesh.visible = flowerMesh.visible = s !== 2;
      flowers.forEach((f, i) => flowerMesh.setColorAt(i, col.set(s === 1 ? f.f : f.c)));
      flowerMesh.instanceColor.needsUpdate = true;
    },
  };
}
