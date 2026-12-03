import * as THREE from 'three';
import { patch } from '../render/shaders.js';

const CHUNK = 96; // cells per chunk side

/** Walkable terrain: chunked grid meshes textured with the baked ground texture, plus a skirt around the edge. */
export function buildTerrain(hf, ground) {
  const group = new THREE.Group();
  group.name = 'terrain';
  const mat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.97, metalness: 0 });
  patch(mat, {
    key: 'terrain',
    uniforms: { uGround: { value: ground.texture }, uGroundRect: { value: ground.rect } },
    fragPars: /* glsl */ `
      uniform sampler2D uGround; uniform vec4 uGroundRect;
      vec3 groundDetail(vec3 base, vec3 p, vec3 n) {
        float grassy = smoothstep(0.01, 0.07, base.g - max(base.r, base.b));
        float fw = length(fwidth(p.xz));
        float near = 1.0 - smoothstep(0.04, 0.35, fw);
        float n1 = vnoise(p.xz * 0.045) * 0.65 + vnoise(p.xz * 0.11) * 0.35;
        float n2 = vnoise(p.xz * 0.9);
        float n3 = hash12(floor(p.xz * 9.0));
        vec3 c = base * (0.9 + 0.2 * n1);
        float detail = mix((n3 - 0.5) * 0.06, (n2 - 0.5) * 0.22 + (n3 - 0.5) * 0.16, grassy);
        c *= 1.0 + detail * near;
        // a hint of dry yellow in open grass, patchy
        c = mix(c, c * vec3(1.12, 1.04, 0.72), grassy * smoothstep(0.55, 0.8, n1) * 0.5);
        // steep banks show soil
        float slope = 1.0 - n.y;
        // grass on banks grows darker and lusher than the mown flats, so the lie of the land reads from afar
        float bank = smoothstep(0.015, 0.16, slope) * grassy;
        c = mix(c, c * vec3(0.74, 0.86, 0.7), bank * 0.75);
        // and the low ground in the ravines is damper, deeper green
        c = mix(c, c * vec3(0.82, 0.92, 0.8), grassy * (1.0 - smoothstep(8.0, 20.0, p.y)) * 0.6);
        c = mix(c, vec3(0.21, 0.16, 0.1) * (0.85 + 0.3 * n2), smoothstep(0.32, 0.6, slope) * grassy * 0.85);
        return c;
      }`,
    fragColor: /* glsl */ `
      vec2 guv = (vWPos.xz - uGroundRect.xy) * uGroundRect.zw;
      vec3 gbase = texture2D(uGround, guv).rgb;
      diffuseColor.rgb *= groundDetail(gbase, vWPos, normalize(vWNor));
      // winter: snow everywhere but on steep slopes
      if (uSeason > 1.5) {
        float flatness = smoothstep(0.55, 0.85, normalize(vWNor).y);
        float paved = 1.0 - smoothstep(0.01, 0.05, gbase.g - max(gbase.r, gbase.b));
        diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.86, 0.89, 0.93) * (0.94 + 0.06 * vnoise(vWPos.xz * 0.5)), flatness * (1.0 - paved * 0.6));
      }`,
  });

  const nx = hf.nx, nz = hf.nz, res = hf.res;
  const nrm = [0, 0, 0];
  const chunks = [];
  for (let cj = 0; cj < nz - 1; cj += CHUNK) {
    for (let ci = 0; ci < nx - 1; ci += CHUNK) {
      const w = Math.min(CHUNK, nx - 1 - ci), d = Math.min(CHUNK, nz - 1 - cj);
      // grid vertices, then a skirt copy of the border hanging 2 m lower (hides LOD cracks)
      const border = [];
      for (let i = 0; i <= w; i++) border.push([i, 0]);
      for (let j = 1; j <= d; j++) border.push([w, j]);
      for (let i = w - 1; i >= 0; i--) border.push([i, d]);
      for (let j = d - 1; j >= 1; j--) border.push([0, j]);
      const vgrid = (w + 1) * (d + 1);
      const vcount = vgrid + border.length;
      const pos = new Float32Array(vcount * 3), nor = new Float32Array(vcount * 3);
      let k = 0;
      for (let j = 0; j <= d; j++)
        for (let i = 0; i <= w; i++, k++) {
          const gi = ci + i, gj = cj + j;
          pos[k * 3] = hf.minX + gi * res;
          pos[k * 3 + 1] = hf.at(gi, gj);
          pos[k * 3 + 2] = hf.minZ + gj * res;
          hf.nodeNormal(gi, gj, nrm);
          nor.set(nrm, k * 3);
        }
      const skirtOf = new Map();
      border.forEach(([i, j], n) => {
        const src = j * (w + 1) + i, dst = vgrid + n;
        pos[dst * 3] = pos[src * 3];
        pos[dst * 3 + 1] = pos[src * 3 + 1] - 2;
        pos[dst * 3 + 2] = pos[src * 3 + 2];
        nor.set(nor.subarray(src * 3, src * 3 + 3), dst * 3);
        skirtOf.set(src, dst);
      });
      const posA = new THREE.BufferAttribute(pos, 3), norA = new THREE.BufferAttribute(nor, 3);
      const lods = [1, 2, 4].map((step) => {
        const cols = [], rows = [];
        for (let i = 0; i < w; i += step) cols.push(i);
        cols.push(w);
        for (let j = 0; j < d; j += step) rows.push(j);
        rows.push(d);
        const idx = [];
        const V = (i, j) => j * (w + 1) + i;
        for (let r = 0; r < rows.length - 1; r++)
          for (let c = 0; c < cols.length - 1; c++) {
            const a = V(cols[c], rows[r]), b = V(cols[c + 1], rows[r]), cc = V(cols[c], rows[r + 1]), e = V(cols[c + 1], rows[r + 1]);
            idx.push(a, cc, b, b, cc, e);
          }
        // skirt strips along the four edges, wound to face outwards
        const edge = (list) => {
          for (let n = 0; n < list.length - 1; n++) {
            const a = list[n], b = list[n + 1], sa = skirtOf.get(a), sb = skirtOf.get(b);
            idx.push(a, sa, b, b, sa, sb);
          }
        };
        edge(cols.map((i) => V(i, 0)).reverse());
        edge(rows.map((j) => V(w, j)).reverse());
        edge(cols.map((i) => V(i, d)));
        edge(rows.map((j) => V(0, j)));
        const g = new THREE.BufferGeometry();
        g.setAttribute('position', posA);
        g.setAttribute('normal', norA);
        g.setIndex(idx);
        g.computeBoundingSphere();
        return g;
      });
      const m = new THREE.Mesh(lods[0], mat);
      m.receiveShadow = true;
      m.matrixAutoUpdate = false;
      group.add(m);
      const cx = hf.minX + (ci + w / 2) * res, cz = hf.minZ + (cj + d / 2) * res;
      chunks.push({ mesh: m, lods, cx, cz, half: (Math.max(w, d) * res) / 2, lod: 0 });
    }
  }
  // pick each chunk's detail from its distance to the camera
  const updateLod = (camPos) => {
    for (const c of chunks) {
      const dx = Math.max(0, Math.abs(camPos.x - c.cx) - c.half), dz = Math.max(0, Math.abs(camPos.z - c.cz) - c.half);
      const dist = Math.hypot(dx, dz, Math.max(0, camPos.y - 60) * 0.5);
      const lod = dist < 260 ? 0 : dist < 700 ? 1 : 2;
      if (lod !== c.lod) {
        c.lod = lod;
        c.mesh.geometry = c.lods[lod];
      }
    }
  };

  // skirt: a curtain hanging from the edge so the coarse outer terrain never shows a gap
  const sp = [], si = [];
  const edge = [];
  for (let i = 0; i < nx; i++) edge.push([i, 0]);
  for (let j = 1; j < nz; j++) edge.push([nx - 1, j]);
  for (let i = nx - 2; i >= 0; i--) edge.push([i, nz - 1]);
  for (let j = nz - 2; j > 0; j--) edge.push([0, j]);
  edge.push([0, 0]);
  for (let e = 0; e < edge.length; e++) {
    const [i, j] = edge[e];
    const x = hf.minX + i * res, z = hf.minZ + j * res, y = hf.at(i, j);
    sp.push(x, y, z, x, y - 40, z);
    if (e > 0) {
      const a = (e - 1) * 2, b = e * 2;
      si.push(a, a + 1, b, b, a + 1, b + 1);
    }
  }
  const sg = new THREE.BufferGeometry();
  sg.setAttribute('position', new THREE.Float32BufferAttribute(sp, 3));
  sg.setIndex(si);
  sg.computeVertexNormals();
  const skirt = new THREE.Mesh(sg, new THREE.MeshStandardMaterial({ color: 0x4d5a36, roughness: 1, side: THREE.DoubleSide }));
  skirt.matrixAutoUpdate = false;
  group.add(skirt);
  return { group, material: mat, updateLod };
}

