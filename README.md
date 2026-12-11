# McMaster Simulator

A walkable, 1:1 stylised McMaster University campus in your browser: University Hall's tower and archway, the Arts Quad, JHE, Thode, Ron Joyce Stadium, the residences, Westdale Village and the trails down to Cootes Paradise, all built from real map and elevation data.

**Unofficial fan project. Not affiliated with or endorsed by McMaster University.**

## What you can do

- **Walk, run, jump, bike and (regrettably) swim** across ~5.7 km² of campus and neighbourhood at real scale, on real terrain.
- **Walk through University Hall's archway**, up real stairs and past 100+ doorways placed where OpenStreetMap has the building entrances.
- **Make your student card**: name, faculty, a MacID generated from your name, and your look (skin, hair, hoodie/tee/jacket/coveralls, colours, backpack, glasses, toque, headphones).
- **Go inside Thode Library and study**: walk in through the east doors to a (stylised) main floor with reading tables, window carrels, the stacks, the Reactor Cafe and a lounge. Sit down, start a focus timer (15 to 90 minutes) and it keeps running while you work in another tab. Other players in the library see you studying, with the minutes left over your head, and can join your timer.
- **Do a lab in MDCL**: walk in by the curved glass atrium, put on a lab coat and goggles, and do a titration at a bench. Tap for a drop, hold to pour, and stop at the first faint pink that stays. You're marked on McMaster's 12-point scale, and going far past the end point ends badly for everyone nearby. Other players in the lab see your flask, your mark and the foam.
- **Make a Shelby's run**: off campus at 1481 Main Street West, with its real shopfront (`src/world/shelbys.js`), a few doors down from BAB Korean.
- **Collect 27 Mac passport stamps** by visiting places students know: University Hall, Mills, Thode, the nuclear reactor, the Iron Ring, Centro, Bridges, The Phoenix, Willy Dog, a Timmies run, Man Releasing Eagles, Senator McMaster, Ron Joyce, the track, the DBAC, the Museum of Art, the bus terminal, Sassafras Point, Cootes Paradise, the Westdale Theatre, Westdale Village and the climbing gym.
- **Read about buildings and places** (press E near them), with sourced write-ups for 50+ campus buildings.
- **Use the campus map** (M): search by name or building code (JHE, MDCL, KTH…), click a building, and fast-travel there. Click a building or any spot, or press **Street View here**, to open the real place in Google Street View in a new tab.
- **Sit on benches, grab a Hamilton Bike Share bike, and annoy the geese.**
- **Watch the day go by**: a real sun path for Hamilton, from morning to the golden light before sunset. It's always daytime: when the sun gets low, the clock rolls over to the next morning.
- **Switch seasons**: summer, fall colours, or winter snow.
- Students walk the real footpath network; Canada geese patrol the lawns.

## Controls

| Key | Action |
| --- | --- |
| W A S D / arrow keys | Move (a jog by default) |
| Shift | Sprint (or pedal harder) |
| Space | Jump |
| Mouse drag / scroll | Look around / zoom |
| B | Hop on or off a bike |
| E | Interact: read about places, sit on benches, take a Bike Share bike |
| V | First-person / third-person |
| M | Campus map |
| J | Passport |
| C | Student card |
| H | Show or hide the key tips |
| Esc | Pause menu (settings, time of day, season, graphics) |

Touch devices get an on-screen joystick (left half of the screen), look-by-dragging (right half), and action buttons.

## Run it

Requires Node.js 20.19+ (22 or newer recommended).

```bash
npm install
npm run dev        # http://localhost:5173
```

Build a static site (deployable to any static host: Vercel, Netlify, GitHub Pages, S3…):

```bash
npm run build      # outputs dist/
npm run preview    # serve dist/ locally
```

The game needs a browser with WebGL 2 (any current Chrome, Edge, Firefox or Safari).

## Rebuilding the map data

The processed world (`public/data/world.json` and `public/data/terrain.bin`) is committed, so you don't need to do this to play. To refresh it from the latest OpenStreetMap edits:

```bash
npm run data           # fetch OSM + elevation tiles into data-raw/, then build public/data/
npm run data:build     # rebuild from the cached raw data only
node scripts/fetch-osm.mjs --force   # re-download OSM even if cached
node scripts/build-world.mjs --png   # also write data-raw/map.png, a top-down debug render
```

The play area and world origin are set in `scripts/config.mjs`.

## How it works

**Data pipeline (`scripts/`)**

- `fetch-osm.mjs` queries the Overpass API for every building, building part, road, path, land-use area, water body, tree, lamp, bench, bike-share dock, artwork and point of interest in the play area.
- `fetch-dem.mjs` downloads Terrarium-encoded elevation tiles (AWS Terrain Tiles) for the campus (fine) and the surrounding 13 km (coarse, for the escarpment and harbour on the horizon).
- `fetch-lidar.mjs` fetches the 1 m lidar survey (NRCan HRDEM, Hamilton–Niagara 2021) over the play area from its cloud-optimised GeoTIFFs: the bare ground and the surface (roofs). Where it covers, `build-world.mjs` takes the terrain from the ground model, so ravines, banks and embankments keep their real shape, and every building's height from the roofs; big campus buildings that stand at two clearly different heights (a tower on a podium) are split into parts.
- `build-world.mjs` projects everything to local metres and works out building heights, roof shapes, colours and window styles from OSM tags, with sensible defaults for Westdale's houses. It assembles and clips multipolygons (Cootes Paradise comes from the Lake Ontario relation), finds each building's entrances (with the wall they face) and the passages that run through buildings (archways, undercrofts), carves the lake and creeks into the terrain, scatters about 25,000 trees through woods, lawns and street boulevards while keeping them off paths, parking and buildings, and writes a compact JSON plus an Int16 heightmap.

**Renderer (`src/`, three.js)**

- Terrain: chunked grid meshes with distance-based level of detail, textured by a baked ground map (land use, path beds, soft contact shadows) plus procedural detail.
- Buildings: extruded footprints with real gabled, hipped, pyramidal and skillion roofs fitted to each footprint, with eaves that overhang the walls (soffits and fascia boards included), stone or concrete plinths, string courses, cornices and copings, and rooftop units on flat roofs. Windows are set back into the walls: the shader traces each view ray into the recess, so you see the reveals, the sill and the glass at the back, with the recess shadowing itself in sunlight. Styles: office, house (white casings and glazing bars), glass curtain wall, Collegiate Gothic (two-light stone-mullioned windows with transoms, leaded panes and hood moulds), parking deck, church (pointed lancets), residence tower and industrial; lit rooms glow at night. The Gothic originals also get buttresses between their windows, battlements and corner pinnacles. Grandstands become stadium seating.
- Real facades: the main campus buildings get their actual materials and window patterns (`src/data/facades.js`, worked out by looking at them on the ground): the Collegiate Gothic originals in grey-brown coursed rubble with pale limestone dressings, Edwards Hall in red brick, the Arts Quad towers as brick piers with tall slot windows, tan brick at the Student Centre and Ivor Wynne, board-formed concrete at the Health Sciences Centre, glass with white and grey panels at L.R. Wilson and PGCLL. The wall shader draws each material up close (rubble, ashlar, brick, precast panels, board-formed concrete, metal) and grows ivy where it really grows (red in the fall). Battlements are only on University Hall's tower, where they really are.
- Facade relief: campus buildings get real depth instead of flat painted walls: piers standing out between the window bays, ledges along each floor, mechanical penthouses on the big roofs. Buildings can also be described in zones from the ground up (`src/data/facades.js`), e.g. the Student Centre's glass ground floor set back behind round columns, its band of sunshade louvres, the pale stone wall above and the glass ring at the top. On sloping ground the bands start from the ground beside each wall.
- The Health Sciences Centre, built to its real plan (measured off aerial photos): a three-storey podium with rows of deep-set windows in fours between solid service floors, a lattice of taller wings on the structural grid with sunken courtyards between them (some open to the ground), glass-and-white-steel service towers on alternate crossings and in the notches of the north front, two exhaust stacks, glass skywalks to MDCL, and the Health Sciences Library's west door: a glass lobby under a flat canopy beside a full-height glass stair tower, with its own sign (`src/world/landmarks.js`).
- Mills Memorial Library, built block by block from aerial photos and Street View instead of one box:
  - The 1960s–70s stacks. Every bay has a precast pod with two two-storey tiers of pierced "solar screens" (the glass and the lit floors show through them), under a standing-seam hood that slopes back to the roof.
  - The 1990s buff precast front onto the plaza: tall paired windows between pilasters over a rock-faced base.
  - The entrance tower: glass between two pylons topped with bronze finials.
  - A glazed stair tower with a red canopy, a ridge skylight over the link, and a railed roof on the north-east block.
  - Next door, the Museum of Art (the original 1951 library) is in coursed stone.

  The blocks and screens are specified in `src/data/facades.js` and built in `src/world/landmarks.js`.
