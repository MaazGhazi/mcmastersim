import { flatBBox, pointInFlatRing } from '../util/math.js';

export const MAPC = {
  land: '#d9e2bf', lawn: '#cfdcae', wood: '#a6c08c', wetland: '#bccaa0', scrub: '#b4c793', meadow: '#dfe2b4', parking: '#d4cfc5', plaza: '#efe8da',
  pitch: '#b6d494', turf: '#9fcd86', court: '#a8c2d2', track: '#d9967e', playground: '#e6d2ad', dirt: '#dccbaa', sand: '#ebdcb6', urban: '#e2dccf',
  pool: '#9fd0e3', garden: '#bfd79f', water: '#97c0d6', waterEdge: '#7fa9c2',
  road: '#ffffff', roadCase: '#b9b0a0', major: '#fde4ad', majorCase: '#c79f55', path: '#fbf8f2', pathCase: '#d5ccbb', trail: '#c2ab84',
  campus: '#8a2448', campusEdge: '#5a0d2c', bld: '#c4baab', bldEdge: '#a5998a',
};

const AREA_ORDER = ['urban', 'meadow', 'wood', 'wetland', 'scrub', 'grass', 'garden', 'dirt', 'sand', 'parking', 'playground', 'pitch', 'turf', 'court', 'track', 'plaza', 'pool'];

function ringPath(p, f) {
  p.moveTo(f[0], f[1]);
  for (let i = 2; i < f.length; i += 2) p.lineTo(f[i], f[i + 1]);
  p.closePath();
}

/** Vector campus map drawn with Canvas 2D in world metres (x east, z south = screen down). */
export class MapRenderer {
  constructor(world) {
    this.world = world;
    const d = world.data;
    this.bounds = d.bounds;
    this.areas = {};
    for (const k of AREA_ORDER) this.areas[k] = new Path2D();
    for (const a of d.areas) {
      const p = this.areas[a.k] || this.areas.grass;
      ringPath(p, a.o);
      for (const h of a.h || []) ringPath(p, h);
    }
    this.water = new Path2D();
    for (const w of d.water) {
      ringPath(this.water, w.o);
      for (const h of w.h || []) ringPath(this.water, h);
    }
    this.streams = d.streams.map((s) => ({ w: s.w, p: linePath(s.p) }));
    // roads grouped by drawing style
    this.roads = { trail: [], path: [], minor: [], street: [], major: [] };
    for (const r of d.roads) {
      const g = r.c >= 7 ? 'major' : r.c >= 4 ? 'street' : r.c >= 2 ? 'minor' : r.s === 'd' || r.s === 'g' ? 'trail' : 'path';
      this.roads[g].push({ w: r.w, p: linePath(r.p) });
    }
    const campusRing = d.campus;
    this.campusBuildings = new Path2D();
    this.otherBuildings = new Path2D();
    this.labels = [];
    for (const b of world.buildings) {
      const onCampus = campusRing && pointInFlatRing(b.cx, b.cz, campusRing);
      const p = onCampus ? this.campusBuildings : this.otherBuildings;
      ringPath(p, b.o);
      for (const hh of b.ho || []) ringPath(p, hh);
      b.onCampus = onCampus;
      if (b.name && onCampus) this.labels.push(b);
    }
    this.labels.sort((a, b) => b.area - a.area);
  }

  /** view: { cx, cz, scale (px per m), rot (rad, rotates the map so that this heading points up), w, h } */
  draw(ctx, v, opts = {}) {
    const { w, h } = v;
    ctx.save();
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.fillStyle = MAPC.land;
    ctx.fillRect(0, 0, w, h);
    ctx.translate(w / 2, h / 2);
    ctx.rotate(v.rot || 0);
    ctx.scale(v.scale, v.scale);
    ctx.translate(-v.cx, -v.cz);
    const px = 1 / v.scale;

    for (const k of AREA_ORDER) {
      ctx.fillStyle = MAPC[k === 'grass' ? 'lawn' : k] || MAPC.lawn;
      ctx.fill(this.areas[k], 'evenodd');
    }
    ctx.fillStyle = MAPC.water;
    ctx.fill(this.water, 'evenodd');
    ctx.strokeStyle = MAPC.water;
    ctx.lineCap = ctx.lineJoin = 'round';
    for (const s of this.streams) {
      ctx.lineWidth = Math.max(s.w, 1.5 * px);
      ctx.stroke(s.p);
    }
    const stroke = (list, width, col) => {
      ctx.strokeStyle = col;
      for (const r of list) {
        ctx.lineWidth = width(r);
        ctx.stroke(r.p);
      }
    };
    const R = this.roads;
    stroke(R.trail, (r) => Math.max(r.w, 1.2 * px), MAPC.trail);
    stroke(R.path, (r) => Math.max(r.w, 1.2 * px) + 1.2 * px, MAPC.pathCase);
    stroke(R.minor, (r) => Math.max(r.w, 2 * px) + 1.6 * px, MAPC.roadCase);
    stroke(R.street, (r) => Math.max(r.w, 3 * px) + 2 * px, MAPC.roadCase);
    stroke(R.major, (r) => Math.max(r.w, 4 * px) + 2.4 * px, MAPC.majorCase);
    stroke(R.path, (r) => Math.max(r.w, 1.2 * px), MAPC.path);
    stroke(R.minor, (r) => Math.max(r.w, 2 * px), MAPC.road);
    stroke(R.street, (r) => Math.max(r.w, 3 * px), MAPC.road);
    stroke(R.major, (r) => Math.max(r.w, 4 * px), MAPC.major);

    ctx.fillStyle = MAPC.bld;
    ctx.strokeStyle = MAPC.bldEdge;
    ctx.lineWidth = px;
    ctx.fill(this.otherBuildings, 'evenodd');
    if (v.scale > 0.6) ctx.stroke(this.otherBuildings);
    ctx.fillStyle = MAPC.campus;
    ctx.strokeStyle = MAPC.campusEdge;
    ctx.lineWidth = 1.5 * px;
    ctx.fill(this.campusBuildings, 'evenodd');
    ctx.stroke(this.campusBuildings);

    if (opts.highlight) {
      const p = new Path2D();
      ringPath(p, opts.highlight.o);
      ctx.fillStyle = '#fdbf57';
      ctx.fill(p, 'evenodd');
      ctx.strokeStyle = '#24000f';
      ctx.lineWidth = 2 * px;
      ctx.stroke(p);
    }
    ctx.restore();

    if (opts.labels) this.drawLabels(ctx, v, opts);
  }

