import * as THREE from 'three';
import { BUILDINGS } from '../data/buildings.js';
import { distToSeg, pointInFlatRing } from '../util/math.js';

// McMaster's building signs: the name in white on a maroon panel, set low between two stone posts by the way in.
const SLOT_W = 512, SLOT_H = 128, COLS = 4;
const PANEL_W = 2.3, PANEL_H = 0.62, PANEL_T = 0.1, PANEL_Y = 0.42;

/** Where each named campus building's sign goes: beside its main door, or between it and the nearest path. */
function placeSigns(world) {
  const data = world.data;
  const campus = data.campus;
  const out = [];
  const roads = data.roads.filter((r) => r.c >= 3);
  const paths = data.roads.filter((r) => r.c <= 2);
  const nearRoad = (x, z, pad) => roads.some((r) => {
    for (let i = 0; i + 3 < r.p.length; i += 2) if (distToSeg(x, z, r.p[i], r.p[i + 1], r.p[i + 2], r.p[i + 3]) < r.w / 2 + pad) return true;
    return false;
  });
  const ok = (x, z) => !world.buildingAt(x, z, 1.2) && !nearRoad(x, z, 1.2) && world.waterDepth(x, z) <= 0;
  for (const b of world.buildings) {
    if (!b.name || b.area < 250 || !campus || !pointInFlatRing(b.cx, b.cz, campus)) continue;
    const doors = (data.entrances || []).filter((e) => e[5] === b.index);
    const door = doors.find((e) => e[4] === 1) || doors.find((e) => e[4] === 0);
    let spot = null;
    if (door) {
      const [x, z, nx, nz] = door;
      for (const [out, side] of [[4.2, 2.9], [4.2, -2.9], [6, 3.4], [6, -3.4], [3.2, 4.2], [3.2, -4.2]]) {
        const sx = x + nx * out - nz * side, sz = z + nz * out + nx * side;
        if (ok(sx, sz)) {
          spot = { x: sx, z: sz, nx, nz };
          break;
        }
      }
    }
    if (!spot) {
      // no usable door: stand it between the building and the closest footpath, facing the path
      let best = null, bd = 45;
      for (const r of paths) {
        for (let i = 0; i < r.p.length; i += 2) {
          const px = r.p[i], pz = r.p[i + 1];
          if (Math.abs(px - b.cx) > 160 || Math.abs(pz - b.cz) > 160) continue;
          let d = Infinity, qx = 0, qz = 0;
          for (let k = 0; k < b.o.length; k += 2) {
            const j = (k + 2) % b.o.length, ax = b.o[k], az = b.o[k + 1], dx = b.o[j] - ax, dz = b.o[j + 1] - az, l2 = dx * dx + dz * dz;
            const t = l2 > 0 ? Math.max(0, Math.min(1, ((px - ax) * dx + (pz - az) * dz) / l2)) : 0;
            const ex = ax + t * dx, ez = az + t * dz, dd = Math.hypot(px - ex, pz - ez);
            if (dd < d) (d = dd), (qx = ex), (qz = ez);
          }
          if (d > 3.5 && d < bd && !pointInFlatRing(px, pz, b.o)) (bd = d), (best = { px, pz, qx, qz, d });
        }
      }
      if (best) {
        const nx = (best.px - best.qx) / best.d, nz = (best.pz - best.qz) / best.d;
        const k = Math.min(2.2, best.d * 0.4);
        const sx = best.px - nx * k, sz = best.pz - nz * k;
        if (ok(sx, sz)) spot = { x: sx, z: sz, nx, nz };
      }
    }
    if (!spot) continue;
    const d = BUILDINGS[b.name];
    out.push({ ...spot, name: d?.display || b.name });
  }
  // second signs at other doors: the Health Sciences Library is reached through the Health Sciences Centre's west door
  for (const x of EXTRA_SIGNS) {
    const b = world.buildings.find((q) => q.name === x.building);
    if (!b) continue;
    let door = null, bd = 25;
    for (const e of data.entrances || []) {
      const d = e[5] === b.index ? Math.hypot(e[0] - x.near[0], e[1] - x.near[1]) : Infinity;
      if (d < bd) (bd = d), (door = e);
    }
    if (!door) continue;
    const [dx, dz, nx, nz] = door;
    for (const [o, side] of [[5.5, 4.5], [5.5, -4.5], [7, 5.5], [7, -5.5], [4.5, 7]]) {
      const sx = dx + nx * o - nz * side, sz = dz + nz * o + nx * side;
      if (ok(sx, sz)) {
        out.push({ x: sx, z: sz, nx, nz, name: x.name });
        break;
      }
    }
  }
  return out;
}