/** The horizon: Hamilton beyond the campus at 40 m resolution — the escarpment, Dundas valley and harbour. */
export function buildOuterTerrain(spec, i16, lakeLevel) {
  const n = spec.nx, res = spec.res;
  const H = new Float32Array(i16.length);
  for (let i = 0; i < i16.length; i++) H[i] = i16[i] / 100;
  const pos = new Float32Array(n * n * 3), col = new Float32Array(n * n * 3), nor = new Float32Array(n * n * 3);
  const at = (i, j) => H[Math.min(n - 1, Math.max(0, j)) * n + Math.min(n - 1, Math.max(0, i))];
  const c = new THREE.Color();
  const forest = new THREE.Color('#4f6a35'), city = new THREE.Color('#8a8a78'), field = new THREE.Color('#7f9a4c'), shore = new THREE.Color('#6f6a4c');
  for (let j = 0; j < n; j++)
    for (let i = 0; i < n; i++) {
      const k = j * n + i, h = H[k];
      const x = spec.minX + i * res, z = spec.minZ + j * res;
      pos[k * 3] = x;
      pos[k * 3 + 1] = h;
      pos[k * 3 + 2] = z;
      const dx = at(i + 1, j) - at(i - 1, j), dz = at(i, j + 1) - at(i, j - 1);
      const l = Math.hypot(dx, 2 * res, dz);
      nor[k * 3] = -dx / l;
      nor[k * 3 + 1] = (2 * res) / l;
      nor[k * 3 + 2] = -dz / l;
      const slope = 1 - (2 * res) / l;
      // cheap value noise for a patchwork of woods, fields and town
      const nn = Math.sin(x * 0.0031 + Math.cos(z * 0.0023) * 2) * Math.cos(z * 0.0027 - x * 0.0011) * 0.5 + 0.5;
      c.copy(nn > 0.55 ? city : nn > 0.3 ? field : forest);
      if (slope > 0.12) c.lerp(forest, 0.8);
      if (h < lakeLevel + 1.2) c.copy(shore);
      col[k * 3] = c.r;
      col[k * 3 + 1] = c.g;
      col[k * 3 + 2] = c.b;
    }
  // every other vertex is plenty for the horizon
  const S = 2, idx = [];
  for (let j = 0; j + S < n; j += S)
    for (let i = 0; i + S < n; i += S) {
      const a = j * n + i, b = a + S, cc = a + S * n, e = cc + S;
      idx.push(a, cc, b, b, cc, e);
    }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
  g.setAttribute('color', new THREE.BufferAttribute(col, 3));
  g.setIndex(idx);
  g.computeBoundingSphere();
  const mat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 1, metalness: 0 });
  patch(mat, {
    key: 'outer',
    fragColor: /* glsl */ `
      diffuseColor.rgb *= 0.85 + 0.3 * fbm3(vWPos.xz * 0.004);
      if (uSeason > 1.5) diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.82, 0.85, 0.9), smoothstep(0.6, 0.9, normalize(vWNor).y) * 0.85);`,
  });
  const m = new THREE.Mesh(g, mat);
  m.receiveShadow = false;
  m.matrixAutoUpdate = false;
  return { mesh: m, heights: H };
}