- Campus furniture: benches and bins along the main walks, bike racks with parked bikes by the main doors, raised planters in the plazas, paved plazas with contrasting bands, the Willy Dog cart, and a GO double-decker waiting at Platform 4 of the bus terminal, with the usual 30-odd students lined up for it (mostly on their phones). Tree canopies are shaded as masses of leaf clusters.
- Archways: where a footpath runs through a building, the walls are opened up and lined (side walls and a pointed or flat vault), with a moulded arch ring and hood mould on the Gothic ones, and collision lets you walk through.
- Signs, planting and parking: a maroon McMaster name sign between stone posts by each campus building's main door; shrub beds along campus walls and flower beds (in stone planters at the Gothic buildings) by the main doors, which change with the seasons; and about 2,000 parked cars filling the lots in stall rows, kept off the mapped aisles (instanced, cheap, and solid to walk into).
- Doorways and stairs: a 3D portal at every mapped entrance (pointed-arch oak doors in stone surrounds on the Gothic buildings, glass doors with canopies on the modern ones, steel service doors), with landings and steps where the door sits above the ground. Mapped stairs are built step by step: compact flights with cheek walls, or flights that follow the ground with a riser wherever it climbs (timber steps on the trails), with handrails where they're tagged. Their treads are walkable.
- Roads and paths: terrain-following ribbons with shader-drawn markings (centre lines, lane lines, zebra crossings) and walkable bridges.
- Parking lots, plazas, courts, tracks and fields: geometry clipped to the terrain's own triangles, so the edges stay crisp; fields get mowing stripes and line markings.
- Trees: instanced, irregular clumped canopies with ragged leafy edges, wind sway and shadows near you, and clustered camera-facing cards far away.
- Sky and light: a shader sky with the real sun position for Hamilton by date and time, clouds, stars and a moon. The same sky is rendered into an environment map for image-based lighting and window/water reflections. The shadow area grows with camera height, so aerial views get shadows everywhere.
- Post-processing: screen-space ambient occlusion (half resolution, depth-aware blur), a light colour grade, AgX filmic tone mapping and FXAA (4x MSAA on High). Low quality skips it.
- People: one smooth skinned mesh per person (19 bones), sculpted from shaped cross-sections: a torso with chest, back and shoulders, rounded deltoids, hands with thumbs, sneakers with midsoles, a face with lidded eyes, brows, nose and lips, hair grown as a shell over the head with a real hairline (short, buzz, long, bun, ponytail, curly), a soft backpack with straps, and hoods, pockets, cuffs and collars on the clothes. They move with a procedural gait — knee flexion in the swing phase, heel-to-toe foot roll, hip bob, sway and rotation, counter-rotating shoulders, arm swing with elbow bend, lean into speed and turns — blending between idle, walk, run and sprint, plus jump, landing, sitting, cycling and swimming poses. Students walk the real footpath network.
- Canada geese wander the lawns and keep their distance.

