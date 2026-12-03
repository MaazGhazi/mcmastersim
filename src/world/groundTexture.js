import * as THREE from 'three';
import { AREA_COLOUR, AREA_ORDER, GROUND, ROAD } from './palette.js';

/**
 * Paints land use, path beds and soft contact shadows into one big texture that the terrain shader samples by world
 * position. Roads are also drawn as geometry on top; painting them here hides seams at junctions.
 */
export function paintGround(world, size) {
  const W = world.bounds;
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = size;
  const g = canvas.getContext('2d');
  const sx = size / (W.maxX - W.minX), sz = size / (W.maxZ - W.minZ);
  g.setTransform(sx, 0, 0, sz, -W.minX * sx, -W.minZ * sz);

  g.fillStyle = GROUND.lawn;
  g.fillRect(W.minX - 10, W.minZ - 10, W.maxX - W.minX + 20, W.maxZ - W.minZ + 20);

  const path = (o, holes) => {
    g.beginPath();
    for (const r of [o, ...(holes || [])]) {
      g.moveTo(r[0], r[1]);
      for (let i = 2; i < r.length; i += 2) g.lineTo(r[i], r[i + 1]);
      g.closePath();
    }
  };

  for (const kind of AREA_ORDER) {
    g.fillStyle = AREA_COLOUR[kind];
    for (const a of world.areas) {
      if (a.k !== kind) continue;
      path(a.o, a.h);
      g.fill('evenodd');
    }
  }
  // lake and pond beds (seen through the water near the shore)
  g.fillStyle = GROUND.waterbed;
  for (const w of world.water) path(w.o, w.h), g.fill('evenodd');
  g.strokeStyle = GROUND.waterbed;
  g.lineCap = g.lineJoin = 'round';
  for (const s of world.streams) {
    g.lineWidth = s.w + 2;
    g.beginPath();
    g.moveTo(s.p[0], s.p[1]);
    for (let i = 2; i < s.p.length; i += 2) g.lineTo(s.p[i], s.p[i + 1]);
    g.stroke();
  }

  // soft canopy shade under trees
  const blob = document.createElement('canvas');
  blob.width = blob.height = 32;
  const bg = blob.getContext('2d');
  const grd = bg.createRadialGradient(16, 16, 0, 16, 16, 16);
  grd.addColorStop(0, 'rgba(20,30,10,0.32)');
  grd.addColorStop(1, 'rgba(20,30,10,0)');
  bg.fillStyle = grd;
  bg.fillRect(0, 0, 32, 32);
  const T = world.trees;
  for (let i = 0; i < T.length; i += 4) {
    const k = T[i + 2], s = T[i + 3] / 100;
    const r = (k === 2 ? 1.6 : k === 1 ? 2.6 : 3.4) * s;
    g.drawImage(blob, T[i] - r, T[i + 1] - r, r * 2, r * 2);
  }

  // path beds under the road geometry: they fill junction seams and tint the map from afar, and are a
  // little narrower than the ribbons drawn on top so the visible edge is always the crisp one
  const roads = world.roads.slice().sort((a, b) => a.c - b.c);
  for (const r of roads) {
    g.strokeStyle = r.m === 3 ? ROAD.a : ROAD[r.s];
    g.lineWidth = Math.max(0.6, r.w - 0.6);
    g.beginPath();
    g.moveTo(r.p[0], r.p[1]);
    for (let i = 2; i < r.p.length; i += 2) g.lineTo(r.p[i], r.p[i + 1]);
    g.stroke();
  }

  // contact shadows around buildings
  g.save();
  g.shadowColor = 'rgba(15,20,10,0.55)';
  g.shadowBlur = Math.max(3, 3.2 * sx);
  g.fillStyle = 'rgba(40,42,38,1)';
  for (const b of world.buildings) {
    if ((b.mh || 0) > 1.5 || b.nc) continue;
    path(b.o, b.ho);
    g.fill('evenodd');
  }
  g.restore();

  const tex = new THREE.CanvasTexture(canvas);
  tex.flipY = false; // canvas row 0 is the world's minZ edge, matching the shader's uv
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = tex.wrapT = THREE.ClampToEdgeWrapping;
  tex.generateMipmaps = true;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.magFilter = THREE.LinearFilter;
  return { texture: tex, canvas, rect: new THREE.Vector4(W.minX, W.minZ, 1 / (W.maxX - W.minX), 1 / (W.maxZ - W.minZ)) };
}
