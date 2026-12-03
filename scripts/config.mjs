// Shared settings for the data pipeline (fetch-osm, fetch-dem, build-world).

// The playable area: McMaster's campus plus Westdale Village, Main St W and the Cootes Paradise shore.
export const BBOX = { south: 43.2535, west: -79.931, north: 43.274, east: -79.9 };

// World origin (x = east, z = south, metres). Roughly the middle of campus.
export const ORIGIN = { lat: 43.264, lon: -79.9175 };

// Everything is stored as height above this elevation (≈ Lake Ontario / Cootes Paradise water level).
export const ELEV_BASE = 74;

// Terrain grids. The inner one is walkable; the outer one is the horizon (the escarpment, the harbour).
export const INNER = { zoom: 15, res: 4 };
export const OUTER = { zoom: 13, res: 40, halfSize: 6400 };

export const USER_AGENT = 'mcmaster-sim-builder/0.1 (campus map game data build)';

const D2R = Math.PI / 180;
const phi = ORIGIN.lat * D2R;
export const M_PER_DEG_LAT = 111132.92 - 559.82 * Math.cos(2 * phi) + 1.175 * Math.cos(4 * phi);
export const M_PER_DEG_LON = 111412.84 * Math.cos(phi) - 93.5 * Math.cos(3 * phi);

/** lat/lon → local metres (x east, z south). */
export function project(lat, lon) {
  return [(lon - ORIGIN.lon) * M_PER_DEG_LON, -(lat - ORIGIN.lat) * M_PER_DEG_LAT];
}

/** local metres → lat/lon. */
export function unproject(x, z) {
  return [ORIGIN.lat - z / M_PER_DEG_LAT, ORIGIN.lon + x / M_PER_DEG_LON];
}

export const BOUNDS = (() => {
  const [minX, maxZ] = project(BBOX.south, BBOX.west);
  const [maxX, minZ] = project(BBOX.north, BBOX.east);
  return { minX, maxX, minZ, maxZ };
})();
