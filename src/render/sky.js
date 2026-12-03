import * as THREE from 'three';
import { NOISE, U } from './shaders.js';
import { clamp, smoothstep } from '../util/math.js';

const LAT = 43.26 * (Math.PI / 180);

/** Sun direction (x east, y up, z south) for a clock time in Hamilton (EDT) on a given day of the year. */
export function sunDirection(hours, dayOfYear, out = new THREE.Vector3()) {
  const solar = hours - 1.3; // Hamilton sits ~20° west of its time-zone meridian, plus daylight saving
  const decl = ((23.44 * Math.PI) / 180) * Math.sin(((2 * Math.PI) / 365) * (284 + dayOfYear));
  const H = ((solar - 12) * 15 * Math.PI) / 180;
  const sinAlt = Math.sin(LAT) * Math.sin(decl) + Math.cos(LAT) * Math.cos(decl) * Math.cos(H);
  const alt = Math.asin(clamp(sinAlt, -1, 1));
  const az = Math.atan2(Math.sin(H), Math.cos(H) * Math.sin(LAT) - Math.tan(decl) * Math.cos(LAT)) + Math.PI;
  return out.set(Math.cos(alt) * Math.sin(az), Math.sin(alt), -Math.cos(alt) * Math.cos(az));
}

// keyframes over sun elevation (degrees)
const KEYS = [
  { e: -18, zen: '#070c1c', hor: '#15203a', gnd: '#0a0d14', sun: '#9fb4e6', si: 0.5, hs: '#3d4c72', hg: '#141812', hi: 0.95, fog: '#121a2e', night: 1, exp: 1.45 },
  { e: -7, zen: '#16234e', hor: '#3a4868', gnd: '#161b24', sun: '#9fb4e6', si: 0.45, hs: '#4e5a80', hg: '#1c1f18', hi: 1.0, fog: '#2c3652', night: 0.9, exp: 1.35 },
  { e: -2.5, zen: '#2a3d72', hor: '#c98068', gnd: '#46393a', sun: '#ff8a55', si: 0.35, hs: '#8a80a4', hg: '#3a342c', hi: 1.05, fog: '#8f7476', night: 0.6, exp: 1.2 },
  { e: 2, zen: '#3a5a95', hor: '#f0a065', gnd: '#6b5a50', sun: '#ff9550', si: 1.7, hs: '#ada0b0', hg: '#4f4434', hi: 0.95, fog: '#d9a888', night: 0.2, exp: 1.05 },
  { e: 8, zen: '#4673b2', hor: '#f3c18e', gnd: '#8a8270', sun: '#ffbf78', si: 2.5, hs: '#b9c3d3', hg: '#5a5238', hi: 0.95, fog: '#e6c9a8', night: 0, exp: 1.0 },
  { e: 22, zen: '#3c7bc8', hor: '#b7d2ea', gnd: '#8d9a8a', sun: '#fff1da', si: 2.9, hs: '#c9ddf2', hg: '#7a8458', hi: 1.35, fog: '#bcd2e6', night: 0, exp: 1.0 },
  { e: 60, zen: '#2e6cc3', hor: '#a8cae8', gnd: '#8d9a8a', sun: '#fff9ef', si: 3.0, hs: '#cde0f4', hg: '#7c875a', hi: 1.4, fog: '#b3cde6', night: 0, exp: 0.98 },
];
for (const k of KEYS) for (const p of ['zen', 'hor', 'gnd', 'sun', 'hs', 'hg', 'fog']) k[p] = new THREE.Color(k[p]);