## Project layout

```
scripts/            data pipeline (Node)
public/data/        processed world data served to the game
src/main.js         entry point
src/game/           game state, input, save data
src/world/          terrain, buildings (and archways), landmark towers & stacks, doorways & stairs, signs, gardens, parked cars, roads, areas, water, trees, props, people & geese
src/player/         character model, movement/physics, camera
src/render/         shared shader helpers, sky & lighting
src/ui/             title screen, HUD, minimap & campus map, passport, student card, menus, touch controls
src/data/           passport stamps, building write-ups, real facades, trivia
```

## Credits and licences

- **Map data** © [OpenStreetMap contributors](https://www.openstreetmap.org/copyright), available under the Open Database License (ODbL). `public/data/world.json` is a derived database and is likewise ODbL.
- **Elevation data**: [Terrain Tiles](https://registry.opendata.aws/terrain-tiles/) on AWS Open Data (originally from Mapzen), built from sources including the Canadian Digital Elevation Model (contains information licensed under the Open Government Licence – Canada), SRTM, GMTED and ETOPO1.
- **Lidar elevation**: [High Resolution Digital Elevation Model (HRDEM)](https://datacube.services.geo.ca/stac/api/collections/hrdem-lidar), Natural Resources Canada. Contains information licensed under the Open Government Licence – Canada.
- **Fonts**: Barlow and Barlow Condensed by Jeremy Tribby, SIL Open Font License, via Fontsource.
- **3D engine**: [three.js](https://threejs.org), MIT License.
- Building and place write-ups were compiled from McMaster's public campus map and tour materials, McMaster Housing and Wikipedia.

McMaster's name and colours are used to identify the campus this game depicts. This project isn't affiliated with McMaster University.

## Famous alumni

Five famous McMaster alumni stroll around campus near "their" building (`src/data/alumni.js`), with a gold ★ ? over their heads. Walk up to one to meet them and stamp them into the passport's alumni page. Add entries to that file to put more people on campus.

## Bus terminal

The McMaster University Bus Terminal has the GO 40 (with its long line), the GO 17 to Waterloo, and HSR 51 and 10 B-Line buses, each with people queueing at its platform (`src/world/transit.js`).

## Inside buildings

What every interior shares (the room's walls, seats, camera and people, and a small kit of parts) is in `src/world/interior.js`; a new building extends `Interior` and gets an entry in `Game.interiors`.

MDCL is `src/world/mdcl.js`. Its atrium, corridor and yellow wall follow the architect's published photos and sit where they really are, off the north doors; the teaching lab's look comes from a photo too, but its place and layout are made up. `src/game/lab.js` is the titration and `src/ui/lab.js` its card.

### Thode

Press E at Thode Library's east doors to walk in. The inside is its own small scene, `src/world/thode.js`, laid out in the building's real spot on the map but drawn instead of the campus while you're in it, so a long study session is easy on a laptop. It is a stylised main floor, not a survey of the real one. `src/game/study.js` runs the focus timer on the wall clock (a worker keeps it ticking, and keeps telling the other players you're there, while the tab is in the background), keeps your minutes, sessions and day streak in the save, and `src/ui/study.js` is the card that shows the timer and who else is in the library. A finished session earns a passport stamp.

## Multiplayer (experimental)

Players see each other on campus (and on the minimap and map), can chat (Enter, or /) with speech bubbles over their heads, and can play tag (G to join or leave: whoever is IT is shown in red; touch someone to pass it on, and the board ranks who has spent least time as IT). Each game sends its position and look (including the name on the student card) a few times a second through a free public MQTT relay (HiveMQ, falling back to test.mosquitto.org), so there is no server to run, but anyone on that relay can read those messages. Everyone lands in the room `campus`. **Play with a friend** on the title screen makes a room of your own and a link to it (`?room=<name>`); whoever opens the link starts next to you. Rooms aren't locked: anyone with the link can join. Use or `?online=0` to play alone. Code: `src/game/multiplayer.js`.
