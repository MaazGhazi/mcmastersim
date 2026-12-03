/** Uniform hash grid for 2D items with bounding boxes (segments, circles, polygons). */
export class Grid2D {
  constructor(cell = 16) {
    this.cell = cell;
    this.map = new Map();
    this.stamp = 0;
  }
  _key(i, j) {
    return (i + 4096) * 8192 + (j + 4096);
  }
  insert(item, minX, minZ, maxX, maxZ) {
    const c = this.cell;
    item._s = 0;
    for (let i = Math.floor(minX / c); i <= Math.floor(maxX / c); i++)
      for (let j = Math.floor(minZ / c); j <= Math.floor(maxZ / c); j++) {
        const k = this._key(i, j);
        let a = this.map.get(k);
        if (!a) this.map.set(k, (a = []));
        a.push(item);
      }
  }
  /** Calls fn(item) once for every item whose cells touch the query box. */
  query(minX, minZ, maxX, maxZ, fn) {
    const c = this.cell, s = ++this.stamp;
    for (let i = Math.floor(minX / c); i <= Math.floor(maxX / c); i++)
      for (let j = Math.floor(minZ / c); j <= Math.floor(maxZ / c); j++) {
        const a = this.map.get(this._key(i, j));
        if (!a) continue;
        for (let n = 0; n < a.length; n++) {
          const it = a[n];
          if (it._s === s) continue;
          it._s = s;
          if (fn(it) === false) return;
        }
      }
  }
}