const SKY_VERT = /* glsl */ `
varying vec3 vDir;
void main() {
  vDir = position;
  vec4 p = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  gl_Position = p.xyww;
}`;
const SKY_FRAG = /* glsl */ `
uniform vec3 uZenith, uHorizon, uGround, uSunCol, uSunDir, uMoonDir;
uniform float uNight, uTime, uCloud;
varying vec3 vDir;
${NOISE}
float hash13(vec3 p3) { p3 = fract(p3 * 0.1031); p3 += dot(p3, p3.zyx + 31.32); return fract((p3.x + p3.y) * p3.z); }
void main() {
  vec3 d = normalize(vDir);
  float h = d.y;
  vec3 sky = mix(uHorizon, uZenith, pow(clamp(h, 0.0, 1.0), 0.5));
  sky = mix(sky, uGround, smoothstep(0.0, -0.12, h));
  float sd = max(dot(d, uSunDir), 0.0);
  float day = 1.0 - uNight;
  sky += uSunCol * (pow(sd, 6.0) * 0.28 + pow(sd, 48.0) * 0.5) * clamp(day + 0.3, 0.0, 1.0);
  sky += uSunCol * smoothstep(0.99955, 0.9998, sd) * 8.0 * step(-0.03, uSunDir.y);
  // clouds on a virtual plane
  if (h > 0.0) {
    vec2 cp = d.xz / (h + 0.08) * 1.6 + vec2(uTime * 0.004, uTime * 0.0015);
    float n = fbm3(cp * 1.1) * 0.65 + fbm3(cp * 3.2 + 7.0) * 0.35;
    float cov = smoothstep(0.62 - uCloud * 0.25, 0.85, n) * smoothstep(0.0, 0.25, h);
    vec3 lit = mix(vec3(1.0, 0.97, 0.94), uSunCol * 1.1 + 0.2, smoothstep(0.35, 0.0, uSunDir.y) * 0.7);
    vec3 cc = mix(uHorizon * 0.9, lit, 0.55 + 0.45 * pow(sd, 3.0));
    cc = mix(cc, uZenith * 0.5 + 0.03, uNight * 0.85);
    sky = mix(sky, cc, cov * 0.85);
  }
  if (uNight > 0.01) {
    vec3 sp = d * 260.0;
    vec3 cell = floor(sp);
    float r = hash13(cell);
    float star = step(0.9975, r) * (1.0 - smoothstep(0.08, 0.35, length(fract(sp) - 0.5)));
    sky += vec3(0.9, 0.93, 1.0) * star * uNight * smoothstep(0.02, 0.3, h) * (0.55 + 0.45 * sin(uTime * 2.0 + r * 300.0));
    float md = dot(d, uMoonDir);
    sky += vec3(0.95, 0.95, 0.9) * smoothstep(0.99935, 0.9996, md) * uNight * 1.6;
    sky += vec3(0.3, 0.35, 0.5) * pow(max(md, 0.0), 40.0) * uNight * 0.35;
  }
  gl_FragColor = vec4(sky, 1.0);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`;

export class Sky {
  constructor(scene, renderer, { shadowSize = 2048 } = {}) {
    this.scene = scene;
    this.renderer = renderer;
    this.uniforms = {
      uZenith: { value: new THREE.Color() },
      uHorizon: { value: new THREE.Color() },
      uGround: { value: new THREE.Color() },
      uSunCol: { value: new THREE.Color() },
      uSunDir: { value: new THREE.Vector3() },
      uMoonDir: { value: new THREE.Vector3() },
      uNight: U.uNight,
      uTime: U.uTime,
      uCloud: { value: 0.35 },
    };
    const dome = new THREE.Mesh(
      new THREE.SphereGeometry(1000, 48, 24),
      new THREE.ShaderMaterial({ uniforms: this.uniforms, vertexShader: SKY_VERT, fragmentShader: SKY_FRAG, side: THREE.BackSide, depthWrite: false, fog: false }),
    );
    dome.frustumCulled = false;
    dome.renderOrder = -1000;
    this.dome = dome;
    scene.add(dome);
    // image-based lighting: the same sky rendered into a prefiltered environment map
    this.envScene = new THREE.Scene();
    this.envScene.add(new THREE.Mesh(dome.geometry, dome.material));
    this.pmrem = new THREE.PMREMGenerator(renderer);
    this.envRT = null;
    this.envHours = -99;
    this.envDay = -1;

    this.sun = new THREE.DirectionalLight(0xffffff, 3);
    this.sun.castShadow = true;
    const s = this.sun.shadow;
    s.mapSize.set(shadowSize, shadowSize);
    s.camera.near = 1;
    s.camera.far = 900;
    this.shadowExtent = 70;
    s.camera.left = s.camera.bottom = -this.shadowExtent;
    s.camera.right = s.camera.top = this.shadowExtent;
    s.bias = -0.0004;
    s.normalBias = 0.035;
    scene.add(this.sun, this.sun.target);
    this.hemi = new THREE.HemisphereLight(0xffffff, 0x444444, 1);
    scene.add(this.hemi);
    scene.fog = new THREE.FogExp2(0xbcd2e6, 0.00026);
    this.fogBase = 0.00026;

    this.day = 252; // early September: Welcome Week
    this.dir = new THREE.Vector3();
    this.cur = {};
    for (const p of ['zen', 'hor', 'gnd', 'sun', 'hs', 'hg', 'fog']) this.cur[p] = new THREE.Color();
    this.elevation = 0;
  }

  _interp(e) {
    let a = KEYS[0], b = KEYS[KEYS.length - 1];
    if (e <= a.e) b = a;
    else if (e >= b.e) a = b;
    else for (let i = 0; i < KEYS.length - 1; i++) if (e >= KEYS[i].e && e <= KEYS[i + 1].e) (a = KEYS[i]), (b = KEYS[i + 1]);
    const t = a === b ? 0 : smoothstep(0, 1, (e - a.e) / (b.e - a.e));
    for (const p of ['zen', 'hor', 'gnd', 'sun', 'hs', 'hg', 'fog']) this.cur[p].copy(a[p]).lerp(b[p], t);
    this.cur.si = a.si + (b.si - a.si) * t;
    this.cur.hi = a.hi + (b.hi - a.hi) * t;
    this.cur.night = a.night + (b.night - a.night) * t;
    this.cur.exp = a.exp + (b.exp - a.exp) * t;
  }

