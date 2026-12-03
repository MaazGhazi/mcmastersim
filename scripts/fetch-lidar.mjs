// Downloads the bare-earth lidar elevation (NRCan HRDEM, "Hamilton-Niagara 2021", 1 m DTM, open data under the Open
// Government Licence - Canada) for the play area and resamples it onto a 1 m grid in local metres:
//   data-raw/lidar/dtm.f32   Float32 heights in metres above sea level (NaN where the survey has no data)
//   data-raw/lidar/dtm.json  { minX, minZ, nx, nz, res }
// The file is a cloud-optimised GeoTIFF on S3, so only the tiles over campus are fetched (HTTP range requests), and
// it is read here with Node's built-ins (BigTIFF, LZW, float32) rather than a GeoTIFF library.
// The surface model (roofs and treetops) comes the same way, for building heights:
//   data-raw/lidar/dsm.f32, dsm.json
// Usage: node scripts/fetch-lidar.mjs [dtm|dsm]   (default: both)
import { mkdirSync, writeFileSync } from 'node:fs';
import { BOUNDS, USER_AGENT, unproject } from './config.mjs';

const KINDS = process.argv[2] ? [process.argv[2]] : ['dtm', 'dsm'];
let SRC_URL;
const MARGIN = 40;

async function range(a, b) {
  for (let tries = 0; ; tries++) {
    try {
      const res = await fetch(SRC_URL, { headers: { Range: `bytes=${a}-${b}`, 'User-Agent': USER_AGENT } });
      if (res.status !== 206 && res.status !== 200) throw new Error(`HTTP ${res.status}`);
      return Buffer.from(await res.arrayBuffer());
    } catch (e) {
      if (tries > 3) throw e;
      await new Promise((r) => setTimeout(r, 1000 * (tries + 1)));
    }
  }
}

// ---------------------------------------------------------------------------------------- TIFF header (first IFD)
async function readIfd() {
  const head = await range(0, 65535);
  if (head.toString('latin1', 0, 2) !== 'II' || head.readUInt16LE(2) !== 43) throw new Error('expected a little-endian BigTIFF');
  const off = Number(head.readBigUInt64LE(8));
  const ifd = off + 8 + 20 * 64 < head.length ? head : await range(off, off + 65535);
  const base = ifd === head ? off : 0;
  const cnt = Number(ifd.readBigUInt64LE(base));
  const SZ = { 1: 1, 2: 1, 3: 2, 4: 4, 11: 4, 12: 8, 16: 8 };
  const tags = {};
  for (let i = 0; i < cnt; i++) {
    const p = base + 8 + i * 20;
    const tag = ifd.readUInt16LE(p), type = ifd.readUInt16LE(p + 2), c = Number(ifd.readBigUInt64LE(p + 4));
    const size = (SZ[type] || 1) * c;
    tags[tag] = { type, c, inline: size <= 8, at: p + 12, ptr: size <= 8 ? 0 : Number(ifd.readBigUInt64LE(p + 12)) };
    if (tags[tag].inline) tags[tag].buf = ifd;
  }
  const vals = async (tag) => {
    const t = tags[tag];
    const buf = t.inline ? t.buf : await range(t.ptr, t.ptr + (SZ[t.type] || 1) * t.c - 1);
    const at = t.inline ? t.at : 0;
    const out = [];
    for (let k = 0; k < t.c; k++) {
      if (t.type === 3) out.push(buf.readUInt16LE(at + 2 * k));
      else if (t.type === 4) out.push(buf.readUInt32LE(at + 4 * k));
      else if (t.type === 16) out.push(Number(buf.readBigUInt64LE(at + 8 * k)));
      else if (t.type === 12) out.push(buf.readDoubleLE(at + 8 * k));
      else out.push(buf[at + k]);
    }
    return out;
  };
  const [w] = await vals(256), [h] = await vals(257), [comp] = await vals(259), [tw] = await vals(322), [th] = await vals(323);
  const pred = tags[317] ? (await vals(317))[0] : 1;
  const tie = await vals(33922), scale = await vals(33550);
  if (comp !== 5 || pred !== 1) throw new Error(`unsupported compression ${comp} / predictor ${pred}`);
  return { w, h, tw, th, x0: tie[3], y0: tie[4], sx: scale[0], sy: scale[1], offsets: await vals(324), counts: await vals(325) };
}

// ---------------------------------------------------------------------------------------- TIFF LZW
function lzw(src, outLen) {
  const out = new Uint8Array(outLen);
  let op = 0, bitPos = 0, width = 9;
  const dict = new Array(4096);
  let next = 258, prev = null;
  const read = () => {
    let v = 0;
    for (let i = 0; i < width; i++) {
      const byte = src[(bitPos + i) >> 3];
      v = (v << 1) | ((byte >> (7 - ((bitPos + i) & 7))) & 1);
    }
    bitPos += width;
    return v;
  };
  const reset = () => {
    for (let i = 0; i < 256; i++) dict[i] = [i];
    next = 258;
    width = 9;
    prev = null;
  };
  reset();
  while ((bitPos + width) >> 3 <= src.length && op < outLen) {
    const code = read();
    if (code === 257) break;
    if (code === 256) {
      reset();
      continue;
    }
    let entry;
    if (code < next && dict[code]) entry = dict[code];
    else if (prev) entry = prev.concat(prev[0]);
    else break;
    for (let i = 0; i < entry.length && op < outLen; i++) out[op++] = entry[i];
    if (prev) dict[next++] = prev.concat(entry[0]);
    prev = entry;
    if (next + 1 >= 1 << width && width < 12) width++;
  }
  return out;
}

