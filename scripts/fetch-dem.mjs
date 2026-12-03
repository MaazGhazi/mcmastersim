// Downloads elevation tiles (Terrarium-encoded PNGs from the public AWS Terrain Tiles dataset) covering the
// play area (fine) and the surrounding horizon (coarse) into data-raw/dem/.
// Usage: node scripts/fetch-dem.mjs
import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { USER_AGENT } from './config.mjs';
import { innerRange, outerRange } from './lib/tiles.mjs';

async function download(r) {
  const dir = new URL(`../data-raw/dem/${r.zoom}/`, import.meta.url);
  mkdirSync(dir, { recursive: true });
  let count = 0;
  for (let x = r.x0; x <= r.x1; x++) {
    for (let y = r.y0; y <= r.y1; y++) {
      const file = new URL(`${x}_${y}.png`, dir);
      if (existsSync(file)) continue;
      const url = `https://s3.amazonaws.com/elevation-tiles-prod/terrarium/${r.zoom}/${x}/${y}.png`;
      const res = await fetch(url, { headers: { 'User-Agent': USER_AGENT } });
      if (!res.ok) throw new Error(`${url}: HTTP ${res.status}`);
      writeFileSync(file, Buffer.from(await res.arrayBuffer()));
      count++;
    }
  }
  const total = (r.x1 - r.x0 + 1) * (r.y1 - r.y0 + 1);
  console.log(`z${r.zoom}: ${total} tiles (${count} downloaded, ${total - count} cached)`);
}

await download(innerRange());
await download(outerRange());
