// What the main campus buildings are actually made of, from looking at them on the ground (Street View was used
// only as a visual reference; nothing from it is copied into the game). Anything not listed keeps the look the map
// data gives it.
//
//   c     wall colour (sRGB hex)
//   m     wall material: rubble (coursed rubble stone), ashlar (dressed stone blocks), brick, precast (concrete
//         panels), concrete (board-formed), metal (standing-seam panels), glass (curtain wall, no masonry)
//   w     window style: 1 office, 2 house, 3 glass curtain wall, 4 Collegiate Gothic mullioned, 6 industrial,
//         8 residence, 10 tall slots between vertical piers, 11 ribbon bands, 12 glass with white/grey panels,
//         13 deep-set (brutalist), 14 the Health Sciences Centre's deep-set windows in groups of four,
//         15 tall paired windows with transoms in bronze frames (Mills Library's 1990s cladding)
//   t     trim colour: window surrounds, sills, copings
//   ivy   0–3, how much of the walls ivy has climbed
//   zones facade bands from the ground up ({ h: metres | 'fill', w, m, c, inset, columns, louvres, band })
//   h     real wall height (overrides the map); terrace: { inset, low } sets an upper block back on a terrace
//   lattice, annexes  extra wings, courtyards and glass lobbies (see the Health Sciences Centre)
//   towers, stacks    glass service towers and exhaust stacks (src/world/landmarks.js)
//   blocks  the separate blocks a building is really made of, each with its own height and look (see Mills)
//   screens, entries, glazed, canopies, skylights, boxes, railings, bays (glass bays in a stone wall), inscriptions
//         (words and a shield cut over a door, even on a curved wall)  details built in src/world/landmarks.js
//   penthouse: false to leave the roof bare; relief: false for no piers; parapet: false for no parapet
//   (zones can also carry piers: { w, d, span } — pilasters between the windows, up through `span` zones)

const TOWER_60S = {
  c: 0x7d6656, m: 'brick', w: 0, t: 0xa69c90, relief: false,
  ornaments: [{ kind: 'strips', min: 9, every: 11, inset: 2.2, w: 4.8, fins: 4, finD: 0.45, finC: 0x9d958a, floor: 3.4, from: 1.2, top: 1.2, win: 2.0, panel: 0x857c72, glass: [0.8, 0.86, 0.9] }],
};

export const MATERIALS = ['auto', 'rubble', 'ashlar', 'brick', 'precast', 'concrete', 'metal', 'glass'];

const GOTHIC_STONE = { c: 0x7f7465, m: 'rubble', w: 4, t: 0xd2c9b4 };
// Mills Library's 1990s cladding: buff precast panels over a rock-faced stone base, tall paired windows (style 15)
const MILLS_CLAD = { c: 0xc9bc9e, m: 'precast', t: 0xd8cdb4 };
const MILLS_BASE = { w: 0, m: 'ashlar', c: 0xb5a584, band: { d: 0.14, h: 0.35, c: 0xd6cab0 } };
const MILLS_PIERS = { w: 0.6, d: 0.2, span: 3 };
const MILLS_BAND = { h: 0.7, w: 0, band: { d: 0.1, h: 0.22, c: 0xd6cab0 } };
// the Engineering building's buff-grey coursed stone, and the drum's smooth tan panels
const JHE_STONE = { c: 0x978b78, m: 'rubble', t: 0xcfc6b4 };
// the Peter George Centre: dark plum brick podium with glass at the ground; pale silver panelled residence wings
const PG_PODIUM = { c: 0x5f5357, m: 'brick', w: 1, t: 0xcfcdc8, penthouse: false, zones: [{ h: 4.4, w: 3, m: 'glass', c: 0x4f5d63 }, { h: 'fill', w: 0 }] };
const PG_WING = { c: 0xc3c6c8, m: 'metal', w: 8, t: 0xdcdedf, zones: [{ h: 12, w: 1, m: 'brick', c: 0x5f5357 }, { h: 'fill', w: 8 }] };
// Les Prince Hall: red brick over a ground floor of tinted glass; the stair towers and the joint are dark glass
const LP_BRICK = { c: 0x8b4433, m: 'brick', w: 8, t: 0xdedbd5, zones: [{ h: 4.3, w: 3, m: 'glass', c: 0x46525a }, { h: 'fill', w: 8 }] };
const LP_GLASS = { c: 0x7e98a3, m: 'glass', w: 3, t: 0xc9ccce, penthouse: false };
// the DBAC's warm taupe metal panels, and the red brick of its sport medicine wing; the Hub's white upper box
const DBAC_METAL = { c: 0x8a8179, m: 'metal', w: 0, t: 0xa7a199, relief: false };
const DBAC_BRICK = { c: 0x93412f, m: 'brick', w: 11, t: 0xb7b1a7, penthouse: false };
const HUB_TOP = { c: 0xe4e5e3, m: 'metal', w: 10, t: 0xd6d8d7, relief: false, penthouse: false };
// Lincoln Alexander Hall: pale warm-grey precast with tall paired windows over a glass ground floor; dark glass slots
const LA_PRECAST = { c: 0xcac4ba, m: 'precast', w: 15, t: 0xdfe3e6, zones: [{ h: 5, w: 3, m: 'glass', c: 0x4f5c63 }, { h: 'fill', w: 15 }] };
const LA_SLOT = { c: 0x323c43, m: 'glass', w: 3, t: 0x3c4246, relief: false, penthouse: false };
const LA_LOBBY = { c: 0x6f838d, m: 'glass', w: 3, t: 0x3c4246, relief: false, penthouse: false };
// the Commons Building: plain red-brown brick under a dark metal coping, nearly windowless
const COMMONS = { c: 0x8b4a37, m: 'brick', w: 0, t: 0x6a5c55, relief: false, penthouse: false };
// the ITB: tan-pink rock-faced stone with paler blocks, ribbons of teal glass in groups, a pale coping
const ITB_STONE = { c: 0xbc9a78, m: 'ashlar', w: 11, t: 0xd9cfbf };
const JHE_DRUM ={ c: 0xb7a486, m: 'ashlar', w: 0, t: 0xcbbd9f, relief: false, penthouse: false };