const EXTRA_SIGNS = [{ name: 'Health Sciences Library', building: "McMaster Children's Hospital", near: [-84, 409] }];

/** Lettering for every sign, one slot each, white on maroon. */
async function drawAtlas(names) {
  const rows = Math.ceil((names.length + 1) / COLS);
  const canvas = document.createElement('canvas');
  canvas.width = SLOT_W * COLS;
  canvas.height = SLOT_H * rows;
  const ctx = canvas.getContext('2d');
  try {
    await document.fonts?.load('600 60px "Barlow Condensed"');
  } catch {
    /* fall back to whatever sans-serif is there */
  }
  ctx.fillStyle = '#6d0a36';
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  names.forEach((name, i) => {
    const x0 = (i % COLS) * SLOT_W, y0 = Math.floor(i / COLS) * SLOT_H;
    // a fine gold rule under the name
    ctx.fillStyle = '#c99a3d';
    ctx.fillRect(x0 + 28, y0 + SLOT_H - 26, SLOT_W - 56, 3);
    ctx.fillStyle = '#ffffff';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    const words = name.split(' ');
    let lines = [name];
    let size = 58;
    const fit = (s, l) => {
      ctx.font = `600 ${s}px "Barlow Condensed", "Arial Narrow", sans-serif`;
      return l.every((t) => ctx.measureText(t).width < SLOT_W - 60);
    };
    while (!fit(size, lines) && size > 34) size -= 2;
    if (!fit(size, lines) && words.length > 1) {
      // two lines, split near the middle
      let bestSplit = 1, bestDiff = Infinity;
      for (let k = 1; k < words.length; k++) {
        const a = words.slice(0, k).join(' '), b = words.slice(k).join(' ');
        const diff = Math.abs(a.length - b.length);
        if (diff < bestDiff) (bestDiff = diff), (bestSplit = k);
      }
      lines = [words.slice(0, bestSplit).join(' '), words.slice(bestSplit).join(' ')];
      size = 46;
      while (!fit(size, lines) && size > 24) size -= 2;
    }
    fit(size, lines);
    const mid = y0 + (SLOT_H - 22) / 2;
    if (lines.length === 1) ctx.fillText(lines[0], x0 + SLOT_W / 2, mid + 2);
    else lines.forEach((t, k) => ctx.fillText(t, x0 + SLOT_W / 2, mid + (k - 0.5) * size * 0.98 + 2));
  });
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return { tex, rows };
}

