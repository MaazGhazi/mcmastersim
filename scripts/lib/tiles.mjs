import { BOUNDS, INNER, OUTER, unproject } from '../config.mjs';

/** Slippy-map tile range covering a local-metre rectangle. */
export function tileRange(zoom, minX, maxX, minZ, maxZ) {
  const [north, west] = unproject(minX, minZ);
  const [south, east] = unproject(maxX, maxZ);
  const n = 2 ** zoom;
  const tx = (lon) => Math.floor(((lon + 180) / 360) * n);
  const ty = (lat) => {
    const r = (lat * Math.PI) / 180;
    return Math.floor(((1 - Math.asinh(Math.tan(r)) / Math.PI) / 2) * n);
  };
  return { zoom, x0: tx(west), x1: tx(east), y0: ty(north), y1: ty(south) };
}

export function innerRange() {
  const m = 40; // margin so bilinear sampling never runs off the edge
  return tileRange(INNER.zoom, BOUNDS.minX - m, BOUNDS.maxX + m, BOUNDS.minZ - m, BOUNDS.maxZ + m);
}

export function outerCenter() {
  return [(BOUNDS.minX + BOUNDS.maxX) / 2, (BOUNDS.minZ + BOUNDS.maxZ) / 2];
}

export function outerRange() {
  const h = OUTER.halfSize + 200;
  const [cx, cz] = outerCenter();
  return tileRange(OUTER.zoom, cx - h, cx + h, cz - h, cz + h);
}
