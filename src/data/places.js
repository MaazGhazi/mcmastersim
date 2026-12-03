// Outdoor places the map data misses or gets wrong, traced by hand in world metres (x east, z south) off aerial
// photos, a Street View photosphere and photos on the ground. src/world/places.js adds them to the world data before
// it's built (paving, beds, trees, benches, lamps) and builds what the map has no kind for (planters, stone walls).

export const PLACES = {
  // The Arts Quad, between Togo Salmon Hall (north), Kenneth Taylor Hall (east), the Student Centre (south) and
  // Chester New Hall (west): one big plaza of light concrete, not the lawn the map has. A long bed of dark mulch and
  // ornamental grasses edged in dark pavers runs across the middle; west of it a raised planter of dark stone holds
  // big sycamores and shrubs, with benches round it. A grove of trees on grass between it and Chester New.
  artsQuad: {
    // the paving runs right up to the walls on every side: into the notch at Togo Salmon's walkway (north-west), the
    // Togo Salmon forecourt (north-east), the court in front of Kenneth Taylor's tower (east), round the planted bed
    // by Togo Salmon and the grove by Chester New (west), and out west past Chester New towards Edwards Arch
    plaza: [
      [-27, 18.5], [-27.5, -9.7], [-26, -11.2], [-25, -13], [-26, -14.8], [-29, -15.6], [-36.6, -15.4], [-36.6, -21],
      [-31, -21], [-31, -29.6], [-19, -29.6], [-19, -22], [22.6, -23.5], [22.6, -10], [20, -10], [20, -1.8], [33.6, -1.8],
      [33.6, 12], [20.6, 12], [20.6, 24], [26, 26], [20, 33], [12, 25], [-46, 25], [-46, 18.5],
    ],
    // more paving: the walkway west to Chester New's tower (shrub beds either side), and the path north off it into
    // the nook by Chester New's east door
    paving: [
      [[-46, 13.6], [-72, 13.6], [-72, 21.4], [-46, 21.4]],
      [[-52, 9.8], [-45.4, 9.6], [-45.4, 13.7], [-52, 13.7]],
    ],
    // the sunken stairwell down to the basement in Togo Salmon's forecourt: concrete walls round three sides, the
    // flight going down west from the open east end [x0, x1, z0, z1]
    stairwells: [{ at: [2.4, 9.4, -14.4, -10.1], drop: [[8.8, -11.2], [5.1, -13.3]], open: 'x+', c: 0xb9b5ac }],
    // the map's lawn teardrop in the middle of the quad is really the grass bed (matched by its centre)
    beds: [{ replace: [-4, 12], tufts: 0.75 }],
    // new beds: the planted bed curving round in front of Togo Salmon's west end (grasses, hedge, groundcover)
    newBeds: [
      { o: [[-36.5, -15.2], [-29, -15.6], [-26, -14.8], [-25, -13], [-26, -11.2], [-28, -9.8], [-36.5, -9.6]], tufts: 0.35 },
      // the shrub beds along the walkway to Chester New
      { o: [[-52.3, 11.9], [-71.8, 12.1], [-71.8, 13.6], [-52.3, 13.6]] },
      { o: [[-47, 21.4], [-71.8, 21.4], [-71.6, 24.4], [-47, 24.8]] },
    ],
    planters: [{ c: [-14, -4], r: [8, 6.5], h: 0.65, colour: 0x4b4d4f }],
    // square-cut granite planter boxes [x, z, length, depth, turn°]: along Togo Salmon's front and in its forecourt
    boxes: [
      [7, -19.6, 7, 1.5, 0], [17.8, -21, 1.9, 1.5, 0], [20.6, -20.6, 1.9, 1.5, 0], [21.2, -16.6, 1.5, 2.3, 0],
      [18.4, -6.2, 1.7, 1.7, 0], [5, -9.4, 4, 1.3, 0], [17.6, 2.5, 1.7, 1.7, 0], [26, 9.6, 2.4, 1.5, 0],
    ],
    boxColour: 0x4d4f52,
    // dark paver bands set in the paving, curving in to Togo Salmon's front doors
    stripes: [
      [[11.2, -5.5], [12.4, -11.5], [13.2, -17], [13.7, -22.3]],
      [[20, -4], [17.8, -10.8], [16.2, -16.8], [15.5, -22.3]],
    ],
    // a pale recessed bay round Togo Salmon's front doors, between the brick panels
    panels: [{ at: [14.55, -22.92], n: [0, 1], w: 3.3, h: 4.4, c: 0xc9c5bc }],
    // Togo Salmon's covered walkway: straight through the building from the quad to the courtyard on its north side
    passages: [
      { b: 'Togo Salmon Hall', p: [2.8, 3.6, 0, 1, 1, -24.4, -28.4, -24.6, -39.9] },
      // Chester New's tower stands on an open colonnade the walkway runs through
      { b: 'Chester New Hall', p: [3.4, 3.6, 0, 1, 1, -71, 18.2, -84.2, 18.5] },
    ],
    // doors on the quad the map doesn't have [x, z, outward x, outward z, kind (0 door, 1 main doors), building]
    doors: [
      [19.72, -8.4, -1, 0, 1, 'Kenneth Taylor Hall'], [22.48, -12.8, -1, 0, 1, 'Kenneth Taylor Hall'],
      [-14.6, -18.45, 0, 1, 0, 'Togo Salmon Hall'], [-34.9, -17.38, 0, 1, 0, 'Togo Salmon Hall'],
    ],
    // the Togo Salmon front doors are a pair, not a single door
    mainDoors: [[14.55, -22.9]],
    trees: [
      // in the planter: three big sycamores, a rounder tree and shrubs round the rim
      [-16, -6, 3, 155], [-11, -2.5, 3, 140], [-19.5, -1, 3, 135], [-12, -8.5, 0, 120],
      [-8, -4, 2, 60], [-9, 1, 2, 55], [-15, 1.5, 2, 58], [-20, -8, 2, 52], [-7.5, -8, 2, 50],
      // the grove between the planter and Chester New
      [-37, 6, 0, 130], [-31, 13, 0, 125], [-38, 15.5, 3, 125], [-40, -8, 3, 130],
      // shrubs in the bed by Togo Salmon, and small trees in the granite boxes
      [-34, -12, 2, 75], [-30.5, -13.6, 2, 70], [-27.5, -12.2, 2, 60], [-33, -10.5, 2, 65],
      [5, -19.6, 2, 55], [9, -19.6, 2, 55], [17.8, -21, 2, 50], [20.6, -20.6, 2, 50], [21.2, -16.6, 2, 55], [18.4, -6.2, 2, 50],
      [17.6, 2.5, 2, 50], [26, 9.6, 2, 55],
      // the walkway to Chester New: shrubs and small trees in the beds
      [-55, 12.8, 2, 80], [-60, 12.9, 2, 75], [-66, 12.9, 0, 85], [-70, 12.9, 2, 70],
      [-50, 23, 2, 80], [-54, 23.2, 0, 95], [-59, 23, 2, 75], [-63.5, 23, 4, 90], [-68, 23, 2, 80],
    ],
    benches: [[-8.5, 3.2], [-12, 5.2], [-16, 5.6], [-21, 8.5], [-25, 9.5], [-3, -9], [6, -15], [-25.8, -6], [-25.8, -2], [-25.8, 2], [16, -3]],
    lamps: [[-2, -14], [8, 4], [-20, 12], [4, 19], [12, -6], [-24.6, -10.4], [-23.4, -16.6], [-48.5, 14.2], [-58, 20.9], [-67, 14.2]],
  },
  // the residences: doors the map misses
  northQuad: {
    // Les Prince Hall's front doors, under the lounge windows in the middle of the south-west wing
    doors: [
      [24.34, -360.99, 0.727, 0.687, 1, 'Les Prince Hall'],
      // the residences' front doors, which the map doesn't have (found from Street View, 2011 and 2016)
      [-111.97, -216.01, 0.999, -0.033, 1, 'Woodstock Hall'], // the east front
      [-55.35, -252.76, 0.995, -0.102, 1, 'Hedden Hall'], // the porch in the corner between the wings
      [-161.29, -121.73, 0.809, -0.588, 1, 'Whidden Hall'], // the middle of the courtyard's curve
      [-165.24, -104.27, -0.471, 0.882, 1, 'Whidden Hall'], // under the long canopy on the south side
      [-372.51, 144.43, 0.019, 1, 1, 'Matthews Hall'], // on Scholars Road
      [-426.82, 24.38, -1, 0.024, 1, 'Bates Residence'], // the glazed entrance by the sign on the west side
    ],
  },
  // Ron Joyce Stadium: the Marauders' field (Canadian football, 150 yards with the end zones, on artificial turf) and
  // the main stand along its east side. The map has the stand facing the track behind it; it faces the field: a long
  // rake of grey aluminium seats with a maroon section in the middle and a grey metal press box on top, open
  // underneath to a glass concourse on the track side. From the aerial and Street View (2011).
  ronJoyce: {
    turf: [[-6, -312], [71, -312], [72, -155], [-6, -155]],
    field: { c: [32.5, -232.8], len: 137.2, wid: 59.4, endZone: 18.3, colour: 0x6e1f35 },
    stand: { near: [88, -235], name: 'Ron Joyce Stadium', faces: 268, seats: 0xa4a8ac, centre: [-250, -215], centreSeats: 0x7a1d3a },
    press: { o: [[89.6, -249], [99.6, -249.4], [100.4, -216.5], [90.4, -216.1]], from: 11.2, top: 15.6 },
    masts: [[-9, -300], [-9, -166], [73.5, -309], [76, -160]],
  },
  // details built onto buildings, in each building's own frame (u, v as in src/data/facades.js; y above the ground):
  // slabs (canopies) [u0, u1, v0, v1], signs (lettering facing out along `n`, the frame direction 'u+', 'u-', 'v+' or
  // 'v-'), and vaults (a curved roof running along u from height y, rising `rise` over the middle)
  details: [
    // the David Braley Athletic Centre (u west, v north): the deep canopy over the entrance on Stearn Drive with the
    // centre's name along its fascia, and the curved metal roof over the gyms behind the front
    {
      b: 'David Braley Athletic Centre',
      slabs: [{ at: [-15.5, 1.5, -43.5, -37.2], y0: 4.4, y1: 5.4, c: 0xc2c1bd }],
      signs: [{ u: -7, v: -43.53, n: 'v-', text: 'DAVID BRALEY ATHLETIC CENTRE', w: 14.5, h: 0.62, y: 4.9, c: '#4a4b4e' }],
      vaults: [{ at: [-20.6, 60.6, -11.6, 26.2], y: 16, rise: 3.6, c: 0x8d9093 }],
    },
  ],
  // Edwards Arch: a low wall of buff rubble stone with a limestone coping between Edwards Hall and University Hall,
  // and in it a small gateway: two piers and a gable over a pointed arch. The wall follows the map's line.
  edwardsArch: {
    walls: [[[-115, 12.7], [-113.7, 12.7], [-113.5, 18.45]], [[-113.4, 19.75], [-113.2, 25.8], [-113.5, 25.8]]],
    gate: { at: [-113.45, 19.1], along: [0.017, 1], h: 1.55, w: 3.1, top: 3.25, apex: 3.9, open: 1.3, spring: 1.75 },
    colour: 0xe6dccb, trim: 0xd6ccb5,
  },
};
