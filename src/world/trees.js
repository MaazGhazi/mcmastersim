import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { patch } from '../render/shaders.js';
import { mulberry32 } from '../util/math.js';

// kinds: 0 round broadleaf, 1 conifer, 2 shrub, 3 tall broadleaf, 4 small birch
const KINDS = 5;
const TRUNK_H = [3.0, 2.0, 0, 4.6, 2.8];
const TRUNK_R = [1, 0.9, 0, 1.1, 0.6];
// billboard canopy: centre height and radius per kind (unit scale)
const BB_Y = [4.3, 3.9, 0.75, 6.0, 3.9];
const BB_R = [2.35, 2.3, 1.15, 2.4, 1.5];
const SHADOW_R = 60; // detailed + shadow casting
const NEAR_R = 165; // detailed, no shadows
const CELL = 50;

const SEASONS = [
  { broad: ['#5d9136', '#6a9c3c', '#548733', '#76a345', '#4c7d30', '#64933a'], conifer: ['#3b6b40', '#427545', '#36623c'], shrub: ['#679a3e', '#5a8d38'], birch: ['#86b053', '#93ba5c'] },
  { broad: ['#d0602a', '#e08f33', '#e8b03a', '#b8492a', '#9a9a34', '#d9782c', '#c03a30'], conifer: ['#3b6b40', '#427545', '#36623c'], shrub: ['#b05e30', '#977532'], birch: ['#ecbd44', '#e2ab36'] },
  { broad: ['#75685a', '#7d7063', '#6a5f54'], conifer: ['#466a4e', '#4c7254'], shrub: ['#786c60', '#6a6056'], birch: ['#857a6d', '#786e62'] },
];

function lump(dx, dy, dz, seed) {
  return Math.sin(dx * 3.1 + seed) * Math.sin(dy * 2.7 + seed * 1.7) * Math.sin(dz * 3.4 + seed * 0.6) * 0.5 + Math.sin(dx * 7.3 + dz * 5.1 + seed * 2.3) * 0.18;
}
function blobGeo(r, x, y, z, detail = 1, sy = 1, seed = 1) {
  let g = new THREE.IcosahedronGeometry(r, detail);
  // break the perfect sphere into an irregular clump
  const pp = g.attributes.position;
  for (let i = 0; i < pp.count; i++) {
    const vx = pp.getX(i) / r, vy = pp.getY(i) / r, vz = pp.getZ(i) / r;
    const k = 1 + lump(vx, vy, vz, seed) * 0.32;
    pp.setXYZ(i, pp.getX(i) * k, pp.getY(i) * k, pp.getZ(i) * k);
  }
  g.scale(1, sy, 1);
  g.translate(x, y, z);
  const pos = g.attributes.position, nor = g.attributes.normal;
  const col = new Float32Array(pos.count * 3);
  for (let i = 0; i < pos.count; i++) {
    const dx = pos.getX(i) - x, dy = (pos.getY(i) - y) / sy, dz = pos.getZ(i) - z;
    const l = Math.hypot(dx, dy, dz) || 1;
    nor.setXYZ(i, dx / l, dy / l, dz / l);
    const shade = 0.72 + 0.28 * ((dy / l) * 0.5 + 0.5);
    col[i * 3] = col[i * 3 + 1] = col[i * 3 + 2] = shade;
  }
  g.setAttribute('color', new THREE.BufferAttribute(col, 3));
  g.deleteAttribute('uv');
  return g;
}

function coneGeo(r, h, y, segs = 7) {
  let g = new THREE.ConeGeometry(r, h, segs, 1, true).toNonIndexed();
  g.translate(0, y + h / 2, 0);
  const pos = g.attributes.position, col = new Float32Array(pos.count * 3);
  for (let i = 0; i < pos.count; i++) {
    const t = (pos.getY(i) - y) / h;
    col[i * 3] = col[i * 3 + 1] = col[i * 3 + 2] = 0.7 + 0.3 * t;
  }
  g.setAttribute('color', new THREE.BufferAttribute(col, 3));
  g.deleteAttribute('uv');
  return g;
}

