// Downloads the OpenStreetMap features for the play area from the Overpass API into data-raw/osm.json.
// Usage: node scripts/fetch-osm.mjs [--force]
import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { BBOX, USER_AGENT } from './config.mjs';

const OUT = new URL('../data-raw/osm.json', import.meta.url);
const ENDPOINTS = ['https://overpass-api.de/api/interpreter', 'https://overpass.kumi.systems/api/interpreter'];

if (existsSync(OUT) && !process.argv.includes('--force')) {
  console.log('data-raw/osm.json already exists (pass --force to re-download)');
  process.exit(0);
}

const b = `${BBOX.south},${BBOX.west},${BBOX.north},${BBOX.east}`;
const query = `[out:json][timeout:180][bbox:${b}];
(
  way["building"]; relation["building"];
  way["building:part"]; relation["building:part"];
  way["highway"]; way["area:highway"];
  way["landuse"]; relation["landuse"];
  way["leisure"]; relation["leisure"];
  way["natural"]; relation["natural"];
  way["amenity"]; relation["amenity"];
  way["waterway"]; way["water"]; relation["water"];
  way["railway"]; way["man_made"]; way["barrier"];
  way["place"]; way["tourism"]; way["historic"];
  node["natural"="tree"];
  node["amenity"]; node["shop"]; node["leisure"]; node["tourism"]; node["historic"];
  node["highway"~"bus_stop|street_lamp|traffic_signals|crossing"];
  node["man_made"]; node["entrance"]; node["place"]; node["office"]; node["sport"];
);
out geom;`;

mkdirSync(new URL('../data-raw/', import.meta.url), { recursive: true });
let lastErr;
for (const url of ENDPOINTS) {
  try {
    console.log(`Querying ${url} …`);
    const res = await fetch(url, {
      method: 'POST',
      headers: { 'User-Agent': USER_AGENT, 'Content-Type': 'application/x-www-form-urlencoded' },
      body: 'data=' + encodeURIComponent(query),
    });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const text = await res.text();
    const json = JSON.parse(text);
    writeFileSync(OUT, text);
    console.log(`Saved ${json.elements.length} elements (${(text.length / 1e6).toFixed(1)} MB) to data-raw/osm.json`);
    process.exit(0);
  } catch (e) {
    lastErr = e;
    console.warn(`  failed: ${e.message}`);
  }
}
console.error('All Overpass endpoints failed:', lastErr?.message);
process.exit(1);
