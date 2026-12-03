import * as THREE from 'three';

/** Uniforms shared by every patched material (same objects, so updating .value updates them all). */
export const U = {
  uTime: { value: 0 },
  uNight: { value: 0 }, // 0 = day, 1 = full night (window and lamp glow)
  uSunDir: { value: new THREE.Vector3(0.3, 0.8, 0.4) },
  uSkyTint: { value: new THREE.Color(0.55, 0.7, 0.9) },
  uWind: { value: 1 },
  uSeason: { value: 0 }, // 0 summer, 1 autumn, 2 winter
  uWinDetail: { value: 1 }, // 1 = windows set back into the walls (traced recesses), 0 = flat (Low quality)
};

export const NOISE = /* glsl */ `
float hash12(vec2 p) {
  vec3 p3 = fract(vec3(p.xyx) * 0.1031);
  p3 += dot(p3, p3.yzx + 33.33);
  return fract((p3.x + p3.y) * p3.z);
}
float vnoise(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  vec2 u = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash12(i), hash12(i + vec2(1.0, 0.0)), u.x), mix(hash12(i + vec2(0.0, 1.0)), hash12(i + vec2(1.0, 1.0)), u.x), u.y);
}
float fbm3(vec2 p) {
  float s = 0.0, a = 0.5;
  for (int i = 0; i < 3; i++) { s += a * vnoise(p); p = p * 2.03 + 17.1; a *= 0.5; }
  return s;
}
`;

let keyN = 0;
/**
 * Injects GLSL into a built-in material. Every patch gets world position (vWPos) and world normal (vWNor) varyings.
 * Hooks: vertexPars/vertexMain (end of main), fragPars, fragColor (after diffuse colour), fragRough (after roughness),
 * fragEmissive (after emissive), fragLight (after the lights are summed: scale reflectedLight), vertexBegin (after `transformed` is set, before projection).
 */
export function patch(mat, o = {}) {
  const key = 'p' + keyN++ + (o.key || '');
  const instanced = !!o.instanced;
  mat.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, U, o.uniforms || {});
    const wm = instanced ? 'modelMatrix * instanceMatrix' : 'modelMatrix';
    sh.vertexShader = sh.vertexShader
      .replace(
        '#include <common>',
        `#include <common>
uniform float uTime; uniform float uWind; uniform float uSeason;
varying vec3 vWPos; varying vec3 vWNor;
${o.vertexPars || ''}`,
      )
      .replace('#include <begin_vertex>', `#include <begin_vertex>\n${o.vertexBegin || ''}`)
      .replace(
        '#include <fog_vertex>',
        `#include <fog_vertex>
vWPos = (${wm} * vec4(transformed, 1.0)).xyz;
vWNor = normalize(mat3(${wm}) * objectNormal);
${o.vertexMain || ''}`,
      );
    sh.fragmentShader = sh.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
uniform float uTime; uniform float uNight; uniform vec3 uSunDir; uniform vec3 uSkyTint; uniform float uSeason; uniform float uWinDetail;
varying vec3 vWPos; varying vec3 vWNor;
${NOISE}
${o.fragPars || ''}`,
      )
      .replace('#include <color_fragment>', `#include <color_fragment>\n${o.fragColor || ''}`)
      .replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>\n${o.fragRough || ''}`)
      .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>\n${o.fragNormal || ''}`)
      .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>\n${o.fragEmissive || ''}`)
      .replace('#include <aomap_fragment>', `#include <aomap_fragment>\n${o.fragLight || ''}`);
    if (o.onShader) o.onShader(sh);
  };
  mat.customProgramCacheKey = () => key;
  return mat;
}

/** Growable typed-array geometry writer with named float attributes and an index. */
export class GeoWriter {
  constructor(attrs) {
    this.attrs = attrs; // { name: itemSize }
    this.data = {};
    for (const k in attrs) this.data[k] = new Float32Array(4096 * attrs[k]);
    this.count = 0;
    this.index = new Uint32Array(8192);
    this.icount = 0;
  }
  _grow() {
    for (const k in this.attrs) {
      const a = this.data[k];
      if ((this.count + 1) * this.attrs[k] > a.length) {
        const b = new Float32Array(a.length * 2);
        b.set(a);
        this.data[k] = b;
      }
    }
  }
  /** Adds a vertex; values: object of name → array (or number for size 1). Returns its index. */
  v(values) {
    if ((this.count + 1) * 3 > this.data.position.length) this._grow();
    for (const k in this.attrs) {
      const s = this.attrs[k], a = this.data[k], v = values[k], o = this.count * s;
      if (s === 1) a[o] = v ?? 0;
      else for (let i = 0; i < s; i++) a[o + i] = v ? v[i] : 0;
    }
    return this.count++;
  }
  tri(a, b, c) {
    if (this.icount + 3 > this.index.length) {
      const n = new Uint32Array(this.index.length * 2);
      n.set(this.index);
      this.index = n;
    }
    this.index[this.icount++] = a;
    this.index[this.icount++] = b;
    this.index[this.icount++] = c;
  }
  build() {
    const g = new THREE.BufferGeometry();
    for (const k in this.attrs) g.setAttribute(k, new THREE.BufferAttribute(this.data[k].slice(0, this.count * this.attrs[k]), this.attrs[k]));
    g.setIndex(new THREE.BufferAttribute(this.index.slice(0, this.icount), 1));
    g.computeBoundingSphere();
    g.computeBoundingBox();
    return g;
  }
  get empty() {
    return this.icount === 0;
  }
}