function canopyGeometry(kind) {
  let parts;
  if (kind === 0) parts = [blobGeo(1.95, 0, 4.4, 0, 1, 0.92, 1), blobGeo(1.45, 1.25, 3.7, 0.4, 0, 0.9, 2), blobGeo(1.5, -1.15, 3.8, -0.5, 0, 0.9, 3), blobGeo(1.3, 0.3, 5.5, -0.6, 0, 0.9, 4), blobGeo(1.35, -0.3, 4.1, 1.25, 0, 0.88, 5), blobGeo(1.2, 0.6, 4.9, 1.0, 0, 0.9, 6)];
  else if (kind === 1) parts = [coneGeo(2.1, 3.3, 1.5), coneGeo(1.65, 3.0, 3.2), coneGeo(1.1, 2.6, 4.9)];
  else if (kind === 2) parts = [blobGeo(1.15, 0, 0.75, 0, 1, 0.72), blobGeo(0.8, 0.6, 0.65, 0.3, 0, 0.75)];
  else if (kind === 3) parts = [blobGeo(2.0, 0, 6.0, 0, 1, 1.15, 7), blobGeo(1.55, 0.6, 7.7, 0.3, 0, 1, 8), blobGeo(1.65, -0.8, 4.9, -0.2, 0, 1, 9), blobGeo(1.3, 0.9, 5.2, 0.9, 0, 1, 10)];
  else parts = [blobGeo(1.3, 0, 3.7, 0, 1, 1.15, 11), blobGeo(0.95, 0.45, 4.7, 0.2, 0, 1, 12), blobGeo(0.85, -0.5, 4.2, -0.3, 0, 1, 13)];
  return mergeGeometries(parts);
}

function canopyMaterial() {
  const m = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.9, metalness: 0 });
  return patch(m, {
    key: 'canopyI',
    instanced: true,
    fragNormal: 'normal = normalize(normal + (viewMatrix * vec4(gLeafN * 1.1, 0.0)).xyz);',
    vertexBegin: /* glsl */ `
      {
        vec3 ip = vec3(instanceMatrix[3][0], 0.0, instanceMatrix[3][2]);
        float ph = ip.x * 0.37 + ip.z * 0.21;
        float k = clamp(transformed.y / 7.0, 0.0, 1.0);
        k *= k;
        transformed.x += sin(uTime * 1.6 + ph) * 0.14 * k * uWind;
        transformed.z += cos(uTime * 1.25 + ph * 1.3) * 0.11 * k * uWind;
      }`,
    fragPars: 'vec3 gLeafN;',
    fragColor: /* glsl */ `
      { float camD = distance(vWPos, cameraPosition); if (camD < 4.5 && hash12(floor(gl_FragCoord.xy)) > smoothstep(1.4, 4.5, camD)) discard; }
      {
        // ragged, leafy silhouette: eat into the canopy edge with noise at three scales
        float rim = 1.0 - abs(dot(normalize(vNormal), normalize(vViewPosition)));
        float ln = vnoise(vWPos.xz * 2.6 + vWPos.yy * 2.1) * 0.5 + vnoise(vWPos.zx * 6.0 - vWPos.yy * 4.0) * 0.3 + vnoise(vWPos.xz * 15.0 + vWPos.yy * 11.0) * 0.2;
        if (rim > 0.4 && ln < (rim - 0.4) * 1.8) discard;
      }
      // the canopy as masses of leaves: hand-sized clusters, each catching the light its own way, with dark gaps
      vec3 lp = vWPos * 2.4;
      float c1 = vnoise(lp.xz + lp.y * 1.7), c2 = vnoise(lp.zy * 1.9 + 7.3), c3 = vnoise(lp.yx * 2.3 - 3.1);
      float fine = vnoise(vWPos.xz * 11.0 + vWPos.y * 9.0);
      float clump = c1 * 0.55 + c2 * 0.45;
      float leaf = vnoise(vWPos.xz * 1.3 + vWPos.y * 0.9);
      diffuseColor.rgb *= (0.86 + 0.24 * leaf) * (0.62 + 0.5 * smoothstep(0.22, 0.78, clump) + 0.14 * (fine - 0.5));
      gLeafN = vec3(c1, c2, c3) - 0.5;
      if (uSeason > 1.5) diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.92, 0.94, 0.97), smoothstep(0.55, 0.85, normalize(vWNor).y) * 0.8);`,
  });
}

