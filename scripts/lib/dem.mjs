// Elevation mosaic built from Terrarium PNG tiles: height = R*256 + G + B/256 - 32768 (metres).
import { readFileSync } from 'node:fs';
import { PNG } from 'pngjs';

export class DEM {
  constructor(range) {
    this.r = range;
    const tw = range.x1 - range.x0 + 1, th = range.y1 - range.y0 + 1;
    this.w = tw * 256;
    this.h = th * 256;
    this.data = new Float32Array(this.w * this.h);
    for (let tx = 0; tx < tw; tx++) {
      for (let ty = 0; ty < th; ty++) {
        const file = new URL(`../../data-raw/dem/${range.zoom}/${range.x0 + tx}_${range.y0 + ty}.png`, import.meta.url);
        const png = PNG.sync.read(readFileSync(file));
        for (let y = 0; y < 256; y++) {
          for (let x = 0; x < 256; x++) {
            const i = (y * 256 + x) * 4;
            const h = png.data[i] * 256 + png.data[i + 1] + png.data[i + 2] / 256 - 32768;
            this.data[(ty * 256 + y) * this.w + tx * 256 + x] = h;
          }
        }
      }
    }
  }

  /** Bilinear sample at lat/lon (pixel centres sit at +0.5). */
  sample(lat, lon) {
    const n = 2 ** this.r.zoom;
    const r = (lat * Math.PI) / 180;
    const px = ((lon + 180) / 360) * n * 256 - this.r.x0 * 256 - 0.5;
    const py = ((1 - Math.asinh(Math.tan(r)) / Math.PI) / 2) * n * 256 - this.r.y0 * 256 - 0.5;
    const x0 = Math.max(0, Math.min(this.w - 2, Math.floor(px)));
    const y0 = Math.max(0, Math.min(this.h - 2, Math.floor(py)));
    const fx = Math.max(0, Math.min(1, px - x0)), fy = Math.max(0, Math.min(1, py - y0));
    const d = this.data, w = this.w, i = y0 * w + x0;
    const a = d[i] * (1 - fx) + d[i + 1] * fx;
    const b = d[i + w] * (1 - fx) + d[i + w + 1] * fx;
    return a * (1 - fy) + b * fy;
  }
}