export async function buildSigns(world) {
  const group = new THREE.Group();
  group.name = 'signs';
  if (typeof document === 'undefined') return { group };
  const spots = placeSigns(world);
  if (!spots.length) return { group };
  const { tex, rows } = await drawAtlas(spots.map((s) => s.name));
  const pos = [], nor = [], uv = [], idx = [];
  // a corner of the atlas that's plain maroon, for the panel's edges
  const plainU = 0.003, plainV = 1 - 0.003;
  const quad = (P, n, uvs) => {
    const base = pos.length / 3;
    P.forEach((p, i) => {
      pos.push(...p);
      nor.push(...n);
      uv.push(...uvs[i]);
    });
    idx.push(base, base + 1, base + 2, base, base + 2, base + 3);
  };
  const posts = [];
  spots.forEach((s, i) => {
    const y = world.groundHeight(s.x, s.z);
    const tx = s.nz, tz = -s.nx; // along the panel, left to right for someone reading the front
    const u0 = ((i % COLS) * SLOT_W) / (SLOT_W * COLS), u1 = u0 + SLOT_W / (SLOT_W * COLS);
    const v1 = 1 - (Math.floor(i / COLS) * SLOT_H) / (SLOT_H * rows), v0 = v1 - SLOT_H / (SLOT_H * rows);
    const P = (a, h, d) => [s.x + tx * a + s.nx * d, y + h, s.z + tz * a + s.nz * d];
    const hw = PANEL_W / 2, ht = PANEL_T / 2, y0 = PANEL_Y, y1 = PANEL_Y + PANEL_H;
    // front (facing the path) and back, both readable
    quad([P(-hw, y0, ht), P(hw, y0, ht), P(hw, y1, ht), P(-hw, y1, ht)], [s.nx, 0, s.nz], [[u0, v0], [u1, v0], [u1, v1], [u0, v1]]);
    quad([P(hw, y0, -ht), P(-hw, y0, -ht), P(-hw, y1, -ht), P(hw, y1, -ht)], [-s.nx, 0, -s.nz], [[u0, v0], [u1, v0], [u1, v1], [u0, v1]]);
    const plain = [[plainU, plainV], [plainU, plainV], [plainU, plainV], [plainU, plainV]];
    quad([P(-hw, y1, -ht), P(hw, y1, -ht), P(hw, y1, ht), P(-hw, y1, ht)], [0, 1, 0], plain);
    quad([P(-hw, y0, ht), P(hw, y0, ht), P(hw, y0, -ht), P(-hw, y0, -ht)], [0, -1, 0], plain);
    quad([P(-hw, y0, -ht), P(-hw, y0, ht), P(-hw, y1, ht), P(-hw, y1, -ht)], [-tx, 0, -tz], plain);
    quad([P(hw, y0, ht), P(hw, y0, -ht), P(hw, y1, -ht), P(hw, y1, ht)], [tx, 0, tz], plain);
    for (const a of [-hw - 0.16, hw + 0.16]) posts.push({ x: s.x + tx * a, z: s.z + tz * a, y, rot: Math.atan2(tx, tz) });
  });
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx);
  g.computeBoundingSphere();
  const panels = new THREE.Mesh(g, new THREE.MeshStandardMaterial({ map: tex, roughness: 0.55, metalness: 0.05, side: THREE.DoubleSide }));
  panels.castShadow = true;
  panels.matrixAutoUpdate = false;
  group.add(panels);
  // stone posts with a capping stone
  const postGeo = new THREE.BoxGeometry(0.3, PANEL_Y + PANEL_H + 0.18, 0.3).translate(0, (PANEL_Y + PANEL_H + 0.18) / 2 - 0.1, 0);
  const capGeo = new THREE.BoxGeometry(0.38, 0.08, 0.38).translate(0, PANEL_Y + PANEL_H + 0.12, 0);
  const stone = new THREE.MeshStandardMaterial({ color: 0xb9b0a0, roughness: 0.9 });
  const im = new THREE.InstancedMesh(postGeo, stone, posts.length);
  const ic = new THREE.InstancedMesh(capGeo, stone, posts.length);
  const m = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler(), one = new THREE.Vector3(1, 1, 1);
  posts.forEach((p, i) => {
    m.compose(new THREE.Vector3(p.x, p.y, p.z), q.setFromEuler(e.set(0, p.rot, 0)), one);
    im.setMatrixAt(i, m);
    ic.setMatrixAt(i, m);
  });
  for (const x of [im, ic]) {
    x.castShadow = true;
    x.receiveShadow = true;
    group.add(x);
  }
  return { group, spots };
}