/** Camera-facing canopy cards for every tree (2 triangles each), lit like a soft sphere. */
function billboardMaterial() {
  const m = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.95, metalness: 0 });
  return patch(m, {
    key: 'treeCard',
    vertexPars: 'attribute vec3 aCard; varying vec3 vCard;',
    onShader: (sh) => {
      sh.vertexShader = sh.vertexShader.replace(
        '#include <project_vertex>',
        /* glsl */ `#include <project_vertex>
        vCard = aCard;
        mvPosition.xy += aCard.xy * abs(aCard.z);
        gl_Position = projectionMatrix * mvPosition;
        vNormal = normalize(vec3(aCard.xy * 0.85, 0.55));`,
      );
    },
    fragPars: 'varying vec3 vCard;',
    fragColor: /* glsl */ `
      { float camD = distance(vWPos, cameraPosition); if (camD < 4.5 && hash12(floor(gl_FragCoord.xy)) > smoothstep(1.4, 4.5, camD)) discard; }
      vec2 cp = vCard.xy;
      float hs = hash12(floor(vWPos.xz * 3.0));
      float ragged = 0.82 + 0.18 * vnoise(cp * 5.0 + hs * 40.0);
      if (vCard.z < 0.0) { if (abs(cp.x) > (1.0 - (cp.y * 0.5 + 0.5)) * 0.95 * ragged || cp.y < -0.95) discard; }
      else {
        // a cluster of overlapping clumps rather than one disc
        vec2 o1 = vec2(hs - 0.5, 0.15) * 0.6, o2 = vec2(0.35, -0.25 + hs * 0.3), o3 = vec2(-0.38, -0.2);
        float d = min(length(cp - o1) / 0.68, min(length(cp - o2) / 0.55, length(cp - o3) / 0.55));
        if (d > ragged) discard;
      }
      diffuseColor.rgb *= 0.8 + 0.25 * (cp.y * 0.5 + 0.5);
      diffuseColor.rgb *= 0.74 + 0.4 * smoothstep(0.25, 0.75, vnoise(cp * 7.0 + hs * 31.0));
      if (uSeason > 1.5) diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.9, 0.92, 0.95), smoothstep(0.2, 0.8, cp.y) * 0.7);`,
  });
}

