import * as THREE from 'three';
import { GeoWriter, patch } from '../render/shaders.js';
import { toPts } from '../util/math.js';

export function heightTexture(hf) {
  const data = new Uint16Array(hf.h.length);
  for (let i = 0; i < hf.h.length; i++) data[i] = THREE.DataUtils.toHalfFloat(hf.h[i]);
  const tex = new THREE.DataTexture(data, hf.nx, hf.nz, THREE.RedFormat, THREE.HalfFloatType);
  tex.minFilter = tex.magFilter = THREE.LinearFilter;
  tex.needsUpdate = true;
  const rect = new THREE.Vector4(hf.minX, hf.minZ, 1 / (hf.maxX - hf.minX), 1 / (hf.maxZ - hf.minZ));
  return { tex, rect };
}

export function waterMaterial(hTex, hRect) {
  const mat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.08, metalness: 0.0 });
  return patch(mat, {
    key: 'water',
    uniforms: { uHeight: { value: hTex }, uHRect: { value: hRect } },
    fragPars: /* glsl */ `
      uniform sampler2D uHeight; uniform vec4 uHRect;
      float wDepth() {
        vec2 uv = (vWPos.xz - uHRect.xy) * uHRect.zw;
        if (uv.x < 0.0 || uv.y < 0.0 || uv.x > 1.0 || uv.y > 1.0) return 6.0;
        return vWPos.y - texture2D(uHeight, uv).r;
      }
      vec2 waveGrad(vec2 p, float t) {
        vec2 g = vec2(0.0);
        g += vec2(0.8, 0.3) * cos(dot(p, vec2(0.8, 0.3)) * 0.9 + t * 1.3) * 0.05;
        g += vec2(-0.4, 0.9) * cos(dot(p, vec2(-0.4, 0.9)) * 1.7 + t * 1.9) * 0.03;
        g += vec2(0.6, -0.7) * cos(dot(p, vec2(0.6, -0.7)) * 3.1 + t * 2.6) * 0.018;
        vec2 q = p * 0.7 + t * vec2(0.15, 0.08);
        g += (vec2(vnoise(q), vnoise(q + 13.7)) - 0.5) * 0.08;
        return g;
      }
      float gDepth;`,
    fragColor: /* glsl */ `
      gDepth = wDepth();
      vec3 deep = vec3(0.025, 0.075, 0.085), shallow = vec3(0.11, 0.2, 0.15);
      vec3 wc = mix(shallow, deep, smoothstep(0.1, 2.2, gDepth));
      float foam = (1.0 - smoothstep(0.0, 0.22, gDepth + 0.04 * sin(uTime * 1.5 + vWPos.x * 0.7 + vWPos.z * 0.4))) * 0.55;
      wc = mix(wc, vec3(0.75, 0.78, 0.74), foam);
      if (uSeason > 1.5) wc = mix(wc, vec3(0.78, 0.84, 0.9), 0.75);
      diffuseColor.rgb = wc;`,
    fragNormal: /* glsl */ `
      {
        vec2 g = uSeason > 1.5 ? vec2(0.0) : waveGrad(vWPos.xz, uTime);
        vec3 nW = normalize(vec3(-g.x, 1.0, -g.y));
        normal = normalize((viewMatrix * vec4(nW, 0.0)).xyz);
      }`,
    fragEmissive: /* glsl */ `
      {
        vec3 V = normalize(vViewPosition);
        float fres = pow(1.0 - clamp(dot(-V, normal), 0.0, 1.0), 4.0);
        totalEmissiveRadiance += uSkyTint * (0.02 + 0.18 * fres) * (1.0 - uNight * 0.85);
      }`,
  });
}

/** Lake plane (Cootes Paradise, the harbour) + ponds at their own levels + creeks. */
export function buildWater(world, hf, outerSpec, hTex) {
  const group = new THREE.Group();
  group.name = 'water';
  const mat = waterMaterial(hTex.tex, hTex.rect);

  const size = outerSpec.nx * outerSpec.res;
  const lake = new THREE.Mesh(new THREE.PlaneGeometry(size, size, 8, 8).rotateX(-Math.PI / 2), mat);
  lake.position.set(outerSpec.minX + size / 2, world.lakeLevel, outerSpec.minZ + size / 2);
  lake.receiveShadow = true;
  lake.updateMatrix();
  lake.matrixAutoUpdate = false;
  group.add(lake);

  const w = new GeoWriter({ position: 3, normal: 3 });
  const up = [0, 1, 0];
  for (const wt of world.water) {
    if (Math.abs(wt.lvl - world.lakeLevel) < 0.05) continue;
    const outer = toPts(wt.o).map(([x, z]) => new THREE.Vector2(x, z));
    const holes = (wt.h || []).map((h) => toPts(h).map(([x, z]) => new THREE.Vector2(x, z)));
    const faces = THREE.ShapeUtils.triangulateShape(outer, holes);
    const pts = [...outer, ...holes.flat()];
    const b = w.count;
    for (const p of pts) w.v({ position: [p.x, wt.lvl, p.y], normal: up });
    for (const [a, c, d] of faces) {
      const gy = (pts[c].y - pts[a].y) * (pts[d].x - pts[a].x) - (pts[c].x - pts[a].x) * (pts[d].y - pts[a].y);
      if (gy >= 0) w.tri(b + a, b + c, b + d);
      else w.tri(b + a, b + d, b + c);
    }
  }
  // creeks: flat ribbons following the carved channel
  for (const s of world.streams) {
    const P = toPts(s.p);
    const dense = [P[0]];
    for (let i = 1; i < P.length; i++) {
      const L = Math.hypot(P[i][0] - P[i - 1][0], P[i][1] - P[i - 1][1]), n = Math.max(1, Math.ceil(L / 3));
      for (let k = 1; k <= n; k++) dense.push([P[i - 1][0] + ((P[i][0] - P[i - 1][0]) * k) / n, P[i - 1][1] + ((P[i][1] - P[i - 1][1]) * k) / n]);
    }
    const hw = s.w / 2 + 0.4;
    let prev = null;
    for (let i = 0; i < dense.length; i++) {
      const a = dense[Math.max(0, i - 1)], c = dense[Math.min(dense.length - 1, i + 1)];
      let tx = c[0] - a[0], tz = c[1] - a[1];
      const tl = Math.hypot(tx, tz) || 1;
      tx /= tl;
      tz /= tl;
      const y = Math.max(hf.sample(dense[i][0], dense[i][1]) + 0.32, world.lakeLevel + 0.02);
      const l = w.v({ position: [dense[i][0] - tz * hw, y, dense[i][1] + tx * hw], normal: up });
      const r = w.v({ position: [dense[i][0] + tz * hw, y, dense[i][1] - tx * hw], normal: up });
      if (prev) {
        w.tri(prev[0], l, prev[1]);
        w.tri(prev[1], l, r);
      }
      prev = [l, r];
    }
  }
  if (!w.empty) {
    const m = new THREE.Mesh(w.build(), mat);
    m.receiveShadow = true;
    m.matrixAutoUpdate = false;
    group.add(m);
  }
  return { group, material: mat };
}
