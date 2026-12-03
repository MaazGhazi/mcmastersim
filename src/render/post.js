import * as THREE from 'three';
import { FXAAShader } from 'three/addons/shaders/FXAAShader.js';

const QUAD_VERT = /* glsl */ `
varying vec2 vUv;
void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }`;

const COMMON = /* glsl */ `
uniform sampler2D tDepth;
uniform mat4 uInvProj;
varying vec2 vUv;
vec3 viewPos(vec2 uv) {
  float d = texture2D(tDepth, uv).x;
  vec4 v = uInvProj * vec4(uv * 2.0 - 1.0, d * 2.0 - 1.0, 1.0);
  return v.xyz / v.w;
}`;

// Normal-oriented, range-checked ambient occlusion on a golden-angle spiral (SAO-style), half resolution.
const AO_FRAG = /* glsl */ `
${COMMON}
uniform vec2 uRes;
uniform float uProjY, uRadius, uIntensity;
float ign(vec2 p) { return fract(52.9829189 * fract(dot(p, vec2(0.06711056, 0.00583715)))); }
void main() {
  float d = texture2D(tDepth, vUv).x;
  if (d >= 0.99999) { gl_FragColor = vec4(1.0, 1e5, 0.0, 1.0); return; }
  vec3 P = viewPos(vUv);
  vec2 px = 1.0 / uRes;
  vec3 Pr = viewPos(vUv + vec2(px.x, 0.0)), Pl = viewPos(vUv - vec2(px.x, 0.0));
  vec3 Pu = viewPos(vUv + vec2(0.0, px.y)), Pd = viewPos(vUv - vec2(0.0, px.y));
  vec3 dx = abs(Pr.z - P.z) < abs(P.z - Pl.z) ? Pr - P : P - Pl;
  vec3 dy = abs(Pu.z - P.z) < abs(P.z - Pd.z) ? Pu - P : P - Pd;
  vec3 N = normalize(cross(dx, dy));
  float dist = -P.z;
  float radius = uRadius * mix(1.0, 5.0, smoothstep(25.0, 450.0, dist));
  float rPx = min(radius * uProjY * 0.5 * uRes.y / dist, 70.0);
  if (rPx < 1.5) { gl_FragColor = vec4(1.0, dist, 0.0, 1.0); return; }
  float rot = ign(gl_FragCoord.xy) * 6.2831853;
  float occ = 0.0, r2 = radius * radius;
  for (int i = 0; i < 10; i++) {
    float t = (float(i) + 0.5) / 10.0;
    float a = float(i) * 2.3999632 + rot;
    vec2 suv = vUv + vec2(cos(a), sin(a)) * (t * rPx) / uRes;
    if (suv.x <= 0.0 || suv.y <= 0.0 || suv.x >= 1.0 || suv.y >= 1.0) continue;
    vec3 V = viewPos(suv) - P;
    float vv = dot(V, V);
    float cosA = dot(V, N) * inversesqrt(vv + 1e-6);
    occ += max(cosA - 0.08, 0.0) * (1.0 - smoothstep(0.25, 1.0, vv / r2));
  }
  float ao = clamp(1.0 - uIntensity * occ / 10.0 * 1.6, 0.0, 1.0);
  gl_FragColor = vec4(ao, dist, 0.0, 1.0);
}`;

// Depth-aware separable blur (keeps AO from bleeding across silhouettes).
const BLUR_FRAG = /* glsl */ `
uniform sampler2D tAO;
uniform vec2 uDir;
varying vec2 vUv;
void main() {
  vec2 c = texture2D(tAO, vUv).xy;
  float sum = c.x, wsum = 1.0;
  for (int i = -3; i <= 3; i++) {
    if (i == 0) continue;
    vec2 s = texture2D(tAO, vUv + uDir * float(i)).xy;
    float w = exp(-float(i * i) * 0.18) * (1.0 - smoothstep(0.0, 0.06 * c.y + 0.4, abs(s.y - c.y)));
    sum += s.x * w;
    wsum += w;
  }
  gl_FragColor = vec4(sum / wsum, c.y, 0.0, 1.0);
}`;

const COMPOSITE_FRAG = /* glsl */ `
#include <tonemapping_pars_fragment>
uniform sampler2D tColor, tAO;
uniform float uAO, uFogFar, uSat, uContrast;
varying vec2 vUv;
void main() {
  vec4 col = texture2D(tColor, vUv);
  vec2 ao = texture2D(tAO, vUv).xy;
  float fade = 1.0 - smoothstep(uFogFar * 0.35, uFogFar, ao.y);
  col.rgb *= mix(1.0, ao.x, uAO * fade);
  // grade: a touch more colour before the filmic curve, a touch more contrast after it
  float l = dot(col.rgb, vec3(0.2126, 0.7152, 0.0722));
  col.rgb = max(mix(vec3(l), col.rgb, uSat), 0.0);
  // filmic AgX curve, then a little contrast, then sRGB encoding (FXAA runs on the encoded image)
  vec3 c = AgXToneMapping(col.rgb);
  c = clamp(mix(vec3(0.18), c, uContrast), 0.0, 1.0);
  c = mix(c * 12.92, 1.055 * pow(c, vec3(1.0 / 2.4)) - 0.055, step(0.0031308, c));
  gl_FragColor = vec4(c, 1.0);
}`;

const COPY_FRAG = /* glsl */ `
uniform sampler2D tDiffuse;
varying vec2 vUv;
void main() { gl_FragColor = texture2D(tDiffuse, vUv); }`;

