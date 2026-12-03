import { clamp } from '../util/math.js';

/**
 * Regular height grid. sample() interpolates on the same triangles the terrain mesh is drawn with
 * (cells split along the (i+1,j)–(i,j+1) diagonal), so feet and roads sit exactly on the visible ground.
 */
export class Heightfield {
  constructor(spec, i16) {
    this.nx = spec.nx;
    this.nz = spec.nz;
    this.minX = spec.minX;
    this.minZ = spec.minZ;
    this.res = spec.res;
    this.maxX = this.minX + (this.nx - 1) * this.res;
    this.maxZ = this.minZ + (this.nz - 1) * this.res;
    this.h = new Float32Array(i16.length);
    for (let i = 0; i < i16.length; i++) this.h[i] = i16[i] / 100;
  }

  sample(x, z) {
    const fx = clamp((x - this.minX) / this.res, 0, this.nx - 1.0001);
    const fz = clamp((z - this.minZ) / this.res, 0, this.nz - 1.0001);
    const i = fx | 0, j = fz | 0, u = fx - i, v = fz - j;
    const k = j * this.nx + i, h = this.h, nx = this.nx;
    if (u + v <= 1) return h[k] + (h[k + 1] - h[k]) * u + (h[k + nx] - h[k]) * v;
    const h11 = h[k + nx + 1];
    return h11 + (h[k + nx] - h11) * (1 - u) + (h[k + 1] - h11) * (1 - v);
  }

  /** Smooth (bilinear) sample, for things that should not show the triangle facets (camera, water edges). */
  smooth(x, z) {
    const fx = clamp((x - this.minX) / this.res, 0, this.nx - 1.0001);
    const fz = clamp((z - this.minZ) / this.res, 0, this.nz - 1.0001);
    const i = fx | 0, j = fz | 0, u = fx - i, v = fz - j;
    const k = j * this.nx + i, h = this.h, nx = this.nx;
    const a = h[k] * (1 - u) + h[k + 1] * u, b = h[k + nx] * (1 - u) + h[k + nx + 1] * u;
    return a * (1 - v) + b * v;
  }

  at(i, j) {
    return this.h[clamp(j, 0, this.nz - 1) * this.nx + clamp(i, 0, this.nx - 1)];
  }

  /** Grid-node normal by central differences. */
  nodeNormal(i, j, out) {
    const dx = this.at(i + 1, j) - this.at(i - 1, j), dz = this.at(i, j + 1) - this.at(i, j - 1);
    const nx = -dx, ny = 2 * this.res, nz = -dz;
    const l = Math.hypot(nx, ny, nz);
    out[0] = nx / l;
    out[1] = ny / l;
    out[2] = nz / l;
    return out;
  }

  inside(x, z, margin = 0) {
    return x >= this.minX + margin && x <= this.maxX - margin && z >= this.minZ + margin && z <= this.maxZ - margin;
  }
}
