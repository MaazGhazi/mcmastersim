import * as THREE from 'three';
import { AREAS, BUILDINGS } from '../data/buildings.js';
import { PLACES } from '../data/flavour.js';
import { PASSPORT } from '../data/passport.js';
import { CameraRig } from '../player/cameraRig.js';
import { DEFAULT_LOOK } from '../player/character.js';
import { Player } from '../player/player.js';
import { U } from '../render/shaders.js';
import { PostFX } from '../render/post.js';
import { Sky, sunDirection } from '../render/sky.js';
import { StudentCard } from '../ui/card.js';
import { h, put } from '../ui/dom.js';
import { Feedback } from '../ui/feedback.js';
import { HUD } from '../ui/hud.js';
import { MapRenderer } from '../ui/mapRender.js';
import { MapView } from '../ui/mapView.js';
import { Menus } from '../ui/menus.js';
import { MissionsView } from '../ui/missions.js';
import { PassportView } from '../ui/passport.js';
import { StudyPanel } from '../ui/study.js';
import { LabPanel } from '../ui/lab.js';
import { TitleScreen } from '../ui/title.js';
import { TouchControls } from '../ui/touch.js';
import { clamp, flatCentroid, pointInFlatRing } from '../util/math.js';
import { ALUMNI } from '../data/alumni.js';
import { ANNOUNCEMENT } from '../data/announcement.js';
import { Alumni } from '../world/alumni.js';
import { buildBillboards } from '../world/billboard.js';
import { Life } from '../world/life.js';
import { THODE, ThodeInterior } from '../world/thode.js';
import { MDCL, MdclInterior } from '../world/mdcl.js';
import { MILLS, MillsInterior } from '../world/mills.js';
import { HSC, HslInterior } from '../world/hsl.js';
import { Concert } from '../world/concert.js';
import { beatClock, DANCES } from '../player/character.js';
import { loadWorldData, World } from '../world/World.js';
import { Input } from './input.js';
import { Missions } from './missions.js';
import { Multiplayer } from './multiplayer.js';
import { loadSave, writeSave } from './save.js';
import { countPlay, fetchStats } from './stats.js';
import { Lab } from './lab.js';
import { Study } from './study.js';
import { Snowballs } from './snowballs.js';

const SEASON_DAY = [252, 292, 20];