// ---------------------------------------------------------------------------------------- EPSG:3979 (Canada Atlas Lambert)
// Lambert conformal conic, GRS80, standard parallels 49° and 77°, origin 49°N 95°W, no false easting/northing.
const lcc = (() => {
  const a = 6378137, f = 1 / 298.257222101, e = Math.sqrt(2 * f - f * f), D = Math.PI / 180;
  const m = (p) => Math.cos(p) / Math.sqrt(1 - e * e * Math.sin(p) ** 2);
  const t = (p) => Math.tan(Math.PI / 4 - p / 2) / ((1 - e * Math.sin(p)) / (1 + e * Math.sin(p))) ** (e / 2);
  const p1 = 49 * D, p2 = 77 * D, p0 = 49 * D, l0 = -95 * D;
  const n = (Math.log(m(p1)) - Math.log(m(p2))) / (Math.log(t(p1)) - Math.log(t(p2)));
  const F = m(p1) / (n * t(p1) ** n);
  const r0 = a * F * t(p0) ** n;
  return (lat, lon) => {
    const r = a * F * t(lat * D) ** n, th = n * (lon * D - l0);
    return [r * Math.sin(th), r0 - r * Math.cos(th)];
  };
})();

// ---------------------------------------------------------------------------------------- fetch + resample
for (const kind of KINDS) {
  SRC_URL = `https://canelevation-dem.s3.ca-central-1.amazonaws.com/hrdem-lidar/NRCAN-Hamilton_Niagara_2021_2-1m-${kind}.tif`;
  const T = await readIfd();
  const minX = Math.floor(BOUNDS.minX) - MARGIN, minZ = Math.floor(BOUNDS.minZ) - MARGIN;
  const nx = Math.ceil(BOUNDS.maxX - minX) + MARGIN + 1, nz = Math.ceil(BOUNDS.maxZ - minZ) + MARGIN + 1;
  // pixel position of every grid node
  const px = new Float32Array(nx * nz), py = new Float32Array(nx * nz);
  let c0 = Infinity, c1 = -Infinity, r0 = Infinity, r1 = -Infinity;
  for (let j = 0; j < nz; j++)
    for (let i = 0; i < nx; i++) {
      const [lat, lon] = unproject(minX + i, minZ + j);
      const [E, N] = lcc(lat, lon);
      const x = (E - T.x0) / T.sx - 0.5, y = (T.y0 - N) / T.sy - 0.5;
      px[j * nx + i] = x;
      py[j * nx + i] = y;
      c0 = Math.min(c0, x);
      c1 = Math.max(c1, x);
      r0 = Math.min(r0, y);
      r1 = Math.max(r1, y);
    }
  const tx0 = Math.floor(c0 / T.tw), tx1 = Math.floor((c1 + 1) / T.tw), ty0 = Math.floor(r0 / T.th), ty1 = Math.floor((r1 + 1) / T.th);
  const across = Math.ceil(T.w / T.tw);
  const MW = (tx1 - tx0 + 1) * T.tw, MH = (ty1 - ty0 + 1) * T.th;
  const mosaic = new Float32Array(MW * MH).fill(NaN);
  console.log(`fetching ${(tx1 - tx0 + 1) * (ty1 - ty0 + 1)} tiles…`);
  const jobs = [];
  for (let ty = ty0; ty <= ty1; ty++) for (let tx = tx0; tx <= tx1; tx++) jobs.push([tx, ty]);
  let done = 0, bytes = 0;
  await Promise.all(
    Array.from({ length: 6 }, async () => {
      while (jobs.length) {
        const [tx, ty] = jobs.shift();
        const k = ty * across + tx;
        const raw = await range(T.offsets[k], T.offsets[k] + T.counts[k] - 1);
        bytes += raw.length;
        const px32 = new Float32Array(lzw(raw, T.tw * T.th * 4).buffer);
        for (let y = 0; y < T.th; y++)
          for (let x = 0; x < T.tw; x++) {
            const v = px32[y * T.tw + x];
            mosaic[((ty - ty0) * T.th + y) * MW + (tx - tx0) * T.tw + x] = v < -1000 ? NaN : v;
          }
        if (++done % 10 === 0) console.log(`  ${done} tiles, ${(bytes / 1e6).toFixed(1)} MB`);
      }
    }),
  );
  const out = new Float32Array(nx * nz);
  let missing = 0;
  for (let k = 0; k < nx * nz; k++) {
    const x = px[k] - tx0 * T.tw, y = py[k] - ty0 * T.th;
    const i = Math.floor(x), j = Math.floor(y), u = x - i, v = y - j, q = j * MW + i;
    const h = (mosaic[q] * (1 - u) + mosaic[q + 1] * u) * (1 - v) + (mosaic[q + MW] * (1 - u) + mosaic[q + MW + 1] * u) * v;
    out[k] = h;
    if (Number.isNaN(h)) missing++;
  }
  const dir = new URL('../data-raw/lidar/', import.meta.url);
  mkdirSync(dir, { recursive: true });
  writeFileSync(new URL(`${kind}.f32`, dir), Buffer.from(out.buffer));
  writeFileSync(new URL(`${kind}.json`, dir), JSON.stringify({ minX, minZ, nx, nz, res: 1, source: SRC_URL }));
  console.log(`${kind}: wrote ${nx} x ${nz} grid (${(bytes / 1e6).toFixed(1)} MB fetched, ${((100 * missing) / (nx * nz)).toFixed(2)}% without data)`);
}