  toScreen(v, x, z) {
    const c = Math.cos(v.rot || 0), s = Math.sin(v.rot || 0);
    const dx = (x - v.cx) * v.scale, dz = (z - v.cz) * v.scale;
    return [v.w / 2 + dx * c - dz * s, v.h / 2 + dx * s + dz * c];
  }

  toWorld(v, sx, sy) {
    const c = Math.cos(-(v.rot || 0)), s = Math.sin(-(v.rot || 0));
    const dx = (sx - v.w / 2) / v.scale, dz = (sy - v.h / 2) / v.scale;
    return [v.cx + dx * c - dz * s, v.cz + dx * s + dz * c];
  }

  drawLabels(ctx, v, opts) {
    ctx.save();
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    if (opts.dpr) ctx.scale(opts.dpr, opts.dpr);
    const W = v.w / (opts.dpr || 1), H = v.h / (opts.dpr || 1);
    const placed = [];
    const full = v.scale > 1.6;
    ctx.textBaseline = 'middle';
    for (const b of this.labels) {
      if (b.area * v.scale * v.scale < 900 && !full) continue;
      let [sx, sy] = this.toScreen(v, b.cx, b.cz);
      sx /= opts.dpr || 1;
      sy /= opts.dpr || 1;
      if (sx < -50 || sy < -20 || sx > W + 50 || sy > H + 20) continue;
      const text = full ? b.label || b.name : b.code || null;
      if (!text) continue;
      ctx.font = `${full ? 600 : 700} ${full ? 14 : 13}px "Barlow Condensed", sans-serif`;
      const tw = ctx.measureText(text).width + 10, th = 20;
      const box = [sx - tw / 2, sy - th / 2, tw, th];
      if (placed.some((p) => !(box[0] > p[0] + p[2] || box[0] + box[2] < p[0] || box[1] > p[1] + p[3] || box[1] + box[3] < p[1]))) continue;
      placed.push(box);
      ctx.fillStyle = full ? 'rgba(36,0,15,0.82)' : '#fdbf57';
      ctx.fillRect(...box);
      ctx.fillStyle = full ? '#fbf8f2' : '#24000f';
      ctx.fillText(text, box[0] + 5, sy + 1);
    }
    ctx.restore();
  }

  /** Whole-world bitmap at `ppm` pixels per metre, north up (for the minimap). */
  bitmap(ppm = 1) {
    const B = this.bounds;
    const c = document.createElement('canvas');
    c.width = Math.ceil((B.maxX - B.minX) * ppm);
    c.height = Math.ceil((B.maxZ - B.minZ) * ppm);
    this.draw(c.getContext('2d'), { cx: (B.minX + B.maxX) / 2, cz: (B.minZ + B.maxZ) / 2, scale: ppm, rot: 0, w: c.width, h: c.height });
    return c;
  }

  buildingAt(x, z) {
    for (const b of this.world.buildings) {
      if (!b.bb) b.bb = flatBBox(b.o);
      if (x < b.bb.minX || x > b.bb.maxX || z < b.bb.minZ || z > b.bb.maxZ) continue;
      if (pointInFlatRing(x, z, b.o)) return b;
    }
    return null;
  }
}

function linePath(f) {
  const p = new Path2D();
  p.moveTo(f[0], f[1]);
  for (let i = 2; i < f.length; i += 2) p.lineTo(f[i], f[i + 1]);
  return p;
}
