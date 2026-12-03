// Colours (sRGB hex). One place to tune the look of the campus.
export const GROUND = {
  lawn: '#86ad55',
  wild: '#93a85c',
  meadow: '#a9b065',
  wood: '#5f7838',
  wetland: '#76844b',
  scrub: '#728e45',
  garden: '#6b9a43',
  dirt: '#a38c68',
  sand: '#d8c79b',
  parking: '#5f6266',
  plaza: '#cbc3b4',
  bed: '#5b4636',
  pitch: '#6aa346',
  turf: '#4e9e47',
  court: '#557f9f',
  track: '#b35a43',
  playground: '#c9ad82',
  pool: '#62b8d6',
  urban: '#bdb6a8',
  waterbed: '#4e5a3b',
};

export const ROAD = {
  a: '#56595e', // asphalt
  c: '#c9c4b8', // concrete path
  p: '#b7a68f', // paving stones
  d: '#a08661', // dirt trail
  g: '#b2a68c', // gravel
};

export const AREA_ORDER = ['urban', 'meadow', 'wood', 'wetland', 'scrub', 'grass', 'garden', 'dirt', 'sand', 'parking', 'playground', 'pitch', 'turf', 'court', 'track', 'plaza', 'bed', 'pool'];
export const AREA_COLOUR = {
  urban: GROUND.urban, meadow: GROUND.meadow, wood: GROUND.wood, wetland: GROUND.wetland, scrub: GROUND.scrub,
  grass: GROUND.lawn, garden: GROUND.garden, dirt: GROUND.dirt, sand: GROUND.sand, parking: GROUND.parking,
  playground: GROUND.playground, pitch: GROUND.pitch, turf: GROUND.turf, court: GROUND.court, track: GROUND.track,
  plaza: GROUND.plaza, bed: GROUND.bed, pool: GROUND.pool,
};

// McMaster colours used across the UI and a few world details.
export const MAC = { maroon: '#7a003c', gold: '#fdbf57', grey: '#5e6a71' };