export class Game {
  constructor({ canvas, ui }) {
    this.canvas = canvas;
    this.ui = ui;
    this.save = loadSave();
    this.state = 'loading';
    this.hours = this.save.hours ?? 16.5;
    this.timers = { where: 0, interact: 0, labels: 0, stamps: 0, save: 0 };
    this.labelItems = [];
    this.interaction = null;

    const renderer = (this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' }));
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFShadowMap;
    renderer.toneMapping = THREE.AgXToneMapping;
    this.post = new PostFX(renderer);
    this.scene = new THREE.Scene();
    this.camera = new THREE.PerspectiveCamera(58, innerWidth / innerHeight, 0.25, 16000);
    this.pixelRatio = Math.min(devicePixelRatio || 1, 1.5);
    this.resize();
    addEventListener('resize', () => this.resize());

    this.input = new Input(canvas);
    this.title = new TitleScreen(ui, this);
    this.feedback = new Feedback(ui, this);
    this.fade = h('div', { style: { position: 'absolute', inset: '0', background: '#160610', opacity: '0', pointerEvents: 'none', transition: 'opacity .25s' } });
    ui.appendChild(this.fade);
  }

  resize() {
    this.camera.aspect = innerWidth / innerHeight;
    this.camera.updateProjectionMatrix();
    this.renderer.setPixelRatio(this.pixelRatio);
    this.renderer.setSize(innerWidth, innerHeight);
  }

  // ------------------------------------------------------------------------------------------------ boot
  async boot() {
    try {
      const data = await loadWorldData((f) => this.title.progress(f * 0.35, 'Downloading the campus'));
      await new Promise((r) => setTimeout(r, 30));
      this.world = await World.create(
        data,
        { anisotropy: this.renderer.capabilities.getMaxAnisotropy(), groundSize: this.renderer.capabilities.maxTextureSize >= 4096 ? 4096 : 2048, season: this.save.settings.season },
        async (label, f) => {
          this.title.progress(0.35 + f * 0.6, label);
          await new Promise((r) => requestAnimationFrame(() => r()));
        },
      );
    } catch (e) {
      console.error(e);
      this.title.fail(`The campus couldn't load (${e.message}). Check your connection and reload the page.`);
      return;
    }
    const w = this.world;
    this.scene.add(w.group);
    this.sky = new Sky(this.scene, this.renderer, { shadowSize: 2048 });
    this.decorateBuildings();

    this.player = new Player(w, this.save.look || DEFAULT_LOOK);
    this.scene.add(this.player.object);
    this.life = new Life(w, { walkers: 24 });
    this.scene.add(this.life.group);
    this.alumni = new Alumni(w, this.life, ALUMNI);
    this.scene.add(this.alumni.group);
    this.concert = new Concert(w);
    this.scene.add(this.concert.group);
    this.player.extraCollide = (pos) => this.inside || (this.life.collide(pos), this.alumni.collide(pos), this.concert.collide(pos));
    this.inside = null; // the building interior we're in, when we are
    // the buildings you can walk into, by the letter other players' games know them by (each room is laid out for doors
    // that face its way); `lib`: a library, where you can sit down and study
    this.interiors = {
      t: { name: 'Thode Library', short: 'Thode', lib: true, door: this.findDoor(THODE, (e) => e[2] >= 0.7), Room: ThodeInterior, room: null },
      m: { name: 'MDCL', door: this.findDoor(MDCL, (e) => e[3] <= -0.95), Room: MdclInterior, room: null },
      l: { name: 'Mills Library', short: 'Mills', lib: true, door: this.findDoor(MILLS, (e) => e[3] <= -0.95), Room: MillsInterior, room: null },
      h: { name: 'the Health Sciences Library', short: 'HSL', lib: true, door: this.findDoor(HSC, (e) => e[2] <= -0.95), Room: HslInterior, room: null },
    };
    this.thodeDoor = this.interiors.t.door;
    this.others = new Multiplayer(this);
    this.snowballs = new Snowballs(this);
    this.rig = new CameraRig(this.camera, w);
    const spawn = this.spawnPoint();
    this.scene.add(buildBillboards(w, spawn));
    this.player.place(spawn.x, spawn.z, spawn.heading);
    this.rig.snapBehind(spawn.heading);
    this.player.char.setVisible(false);

    this.mapRenderer = new MapRenderer(w);
    this.minimapBitmap = this.mapRenderer.bitmap(1);
    this.hud = new HUD(this.ui, this);
    this.mapView = new MapView(this.ui, this);
    this.passportView = new PassportView(this.ui, this);
    this.card = new StudentCard(this.ui, this);
    this.menus = new Menus(this.ui, this);
    if (TouchControls.wanted()) this.touch = new TouchControls(this.ui, this);
    this.infoEl = h('div', { class: 'info hidden', role: 'dialog', 'aria-live': 'polite' });
    this.ui.appendChild(this.infoEl);
    this.ui.appendChild(this.title.el); // keep the title on top
    this.ui.appendChild(this.fade);
    this.study = new Study(this);
    this.studyPanel = new StudyPanel(this.hud.el, this);
    this.lab = new Lab(this);
    this.labPanel = new LabPanel(this.hud.el, this);
    this.setupPassport();
    this.missions = new Missions(this);
    this.missionsView = new MissionsView(this.ui, this);
    this.applySettings();
    this.hud.setPassport(this.stampCount(), this.passport.items.length);

    const uh = w.named.find((b) => b.name === 'University Hall') || w.named[0];
    this.rig.startTitle(new THREE.Vector3(uh.cx, uh.base, uh.cz));
    this.title.progress(1, 'Ready');
    this.state = 'title';
    this.title.ready(!!this.save.look);
    this.missions.renderChallenge();
    fetchStats().then((st) => st && this.showStats(st));
    this.lastT = performance.now();
    this.renderer.setAnimationLoop(() => this.frame());
    if (import.meta.env.DEV) window.__game = this; // handy in the console while developing
  }

  decorateBuildings() {
    for (const b of this.world.buildings) {
      if (!b.name) continue;
      const d = BUILDINGS[b.name];
      b.label = d?.display || b.name;
      if (d?.code) b.code = d.code;
    }
    this.world.named = this.world.buildings.filter((b) => b.name);
  }

  buildingInfo(b) {
    const d = BUILDINGS[b.name] || {};
    return { title: d.display || b.name || 'Building', code: d.code || b.code || null, blurb: d.blurb || null, built: d.built || null };
  }

  /** Start on the quad south of University Hall, looking up at its tower and archway. */
  spawnPoint() {
    const d = this.world.data;
    const M_LAT = 111132.92 - 559.82 * Math.cos(2 * d.origin.lat * (Math.PI / 180));
    const M_LON = 111412.84 * Math.cos(d.origin.lat * (Math.PI / 180));
    const tx = (-79.91885 - d.origin.lon) * M_LON, tz = -(43.26339 - d.origin.lat) * M_LAT;
    const want = { x: tx, z: tz + 42 };
    let best = null, bd = Infinity;
    for (const r of d.roads) {
      if (r.c > 2) continue;
      for (let i = 0; i < r.p.length; i += 2) {
        const x = r.p[i], z = r.p[i + 1], dd = Math.hypot(x - want.x, z - want.z);
        if (dd < bd && !this.world.buildingAt(x, z, 2)) (bd = dd), (best = { x, z });
      }
    }
    const p = best || want;
    this.towerPos = { x: tx, z: tz };
    return { x: p.x, z: p.z, heading: Math.atan2(tx - p.x, tz - p.z) };
  }

  // ------------------------------------------------------------------------------------------------ going inside
  /** A building's doors on the map, which is where you walk in. */
  findDoor(name, facing) {
    const w = this.world, b = w.buildings.find((x) => x.name === name);
    const e = b && (w.data.entrances || []).find((d) => d[5] === b.index && facing(d));
    return e ? { x: e[0], z: e[1], nx: e[2], nz: e[3] } : null;
  }

  async enter(code) {
    const it = this.interiors[code], d = it.door, p = this.player;
    if (!d || this.inside || this.switching || this.state !== 'play') return;
    this.switching = true;
    this.fade.style.opacity = '1';
    await new Promise((r) => setTimeout(r, 260));
    try {
      it.room ||= new it.Room(this, d, this.world.groundHeight(d.x + d.nx * 1.5, d.z + d.nz * 1.5)); // built the first time you walk in
    } catch (e) {
      console.error(e);
      this.fade.style.opacity = '0';
      this.switching = false;
      return this.hud.toast(`The doors to ${it.name} are stuck. Try again in a bit.`);
    }
    this.player.dancing = null;
    const t = (this.inside = it.room), s = t.spawn();
    t.setQuality(this.save.settings.quality);
    this.hud.setAnnouncement(null);
    this.missions.endGuide();
    t.scene.add(p.object);
    p.world = this.rig.world = t.physics;
    p.place(s.x, s.z, s.heading);
    this.rig.dist = Math.min(this.rig.dist, 4.6);
    this.rig.snapBehind(s.heading);
    this.rig.smoothTarget.set(0, 0, 0);
    this.hideInfo();
    this.others.since = 1;
    this.timers.where = 0;
    this.fade.style.opacity = '0';
    this.switching = false;
  }

  /** Back to the campus, straight away. outside: stand in front of the doors (otherwise the caller puts you somewhere). */
  leaveInterior(outside = true) {
    if (!this.inside) return;
    const d = this.inside.door, p = this.player;
    this.study.leave();
    this.lab.leave();
    this.inside = null;
    this.scene.add(p.object);
    p.world = this.rig.world = this.world;
    this.others.since = 1;
    this.timers.where = 0;
    if (!outside) return;
    const h = Math.atan2(d.nx, d.nz);
    p.place(d.x + d.nx * 1.4, d.z + d.nz * 1.4, h);
    this.rig.snapBehind(h);
    this.rig.smoothTarget.set(0, 0, 0);
    this.world.update(0, p.pos, this.camera.position);
  }

  async exitBuilding() {
    if (!this.inside || this.switching) return;
    this.switching = true;
    this.fade.style.opacity = '1';
    await new Promise((r) => setTimeout(r, 260));
    this.leaveInterior();
    this.fade.style.opacity = '0';
    this.switching = false;
  }

  // ------------------------------------------------------------------------------------------------ street view
  /** Opens the real place in Google Street View in a new tab (bearing: compass degrees, 0 = north). */
  openStreetView(x, z, bearing = 0) {
    const o = this.world.data.origin, R = Math.PI / 180;
    const mLat = 111132.92 - 559.82 * Math.cos(2 * o.lat * R) + 1.175 * Math.cos(4 * o.lat * R);
    const mLon = 111412.84 * Math.cos(o.lat * R) - 93.5 * Math.cos(3 * o.lat * R);
    const lat = o.lat - z / mLat, lon = o.lon + x / mLon;
    const hd = Math.round((((bearing % 360) + 360) % 360));
    window.open(`https://www.google.com/maps/@?api=1&map_action=pano&viewpoint=${lat.toFixed(6)},${lon.toFixed(6)}&heading=${hd}&pitch=5&fov=90`, '_blank', 'noopener');
  }

  /** Street View from where you're standing, looking the way the camera looks. */
  openStreetViewHere() {
    const p = this.player.pos;
    const f = new THREE.Vector3();
    this.camera.getWorldDirection(f);
    this.openStreetView(p.x, p.z, (Math.atan2(f.x, -f.z) * 180) / Math.PI);
  }

  /** Street View from the nearest path, looking at the building. */
  openStreetViewOf(b) {
    const p = this.nearestWalkable(b, 6, 60);
    this.openStreetView(p.x, p.z, (Math.atan2(b.cx - p.x, -(b.cz - p.z)) * 180) / Math.PI);
  }

  /** A path point outside any building, near building b (for spawning and fast travel). */
  nearestWalkable(b, minD = 4, maxD = 80) {
    const w = this.world;
    let best = null, bd = Infinity;
    for (const r of w.data.roads) {
      if (r.c > 3) continue;
      const p = r.p;
      for (let i = 0; i < p.length; i += 2) {
        const x = p[i], z = p[i + 1];
        const dc = Math.hypot(x - b.cx, z - b.cz);
        if (dc > maxD + Math.sqrt(b.area)) continue;
        let de = Infinity;
        const o = b.o;
        for (let k = 0; k < o.length; k += 2) {
          const j = (k + 2) % o.length;
          const ax = o[k], az = o[k + 1], dx = o[j] - ax, dz = o[j + 1] - az, l2 = dx * dx + dz * dz;
          const t = l2 > 0 ? clamp(((x - ax) * dx + (z - az) * dz) / l2, 0, 1) : 0;
          de = Math.min(de, Math.hypot(x - (ax + t * dx), z - (az + t * dz)));
        }
        if (de < minD || pointInFlatRing(x, z, o) || w.buildingAt(x, z, 0.6)) continue;
        if (de < bd) (bd = de), (best = { x, z });
      }
    }
    return best || { x: b.cx + Math.sqrt(b.area), z: b.cz };
  }

  // ------------------------------------------------------------------------------------------------ passport
  /**
   * A target spec (see data/passport.js) → { at(p): nearest point of it, test(p): are you there }, or null if it isn't on the map.
   */
  resolveTarget(t) {
    const w = this.world, d = w.data;
    const near = (pts) => (p) => {
      if (!p || pts.length === 1) return pts[0];
      let best = pts[0], bd = Infinity;
      for (const q of pts) {
        const dd = Math.hypot(q.x - p.x, q.z - p.z);
        if (dd < bd) (bd = dd), (best = q);
      }
      return best;
    };
    if (t.building) {
      const b = w.named.find((x) => x.name === t.building);
      if (!b) return null;
      const test = (p) => w.buildingAt(p.x, p.z, 7) === b;
      // the centre of an L- or U-shaped building can fall outside it: then mark the nearest bit of its outline instead
      let spot = { x: b.cx, z: b.cz };
      if (!test(spot)) {
        let bd = Infinity;
        const o = b.o;
        for (let k = 0; k < o.length; k += 2) {
          const j = (k + 2) % o.length, ax = o[k], az = o[k + 1], dx = o[j] - ax, dz = o[j + 1] - az, l2 = dx * dx + dz * dz;
          const t = l2 > 0 ? clamp(((b.cx - ax) * dx + (b.cz - az) * dz) / l2, 0, 1) : 0;
          const q = { x: ax + t * dx, z: az + t * dz }, d = Math.hypot(q.x - b.cx, q.z - b.cz);
          if (d < bd && test(q)) (bd = d), (spot = q);
        }
      }
      return { at: () => spot, test };
    }
    if (t.poi) {
      const ps = d.pois.filter((x) => x.n === t.poi);
      if (!ps.length) return null;
      // point at a copy you can walk up to (some are inside buildings: a Tim Hortons in a hospital) when there is one
      const outside = ps.filter((q) => !w.buildingAt(q.x, q.z, 0));
      return { at: near(outside.length ? outside : ps), points: ps, test: (p) => ps.some((q) => Math.hypot(q.x - p.x, q.z - p.z) < (t.r || 15)) };
    }
    if (t.art) {
      const a = w.props.art.find((x) => x.name === t.art);
      if (!a) return null;
      return { at: () => a, test: (p) => Math.hypot(a.x - p.x, a.z - p.z) < (t.r || 12) };
    }
    if (t.place) {
      const pl = w.places.find((x) => x.n.startsWith(t.place));
      if (!pl) return null;
      const [cx, cz] = flatCentroid(pl.o);
      return { at: () => ({ x: cx, z: cz }), test: (p) => pointInFlatRing(p.x, p.z, pl.o) };
    }
    if (t.near) {
      const M_LAT = 111132.92 - 559.82 * Math.cos(2 * d.origin.lat * (Math.PI / 180));
      const M_LON = 111412.84 * Math.cos(d.origin.lat * (Math.PI / 180));
      const x = (t.near[1] - d.origin.lon) * M_LON, z = -(t.near[0] - d.origin.lat) * M_LAT;
      return { at: () => ({ x, z }), test: (p) => Math.hypot(x - p.x, z - p.z) < t.r };
    }
    if (t.lab) return this.interiors.m.door ? { at: () => this.interiors.m.door, test: () => this.lab.stats.best >= t.lab } : null;
    if (t.study) return this.thodeDoor ? { at: () => this.thodeDoor, test: () => this.study.stats.sessions > 0 } : null;
    if (t.dance) return { at: () => this.concert.spot, test: () => !!this.player.dancing };
    if (t.swim) return { at: () => null, test: () => this.player.mode === 'swim' };
    if (t.share) return w.props.shares.length ? { at: near(w.props.shares), test: () => this.player.mode === 'bike' } : null;
    if (t.bench) return w.props.benches.length ? { at: near(w.props.benches), test: () => this.player.mode === 'sit' } : null;
    return null;
  }

  /** A walkable spot near (x, z), out of any building, nudged toward `toward` if given. */
  walkableNear(x, z, toward) {
    const pos = new THREE.Vector3(x, 0, z);
    const b = this.world.buildingAt(x, z, 1);
    if (b) return this.nearestWalkable(b, 3, 60);
    if (toward) {
      const d = Math.hypot(toward.x - x, toward.z - z) || 1;
      pos.x += ((toward.x - x) / d) * 2;
      pos.z += ((toward.z - z) / d) * 2;
    }
    return { x: pos.x, z: pos.z };
  }

  // ------------------------------------------------------------------------------------------------ passport
  setupPassport() {
    const items = [];
    for (const it of PASSPORT) {
      const r = this.resolveTarget(it.target);
      if (!r) continue;
      const pos = r.at();
      items.push({ ...it, pos: pos ? { x: pos.x, z: pos.z } : null, points: r.points, test: r.test });
    }
    // the famous alumni wandering campus: meet them to stamp them in (no map marker: finding them is the game)
    for (const a of ALUMNI) {
      if (!this.alumni.people.some((q) => q.id === a.id)) continue;
      items.push({ id: a.id, kind: 'alum', creator: !!a.creator, title: `You met ${a.name}`, name: a.name, note: a.note, home: a.home, code: a.code, description: a.description, pos: null, test: (p) => this.alumni.near(a.id, p) });
    }
    this.passport = { items, stamps: this.save.stamps };
    for (const a of this.alumni.people) this.alumni.setMet(a.id, !!this.passport.stamps[a.id]);
  }

  stampCount() {
    return this.passport.items.filter((i) => this.passport.stamps[i.id]).length;
  }

  passportMarkers() {
    return this.passport.items.filter((i) => i.pos).map((i) => ({ x: i.pos.x, z: i.pos.z, got: !!this.passport.stamps[i.id] }));
  }

  checkStamps() {
    const p = this.player.pos;
    for (const it of this.passport.items) {
      if (this.passport.stamps[it.id] || !it.test) continue;
      if (it.test(p)) {
        this.passport.stamps[it.id] = Date.now();
        this.save.stamps = this.passport.stamps;
        writeSave(this.save);
        const n = this.stampCount();
        this.hud.stampMoment(it, n, this.passport.items.length);
        if (it.kind === 'alum') this.alumni.setMet(it.id, true), this.missions?.event('meet'), this.others.announce('alum', it.id);
        this.hud.setPassport(n, this.passport.items.length);
        break;
      }
    }
  }

  showOnMap(item) {
    this.closePanels();
    this.openMap();
    if (item.pos) this.mapView.focusPoint({ x: item.pos.x, z: item.pos.z, name: item.title, blurb: item.description });
  }

  // ------------------------------------------------------------------------------------------------ search & travel
  searchIndex() {
    if (this._index) return this._index;
    const out = [];
    for (const b of this.world.named) {
      const info = this.buildingInfo(b);
      out.push({ name: info.title, code: info.code, building: b, text: `${info.title} ${b.name} ${info.code || ''}`.toLowerCase() });
    }
    const seen = new Set();
    for (const p of this.world.data.pois) {
      const key = p.n + Math.round(p.x / 50) + Math.round(p.z / 50);
      if (seen.has(key)) continue;
      seen.add(key);
      out.push({ name: p.n, x: p.x, z: p.z, blurb: PLACES[p.n] || null, text: p.n.toLowerCase() });
    }
    for (const pl of this.world.places) {
      if (!pl.n || pl.a < 400) continue;
      const [x, z] = flatCentroid(pl.o);
      out.push({ name: pl.n, x, z, blurb: AREAS[pl.n] || null, text: pl.n.toLowerCase() });
    }
    out.sort((a, b) => (a.building ? 0 : 1) - (b.building ? 0 : 1));
    return (this._index = out);
  }

  /** Start dancing (in the crowd at the concert), or, already dancing, switch to the next move. Walking off stops it. */
  dance() {
    const p = this.player;
    if (p.dancing) return void (p.dancing.style = (p.dancing.style + 1) % DANCES);
    if (p.mode !== 'walk') return;
    p.dancing = { style: Math.floor(Math.random() * DANCES) };
    this.hideInfo();
    this.others.since = 1;
    if (!this.dancedOnce) {
      this.dancedOnce = true;
      this.others.announce('dance');
      this.hud.toast(`Press E to switch up your moves. Move to stop.`, 4200);
    }
    this.checkStamps();
  }

  async teleport(x, z, heading) {
    this.player.dancing = null;
    this.missions?.onTeleport();
    this.fade.style.opacity = '1';
    await new Promise((r) => setTimeout(r, 260));
    this.leaveInterior(false);
    this.player.place(x, z, heading ?? this.player.heading);
    this.rig.snapBehind(this.player.heading);
    this.rig.smoothTarget.set(0, 0, 0);
    this.world.update(0, this.player.pos, this.camera.position);
    this.fade.style.opacity = '0';
  }

  /** Stand next to a friend (or go into the building they're in). */
  async goToFriend(r) {
    const p = this.player, w = this.world, q = { x: r.to.x, z: r.to.z };
    this.hud.setAnnouncement(null);
    this.hud.toast(`You’re with ${r.name}. ${this.touch ? 'Tap the map' : 'Press M for the map'} if you lose each other.`, 5000);
    if (r.inside) return this.enter(r.inside);
    if (Math.hypot(q.x - p.pos.x, q.z - p.pos.z) < 8) return;
    for (let k = 0; k < 12; k++) {
      const a = (k * Math.PI) / 6, x = q.x + Math.sin(a) * 2.2, z = q.z + Math.cos(a) * 2.2;
      if (!w.buildingAt(x, z, 0.6)) return this.teleport(x, z, Math.atan2(q.x - x, q.z - z));
    }
  }

  /** "Play with a friend": a room of our own, and its link to send. Resolves to 'shared', 'copied' or 'manual'. */
  async inviteFriend() {
    const o = this.others;
    if (!o.private) o.setRoom(true);
    if (this.touch && navigator.share) {
      try {
        await navigator.share({ title: 'McMaster Simulator', text: 'Come walk around campus with me', url: o.link });
        return 'shared';
      } catch {
        return 'manual'; // they closed it
      }
    }
    try {
      await navigator.clipboard.writeText(o.link);
      return 'copied';
    } catch {
      return 'manual';
    }
  }

  goTo(b) {
    const p = this.nearestWalkable(b, 3, 60);
    this.closePanels();
    this.teleport(p.x, p.z, Math.atan2(b.cx - p.x, b.cz - p.z));
    this.hud.toast(`You’re at ${this.buildingInfo(b).title}`);
  }

  goToPoint(x, z) {
    this.closePanels();
    const pos = new THREE.Vector3(x, 0, z);
    const b = this.world.buildingAt(x, z);
    if (b) this.world.ejectFrom(b, pos, 1.2);
    this.teleport(pos.x, pos.z);
  }

  // ------------------------------------------------------------------------------------------------ states
  play() {
    if (!this.save.look) return this.openCard({ first: true });
    this.startPlaying();
  }

  startPlaying() {
    this.state = 'play';
    this.title.hide();
    this.hud.show(true);
    this.rig.mode = 'third';
    this.rig.dist = 6.5;
    this.rig.pitch = 0.22;
    this.rig.snapBehind(this.player.heading);
    this.player.char.setVisible(true);
    this.others.start();
    countPlay().then((st) => st && this.showStats(st));
    this.input.enabled = true;
    this.keysShownAt = performance.now();
    this.hud.setKeysVisible(!this.touch);
    this.touch?.show(true);
    this.canvas.focus();
    this.joinCard();
  }

  /**
   * The card on joining: if people are studying in a library, who and where (once everyone in the room has been heard
   * from); otherwise what's new. Offline, what's new straight away; in a room with a friend, nothing.
   */
  joinCard() {
    if (this.others.private || this.announced) return;
    if (!this.others.net) return this.showAnnouncement();
    const t0 = performance.now();
    let heard = 0;
    const check = () => {
      if (this.state === 'title' || this.announced) return;
      const now = performance.now();
      if (this.others.online && !heard) heard = now;
      // (presence comes in once a second: give it a few seconds after connecting, and don't wait forever)
      if ((!heard || now - heard < 3500) && now - t0 < 12000) return setTimeout(check, 500);
      if (this.lockInPing()) return;
      this.showAnnouncement();
      // (a slow relay: if people studying turn up while the what's-new card is still open, swap it for them)
      let n = 15;
      const late = () => this.state !== 'title' && !this.hud.news.classList.contains('off') && !this.lockInPing() && --n > 0 && setTimeout(late, 2000);
      setTimeout(late, 2000);
    };
    setTimeout(check, 1500);
  }

  /** People are studying in one of the libraries: say who and where, with a way there. False if nobody is. */
  lockInPing() {
    const by = {};
    for (const r of this.others.remote.values()) if (this.interiors[r.inside]?.lib) (by[r.inside] ||= []).push(r);
    const code = Object.keys(by).sort((a, b) => by[b].length - by[a].length)[0];
    if (!code || this.inside) return false;
    this.announced = true;
    const others = Object.keys(by).filter((c) => c !== code).map((c) => `${by[c].length} in ${this.interiors[c].short}`);
    const list = by[code], it = this.interiors[code], d = it.door, n = list.length;
    const focusing = list.filter((r) => r.study?.kind === 'focus').length;
    const close = () => (this.hud.setAnnouncement(null), this.canvas.focus());
    this.hud.setAnnouncement({
      head: 'Lock in',
      title: n === 1 ? `${list[0].name} is studying in ${it.short} rn` : `${n} mans are studying in ${it.short} rn`,
      text: `${n === 1 ? 'They’re' : 'Everyone’s'} locking in${focusing ? ` (${focusing === n ? (n === 1 ? 'focus timer on' : 'focus timers on') : `${focusing} with a focus timer on`})` : ''}. You should too.`,
      how: `${others.length ? `Also ${others.join(' and ')}. ` : ''}Grab a seat next to them, press E, and start a focus timer. You can join theirs.`,
      go: 'Take me there',
      onGo: () => {
        close();
        this.enter(code);
      },
      onGuide: () => {
        close();
        this.missions.guide = { x: d.x + d.nx * 1.5, z: d.z + d.nz * 1.5, text: `Walk to the doors of ${it.name}` };
        this.hud.toast(`Follow the gold beam to ${it.name}`, 4000);
      },
      onClose: close,
    });
    return true;
  }

  /** What's new, once each time someone joins, with a way to get there. */
  showAnnouncement() {
    const a = ANNOUNCEMENT, d = a?.at === 'concert' ? this.concert.spot : this.interiors[a?.into]?.door;
    const where = a?.at === 'concert' ? 'BSB Field' : this.interiors[a?.into]?.name;
    if (!a || this.announced || this.others.private) return; // (with a friend: straight to it)
    this.announced = true;
    const close = () => (this.hud.setAnnouncement(null), this.canvas.focus());
    if (!d) return this.hud.setAnnouncement({ ...a, onGo: () => (close(), this.toTitle()), onClose: close });
    this.hud.setAnnouncement({
      ...a,
      how: this.touch ? a.howTouch : a.how,
      onGo: () => {
        close();
        if (a.into) this.enter(a.into);
        else this.teleport(d.x + d.nx * 2.2, d.z + d.nz * 2.2, Math.atan2(-d.nx, -d.nz));
      },
      onGuide: () => {
        close();
        this.missions.guide = { x: d.x + d.nx * 1.5, z: d.z + d.nz * 1.5, text: a.at ? `Walk to ${where}` : `Walk to the doors of ${where}` };
        this.hud.toast(`Follow the gold beam to ${where}`, 4000);
      },
      onClose: close,
    });
  }

  /** The real all-time player count, on the title screen and in the top bar. */
  showStats(st) {
    this.title.setStats(st);
    this.hud.setTotal(st);
    if (Number.isFinite(st.found)) (this.missions.foundToday = st.found), this.missions.renderChallenge();
  }

  toTitle() {
    this.closePanels(true);
    this.leaveInterior();
    this.state = 'title';
    this.hud.show(false);
    this.touch?.show(false);
    this.title.show();
    this.title.ready(!!this.save.look);
    this.player.char.setVisible(false);
    const uh = this.world.named.find((b) => b.name === 'University Hall') || this.world.named[0];
    this.rig.startTitle(new THREE.Vector3(uh.cx, uh.base, uh.cz));
  }

  openMap() {
    if (this.state === 'title') return;
    this.closePanels(true);
    this.state = 'map';
    this.input.enabled = false;
    this.mapView.show(this.player.pos);
  }
  closeMap() {
    this.closePanels();
  }

  openPassport() {
    if (this.state === 'title') return;
    this.closePanels(true);
    this.state = 'passport';
    this.input.enabled = false;
    this.passportView.show();
  }

  openMissions() {
    if (this.state === 'title') return;
    this.closePanels(true);
    this.state = 'missions';
    this.input.enabled = false;
    this.missionsView.show();
  }

  openSettings() {
    const from = this.state;
    this.closePanels(true);
    this.settingsFrom = from === 'title' || from === 'loading' ? 'title' : 'play';
    this.state = 'settings';
    this.input.enabled = false;
    this.menus.showSettings();
  }

  openCard({ first = false } = {}) {
    this.closePanels(true);
    this.cardFrom = first ? 'play-after' : this.state === 'title' ? 'title' : 'play';
    this.state = 'card';
    this.input.enabled = false;
    this.title.hide();
    this.hud.show(false);
    this.rig.mode = 'portrait';
    this.player.mode = 'walk';
    this.card.show(this.save.look || DEFAULT_LOOK, { first });
  }

  previewLook(look) {
    this.player.char.setLook(look);
  }

  closeCard(saveIt, look) {
    if (saveIt) {
      this.save.look = look;
      writeSave(this.save);
      this.player.char.setLook(look);
      this.passportView.render?.();
    } else this.player.char.setLook(this.save.look || DEFAULT_LOOK);
    this.card.hide();
    const from = this.cardFrom;
    this.state = 'play';
    if (from === 'title') this.toTitle();
    else {
      this.startPlaying();
      if (from === 'play-after') this.hud.toast(`Welcome to McMaster, ${look.name.split(' ')[0]}. Find all ${this.passport.items.length} passport stamps.`, 5000);
    }
  }

  pause() {
    this.state = 'pause';
    this.input.enabled = false;
    this.menus.showPause();
  }

  /** Close whatever is open and go back to playing (or the title). */
  closePanels(silent = false) {
    this.mapView?.hide();
    this.passportView?.hide();
    this.missionsView?.hide();
    this.menus?.hidePause();
    this.menus?.hideSettings();
    this.hideInfo();
    if (silent) return;
    if (this.state === 'settings' && this.settingsFrom === 'title') {
      this.state = 'title';
      return;
    }
    if (this.state === 'card') return;
    if (this.state !== 'title' && this.state !== 'loading') {
      this.state = 'play';
      this.input.enabled = true;
      this.rig.mode = this.rig.mode === 'first' ? 'first' : 'third';
      this.canvas.focus();
    }
  }

  // ------------------------------------------------------------------------------------------------ settings
  setSetting(k, v) {
    this.save.settings[k] = v;
    writeSave(this.save);
    this.applySettings();
  }

  /**
   * The daylight hours for a season, [first, last] on the clock: from when the sun is properly up to when it gets low.
   * There is no night any more (players didn't like the dark): the evening's golden light rolls straight over to morning.
   */
  dayWindow(season = this.save.settings.season) {
    const W = (this._dayWin ||= {});
    if (W[season]) return W[season];
    const v = new THREE.Vector3(), low = Math.sin((5 * Math.PI) / 180), off = season === 2 ? 1 : 0;
    let a = null, b = null;
    for (let h = 3; h < 23; h += 0.05) if (sunDirection(h + off, SEASON_DAY[season], v).y >= low) (a ??= h), (b = h);
    return (W[season] = [a ?? 8, b ?? 17]);
  }

  setHours(hh) {
    const [a, b] = this.dayWindow();
    this.hours = clamp(((hh % 24) + 24) % 24, a, b);
  }

  applySettings() {
    const s = this.save.settings;
    this.input.sensitivity = s.sensitivity;
    this.input.invertY = s.invertY;
    if (U.uSeason.value !== s.season) {
      U.uSeason.value = s.season;
      this.world.trees.setSeason(s.season);
      this.world.gardens?.setSeason(s.season);
    }
    this.sky.day = SEASON_DAY[s.season];
    const q = s.quality;
    const dpr = devicePixelRatio || 1;
    this.autoQuality = q === 'auto';
    const pr = q === 'low' ? Math.min(dpr, 1) * 0.7 : q === 'medium' ? Math.min(dpr, 1) : q === 'high' ? Math.min(dpr, 2) : Math.min(dpr, 1.25);
    this.pixelRatio = pr;
    this.resize();
    this.sky.sun.castShadow = q !== 'low';
    this.post.enabled = q !== 'low';
    U.uWinDetail.value = q === 'low' ? 0 : 1;
    this.post.setMSAA(q === 'high');
    for (const it of Object.values(this.interiors)) it.room?.setQuality(q);
    const size = q === 'high' ? 4096 : 2048;
    if (this.sky.sun.shadow.mapSize.x !== size) {
      this.sky.sun.shadow.mapSize.set(size, size);
      this.sky.sun.shadow.map?.dispose();
      this.sky.sun.shadow.map = null;
    }
    this.hud?.labels.classList.toggle('hidden', !s.labels);
  }

  // ------------------------------------------------------------------------------------------------ info cards & interaction
  showInfo({ code, title, blurb, meta, anchor }) {
    this.infoAnchor = anchor;
    put(this.infoEl,
      h('button', { class: 'close-x', 'aria-label': 'Close', onclick: () => this.hideInfo() }, '×'),
      h('div', { class: 'hd' }, code ? h('div', { class: 'code' }, code) : null, h('h3', {}, title)),
      meta ? h('div', { class: 'meta' }, meta) : null,
      h('p', {}, blurb || 'No write-up for this one yet. It’s on the map, though: press M to see what’s around it.'),
    );
    this.infoEl.classList.remove('hidden');
  }

  hideInfo() {
    this.infoEl?.classList.add('hidden');
    this.infoAnchor = null;
  }

  findInteraction() {
    const p = this.player.pos, w = this.world;
    let best = null, bd = Infinity;
    const consider = (d, it) => {
      if (d < bd) (bd = d), (best = it);
    };
    if (this.inside) {
      // seats, the way out (and nothing at all during a focus timer or at a lab bench: the card has the buttons)
      if (this.lab.station) return null;
      if (this.player.mode === 'sit') return this.study.focusing ? null : { type: 'stand', text: 'Stand up' };
      return this.inside.interaction(p);
    }
    if (this.player.mode === 'sit') return { type: 'stand', text: 'Stand up' };
    // DJ Migz's set on BSB Field: read about it at the front, dance anywhere in the crowd
    const C = this.concert;
    if (this.player.dancing) return { type: 'dance', text: 'Switch up your moves' };
    if (C.nearStage(p)) consider(-0.6, { type: 'info', text: 'Read about DJ Migz', info: { title: 'DJ Migz', meta: 'Live on BSB Field', blurb: 'DJ Migz has the decks on BSB Field. Get in the crowd and press E to dance, and press it again to switch up your moves. Everyone dances to the same beat, so you’ll be in time with whoever’s next to you.', anchor: C.anchor } });
    else if (this.player.mode === 'walk' && C.inCrowd(p)) consider(-0.5, { type: 'dance', text: 'Dance' });
    for (const [into, { door: d, name }] of Object.entries(this.interiors)) {
      if (d && this.player.mode !== 'swim' && Math.hypot(d.x + d.nx * 0.8 - p.x, d.z + d.nz * 0.8 - p.z) < 3.4) consider(-1, { type: 'enter', into, text: `Go inside ${name}` });
    }
    if (this.player.mode !== 'swim') {
      for (const b of w.props.benches) {
        const d = Math.hypot(b.x - p.x, b.z - p.z);
        if (d < 1.9) consider(d - 1.2, { type: 'bench', bench: b, text: 'Sit on the bench' });
      }
      for (const s of w.props.shares) {
        const d = Math.hypot(s.x - p.x, s.z - p.z);
        if (d < 4) consider(d - 1, { type: 'share', text: this.player.mode === 'bike' ? 'Dock your Bike Share bike' : 'Take a Hamilton Bike Share bike' });
      }
    }
    for (const a of w.props.art) {
      const d = Math.hypot(a.x - p.x, a.z - p.z);
      if (d < 7) consider(d - 0.5, { type: 'info', text: `Look at ${a.name}`, info: { title: a.name, blurb: PLACES[a.name] || 'A piece of public art, marked on OpenStreetMap.', anchor: a } });
    }
    for (const q of w.data.pois) {
      const d = Math.hypot(q.x - p.x, q.z - p.z);
      if (d < 9) consider(d + 0.5, { type: 'info', text: `Read about ${q.n}`, info: { title: q.n, blurb: PLACES[q.n] || null, meta: poiMeta(q), anchor: q } });
    }
    const b = w.buildingAt(p.x, p.z, 6); // same lookup as the location plate
    if (b && b.name) {
      const info = this.buildingInfo(b);
      consider(5, { type: 'info', text: `Read about ${info.title}`, info: { code: info.code, title: info.title, blurb: info.blurb, meta: info.built ? `Opened ${info.built}` : null, anchor: { x: b.cx, z: b.cz, r: Math.sqrt(b.area) * 0.75 + 25 } } });
    }
    return best;
  }

  interact() {
    const it = this.interaction;
    if (!it) return;
    if (it.type === 'bench') this.player.sit(it.bench);
    else if (it.type === 'stand') {
      if (this.study.seat) this.study.stand();
      else this.player.stand();
    } else if (it.type === 'enter') this.enter(it.into);
    else if (it.type === 'dance') this.dance();
    else if (it.type === 'leave') this.exitBuilding();
    else if (it.type === 'coat') this.lab.rack();
    else if (it.type === 'station') this.lab.work(it.station);
    else if (it.type === 'seat') this.inside.study ? this.study.sit(it.seat) : this.player.sitAt(it.seat);
    else if (it.type === 'share') {
      this.player.toggleBike();
    } else if (it.type === 'info') {
      if (!this.infoEl.classList.contains('hidden') && this.infoAnchor === it.info.anchor) this.hideInfo();
      else this.showInfo(it.info);
    }
  }

  // ------------------------------------------------------------------------------------------------ frame
  frame() {
    const now = performance.now();
    // with a focus timer running the game is only company: draw at half speed and keep the laptop cool
    const easy = !!this.study?.focusing && this.state === 'play';
    if (easy && now - this.lastT < 30) return;
    const dt = Math.min(0.05, (now - this.lastT) / 1000);
    this.lastT = now;
    U.uTime.value += dt;
    const s = this.save.settings;
    const inp = this.input;

    if (this.state === 'play' || this.state === 'title') this.hours = (this.hours + (dt * s.timeSpeed) / 60) % 24;
    const [dawn, dusk] = this.dayWindow();
    if (this.hours < dawn || this.hours > dusk) this.hours = dawn; // no night: on to the next morning

    // keys
    if (inp.hit('Escape')) {
      if (this.state === 'play') {
        if (!this.infoEl.classList.contains('hidden')) this.hideInfo();
        else this.pause();
      } else if (this.state === 'card') this.closeCard(false);
      else if (this.state === 'title') {
        /* nothing */
      } else this.closePanels();
    }
    if (this.state === 'title' && inp.hit('Enter')) this.play();
    if (this.state === 'play') {
      if (inp.hit('KeyM')) this.openMap();
      else if (inp.hit('KeyJ')) this.openPassport();
      else if (inp.hit('KeyC') && !this.study.seat && !this.lab.station) this.openCard();
      else if (inp.hit('KeyQ')) this.openMissions();
      if (inp.hit('KeyR')) this.missions.retry();
      if (inp.hit('KeyB') && !this.inside) {
        this.player.toggleBike();
      }
      if (inp.hit('KeyE')) this.interact();
      if (inp.hit('Enter') || inp.hit('Slash')) {
        inp.down.clear();
        if (document.pointerLockElement) document.exitPointerLock();
        this.hud.openChat((t) => {
          this.others.say(t);
          if (this.others.positions().length) this.missions.event('meet');
        });
      }
      if (inp.hit('KeyG')) this.others.toggleTag();
      if (inp.hit('KeyY')) this.missions.acceptInvite();
      if (inp.hit('KeyV')) {
        this.rig.mode = this.rig.mode === 'first' ? 'third' : 'first';
        if (this.rig.mode === 'third') this.rig.dist = Math.max(this.rig.dist, 4);
      }
      if (inp.hit('KeyH')) {
        this.keysHidden = !this.keysHidden;
        this.hud.setKeysVisible(!this.keysHidden);
      }
    } else if ((this.state === 'map' && inp.hit('KeyM')) || (this.state === 'passport' && inp.hit('KeyJ')) || (this.state === 'missions' && inp.hit('KeyQ'))) this.closePanels();

    // simulation
    const p = this.player;
    if (this.state === 'play') {
      p.update(dt, inp, this.rig.yaw);
      this.rig.update(dt, inp, p);
      this.lab.camera(this.camera);
      this.missions.update(dt);
    } else if (this.state === 'card') {
      inp.enabled = true;
      const l = inp.takeLook();
      inp.enabled = false;
      p.heading -= l.dx * 0.012;
      p.sync();
      p.char.animate(dt, { speed: 0, mode: 'walk' });
      this.rig.update(dt, inp, p);
    } else {
      if (this.state !== 'title') p.char.animate(dt, p.dancing ? { mode: 'dance', style: p.dancing.style, beat: beatClock() } : { speed: 0, mode: p.mode === 'sit' ? 'sit' : p.mode === 'bike' ? 'bike' : 'walk', study: p.studyPose, lab: p.working });
      inp.takeLook();
      inp.takeWheel();
      this.rig.update(dt, inp, p);
      if (this.state !== 'title') this.lab.camera(this.camera);
    }

    const focus = this.state === 'title' ? this.rig.fly.center : p.pos;
    const inside = this.inside;
    this.study.update();
    this.lab.update(dt);
    if (!inside) {
      this.world.update(dt, focus, this.camera.position);
      this.life.update(dt, p, U.uNight.value, this.camera, this.hours);
      this.alumni.update(dt, p, this.camera);
      this.concert.update(dt, this.camera, p);
    }
    this.others.update(dt);
    this.snowballs.update(dt);
    this.sky.day = SEASON_DAY[s.season];
    this.sky.update(s.season === 2 ? this.hours + 1 : this.hours, this.camera, focus);

    if (this.state === 'play' || this.state === 'map' || this.state === 'passport' || this.state === 'missions' || this.state === 'pause' || this.state === 'settings') this.updateHud(dt);

    if (inside?.code === 'm') {
      // what's in everyone's flasks
      const L = this.lab, mine = L.run || L.result, work = L.station && mine ? [{ station: L.station.i, vol: mine.vol, pink: mine.pink }] : [];
      for (const r of this.others.remote.values()) if (r.inside === 'm' && r.lab?.phase) work.push(r.lab);
      inside.update(dt, work);
      this.renderer.toneMappingExposure = 1;
    } else if (inside) {
      // everyone at a desk with a focus timer on gets a laptop in front of them
      const studying = this.study.focusing ? [this.study.seat] : [];
      for (const r of this.others.remote.values()) {
        const s = r.inside === inside.code && r.mode === 'sit' && r.study?.kind === 'focus' && inside.seats[r.study.seat];
        if (s && Math.hypot(r.to.x - s.wx, r.to.z - s.wz) < 0.6) studying.push(s);
      }
      inside.update(dt, studying);
      this.renderer.toneMappingExposure = 1;
    }
    this.post.render(inside ? inside.scene : this.scene, this.camera);
    if (this.autoQuality && !easy) this.adaptQuality(dt);
    inp.endFrame();
  }

  updateHud(dt) {
    const T = this.timers, p = this.player, w = this.world;
    this.hud.setTime(this.hours, U.uNight.value > 0.5);
    if (this.state === 'play') {
      if (!this.keysHidden && this.keysShownAt && performance.now() - this.keysShownAt > 25000) {
        this.keysHidden = true;
        this.hud.setKeysVisible(false);
      }
      if ((T.where -= dt) < 0) {
        T.where = 0.4;
        let d = w.describe(p.pos.x, p.pos.z);
        if (d.kind === 'building' && d.ref) {
          const info = this.buildingInfo(d.ref);
          d = { ...d, title: info.title, sub: info.code || '' };
        }
        if (p.mode === 'swim') d = { title: 'Cootes Paradise', sub: '', kind: 'water', note: 'Swimming. Probably not recommended.' };
        if (this.inside) d = { ...d, title: this.inside.name, note: this.inside.where || this.inside.whereAt(p.pos) };
        this.hud.setWhere(d);
      }
      if ((T.interact -= dt) < 0) {
        T.interact = 0.15;
        this.interaction = this.findInteraction();
        this.hud.setPrompt(this.interaction?.text);
        if (this.infoAnchor && Math.hypot(this.infoAnchor.x - p.pos.x, this.infoAnchor.z - p.pos.z) > (this.infoAnchor.r || 30)) this.hideInfo();
      }
      if ((T.stamps -= dt) < 0) {
        T.stamps = 0.4;
        this.checkStamps();
      }
      if ((T.people = (T.people ?? 0) - dt) < 0) {
        T.people = 1;
        this.hud.setPeople(this.others.people, this.others.full);
      }
      if ((T.save -= dt) < 0) {
        T.save = 10;
        this.save.hours = this.hours;
        writeSave(this.save);
      }
    } else this.hud.setPrompt(null);
    this.hud.drawMinimap(this.minimapBitmap, w.bounds, p.pos.x, p.pos.z, this.rig.yaw, 1, this.passportMarkers().filter((m) => !m.got), this.others.positions(), this.missions.goal());
    this.studyPanel.update(dt);
    this.labPanel.update(dt);
    if (this.save.settings.labels && this.state === 'play' && !this.inside) {
      if ((T.labels -= dt) < 0) {
        T.labels = 0.25;
        this.labelItems = this.computeLabels();
      }
      this.hud.updateLabels(this.camera, this.labelItems);
    } else this.hud.updateLabels(this.camera, []);
  }

  computeLabels() {
    const cam = this.camera.position, w = this.world;
    const list = [];
    for (const b of w.named) {
      const d = Math.hypot(b.cx - cam.x, b.cz - cam.z);
      if (d > 190 || d < 6) continue;
      list.push({ b, d });
    }
    list.sort((a, b) => a.d - b.d);
    const out = [];
    for (const { b, d } of list.slice(0, 12)) {
      const anchor = new THREE.Vector3(b.cx, b.top + 2.5, b.cz);
      const clear = w.rayClear(cam, anchor, 0, b);
      if (clear < 0.999) continue;
      const info = this.buildingInfo(b);
      out.push({ key: b.index, x: b.cx, y: b.top + 2.5, z: b.cz, name: info.title, code: info.code, dist: d, alpha: clamp(1 - (d - 120) / 70, 0, 1) });
      if (out.length >= 7) break;
    }
    return out;
  }

  /** Auto quality: lower the render scale only after sustained slow frames, and win it back when there's headroom. */
  adaptQuality(dt) {
    this.qa = this.qa || { t: 0, n: 0, slow: 0, warm: 6, bad: 0 };
    const q = this.qa;
    if (this.state !== 'play') return;
    if (q.warm > 0) return void (q.warm -= dt); // shaders compiling, trees streaming in
    q.n++;
    q.t += dt;
    if (dt > 1 / 36) q.slow++;
    if (q.t < 2.5) return;
    const slowShare = q.slow / q.n;
    q.t = q.n = q.slow = 0;
    const max = Math.min(devicePixelRatio || 1, 1.25), min = 0.75;
    let pr = this.pixelRatio;
    if (slowShare > 0.5) {
      if (++q.bad >= 2) (pr = Math.max(min, pr - 0.1)), (q.bad = 0);
    } else {
      q.bad = 0;
      if (slowShare < 0.05 && pr < max) pr = Math.min(max, pr + 0.05);
    }
    if (pr !== this.pixelRatio) {
      this.pixelRatio = pr;
      this.resize();
    }
  }
}

function poiMeta(q) {
  const k = { cafe: 'Café', restaurant: 'Restaurant', fast_food: 'Fast food', food_court: 'Food court', bar: 'Bar', pub: 'Pub', library: 'Library', pharmacy: 'Pharmacy', cinema: 'Cinema', theatre: 'Theatre', shop: 'Shop', ice_cream: 'Ice cream', bank: 'Bank', bus_station: 'Bus terminal', fitness_centre: 'Fitness centre', sports_centre: 'Sports centre', viewpoint: 'Viewpoint', artwork: 'Artwork', clinic: 'Clinic', dentist: 'Dentist', community_centre: 'Community centre' }[q.k];
  return [k, q.cu ? q.cu.split(';').slice(0, 2).join(', ').replace(/_/g, ' ') : null].filter(Boolean).join(', ') || null;
}
