import * as THREE from 'three';

// A big freestanding poster that tells people what this is. One stands in view of where you start, another
// outside the Student Centre.
const W = 6.4, H = 3.6, LIFT = 1.1;

function posterTexture() {
  const c = document.createElement('canvas');
  c.width = 1280;
  c.height = 720;
  const g = c.getContext('2d');
  const cond = (px, wt = 700) => `${wt} ${px}px "Barlow Condensed", "Arial Narrow", Arial, sans-serif`;
  // maroon field with a soft diagonal sheen
  const bg = g.createLinearGradient(0, 0, 1280, 720);
  bg.addColorStop(0, '#8a0a47');
  bg.addColorStop(1, '#4a0024');
  g.fillStyle = bg;
  g.fillRect(0, 0, 1280, 720);
  // gold header band
  g.fillStyle = '#fdbf57';
  g.fillRect(0, 0, 1280, 84);
  g.fillStyle = '#24000f';
  g.font = cond(46);
  g.textBaseline = 'middle';
  g.textAlign = 'center';
  g.fillText('NOW PLAYING ON CAMPUS', 640, 44);
  // title
  g.fillStyle = '#ffffff';
  g.font = cond(150, 800);
  g.fillText('McMASTER SIMULATOR', 640, 200, 1200);
  g.fillStyle = '#fdbf57';
  g.font = cond(52, 600);
  g.fillText('The whole campus, 1:1. Walk it, bike it, explore it.', 640, 300, 1180);
  // what you can do
  const items = [
    ['J', 'Collect every passport stamp'],
    ['★', 'Find the famous alumni walking around'],
    ['Enter', 'Chat with everyone on campus'],
    ['G', 'Play tag with your friends'],
    ['B', 'Hop on your bike'],
    ['M', 'Open the campus map'],
  ];
  g.textAlign = 'left';
  items.forEach(([k, t], i) => {
    const col = i % 2, row = Math.floor(i / 2);
    const x = 90 + col * 590, y = 400 + row * 86;
    g.font = cond(38, 700);
    const kw = Math.max(62, g.measureText(k).width + 30);
    g.fillStyle = '#fbf8f2';
    g.beginPath();
    g.roundRect(x, y - 30, kw, 60, 10);
    g.fill();
    g.fillStyle = '#4a0024';
    g.textAlign = 'center';
    g.fillText(k, x + kw / 2, y + 2);
    g.textAlign = 'left';
    g.fillStyle = '#ffffff';
    g.font = cond(40, 600);
    g.fillText(t, x + kw + 20, y + 2, 560 - kw - 20);
  });
  g.fillStyle = 'rgba(255,255,255,0.7)';
  g.font = cond(26, 500);
  g.textAlign = 'center';
  g.fillText('A fan-made game. Not affiliated with McMaster University.', 640, 690);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  return t;
}

let tex = null;
function board() {
  tex ||= posterTexture();
  const grp = new THREE.Group();
  const frame = new THREE.MeshStandardMaterial({ color: 0x2b2d30, roughness: 0.5, metalness: 0.6 });
  const face = new THREE.Mesh(new THREE.PlaneGeometry(W, H), new THREE.MeshStandardMaterial({ map: tex, emissiveMap: tex, emissive: 0xffffff, emissiveIntensity: 0.35, roughness: 0.55 }));
  face.position.set(0, LIFT + H / 2, 0.09);
  const box = new THREE.Mesh(new THREE.BoxGeometry(W + 0.24, H + 0.24, 0.16), frame);
  box.position.set(0, LIFT + H / 2, 0);
  grp.add(box, face);
  for (const sx of [-1, 1]) {
    const post = new THREE.Mesh(new THREE.BoxGeometry(0.2, LIFT + 0.4, 0.2), frame);
    post.position.set(sx * (W / 2 - 0.6), (LIFT + 0.4) / 2 - 0.3, -0.02);
    grp.add(post);
  }
  grp.traverse((o) => o.isMesh && (o.castShadow = o.receiveShadow = true));
  return grp;
}

/** Stand a poster at (x, z), facing (fx, fz); solid to walk into. */
function stand(world, group, x, z, fx, fz) {
  const b = board();
  const yaw = Math.atan2(fx - x, fz - z);
  b.position.set(x, world.groundHeight(x, z), z);
  b.rotation.y = yaw;
  group.add(b);
  if (world.carColliders) {
    const ux = Math.cos(yaw), uz = -Math.sin(yaw); // along the board
    const s = { ax: x - ux * W / 2, az: z - uz * W / 2, bx: x + ux * W / 2, bz: z + uz * W / 2, y0: b.position.y - 1, y1: b.position.y + LIFT + H };
    world.carColliders.insert(s, Math.min(s.ax, s.bx), Math.min(s.az, s.bz), Math.max(s.ax, s.bx), Math.max(s.az, s.bz));
  }
  return b;
}

const clear = (world, x, z) => !world.buildingAt(x, z, 4) && world.groundHeight(x, z) > (world.lakeLevel ?? -1e9) + 0.5;

/** Posters at the spawn (in view, off to one side of the path) and outside the Student Centre. */
export function buildBillboards(world, spawn) {
  const group = new THREE.Group();
  group.name = 'billboards';
  if (typeof document === 'undefined') return group;
  // 1. ahead of where you start, a little to the side, turned to face you
  const fx = Math.sin(spawn.heading), fz = Math.cos(spawn.heading), rx = fz, rz = -fx;
  outer: for (const ahead of [16, 20, 12, 25])
    for (const side of [9, -9, 12, -12, 7, -7]) {
      const x = spawn.x + fx * ahead + rx * side, z = spawn.z + fz * ahead + rz * side;
      if (!clear(world, x, z) || !clear(world, x + rx * 3.5, z + rz * 3.5) || !clear(world, x - rx * 3.5, z - rz * 3.5)) continue;
      stand(world, group, x, z, spawn.x, spawn.z);
      break outer;
    }
  // 2. outside the Student Centre, on the side facing the spawn
  const musc = world.named.find((b) => b.name === 'McMaster University Student Centre');
  if (musc) {
    // walk out from the middle in each direction (starting with the one towards the spawn) to the wall, then a few
    // metres more, and stand it there facing out
    const a0 = Math.atan2(spawn.x - musc.cx, spawn.z - musc.cz);
    done: for (const k of [0, 1, -1, 2, -2, 3, -3, 4, -4, 5, -5, 6, -6, 7, -7, 8]) {
      const ang = a0 + (k * Math.PI) / 8, dx = Math.sin(ang), dz = Math.cos(ang);
      let inside = false;
      for (let d = 0; d < 150; d += 1.5) {
        const x = musc.cx + dx * d, z = musc.cz + dz * d;
        const hit = !!world.buildingAt(x, z, 0.5);
        if (hit) inside = true;
        else if (inside || d > 60) {
          const px = x + dx * 8, pz = z + dz * 8, rx = dz, rz = -dx;
          if (clear(world, px, pz) && clear(world, px + rx * 3.5, pz + rz * 3.5) && clear(world, px - rx * 3.5, pz - rz * 3.5)) {
            stand(world, group, px, pz, px + dx * 10, pz + dz * 10);
            break done;
          }
          break;
        }
      }
    }
  }
  return group;
}