export function buildTrees(world, hf, season = 0) {
  const T = world.trees;
  const n = T.length / 4;
  const xs = new Float32Array(n), zs = new Float32Array(n), ys = new Float32Array(n), sc = new Float32Array(n);
  const kind = new Uint8Array(n), rot = new Float32Array(n);
  const grid = new Map();
  for (let i = 0; i < n; i++) {
    xs[i] = T[i * 4];
    zs[i] = T[i * 4 + 1];
    kind[i] = T[i * 4 + 2];
    sc[i] = T[i * 4 + 3] / 100;
    ys[i] = hf.sample(xs[i], zs[i]) - 0.1;
    rot[i] = (((Math.sin(i * 12.9898) * 43758.5453) % 1) + 1) * Math.PI;
    const k = `${Math.floor(xs[i] / CELL)},${Math.floor(zs[i] / CELL)}`;
    let a = grid.get(k);
    if (!a) grid.set(k, (a = []));
    a.push(i);
  }

  const colours = new Float32Array(n * 3);
  const trunkCol = new THREE.Color('#5e4836'), birchCol = new THREE.Color('#ddd8cc');
  const paint = (s) => {
    const pal = SEASONS[s];
    const c = new THREE.Color();
    for (let i = 0; i < n; i++) {
      const rnd = mulberry32(i * 2654435761);
      const k = kind[i];
      const list = k === 1 ? pal.conifer : k === 2 ? pal.shrub : k === 4 ? pal.birch : pal.broad;
      c.set(list[Math.floor(rnd() * list.length)]);
      c.multiplyScalar(0.9 + rnd() * 0.22);
      colours.set([c.r, c.g, c.b], i * 3);
    }
  };
  paint(season);

  const group = new THREE.Group();
  group.name = 'trees';

  // ---------------------------------------------------------------- far: one card per tree, chunked
  const farMat = billboardMaterial();
  const farGroup = new THREE.Group();
  group.add(farGroup);
  const farChunks = [];
  const buildFar = () => {
    farGroup.clear();
    farChunks.length = 0;
    const chunks = new Map();
    for (let i = 0; i < n; i++) {
      const key = `${Math.floor(xs[i] / 250)},${Math.floor(zs[i] / 250)}`;
      let a = chunks.get(key);
      if (!a) chunks.set(key, (a = []));
      a.push(i);
    }
    const corners = [[-1, -1], [1, -1], [1, 1], [-1, 1]];
    for (const list of chunks.values()) {
      const m = list.length;
      const pos = new Float32Array(m * 12), card = new Float32Array(m * 12), col = new Float32Array(m * 12), nor = new Float32Array(m * 12);
      const idx = new Uint32Array(m * 6);
      let cx = 0, cz = 0;
      list.forEach((i, q) => {
        const k = kind[i], bare = season === 2 && k !== 1;
        const r = BB_R[k] * sc[i] * (bare ? 0.7 : 0.86);
        const y = ys[i] + BB_Y[k] * sc[i];
        for (let c = 0; c < 4; c++) {
          const o = (q * 4 + c) * 3;
          pos[o] = xs[i];
          pos[o + 1] = y;
          pos[o + 2] = zs[i];
          card[o] = corners[c][0];
          card[o + 1] = corners[c][1] * (k === 1 ? 1.45 : 1);
          card[o + 2] = k === 1 ? -r : r;
          col[o] = colours[i * 3];
          col[o + 1] = colours[i * 3 + 1];
          col[o + 2] = colours[i * 3 + 2];
          nor[o + 2] = 1;
        }
        const b = q * 4;
        idx.set([b, b + 1, b + 2, b, b + 2, b + 3], q * 6);
        cx += xs[i];
        cz += zs[i];
      });
      // conifer cards: the shape flag lives in the sign of aCard.z; |z| is the radius
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
      g.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
      g.setAttribute('color', new THREE.BufferAttribute(col, 3));
      g.setAttribute('aCard', new THREE.BufferAttribute(card, 3));
      g.setIndex(new THREE.BufferAttribute(idx, 1));
      g.computeBoundingSphere();
      g.boundingSphere.radius += 12;
      const mesh = new THREE.Mesh(g, farMat);
      mesh.matrixAutoUpdate = false;
      farGroup.add(mesh);
      farChunks.push({ mesh, cx: cx / m, cz: cz / m });
    }
  };
  buildFar();

  // ---------------------------------------------------------------- near: instanced 3D canopies in two tiers
  const nearMat = canopyMaterial();
  const trunkMat = patch(new THREE.MeshStandardMaterial({ roughness: 1 }), { key: 'trunk', instanced: true, fragColor: `
      { float camD = distance(vWPos, cameraPosition); if (camD < 4.5 && hash12(floor(gl_FragCoord.xy)) > smoothstep(1.4, 4.5, camD)) discard; }` });
  const geos = [0, 1, 2, 3, 4].map(canopyGeometry);
  const tiers = [SHADOW_R, NEAR_R].map((radius, tier) => {
    const meshes = [];
    for (let k = 0; k < KINDS; k++) {
      const im = new THREE.InstancedMesh(geos[k], nearMat, tier === 0 ? 2500 : 5000);
      im.count = 0;
      im.castShadow = tier === 0;
      im.receiveShadow = true;
      im.frustumCulled = false;
      im.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      im.setColorAt(0, new THREE.Color(1, 1, 1));
      meshes.push(im);
      group.add(im);
    }
    const trunks = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.14, 0.22, 1, 6, 1, true).translate(0, 0.5, 0), trunkMat, tier === 0 ? 3000 : 6000);
    trunks.count = 0;
    trunks.castShadow = tier === 0;
    trunks.receiveShadow = true;
    trunks.frustumCulled = false;
    trunks.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    trunks.setColorAt(0, trunkCol);
    group.add(trunks);
    return { radius, meshes, trunks };
  });

  let lastX = Infinity, lastZ = Infinity, curSeason = season;
  const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), s = new THREE.Vector3(), p = new THREE.Vector3(), yAxis = new THREE.Vector3(0, 1, 0), c = new THREE.Color();
  function update(fx, fz, force = false) {
    if (!force && Math.hypot(fx - lastX, fz - lastZ) < 10) return;
    lastX = fx;
    lastZ = fz;
    const cnt = [new Array(KINDS).fill(0), new Array(KINDS).fill(0)], tc = [0, 0];
    const r = NEAR_R, gi0 = Math.floor((fx - r) / CELL), gi1 = Math.floor((fx + r) / CELL), gj0 = Math.floor((fz - r) / CELL), gj1 = Math.floor((fz + r) / CELL);
    for (let gi = gi0; gi <= gi1; gi++)
      for (let gj = gj0; gj <= gj1; gj++) {
        const list = grid.get(`${gi},${gj}`);
        if (!list) continue;
        for (const i of list) {
          const dx = xs[i] - fx, dz = zs[i] - fz, d2 = dx * dx + dz * dz;
          if (d2 > r * r) continue;
          const t = d2 < SHADOW_R * SHADOW_R ? 0 : 1;
          const tier = tiers[t];
          const k = kind[i], im = tier.meshes[k];
          if (cnt[t][k] >= im.instanceMatrix.count) continue;
          const bare = curSeason === 2 && k !== 1;
          const hs = bare ? 0.62 : 1;
          q.setFromAxisAngle(yAxis, rot[i]);
          m4.compose(p.set(xs[i], ys[i], zs[i]), q, s.set(sc[i] * hs, sc[i] * (bare ? 0.85 : 1), sc[i] * hs));
          im.setMatrixAt(cnt[t][k], m4);
          c.setRGB(colours[i * 3], colours[i * 3 + 1], colours[i * 3 + 2]);
          im.setColorAt(cnt[t][k], c);
          cnt[t][k]++;
          if (TRUNK_H[k] > 0 && tc[t] < tier.trunks.instanceMatrix.count) {
            const th = TRUNK_H[k] * sc[i] * (bare ? 1.25 : 1), tr = TRUNK_R[k] * sc[i];
            m4.compose(p.set(xs[i], ys[i], zs[i]), q, s.set(tr, th, tr));
            tier.trunks.setMatrixAt(tc[t], m4);
            tier.trunks.setColorAt(tc[t], k === 4 ? birchCol : trunkCol);
            tc[t]++;
          }
        }
      }
    tiers.forEach((tier, t) => {
      for (let k = 0; k < KINDS; k++) {
        const im = tier.meshes[k];
        im.count = cnt[t][k];
        im.instanceMatrix.needsUpdate = true;
        if (im.instanceColor) im.instanceColor.needsUpdate = true;
      }
      tier.trunks.count = tc[t];
      tier.trunks.instanceMatrix.needsUpdate = true;
      if (tier.trunks.instanceColor) tier.trunks.instanceColor.needsUpdate = true;
    });
  }

  /** Hide far card chunks that are very far away or entirely inside the detailed zone. */
  function updateFar(camPos) {
    for (const ch of farChunks) {
      const d = Math.hypot(ch.cx - camPos.x, ch.cz - camPos.z);
      ch.mesh.visible = d < 2600;
    }
  }

  function forEachNear(x, z, r, fn) {
    const gi0 = Math.floor((x - r) / CELL), gi1 = Math.floor((x + r) / CELL), gj0 = Math.floor((z - r) / CELL), gj1 = Math.floor((z + r) / CELL);
    for (let gi = gi0; gi <= gi1; gi++)
      for (let gj = gj0; gj <= gj1; gj++) {
        const list = grid.get(`${gi},${gj}`);
        if (list) for (const i of list) if (kind[i] !== 2) fn(xs[i], zs[i], 0.28 * sc[i] * (TRUNK_R[kind[i]] || 1), i);
      }
  }

  function setSeason(sIdx) {
    if (sIdx === curSeason) return;
    curSeason = sIdx;
    season = sIdx;
    paint(sIdx);
    buildFar();
    update(lastX, lastZ, true);
  }

  return { group, update, updateFar, forEachNear, setSeason, count: n };
}