/** Scene → MSAA HDR target → ambient occlusion → tone-mapped composite on screen. */
export class PostFX {
  constructor(renderer) {
    this.renderer = renderer;
    this.enabled = true;
    this.msaa = false; // 'high' quality turns on 4x MSAA instead of FXAA
    this.strength = 0.85;
    this.quadCam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
    this.quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2));
    this.quad.frustumCulled = false;
    this.quadScene = new THREE.Scene();
    this.quadScene.add(this.quad);
    this.sceneRT = this.makeSceneRT(0);
    const depth = this.sceneRT.depthTexture;
    this.ldrRT = new THREE.WebGLRenderTarget(1, 1, { depthBuffer: false, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter });
    this.fxaaMat = new THREE.ShaderMaterial({ ...FXAAShader, uniforms: THREE.UniformsUtils.clone(FXAAShader.uniforms), depthTest: false, depthWrite: false });
    this.copyMat = new THREE.ShaderMaterial({ vertexShader: QUAD_VERT, fragmentShader: COPY_FRAG, uniforms: { tDiffuse: { value: null } }, depthTest: false, depthWrite: false });
    const aoOpts = { type: THREE.HalfFloatType, format: THREE.RGFormat, depthBuffer: false, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter };
    this.aoRT = new THREE.WebGLRenderTarget(1, 1, aoOpts);
    this.blurRT = new THREE.WebGLRenderTarget(1, 1, aoOpts);
    const common = { tDepth: { value: depth }, uInvProj: { value: new THREE.Matrix4() } };
    this.aoMat = new THREE.ShaderMaterial({
      vertexShader: QUAD_VERT,
      fragmentShader: AO_FRAG,
      uniforms: { ...common, uRes: { value: new THREE.Vector2() }, uProjY: { value: 1 }, uRadius: { value: 1.3 }, uIntensity: { value: 1.0 } },
      depthTest: false,
      depthWrite: false,
    });
    this.blurMat = new THREE.ShaderMaterial({ vertexShader: QUAD_VERT, fragmentShader: BLUR_FRAG, uniforms: { tAO: { value: null }, uDir: { value: new THREE.Vector2() } }, depthTest: false, depthWrite: false });
    this.compMat = new THREE.ShaderMaterial({
      vertexShader: QUAD_VERT,
      fragmentShader: COMPOSITE_FRAG,
      uniforms: { tColor: { value: this.sceneRT.texture }, tAO: { value: this.aoRT.texture }, uAO: { value: this.strength }, uFogFar: { value: 1500 }, uSat: { value: 1.2 }, uContrast: { value: 1.12 }, toneMappingExposure: { value: 1 } },
      depthTest: false,
      depthWrite: false,
      toneMapped: false,
    });
    this.size = new THREE.Vector2();
    this.tmp = new THREE.Vector2();
  }

  makeSceneRT(samples) {
    return new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType, samples, depthTexture: new THREE.DepthTexture(1, 1, THREE.UnsignedIntType) });
  }

  /** Switch between FXAA (cheap) and 4x MSAA (sharper, heavier on integrated GPUs). */
  setMSAA(on) {
    if (on === this.msaa) return;
    this.msaa = on;
    this.sceneRT.depthTexture.dispose();
    this.sceneRT.dispose();
    this.sceneRT = this.makeSceneRT(on ? 4 : 0);
    this.aoMat.uniforms.tDepth.value = this.sceneRT.depthTexture;
    this.compMat.uniforms.tColor.value = this.sceneRT.texture;
    this.size.set(0, 0);
  }

  setSize() {
    const s = this.renderer.getDrawingBufferSize(this.tmp);
    if (s.equals(this.size)) return;
    this.size.copy(s);
    this.sceneRT.setSize(s.x, s.y);
    this.ldrRT.setSize(s.x, s.y);
    this.fxaaMat.uniforms.resolution.value.set(1 / s.x, 1 / s.y);
    const hw = Math.max(1, Math.round(s.x / 2)), hh = Math.max(1, Math.round(s.y / 2));
    this.aoRT.setSize(hw, hh);
    this.blurRT.setSize(hw, hh);
    this.aoMat.uniforms.uRes.value.set(hw, hh);
  }

  pass(material, target) {
    this.quad.material = material;
    this.renderer.setRenderTarget(target);
    this.renderer.render(this.quadScene, this.quadCam);
  }

  render(scene, camera) {
    const r = this.renderer;
    if (!this.enabled) {
      r.setRenderTarget(null);
      r.render(scene, camera);
      return;
    }
    this.setSize();
    r.setRenderTarget(this.sceneRT);
    r.render(scene, camera);

    const u = this.aoMat.uniforms;
    u.uInvProj.value.copy(camera.projectionMatrixInverse);
    u.uProjY.value = camera.projectionMatrix.elements[5];
    this.pass(this.aoMat, this.aoRT);
    const hw = this.aoRT.width, hh = this.aoRT.height;
    this.blurMat.uniforms.tAO.value = this.aoRT.texture;
    this.blurMat.uniforms.uDir.value.set(1 / hw, 0);
    this.pass(this.blurMat, this.blurRT);
    this.blurMat.uniforms.tAO.value = this.blurRT.texture;
    this.blurMat.uniforms.uDir.value.set(0, 1 / hh);
    this.pass(this.blurMat, this.aoRT);

    this.compMat.uniforms.uAO.value = this.strength;
    this.compMat.uniforms.toneMappingExposure.value = r.toneMappingExposure;
    const fog = scene.fog;
    this.compMat.uniforms.uFogFar.value = fog && fog.density ? 1.3 / fog.density : 1500;
    this.pass(this.compMat, this.ldrRT);
    const out = this.msaa ? this.copyMat : this.fxaaMat;
    out.uniforms.tDiffuse.value = this.ldrRT.texture;
    this.pass(out, null);
  }
}