  updateEnvironment() {
    const rt = this.pmrem.fromScene(this.envScene, 0, 0.5, 3000, { size: 128 });
    this.envRT?.dispose();
    this.envRT = rt;
    this.scene.environment = rt.texture;
  }

  update(hours, camera, focus, weather = {}) {
    sunDirection(hours, this.day, this.dir);
    const e = (Math.asin(this.dir.y) * 180) / Math.PI;
    this.elevation = e;
    this._interp(e);
    const c = this.cur;
    const overcast = weather.overcast || 0;
    const un = this.uniforms;
    un.uZenith.value.copy(c.zen).lerp(new THREE.Color(0.55, 0.58, 0.62).multiplyScalar(1 - c.night * 0.9), overcast * 0.7);
    un.uHorizon.value.copy(c.hor).lerp(new THREE.Color(0.7, 0.72, 0.74).multiplyScalar(1 - c.night * 0.9), overcast * 0.6);
    un.uGround.value.copy(c.gnd);
    un.uSunCol.value.copy(c.sun);
    un.uSunDir.value.copy(this.dir);
    un.uCloud.value = 0.35 + overcast * 0.6;
    // the moon rides opposite the sun, kept above the horizon at night
    const moon = un.uMoonDir.value.set(-this.dir.x * 0.7 + 0.25, Math.max(0.42, -this.dir.y), -this.dir.z * 0.7 - 0.3).normalize();
    U.uNight.value = c.night;
    U.uSunDir.value.copy(this.dir);
    U.uSkyTint.value.copy(un.uHorizon.value).lerp(un.uZenith.value, 0.4);

    const useMoon = e < -3;
    const lightDir = useMoon ? moon : this.dir;
    this.sun.color.copy(c.sun);
    this.sun.intensity = c.si * 1.2 * (1 - overcast * 0.65) * (useMoon ? 1 : smoothstep(-3, 1.5, e) * 0.95 + 0.05);
    this.hemi.color.copy(c.hs);
    this.hemi.groundColor.copy(c.hg);
    // the environment map carries most of the ambient light now; the hemisphere light just lifts the shadows
    this.hemi.intensity = c.hi * (1 + overcast * 0.25) * 0.3;
    this.scene.environmentIntensity = (0.5 + 0.12 * (1 - c.night)) * (1 + overcast * 0.6);
    const dh = Math.abs((((hours - this.envHours) % 24) + 36) % 24 - 12); // circular hour difference
    if (dh > 0.2 || this.envDay !== this.day) {
      this.envHours = hours;
      this.envDay = this.day;
      this.updateEnvironment();
    }
    this.scene.fog.color.copy(c.fog).lerp(un.uHorizon.value, 0.35);
    this.scene.fog.density = this.fogBase * (1 + overcast * 1.6 + c.night * 0.4);
    this.renderer.toneMappingExposure = c.exp;

    // sky dome rides with the camera
    this.dome.position.copy(camera.position);
    // shadow frustum follows the focus point and grows with camera height (so aerial views get shadows
    // everywhere), snapped to shadow texels to stop shimmering
    const L = this.sun.shadow.camera;
    const ext = Math.round(Math.min(480, Math.max(70, (camera.position.y - focus.y) * 1.8 + 45)) / 10) * 10;
    if (ext !== this.shadowExtent) {
      this.shadowExtent = ext;
      L.left = L.bottom = -ext;
      L.right = L.top = ext;
      L.far = 900 + ext;
      this.sun.shadow.normalBias = 0.035 * (ext / 70);
    }
    const texel = (this.shadowExtent * 2) / this.sun.shadow.mapSize.x;
    const zAxis = new THREE.Vector3().copy(lightDir).normalize();
    const xAxis = new THREE.Vector3(0, 1, 0).cross(zAxis).normalize();
    if (xAxis.lengthSq() < 1e-6) xAxis.set(1, 0, 0);
    const yAxis = new THREE.Vector3().crossVectors(zAxis, xAxis);
    const fx = focus.dot(xAxis), fy = focus.dot(yAxis), fz = focus.dot(zAxis);
    const sx = Math.round(fx / texel) * texel, sy = Math.round(fy / texel) * texel;
    const snapped = new THREE.Vector3().addScaledVector(xAxis, sx).addScaledVector(yAxis, sy).addScaledVector(zAxis, fz);
    this.sun.target.position.copy(snapped);
    this.sun.position.copy(snapped).addScaledVector(zAxis, 400);
    this.sun.target.updateMatrixWorld();
    L.updateProjectionMatrix();
  }

  get isNight() {
    return this.cur.night > 0.5;
  }
}