export const FACADES = {
  // 1481 Main Street West: plain red-brown brick; the shopfront and front windows are built in src/world/shelbys.js
  'Shelby’s Legendary Shawarma': { c: 0x8c6152, m: 'brick', w: 0, t: 0x55504a, relief: false, penthouse: false },
  // the Collegiate Gothic originals: grey-brown coursed rubble with pale limestone dressings
  // University Hall (1930): over the tower's archway a limestone frontispiece climbs the wall, carved band, tall
  // traceried window, band, window, a carved parapet and a last pair of lights under the battlements; slender stone
  // pinnacles on the corners. The main range has stone wall dormers through its slate roof, a tall chimney, big
  // two-storey traceried windows, and a carved parapet on the porch over the front door. Positions in the
  // footprint's frame (u east, v south), from Commons photos and the map.
  'University Hall': {
    ...GOTHIC_STONE, ivy: 2,
    pinnacles: { h: 3.8 },
    ornaments: [
      { kind: 'frontispiece', u: 20.3, v: 23.9, face: 'v+', w: 5.4, from: 5.1, stack: [{ band: 1.3 }, { win: 2.9, lights: 4 }, { band: 0.9 }, { win: 2.6, lights: 4 }, { band: 0.8 }, { win: 1.8, lights: 2 }] },
      { kind: 'band', u: 9.85, v: 22.1, face: 'v+', w: 4.5, y0: 5.0, y1: 6.5 },
      { kind: 'window', u: 9.85, v: 20.3, face: 'v+', w: 2.6, y0: 7.0, y1: 9.5, lights: 3 },
      { kind: 'frontispiece', u: -4, v: 20.6, face: 'v+', w: 4.2, d: 0.14, margin: 0.4, from: 1.6, stack: [{ win: 3.4, lights: 4 }, { band: 1.0 }, { win: 3.2, lights: 4 }] },
      { kind: 'frontispiece', u: -10.5, v: 20.7, face: 'v+', w: 4.2, d: 0.14, margin: 0.4, from: 1.6, stack: [{ win: 3.4, lights: 4 }, { band: 1.0 }, { win: 3.2, lights: 4 }] },
      { kind: 'dormers', at: [-28, -19, -1.5, 5], v: 18.6, face: 'v+', y: 12.4, w: 3.2, wall: 1.8, gable: 1.9 },
      { kind: 'chimney', u: -14, v: 16.6, w: 1.4, d: 1.0, y0: 12, y1: 19.6 },
    ],
  },
  'Hamilton Hall': { ...GOTHIC_STONE, c: 0x7a6f61, ivy: 1 },
  Refectory: { ...GOTHIC_STONE, ivy: 1 },
  'McMaster Divinity College': { ...GOTHIC_STONE, c: 0x847867, ivy: 1 },
  // the same stone, later and plainer, with big rectangular windows
  'Gilmour Hall': { c: 0x837867, m: 'rubble', w: 1, t: 0xd2c9b4 },
  // red brick Collegiate Gothic under slate, heavily ivied
  'Edwards Hall': { c: 0x8e4a39, m: 'brick', w: 4, t: 0xcfc4ac, ivy: 3 },
  // Wallingford Hall: three storeys of dark plum-brown brick under a steep slate roof, stone wall dormers along the
  // east front and a stone oriel climbing it, heavily ivied (u north, v east)
  'Wallingford Hall': {
    c: 0x6f4236, m: 'brick', w: 4, t: 0xcbc4b3, ivy: 2, h: 14.5, lv: 3,
    roof: { r: 1, h: 5, c: 0x5d6268 },
    ornaments: [
      { kind: 'frontispiece', u: 1, v: 4.6, face: 'v+', w: 3.4, d: 0.5, margin: 0.45, from: 0.9, stack: [{ win: 2.2, lights: 3 }, { band: 0.6 }, { win: 2.2, lights: 3 }, { band: 0.6 }, { win: 2.1, lights: 3 }] },
      { kind: 'dormers', at: [7, 12, 17], v: 4.6, face: 'v+', y: 8.3, w: 3, wall: 1.7, gable: 1.9 },
    ],
  },
  // 1960s towers (from Street View): plain walls of greyish-brown brick, the windows gathered into tall bays framed by
  // pale precast fins that run the full height, each floor a row of narrow windows between the fins over a grey panel
  'Togo Salmon Hall': { ...TOWER_60S },
  'Chester New Hall': { ...TOWER_60S },
  'Kenneth Taylor Hall': { ...TOWER_60S },
  // grey rough-faced limestone in courses, a tall stone portico of square piers round the doors
  'Burke Science Building': { c: 0xb4ada0, m: 'rubble', w: 1, t: 0xd3cec3 },
  'General Sciences Building': { c: 0xb4ada0, m: 'rubble', w: 1, t: 0xd3cec3 },
  // the Student Centre: glass ground floor behind round columns, a band of sunshade louvres, pale stone panels above,
  // and a ring of glass at the top
  'McMaster University Student Centre': {
    c: 0xcdc2a6, m: 'precast', w: 0, t: 0xdcd4c2,
    zones: [
      { h: 4.8, w: 3, m: 'glass', c: 0x5d6b74, inset: 2.4, columns: { r: 0.3, every: 6.5, c: 0xd8d4ca } },
      { h: 2.8, w: 11, m: 'glass', c: 0x5d6b74, louvres: { n: 4, d: 0.6, c: 0x8e9296 }, band: { d: 0.2, h: 0.3, c: 0xd9d1bf } },
      { h: 'fill', w: 0, m: 'precast' },
      { h: 1.8, w: 3, m: 'glass', c: 0x5d6b74 },
    ],
  },
  // MDCL (NORR, 2005), from photos: grey stone and metal-panel blocks with long bands of windows over a base of
  // split-face buff block, and on the north-west corner the great curved wall of green-blue glass of the atrium,
  // all the way up, capped by a thin metal brow
  'Michael G. DeGroote Centre for Learning and Discovery': {
    c: 0x9d988f, m: 'precast', w: 11, t: 0xd4d1ca,
    zones: [{ h: 4.6, w: 1, m: 'rubble', c: 0xb9ae99 }, { h: 'fill', w: 11 }],
    ornaments: [{ kind: 'curtain', edges: [[8, 12]], tint: [0.78, 1.12, 1.04], floor: 4.2, brow: 1.6 }],
  },
  // the Museum of Art is the original 1951 Mills Library: buff-grey coursed stone with wide windows in pale surrounds
  'McMaster Museum of Art': { c: 0x958a78, m: 'rubble', w: 1, t: 0xd4ccbb, relief: false },
  // Mills Memorial Library (OSM also calls the building the Alvin A. Lee Building). The 1951 original is now the
  // Museum of Art next door; Mills grew east in the 1960s–70s as the stacks: a glass box behind a precast pod in every
  // bay, each pod two storeys of pierced "solar screens" twice over between heavy ledges, under a standing-seam hood
  // that slopes back to the roof. The 1990–94 renovation wrapped the plaza side in buff precast over a rock-faced
  // base, with tall paired windows and an entrance tower of pylons and glass. Blocks are [u0, u1, v0, v1] in the
  // footprint's frame (u north, v east), measured off aerial photos and Street View.
  'Mills Memorial Library': {
    ...MILLS_CLAD, w: 15,
    blocks: [
      { id: 'stacks', at: [-34, 19.5, -16.74, 12.75], h: 21.6, lv: 6, fac: { c: 0x4a5854, m: 'glass', w: 3, t: 0xd3cab7, relief: false, penthouse: false, parapet: false } },
      { id: 'front', at: [19.5, 34, -16.74, 29], h: 19.5, fac: { ...MILLS_CLAD, w: 15, zones: [{ h: 3.8, ...MILLS_BASE }, { h: 1.0, w: 0 }, { h: 5.4, w: 15, piers: { ...MILLS_PIERS, span: 4 } }, MILLS_BAND, { h: 5.4, w: 15 }, { h: 'fill', w: 0 }] } },
      { id: 'east', at: [-6, 19.5, 12.75, 29], h: 14, fac: { ...MILLS_CLAD, w: 15, zones: [{ h: 2.4, ...MILLS_BASE }, { h: 4.6, w: 15, piers: MILLS_PIERS }, MILLS_BAND, { h: 4.6, w: 15 }, { h: 'fill', w: 0 }] } },
      { id: 'entry', at: [19.5, 34, -29, -16.74], h: 19.5, fac: { ...MILLS_CLAD, w: 0, zones: [{ h: 3.8, ...MILLS_BASE }, { h: 'fill', w: 0 }] } },
      { id: 'link', at: [-34, 19.5, -29, -16.74], h: 11, fac: { ...MILLS_CLAD, w: 0, zones: [{ h: 3.8, ...MILLS_BASE }, { h: 'fill', w: 0 }] } },
      { id: 'stair', at: [-25.2, -19.3, 12.75, 23], h: 19, fac: { ...MILLS_CLAD, w: 0, zones: [{ h: 2.4, ...MILLS_BASE }, { h: 'fill', w: 0 }] } },
    ],
    // the stacks' pods, every `pitch` metres along the south, east and west faces (heights from the ground up)
    screens: { block: 'stacks', faces: 'sew', pitch: 4.07, w: 3.3, d: 0.9, from: 3.4, base: 0.6, tier: 6.2, mid: 0.9, cap: 1.1, c: 0xcfc5b1, hood: 0xc4c0b6 },
    // the doors: glass between two pylons with bronze finials (west onto the plaza, north under the South Link)
    entries: [{ block: 'entry', face: 'w', at: 23.42 }, { block: 'entry', face: 'n', at: -22.28 }],
    glazed: [{ block: 'stair', face: 'e', inset: 0.6 }],
    canopies: [{ block: 'stair', face: 'e', at: -22.11, w: 3.8, d: 2.0, y: 3.3, c: 0x8b2c31 }],
    skylights: [{ block: 'link', at: [1, 18.5, -23.1, -18.1], h: 1.7 }],
    boxes: [{ block: 'stacks', at: [0.2, 4.2, 1.3, 5.2], h: 2.6 }, { block: 'front', at: [25, 31, -12, -8.7], h: 1.3, glass: true }],
    railings: [{ block: 'east' }],
  },
  // H.G. Thode Library of Science & Engineering (1978): all orange-red brick. To the west, on the road, a windowless
  // brick drum; to the east the floors step out over each other in deep sloped brick spandrels with dark ribbon
  // windows set back between them; on the south a two-storey glass entrance recessed under the brick mass above, by a
  // round stair tower. From photos (u west, v north).
  'H.G. Thode Library of Science & Engineering': {
    c: 0xa9563a, m: 'brick', w: 11, t: 0x6f5a4f,
    blocks: [
      { id: 'drum', at: [7, 40, -35, 30], h: 12, lv: 3, fac: { c: 0xa9563a, m: 'brick', w: 0, t: 0x9a4d34, relief: false, penthouse: false } },
      { id: 'core', at: [-30, 7, -12, 30], h: 15.5, lv: 4, fac: { c: 0xa9563a, m: 'brick', w: 11, t: 0x6f5a4f } },
      { id: 'south', at: [-30, 7, -35, -12], h: 11.5, lv: 3, fac: { c: 0xa9563a, m: 'brick', w: 11, t: 0x6f5a4f, zones: [{ h: 5.2, w: 3, m: 'glass', c: 0x4b555a, inset: 3, soffit: 0x7d4430 }, { h: 'fill', w: 11 }] } },
    ],
  },
  // the Information Technology Building: three and four storeys of tan-pink rock-faced stone in big courses, ribbons of
  // teal glass, round a courtyard garden open to the south. On the east front the entrance pavilion stands out and up
  // past the wings: dressed stone, four pilasters, two tiers of glass with carved panels between, a plain attic (the
  // old school's friezes were kept). From photos (u north, v east).
  'Information Technology Building': {
    ...ITB_STONE,
    zones: [{ h: 0.9, w: 0, m: 'ashlar', c: 0xc4b199, band: { d: 0.1, h: 0.22, c: 0xd9cfbf } }, { h: 'fill', w: 11 }],
    ornaments: [{ kind: 'pavilion', u: 12.1, v: 36.2, face: 'v+', w: 15.6, h: 16.8, ent: 11.6, d: 0.8, c: 0xc7a687 }],
  },
  // the Psychology Building (1970s): brown brick over pale board-formed concrete, deep-set windows
  'Psychology Building': { c: 0x84634f, m: 'brick', w: 13, t: 0xc6c1b6, zones: [{ h: 1.2, w: 0, m: 'concrete', c: 0xb9b4aa }, { h: 'fill', w: 13 }] },
  // the DeGroote School of Business: orange-tan brick, a grid of square windows, a recessed entrance
  'DeGroote School of Business': { c: 0xb2845f, m: 'brick', w: 1, t: 0xd8cbb5 },
  // the McLean Centre for Collaborative Discovery (2024): a ten-storey tower of blue glass framed in copper-brown fins
  'McLean Centre for Collaborative Discovery': { c: 0x5f7f96, m: 'glass', w: 3, t: 0x9a6442, penthouse: false },
  // the Commons Building (Centro): a big windowless box of red-brown brick under a dark metal coping. Only on the
  // north-east corner does it stand out over a walkway on brick piers, with Centro's glass shopfront and the Commons
  // doors set back under a pale concrete soffit; the rest of the ground floor is plain brick. The dining hall in the
  // middle rises a little higher. A covered walkway tunnels right through it north to south, linking the paths
  // between Brandon, Whidden and the Peter George Centre. From photos (u west, v north).
  'Commons Building': {
    ...COMMONS, h: 12.5, lv: 2,
    // the walkway under the building: in from the PG side (east, under the overhang) to the Centro doors, where it
    // meets the run between Whidden (south) and Brandon and Woodstock (north). Low, wide, dark brown brick, a white
    // ceiling with lamps. From Street View.
    passages: [[3.3, 3.4, 0, 1, 1, -113.0, -170.3, -136.2, -170.3], [2.8, 3.4, 0, 1, 1, -136.2, -158.0, -136.2, -186.45]],
    passageWall: 0x5c4539,
    ornaments: [{ kind: 'tunnel', centro: [-139.0, -170.3, 'east'], mouth: [-113.0, -170.3] }],
    blocks: [
      { id: 'tunnel', at: [-11.5, -0.9, 4.9, 14], h: 11, lv: 2, fac: COMMONS },
      { id: 'porch', at: [-21.6, -11.5, 4.9, 14], h: 11, lv: 2, fac: { ...COMMONS, zones: [{ h: 3.8, w: 3, m: 'glass', c: 0x48535a, inset: 3.2, soffit: 0xc9c4b8, columns: { r: 0.4, every: 5.2, c: 0x7c3f30 } }, { h: 'fill', w: 0 }] } },
      { id: 'east', at: [-32, -21.6, -16, 4.9], h: 11, lv: 2, fac: COMMONS },
      { id: 'hall', at: [-21.6, 14, -21, 4.9], h: 12.5, lv: 2, fac: { ...COMMONS, penthouse: { inset: 6 } } },
      { id: 'west', at: [14, 32, -21, 4.9], h: 11, lv: 3, fac: { ...COMMONS, w: 10 } },
      { id: 'north', at: [-0.9, 32, 4.9, 21], h: 11, lv: 3, fac: { ...COMMONS, w: 10 } },
    ],
  },
  // the E.T. Clarke Centre: red brick labs, industrial windows
  'E.T. Clarke Centre': { c: 0x8d4b38, m: 'brick', w: 6, t: 0xbdb5a6 },
  // the Institute for Applied Health Sciences (2007): buff precast with rounded corners, ribbons of blue-tinted glass
  'Institute for Applied Health Sciences': { c: 0xc4b49a, m: 'precast', w: 11, t: 0x8ea3b3, h: 18, lv: 4 },
  // the Gerald Hatch Centre (2018): silver metal panels with a ribbon window over a glass ground floor
  'Gerald Hatch Centre': { c: 0xa3a6a8, m: 'metal', w: 11, t: 0x6f7477, zones: [{ h: 4.4, w: 3, m: 'glass', c: 0x55646b }, { h: 'fill', w: 11 }] },
  // the 1950s–60s nuclear labs: pale precast with ribbon windows; the reactor is a tall windowless pale drum
  'Nuclear Research Building': { c: 0xcfcac0, m: 'precast', w: 11, t: 0xdedad2 },
  // the reactor (1959): a twelve-sided drum of pale concrete on a grooved podium, drawn by hand (src/world/landmarks.js)
  'McMaster Nuclear Reactor': { c: 0xd9d3c5, m: 'concrete', w: 0, t: 0xcfc9bb, relief: false, penthouse: false, hide: true, ornaments: [{ kind: 'reactor', r: 12.3, h: 16.8, podium: 4.3, door: 0.4 }] },
  'Tandem Accelerator Building': { c: 0xc4c2bc, m: 'precast', w: 11, t: 0xd6d4ce },
  // Alumni Memorial Hall: a small Tudor-Gothic hall of red brick with stone dressings under steep slate gables
  // (one gabled roof over the whole L came down to the ground: each wing has its own roof)
  'Alumni Memorial Hall': {
    c: 0x8a4b38, m: 'brick', w: 4, t: 0xcfc4ac, ivy: 1, h: 12, lv: 2,
    blocks: [
      { id: 'hall', at: [-17.6, 17.6, -9, 5.9], h: 12, lv: 2, roof: { r: 1, h: 4.8, c: 0x5d6268 }, fac: { c: 0x8a4b38, m: 'brick', w: 4, t: 0xcfc4ac, ivy: 1 } },
      { id: 'wing', at: [-17.6, 1.6, 5.9, 12.3], h: 10.8, lv: 2, roof: { r: 1, h: 3.8, c: 0x5d6268 }, fac: { c: 0x8a4b38, m: 'brick', w: 4, t: 0xcfc4ac, ivy: 1 } },
      { id: 'porch', at: [-17.6, -6.5, -12.3, -9], h: 4.2, lv: 1, fac: { c: 0x8a4b38, m: 'brick', w: 4, t: 0xcfc4ac, ivy: 1 } },
    ],
  },
  'Ivor Wynne Centre': { c: 0xc2ab84, m: 'brick', w: 11, t: 0xd3cbbb },
  // The David Braley Athletic Centre (2007): along Stearn Drive a three-storey front of warm taupe metal panels over
  // a ground floor of glass, a two-storey glass entrance under a deep canopy with the centre's name on its fascia, and
  // glass boxes in the upper floors; to the east a lower wing of red brick (the sport medicine clinic). Behind the
  // front the gyms rise under a curved metal roof (src/world/places.js). From photos (u west, v north).
  'David Braley Athletic Centre': {
    ...DBAC_METAL,
    blocks: [
      { id: 'front', at: [-21, 61, -38, -12], h: 14, lv: 3, fac: { ...DBAC_METAL, zones: [{ h: 4.6, w: 3, m: 'glass', c: 0x56646b }, { h: 'fill', w: 0 }] } },
      { id: 'gym', at: [-21, 61, -12, 27], h: 16, lv: 1, fac: { c: 0x6f6a65, m: 'metal', w: 0, t: 0x8c8781, relief: false, penthouse: false } },
      { id: 'west', at: [61, 67, -38, 27], h: 12, lv: 3, fac: { ...DBAC_METAL, w: 11 } },
      { id: 'north', at: [-15.5, 3.4, 27, 38], h: 11, lv: 2, fac: { ...DBAC_METAL, w: 11 } },
      { id: 'brick', at: [-44, -21, -38, 23], h: 10, lv: 2, fac: DBAC_BRICK },
      { id: 'eastw', at: [-67, -43, 0, 24], h: 9, lv: 2, fac: DBAC_BRICK },
    ],
    bays: [
      // the entrance, two storeys of glass, and the glass boxes in the floors above the shopfronts
      { block: 'front', face: 'w', at: -7, w: 13, from: 0.25, top: 1.4, frame: 0x5d5f61, tint: [1.2, 1.3, 1.36] },
      { block: 'front', face: 'w', at: 21, w: 16, from: 5.1, top: 1.3, frame: 0x5d5f61, tint: [1.2, 1.3, 1.36] },
      { block: 'front', face: 'w', at: 52, w: 11, from: 5.1, top: 1.3, frame: 0x5d5f61, tint: [1.2, 1.3, 1.36] },
    ],
  },
  // The Hub (MSU, 2024): a white box of two storeys clad in white panels and glass behind white fins, cantilevered
  // over a recessed base: a two-storey glass corner on Michell Crescent and Stearn Drive, and black panels with dark
  // glass along the rest, a black reveal between the two. From the architect's photos (u north, v east).
  'The Hub': {
    c: 0xe4e5e3, m: 'metal', w: 10, t: 0xd6d8d7,
    blocks: [
      { id: 'corner', at: [-33, 2, -15, 15], h: 19, lv: 4, fac: { ...HUB_TOP, zones: [{ h: 8.4, w: 3, m: 'glass', c: 0x7f909a, inset: 2.4, soffit: 0x2a2b2d, columns: { every: 9, c: 0x2a2b2d, r: 0.22 } }, { h: 1.1, w: 0, m: 'metal', c: 0x222325 }, { h: 'fill', w: 10 }] } },
      { id: 'north', at: [2, 33, -15, 15], h: 19, lv: 4, fac: { ...HUB_TOP, zones: [{ h: 4.4, w: 3, m: 'glass', c: 0x47535a }, { h: 4.0, w: 10, m: 'metal', c: 0x2b2c2e }, { h: 1.1, w: 0, m: 'metal', c: 0x222325 }, { h: 'fill', w: 10 }] } },
    ],
  },
  // The John Hodgins Engineering Building: not brick but buff-grey coursed stone, with tall bays of gridded glass in
  // the wings. The east entrance is the "drum": a block bowed out towards the lawn, faced in big smooth panels of tan
  // stone with no windows, a shield and ENGINEERING cut over the door, standing on dark round columns over a glass
  // lobby set back underneath. Behind it: a lab wing to the north (stone with a grey metal-clad top floor) and an open
  // courtyard, wings of ribbon windows to the south and a big high-bay lab block at the south-west corner. Blocks are
  // [u0, u1, v0, v1] in the footprint's frame (u north, v east), measured off aerial photos; heights from photos.
  'John Hodgins Engineering Building': {
    ...JHE_STONE, w: 1,
    blocks: [
      { id: 'north', at: [44.3, 63, -24, 47.5], h: 18, fac: { ...JHE_STONE, w: 1, zones: [{ h: 12.8, w: 1 }, { h: 'fill', w: 0, m: 'metal', c: 0x8f9293, band: { d: 0.12, h: 0.3, c: 0xbdb6a6 } }] } },
      { id: 'spine', at: [22.5, 44.3, 1, 21.5], h: 14, fac: { ...JHE_STONE, w: 1 } },
      { id: 'drum', at: [2, 22.5, 6, 33], h: 18.5, fac: { ...JHE_DRUM, zones: [{ h: 4.6, w: 3, m: 'glass', c: 0x56656b, inset: 3, soffit: 0x6f6e6a, columns: { r: 0.38, every: 5.5, c: 0x45494c } }, { h: 'fill', w: 0 }] } },
      { id: 'middle', at: [-1.2, 22.5, -27, 6], h: 14, fac: { ...JHE_STONE, w: 1 } },
      { id: 'centre', at: [-20, -1.2, -20.5, 6], h: 14, fac: { ...JHE_STONE, w: 11 } },
      { id: 'centre2', at: [-20, 2, 6, 21.5], h: 14, fac: { ...JHE_STONE, w: 11 } },
      { id: 'link', at: [-11.6, -1.2, -32, -20.5], h: 14, fac: { ...JHE_STONE, w: 1 } },
      { id: 'se', at: [-38, -20, -20.5, 47.5], h: 14, fac: { ...JHE_STONE, w: 11 } },
      { id: 'highbay', at: [-63, -11.6, -47.5, -20.5], h: 16.5, fac: { ...JHE_STONE, w: 6 } },
    ],
    // the tall glass bays either side of the drum, facing the lawn
    bays: [{ block: 'spine', face: 'e', at: 31, w: 9.5 }, { block: 'centre2', face: 'e', at: -6, w: 9 }],
    inscriptions: [{ block: 'drum', face: 'e', text: 'ENGINEERING', y: 6.3, h: 0.62, w: 10, shield: { y: 8.4, h: 1.75, w: 1.45 } }],
  },
  // L.R. Wilson Hall (CS&P, 2016), from photos: a ground floor of buff limestone with tall windows, then a thick dark
  // band the floors above cantilever out on, three floors of white panels alternating with tall strips of glass, and
  // a dark charcoal plant box set back on the roof
  'L.R. Wilson Hall': {
    c: 0xe2e2de, m: 'precast', w: 10, t: 0xe9e8e3, relief: false,
    zones: [
      { h: 5.2, w: 15, m: 'ashlar', c: 0xd2c8b1 },
      { h: 1.3, w: 0, m: 'metal', c: 0x35383b, band: { d: 1.0, h: 1.3, c: 0x35383b } },
      { h: 'fill', w: 6, m: 'glass', c: 0x71899a, piers: { w: 1.7, d: 0.22, span: 1, c: 0xeeede9 } },
    ],
    partMax: 19.5,
    penthouse: { h: 4.6, inset: 7, c: 0x3a3d40 },
  },
  'Engineering Technology Building': { c: 0x6e979c, m: 'glass', w: 3, t: 0xc9d0cf },
  // Alumni House: a red brick Tudor house under steep gables; Media Production Services: a low grey service shed
  'Alumni House': { c: 0x8a4b38, m: 'brick', w: 4, t: 0xcfc4ac, ivy: 1, h: 10, lv: 2, roof: { r: 1, h: 4.5, c: 0x5d6268 } },
  'Media Production Services': { c: 0x9a9ea0, m: 'metal', w: 6, t: 0xb3b6b7 },
  // The Peter George Centre for Living and Learning (Diamond Schmitt, 2019), 14 storeys: a podium of dark plum brick
  // with glass at the ground, and in the middle of the south front a deep overhang over a curved wall of white tiles
  // (the auditorium) and wide steps. Two residence wings rise from it, clad in pale silver panels with narrow
  // windows, the west one taller; each ends to the south in a tall glass lantern standing on a dark recessed storey.
  // From the architect's photos and the aerial (u west, v north; the curved front is at v -30).
  'Peter George Centre for Living and Learning': {
    c: 0x5f5357, m: 'brick', w: 1, t: 0xcfcdc8,
    blocks: [
      { id: 'pfw', at: [15, 34, -32, -21.2], h: 12, fac: { ...PG_PODIUM } },
      { id: 'drum', at: [-15.6, 15, -32, -21.2], h: 12, fac: { ...PG_PODIUM, zones: [{ h: 8.6, w: 0, m: 'ashlar', c: 0xe2ded4, inset: 4.5, soffit: 0xa89279 }, { h: 'fill', w: 0 }] } },
      { id: 'pfe', at: [-34, -15.6, -32, -21.2], h: 12, fac: { ...PG_PODIUM } },
      { id: 'atrium', at: [-18.8, 18.6, -21.2, 17.5], h: 12.5, fac: { ...PG_PODIUM } },
      { id: 'wlantern', at: [18.6, 34, -21.2, -12], h: 39, fac: { ...PG_PODIUM, zones: [{ h: 12, w: 1 }, { h: 3.4, w: 0, c: 0x3b3739 }, { h: 'fill', m: 'glass', w: 3, c: 0x7e98a3 }], penthouse: false } },
      { id: 'west', at: [18.6, 34, -12, 17.5], h: 39, fac: PG_WING },
      { id: 'northw', at: [0, 34, 17.5, 31], h: 39, fac: PG_WING },
      { id: 'northe', at: [-34, 0, 17.5, 31], h: 31, fac: PG_WING },
      { id: 'east', at: [-34, -18.8, -12, 17.5], h: 31, fac: PG_WING },
      { id: 'elantern', at: [-34, -18.8, -21.2, -12], h: 31, fac: { ...PG_PODIUM, zones: [{ h: 12, w: 1 }, { h: 3.4, w: 0, m: 'precast', c: 0xd9d8d3 }, { h: 'fill', m: 'glass', w: 3, c: 0x7e98a3 }], penthouse: false } },
    ],
  },
  // McKay Hall: six storeys of dark red-brown brick in a sawtooth of projecting bays, each bay's front a column of
  // glass with grey panels at the floors, under a green copper roof that slopes back from the wall head.
  'McKay Hall': {
    c: 0x623529, m: 'brick', w: 8, t: 0xd2cdc4, h: 18.5,
    ornaments: [{ kind: 'bayStacks', min: 6.5, max: 9.5, out: 8.5, w: 3.6, floor: 3, from: 0.5, top: 1.1, rise: 2 }],
  },
  // Les Prince Hall (2006): six storeys in two long wings meeting at a slight angle (the north-east one set back),
  // joined by a full-height strip of dark glass. Red brick with white-framed windows over a ground floor of tinted
  // glass in aluminium frames; a stack of wide lounge windows over the front doors; at the south-west end a dark
  // block base, a column of windows up the middle of the end wall, and a glass stair tower on the back corner.
  // From Street View (2011) and the aerial (u towards the south-west end, v towards the back, north-west).
  'Les Prince Hall': {
    ...LP_BRICK,
    blocks: [
      { id: 'sw', at: [3.5, 52.5, -10, 10], h: 19.6, lv: 6, fac: LP_BRICK },
      { id: 'end', at: [52.5, 57, -10, 4.6], h: 19.6, lv: 6, fac: { ...LP_BRICK, zones: [{ h: 4.3, w: 0, m: 'precast', c: 0x48484a }, { h: 'fill', w: 8 }] } },
      { id: 'stair', at: [52.5, 57, 4.6, 10], h: 21, fac: LP_GLASS },
      { id: 'joint', at: [-1.2, 3.5, -10, 10], h: 20.2, fac: LP_GLASS },
      { id: 'ne', at: [-57, -1.2, -10, 10], h: 19.6, lv: 6, fac: LP_BRICK },
    ],
    bays: [
      { block: 'sw', face: 'w', at: 24.5, w: 3.4, from: 4.6, top: 1.0, frame: 0xd9d9d6, tint: [1.3, 1.36, 1.38] },
      { block: 'end', face: 'n', at: -2.6, w: 1.7, from: 4.6, top: 1.0, frame: 0xd9d9d6, tint: [1.3, 1.36, 1.38] },
    ],
  },
  // Brandon Hall (1970s), the tallest building on campus: a twelve-storey tower stepped in three staggered wings, of
  // red-brown brick with windows in narrow vertical stacks between brick piers, board-formed concrete panels across
  // the lowest floors, and a glass entrance porch on the east side.
  'Brandon Hall': {
    c: 0x7c3a2d, m: 'brick', w: 10, t: 0xb9b3a8, h: 32,
    zones: [{ h: 0.6, w: 0 }, { h: 5.6, w: 10, m: 'concrete', c: 0xaba699 }, { h: 'fill', w: 10 }],
    // the glass entrance porch on the east side, in dark bronze frames (u south, v west)
    annexes: [{ kind: 'lobby', u: [-1.5, 5.5], v: [-15.6, -11.6], h: 4.4, door: true, face: 'v-', fac: { c: 0x4c4843, m: 'glass', w: 3, t: 0x3b3631, relief: false, penthouse: false } }],
  },
  // Woodstock Hall: Brandon's neighbour and of the same era, seven storeys of orange-red brick stepped in and out,
  // under a thin dark coping. No windows in the brick itself: they all sit in tall stacks, a window over a dark grey
  // panel on every floor, spaced out along each stretch of wall. From photos.
  'Woodstock Hall': {
    c: 0x8c4a3a, m: 'brick', w: 0, t: 0x6a6460, h: 20, lv: 7, relief: false,
    ornaments: [{ kind: 'strips', min: 4, every: 5.5, inset: 0.9, w: 1.5, floor: 2.82, from: 0.3, top: 0.5, win: 1.3, panel: 0x4f5355, glass: [0.95, 1.0, 1.04] }],
  },
  // Hedden Hall: six storeys, a ground floor of buff split-face stone under red-brown brick, the windows paired
  // with tan panels between the floors.
  'Hedden Hall': {
    c: 0x7a3c31, m: 'brick', w: 8, t: 0xd8d0bc, h: 19.8, lv: 6,
    zones: [{ h: 3.6, w: 1, m: 'ashlar', c: 0xbfae8b, band: { d: 0.1, h: 0.25, c: 0xcdbf9f } }, { h: 'fill', w: 8 }],
  },
  // Whidden Hall (1960s): four storeys in wings that curve round, of orange-red brick with a pale concrete band
  // running right round the building under each floor's windows, which come in pairs with white frames.
  'Whidden Hall': {
    c: 0x9a5642, m: 'brick', w: 1, t: 0xd6d1c6, h: 12.8, lv: 4,
    zones: [
      { h: 3.2, w: 1, band: { d: 0.1, h: 0.26, c: 0xc9c4b8 } }, { h: 3.1, w: 1, band: { d: 0.1, h: 0.26, c: 0xc9c4b8 } },
      { h: 3.1, w: 1, band: { d: 0.1, h: 0.26, c: 0xc9c4b8 } }, { h: 'fill', w: 1 },
    ],
  },
  // Bates Residence (apartments): five storeys of orange-red brick stepped back and forth in short blocks, under a
  // thin pale coping; single windows in the brick, and at the ends of each stretch of wall a column of windows over
  // grey panels set into it. From photos.
  'Bates Residence': {
    c: 0x9c4b36, m: 'brick', w: 1, t: 0xcfcac0, h: 16.5, lv: 5, relief: false,
    ornaments: [{ kind: 'strips', min: 8, w: 1.5, inset: 0.6, floor: 3.2, panel: 0x8f9492 }],
  },
  // Moulton Hall (1960s): four storeys, a frame of white concrete (a slab edge at every floor and a column between
  // every pair of windows) filled in with red brick, teal panels under the windows. From photos.
  'Moulton Hall': {
    c: 0x94493a, m: 'brick', w: 1, t: 0xe4e1da, h: 14, lv: 4, relief: false,
    zones: [
      { h: 1.6, w: 0, m: 'concrete', c: 0xbdb7ac, band: { d: 0.16, h: 0.34, c: 0xe8e5de } },
      { h: 3.0, w: 1, band: { d: 0.16, h: 0.34, c: 0xe8e5de }, piers: { w: 0.42, d: 0.16, span: 4, c: 0xe8e5de } }, { h: 3.0, w: 1, band: { d: 0.16, h: 0.34, c: 0xe8e5de } },
      { h: 3.0, w: 1, band: { d: 0.16, h: 0.34, c: 0xe8e5de } }, { h: 'fill', w: 1 },
    ],
  },
  // Matthews Hall: four storeys of dark red brick in wings under steep standing-seam roofs of pale grey metal, the
  // brick gable ends rising to the ridge; along Scholars Road a row of glazed bays in dark frames stands out of the
  // wall over the ground floor, up to the eaves (u east, v south).
  'Matthews Hall': {
    c: 0x7c3729, m: 'brick', w: 1, t: 0xc9c6bd,
    blocks: [
      { id: 'w', at: [-26, -11.7, -25, 8], h: 15.5, lv: 4, roof: { r: 1, h: 3.8, c: 0xaab0b3 }, fac: { c: 0x7c3729, m: 'brick', w: 1, t: 0xc9c6bd } },
      { id: 'sw', at: [-26, -7.45, 8, 25], h: 15.5, lv: 4, roof: { r: 1, h: 3.8, c: 0xaab0b3 }, fac: { c: 0x7c3729, m: 'brick', w: 1, t: 0xc9c6bd } },
      { id: 's', at: [-7.45, 26, 6, 25], h: 15.5, lv: 4, roof: { r: 1, h: 3.8, c: 0xaab0b3 }, fac: { c: 0x7c3729, m: 'brick', w: 1, t: 0xc9c6bd } },
    ],
    bays: [
      ...[-22, -15.5].map((at) => ({ block: 'sw', face: 'e', at, w: 2.8, from: 3.6, top: 4.8, frame: 0x2f3335, tint: [0.5, 0.56, 0.6] })),
      ...[-1, 4.5, 14, 20].map((at) => ({ block: 's', face: 'e', at, w: 2.8, from: 3.6, top: 4.8, frame: 0x2f3335, tint: [0.5, 0.56, 0.6] })),
    ],
  },
  // Mary E. Keyes Residence (2004): a long six-storey slab of orange-red brick down the west side, white-framed
  // windows over a pale stone base, tall windowless brick stair shafts, a three-storey glass entrance on the east
  // front, and the low two-storey dining hall (Bistro) out to the east (u north, v east).
  'Mary E. Keyes Residence': {
    c: 0xa0533a, m: 'brick', w: 1, t: 0xdcdad3,
    blocks: [
      { id: 'slab', at: [-90, 90, -30, 3.5], h: 20, lv: 6, fac: { c: 0xa0533a, m: 'brick', w: 1, t: 0xdcdad3, zones: [{ h: 0.9, w: 0, m: 'precast', c: 0xbab6ac }, { h: 'fill', w: 1 }] } },
      // the slab's north end steps out past the line of its east wall
      { id: 'slabN', at: [-22.5, 90, 3.5, 12], h: 20, lv: 6, fac: { c: 0xa0533a, m: 'brick', w: 1, t: 0xdcdad3, zones: [{ h: 0.9, w: 0, m: 'precast', c: 0xbab6ac }, { h: 'fill', w: 1 }] } },
      { id: 'bistro', at: [-90, -22.5, 3.5, 60], h: 12.5, lv: 3, fac: { c: 0xa0533a, m: 'brick', w: 1, t: 0xdcdad3, penthouse: false } },
    ],
    bays: [
      // the glass entrance on the east front, and on the west front the glass entrance block in white frames
      // on the east front over the atrium: stacks of windows with grey panels between the floors
      ...[-3, 8].map((at) => ({ block: 'slab', face: 'e', at, w: 2.6, from: 4.8, top: 1.0, frame: 0x8f9496, tint: [1.15, 1.2, 1.24] })),
      { block: 'slab', face: 'w', at: -7, w: 11, from: 0.3, top: 1.0, frame: 0xd9d7d1, tint: [1.25, 1.3, 1.34] },
      // full-height glass stair strips in the steps of the west front
      ...[-43.6, -28.6, 14.3, 29.6, 44.9].map((at) => ({ block: 'slab', face: 'w', at, w: 3.2, from: 0.6, top: 0.8, frame: 0xc9ccce, tint: [1.2, 1.26, 1.3] })),
    ],
    // the main entrance on the east front, off Scholars Road: a two-storey glass atrium in grey frames standing out
    // from the slab by the Bistro, the doors in its front, and a lower band of glass running on to the north
    annexes: [
      { kind: 'lobby', u: [-21.5, -9.5], v: [-3, 4.5], h: 8.6, door: true, face: 'v+', fac: { c: 0x5d6b73, m: 'glass', w: 3, t: 0x9a9fa2, relief: false, penthouse: false } },
      { kind: 'lobby', u: [-9.5, 2], v: [-2.5, 2], h: 4.6, fac: { c: 0x5d6b73, m: 'glass', w: 3, t: 0x9a9fa2, relief: false, penthouse: false } },
    ],
    // white louvred plant screens on the roof
    boxes: [{ block: 'slab', at: [-12, -2, -15, -7], h: 3 }, { block: 'slab', at: [28, 38, -14, -6], h: 3 }],
  },
  // Lincoln Alexander Hall (Diamond Schmitt, opened 2026): two clusters of towers along Main Street, ten to fifteen
  // storeys of pale warm-grey precast with tall paired windows, the volumes split by recessed slots of dark glass,
  // over a glass ground floor. The west building steps up to its fifteen-storey tower at the west end; the east one
  // is ten to twelve storeys. From the university's renderings and the map's two footprints (u east, v south).
  'Lincoln Alexander Hall': {
    ...LA_PRECAST,
    sites: [
      // the west building (centred near x 166)
      {
        near: [166, 631],
        blocks: [
          { id: 'tower', at: [-48, -29.4, -27, 27], h: 48, lv: 15, fac: LA_PRECAST },
          { id: 'slot1', at: [-29.4, -26, -27, 27], h: 39, lv: 12, fac: LA_SLOT },
          { id: 'b11', at: [-26, -9.7, -27, 27], h: 36, lv: 11, fac: LA_PRECAST },
          { id: 'slot2', at: [-9.7, -6, -27, 27], h: 39, lv: 12, fac: LA_SLOT },
          { id: 'b13', at: [-6, 22, -27, 27], h: 42, lv: 13, fac: LA_PRECAST },
          { id: 'slot3', at: [22, 25.5, -27, 27], h: 36, lv: 11, fac: LA_SLOT },
          { id: 'b10', at: [25.5, 48, -27, 27], h: 33, lv: 10, fac: LA_PRECAST },
        ],
        annexes: [{ kind: 'lobby', u: [-24, -11], v: [24.2, 27], h: 9.5, door: true, face: 'v+', fac: LA_LOBBY }],
      },
      // the east building (centred near x 257), the McMaster sign on its plant room
      {
        near: [257, 628],
        blocks: [
          { id: 'w11', at: [-32, -6, -27, 27], h: 36, lv: 11, fac: LA_PRECAST },
          { id: 'm12', at: [-6, 14, -27, 27], h: 39, lv: 12, fac: LA_PRECAST },
          { id: 'slot', at: [14, 17.5, -27, 27], h: 39, lv: 12, fac: LA_SLOT },
          { id: 'e10', at: [17.5, 32, -27, 27], h: 33, lv: 10, fac: LA_PRECAST },
        ],
        annexes: [{ kind: 'lobby', u: [-3, 9], v: [25.4, 28], h: 9.5, door: true, face: 'v+', fac: LA_LOBBY }],
      },
    ],
  },
  // Ron Joyce Stadium's main stand: grey metal cladding over a glass concourse, open seating on top (src/world/places.js)
  'Ron Joyce Stadium': { c: 0x8c9194, m: 'metal', w: 0, t: 0xa9adb0, penthouse: false, relief: false, parapet: false, zones: [{ h: 3.4, w: 3, m: 'glass', c: 0x4b5a62 }, { h: 'fill', w: 0 }] },
  // The Health Sciences Centre (Eb Zeidler, 1972), home of the Health Sciences Library. Every hospital floor has a
  // walk-through service floor above it, so the walls read as rows of deep-set windows between tall solid bands.
  // From the air it's a waffle: a two-storey podium over the whole site with a lattice of taller wings on the
  // structural grid, sunken courtyards between them (some open right down to the ground), glass-and-white-steel
  // service towers at alternate crossings and along the north front, and two exhaust stacks. Positions are metres
  // along the footprint's own axes (u towards the west wall, v towards the north wall), measured off aerial photos.
  "McMaster Children's Hospital": {
    c: 0xbab3a6, m: 'concrete', w: 14, t: 0xc9c3b8,
    h: 20.5,
    penthouse: false,
    zones: [
      { h: 4.2, w: 14 },
      { h: 2.7, w: 0, band: { d: 0.3, h: 0.4, c: 0xc6bfb2 } },
      { h: 4.0, w: 14 },
      { h: 2.7, w: 0, band: { d: 0.3, h: 0.4, c: 0xc6bfb2 } },
      { h: 4.0, w: 14 },
      { h: 'fill', w: 0 },
    ],
    lattice: {
      w: 8.5,
      ew: { at: [64.9, 33.9, 4.1, -25.6, -54.1], h: 30 },
      ns: { at: [58.7, 33.05, 7.4, -18.25, -43.9, -69.55], h: 31.2, from: -58.4, to: 69.2 },
      // the wings' walls above the podium: one more hospital floor under its service floor
      zones: [{ h: 1.0, w: 0 }, { h: 4.0, w: 14 }, { h: 2.7, w: 0, band: { d: 0.3, h: 0.4, c: 0xc6bfb2 } }, { h: 'fill', w: 0 }],
      // courtyards open to the ground: [u, v, size along u, size along v]
      wells: [[-5.4, 78, 15, 13], [-5.4, 49.4, 14.5, 18.5], [-5.4, 19, 14.5, 17.5], [45.9, 49.4, 14.5, 18.5], [45.9, -10.75, 14.5, 17.5], [-31.1, -39.85, 14.5, 16.5], [-56.7, -10.75, 14.5, 17.5]],
    },
    // glass towers on alternate crossings of the wings, and set into the notches of the north front from the ground up
    towers: { size: 6.2, above: 8, crossings: 'alternate', front: { v: [91.4, 96.2], w: 4.2 } },
    stacks: [{ u: -43.9, v: 64.9, n: 2 }, { u: 33.05, v: 64.9, n: 1 }],
    // the west door by the library: a glass lobby under a flat canopy, a full-height glass stair tower beside it and
    // a slimmer one at the end of the north wing
    annexes: [
      { kind: 'lobby', u: [63.6, 71.5], v: [74.5, 85.4], h: 4.6, canopy: 2.2, door: true },
      { kind: 'tower', u: [72, 81], v: [70, 78.5], h: 34.5 },
      { kind: 'tower', u: [60.8, 66.3], v: [87.2, 92.7], h: 27 },
    ],
    // the enclosed bridges across to MDCL and Life Sciences are glass in white frames
    skywalks: { c: 0x5a6870, m: 'glass', w: 3, t: 0xe4e6e4 },
  },
  // Life Sciences: 1970s tan brick blocks with deep ribbon windows; the new greenhouse beside it is rows of glass
  // gables on a timber frame; Arthur Bourns is white precast with bands of blue glass (and a curved glass corner)
  'Life Sciences Building': { c: 0xbc976a, m: 'brick', w: 11, t: 0xcfc8ba },
  'Biology Greenhouse': { c: 0xd9e2e3, m: 'glass', w: 3, t: 0xb88d5f, roof: { r: 1, h: 2.6, c: 0xc9d4d6 }, penthouse: false, parapet: false },
  'Arthur Bourns Building': { c: 0xd8d7d2, m: 'precast', w: 11, t: 0x6f8ea3 },
  'Health Sciences Complex Parking Structure': { c: 0xb0aca4, m: 'concrete' },
};
