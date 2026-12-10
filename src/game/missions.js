import * as THREE from 'three';
import { DAILY_BUILDINGS, DAILY_POOL, DAILY_SPOTS, HUNTS, RACES, STORY } from '../data/missions.js';
import { writeSave } from './save.js';
import { countFound } from './stats.js';

const RUN = 8.8, BIKE = 16;
// group races: how long others get to join before the 3-2-1, and how long results stay up
const LOBBY = 10, BOARD_SECS = 45;
// after you ignore a race invite, no more for this long (seconds); half that if you just let one run out
const SNOOZE = 600;
const KEY = /^[a-z0-9]{6,12}$/;
const ordinal = (n) => n + (n % 10 === 1 && n % 100 !== 11 ? 'st' : n % 10 === 2 && n % 100 !== 12 ? 'nd' : n % 10 === 3 && n % 100 !== 13 ? 'rd' : 'th');

/** Story missions, races, scavenger hunts and the daily three. One story/race/hunt is active at a time; dailies always count. */
export class Missions {
  constructor(game) {
    this.game = game;
    this.tgCache = new WeakMap();
    const s = game.save;
    s.missions = { done: {}, best: {}, hunts: {}, daily: null, streak: 0, lastDaily: null, ...(s.missions || {}) };
    this.data = s.missions;
    for (const t of this.data.daily?.tasks || []) delete t._tg; // left in saves by an older version
    this.active = null;
    this.last = null; // what R retries
    this.group = new THREE.Group();
    game.scene.add(this.group);
    this.beacon = makeBeacon();
    this.beacon.visible = false;
    this.group.add(this.beacon);
    this.huntGroup = new THREE.Group();
    this.group.add(this.huntGroup);
    this.lastPos = null;
    this.dailyT = 0;

    // resolve everything against the map once, and drop what isn't on it
    this.story = STORY.filter((m) => m.steps.every((st) => game.resolveTarget(st.target)));
    this.races = RACES.map((r) => {
      const from = game.resolveTarget(r.from), to = game.resolveTarget(r.to);
      if (!from || !to) return null;
      const a = from.at(), b = to.at();
      const d = Math.hypot(a.x - b.x, a.z - b.z);
      const gold = Math.round(d / (r.bike ? BIKE : RUN) * 1.3 + 4);
      return { ...r, fromT: from, toT: to, dist: d, medals: [gold, Math.round(gold * 1.25), Math.round(gold * 1.6)] };
    }).filter(Boolean);
    this.hunts = HUNTS.map((hn) => ({ ...hn, spots: this.huntSpots(hn) })).filter((hn) => hn.spots.length >= 3);
    this.ensureDaily();
    this.setupChallenge();
  }

  // ------------------------------------------------------------------------------------------------ daily challenge
  /**
   * Today's challenge: one Golden Duck hidden on a footpath near a building, the same spot for everyone (picked from the
   * date). No map marker: the banner at the top says which building it's near and how warm you are.
   */
  setupChallenge() {
    const key = today(), w = this.game.world;
    if (this.challenge?.date === key) return;
    if (this.challenge) this.group.remove(this.challenge.mesh);
    if (this.data.challenge?.date !== key) this.data.challenge = { date: key, found: false };
    const rnd = mulberry32(hash('golden-duck:' + key));
    const names = [...new Set([...DAILY_BUILDINGS, ...HUNTS.flatMap((hn) => hn.near)])];
    const blds = names.map((n) => w.named.find((b) => b.name === n)).filter(Boolean).map((b) => [rnd(), b]).sort((x, y) => x[0] - y[0]).map((x) => x[1]);
    const pts = [];
    for (const r of w.data.roads) if (r.c <= 1) for (let i = 0; i < r.p.length; i += 2) pts.push([r.p[i], r.p[i + 1]]);
    let spot = null, bld = null;
    for (const b of blds) {
      const reach = 18 + Math.sqrt(b.area) * 0.6;
      const near = pts.filter(([x, z]) => Math.hypot(x - b.cx, z - b.cz) < reach);
      for (let tries = 0; tries < 40 && near.length && !spot; tries++) {
        const [x, z] = near[Math.floor(rnd() * near.length)];
        if (!w.buildingAt(x, z, 1.5) && w.waterDepth(x, z) <= 0.05) (spot = { x, z }), (bld = b);
      }
      if (spot) break;
    }
    if (!spot) return void (this.challenge = null);
    const mesh = makeItem('gold', 0);
    const y = w.groundHeight(spot.x, spot.z);
    mesh.position.set(spot.x, y, spot.z);
    mesh.visible = !this.data.challenge.found;
    this.group.add(mesh);
    this.challenge = { date: key, x: spot.x, z: spot.z, y, mesh, near: this.game.buildingInfo(bld).title, t: 0 };
    this.renderChallenge();
  }

  renderChallenge() {
    const c = this.challenge, g = this.game;
    if (!c) return g.hud.setChallenge(null);
    const found = this.data.challenge.found, n = this.foundToday;
    const others = n > 1 ? `${n - 1} other Marauder${n > 2 ? 's' : ''} found it too` : null;
    if (found) {
      g.title?.setChallenge('You found today’s Golden Duck', 'A new one hides somewhere else tomorrow');
      return g.hud.setChallenge({ done: true, text: 'You found today’s Golden Duck', sub: others ? `${others}. New one tomorrow.` : 'A new one hides tomorrow.' });
    }
    const p = g.player.pos, d = Math.hypot(c.x - p.x, c.z - p.z);
    const warm = d < 25 ? 'Right here somewhere!' : d < 60 ? 'Very warm' : d < 130 ? 'Warm' : d < 300 ? 'Getting warmer' : 'Cold';
    g.hud.setChallenge({ text: `Find the Golden Duck hidden near ${c.near}`, sub: g.state === 'title' ? 'Same spot for everyone today' : `${warm} · about ${Math.max(10, Math.round(d / 10) * 10)} m`, hot: d < 60 });
    g.title?.setChallenge(`Find the Golden Duck hidden near ${c.near}`, n > 0 ? `${n} found it so far today` : 'Same spot for everyone today');
  }

  updateChallenge(dt) {
    if (this.challenge?.date !== today()) this.setupChallenge();
    const c = this.challenge, g = this.game;
    if (!c) return;
    if (c.mesh.visible) {
      c.mesh.rotation.y += dt * 1.6;
      c.mesh.position.y = c.y + 0.2 + Math.sin(performance.now() / 380) * 0.14;
    }
    if (!this.data.challenge.found && g.state === 'play') {
      const p = g.player.pos;
      if (Math.hypot(c.x - p.x, c.z - p.z) < 2.6 && Math.abs(c.y - p.y) < 3) return this.foundChallenge();
    }
    if ((c.t -= dt) < 0) (c.t = 0.5), this.renderChallenge();
  }

  async foundChallenge() {
    const g = this.game;
    this.data.challenge.found = true;
    this.data.challenge.at = Date.now();
    writeSave(g.save);
    this.challenge.mesh.visible = false;
    g.others?.announce('challenge');
    g.hud.bigMoment({ code: 'QUACK', label: 'DAILY CHALLENGE', title: 'You found the Golden Duck', text: 'A new one hides somewhere else on campus tomorrow.', ink: '#b8860b' });
    this.renderChallenge();
    const st = await countFound();
    if (st?.found) (this.foundToday = st.found), this.renderChallenge();
  }

  // ------------------------------------------------------------------------------------------------ starting & stopping
  startStory(id) {
    const m = this.story.find((x) => x.id === id);
    if (!m) return;
    this.stop(true);
    this.active = { kind: 'story', m, step: -1 };
    this.last = { kind: 'story', id };
    this.nextStep();
    this.game.hud.toast(`Mission: ${m.title}`, 3200);
  }

  nextStep() {
    const a = this.active, g = this.game;
    a.step++;
    const st = a.m.steps[a.step];
    a.target = g.resolveTarget(st.target);
    a.t = 0;
    a.hold = 0;
    a.limit = null;
    if (st.time) {
      const at = a.target.at(g.player.pos), p = g.player.pos;
      a.limit = st.time === 'auto' ? Math.round(Math.hypot(at.x - p.x, at.z - p.z) / RUN * 1.7 + 14) : st.time;
    }
    this.renderTracker();
  }

  /**
   * Start a race. With other players online it's a group race: they get an invite and LOBBY seconds to join, then everyone
   * gets the same 3-2-1. `join` is set when we're joining someone else's race from their invite.
   */
  async startRace(id, join = null) {
    const r = this.races.find((x) => x.id === id);
    if (!r) return;
    const g = this.game;
    this.stop(true);
    this.invite = null;
    g.hud.setInvite(null);
    this.last = { kind: 'race', id };
    const a = r.fromT.at(), b = r.toT.at();
    const start = g.walkableNear(a.x, a.z, b);
    if (join) {
      // line up beside the others, not on top of them
      const d = Math.hypot(b.x - start.x, b.z - start.z) || 1, side = (Math.random() < 0.5 ? -1 : 1) * (1 + Math.random() * 1.5);
      const sx = start.x + ((b.z - start.z) / d) * side, sz = start.z - ((b.x - start.x) / d) * side;
      if (!g.world.buildingAt(sx, sz, 0.6) && g.world.waterDepth(sx, sz) <= 0) (start.x = sx), (start.z = sz);
    }
    this.teleporting = true;
    g.closePanels();
    if (g.player.mode === 'sit') g.player.mode = 'walk';
    await g.teleport(start.x, start.z, Math.atan2(b.x - start.x, b.z - start.z));
    this.teleporting = false;
    if (r.bike && g.player.mode !== 'bike') g.player.toggleBike();
    if (!r.bike && g.player.mode === 'bike') g.player.toggleBike();
    const me = g.player.char.look.name, others = g.others;
    let group = null;
    if (join) group = { key: join.key, racers: new Map([[join.host, { name: join.hostName, t: null }], ['me', { name: me, t: null }]]) };
    else if (others?.people > 1) group = { key: Math.random().toString(36).slice(2, 10).padEnd(8, '0'), host: true, racers: new Map([['me', { name: me, t: null }]]) };
    const goAt = join ? join.goAt : performance.now() + ((group ? LOBBY : 0) + 3) * 1000;
    this.active = { kind: 'race', r, target: r.toT, phase: 'count', goAt, t: 0, start, group, openT: 0 };
    if (join) others.sendRace({ rc: 'join', k: group.key });
    this.board = group ? { group, r, until: Infinity } : null;
    this.renderBoard();
    this.renderTracker();
  }

  // ------------------------------------------------------------------------------------------------ group races
  /** A race message from another player (through Multiplayer). */
  onRaceMsg(from, name, m) {
    if (typeof m.k !== 'string' || !KEY.test(m.k)) return;
    const g = this.game, now = performance.now(), B = this.board;
    if (m.rc === 'open') {
      const r = this.races.find((x) => x.id === m.i), w = Number(m.w);
      if (!r || !(w > 0 && w <= LOBBY + 3) || g.state === 'title') return;
      // the host re-sends `open` every 2 s: keep the one invite we already showed up to date, never pop a second one
      if (this.invite?.key !== m.k && !this.wantsInvite(m.k)) return;
      this.invite = { key: m.k, raceId: r.id, title: r.title, bike: !!r.bike, host: from, hostName: name, goAt: now + w * 1000 };
      this.renderInvite();
      return;
    }
    if (!B || B.group.key !== m.k) return;
    const racer = B.group.racers.get(from) || { name, t: null };
    B.group.racers.set(from, racer);
    if (m.rc === 'fin') {
      const t = Number(m.t);
      if (Number.isFinite(t) && t > 0 && t < 3600 && racer.t == null) racer.t = t;
    } else if (m.rc === 'dnf') racer.out = true;
    else if (m.rc === 'join' && this.active?.group === B.group && this.active.phase === 'count') g.hud.toast(`${name} joined the race`);
    this.renderBoard();
  }

  /** Y: join the race you were just invited to. */
  acceptInvite() {
    const v = this.invite;
    if (!v || performance.now() > v.goAt - 1500) return;
    this.startRace(v.raceId, { key: v.key, host: v.host, hostName: v.hostName, goAt: v.goAt });
  }

  /**
   * Should a new race invite show up? Not when invites are muted, not for a while after you ignored one, not when you're
   * busy (on a mission, playing tag, in a menu), and never twice for the same race.
   */
  wantsInvite(key) {
    const g = this.game, now = performance.now();
    if (this.data.noInvites || now < (this.snoozeUntil || 0)) return false;
    if (this.active || g.others?.tag?.on || g.state !== 'play') return false;
    if ((this.seenInvites ||= new Set()).has(key)) return false;
    this.seenInvites.add(key);
    return true;
  }

  /** Ignore (or let it run out): no more invites for a while. */
  ignoreInvite(snooze = SNOOZE) {
    if (this.invite && snooze) this.snoozeUntil = performance.now() + snooze * 1000;
    this.invite = null;
    this.game.hud.setInvite(null);
  }

  /** Turn race invites off (or back on, from the Races tab). Saved. */
  muteInvites(off = true) {
    this.data.noInvites = off;
    writeSave(this.game.save);
    this.ignoreInvite(0);
    if (off) this.game.hud.toast('Race invites off. Turn them back on in Missions → Races.', 3500);
  }

  renderInvite() {
    const v = this.invite, g = this.game;
    if (!v) return g.hud.setInvite(null);
    const left = Math.ceil((v.goAt - 1500 - performance.now()) / 1000);
    if (this.active?.kind === 'race') return this.ignoreInvite(0);
    if (left <= 0) return this.ignoreInvite(SNOOZE / 2);
    g.hud.setInvite({
      text: `${v.hostName} started a race: ${v.title}`,
      sub: `${v.bike ? 'Bike race. ' : ''}Join in the next ${left} s`,
      onJoin: () => this.acceptInvite(),
      onIgnore: () => this.ignoreInvite(),
      onMute: () => this.muteInvites(),
    });
  }

  /** The results board for a group race: finishers in order, then whoever's still running. */
  renderBoard() {
    const B = this.board, g = this.game;
    if (!B || performance.now() > B.until) {
      this.board = null;
      return g.hud.setRaceBoard(null);
    }
    const all = [...B.group.racers.values()];
    const done = all.filter((x) => x.t != null).sort((x, y) => x.t - y.t);
    const rows = [
      ...done.map((x, i) => ({ pos: i < 3 ? ['🥇', '🥈', '🥉'][i] : ordinal(i + 1), name: x.name, time: fmt(x.t), me: x === B.group.racers.get('me') })),
      ...all.filter((x) => x.t == null).map((x) => ({ pos: '', name: x.name, time: x.out ? 'out' : '…', me: x === B.group.racers.get('me') })),
    ];
    g.hud.setRaceBoard({ title: B.r.title, rows, foot: all.length > 1 ? `${all.length} racing` : 'Waiting for others to join…' });
  }

  startHunt(id) {
    const hn = this.hunts.find((x) => x.id === id);
    if (!hn) return;
    this.stop(true);
    const found = this.data.hunts[id] || [];
    if (found.length >= hn.spots.length) this.data.hunts[id] = []; // finished before: hunt again
    this.active = { kind: 'hunt', hn };
    this.last = { kind: 'hunt', id };
    this.buildHunt(hn);
    this.game.hud.toast(`${hn.title}: ${hn.blurb}`, 4200);
    this.renderTracker();
  }

  retry() {
    const l = this.last;
    if (!l || this.active?.kind === 'race') return;
    if (l.kind === 'story') this.startStory(l.id);
    else if (l.kind === 'race') this.startRace(l.id);
    else if (l.kind === 'hunt' && this.active?.kind !== 'hunt') this.startHunt(l.id);
  }

  stop(silent = false) {
    if (!this.active) return;
    const a = this.active;
    if (a.kind === 'race' && a.group && !a.finished) {
      this.game.others?.sendRace({ rc: 'dnf', k: a.group.key });
      const me = a.group.racers.get('me');
      if (me) me.out = true;
      if (this.board) this.board.until = performance.now() + 8000;
      this.renderBoard();
    }
    if (!silent && this.active.kind !== 'hunt') this.game.hud.toast(`Stopped: ${this.title()}`);
    this.active = null;
    this.huntGroup.clear();
    this.beacon.visible = false;
    this.game.hud.setCountdown(null);
    this.renderTracker();
  }

  fail(why) {
    this.game.hud.toast(`${why} Press R to try again.`, 4200);
    this.stop(true);
  }

  /** Fast travel during a race or a timed step doesn't count. */
  onTeleport() {
    const a = this.active;
    if (!a || this.teleporting) return;
    if (a.kind === 'race') this.fail('Fast travel ended the race.');
    else if (a.kind === 'story' && a.limit) this.fail('No fast travel on the clock.');
  }

  title() {
    const a = this.active;
    return a ? (a.m || a.r || a.hn).title : '';
  }

  // ------------------------------------------------------------------------------------------------ per frame
  update(dt) {
    const g = this.game, p = g.player.pos, a = this.active;
    this.trackDaily(dt);
    this.updateChallenge(dt);
    if ((this.uiT = (this.uiT || 0) - dt) < 0) {
      this.uiT = 0.25;
      if (this.invite) this.renderInvite();
      if (this.board && performance.now() > this.board.until) this.renderBoard();
    }
    if (!a && !this.guide) return;
    // the beacon over the current goal
    const goal = this.goal();
    this.beacon.visible = !!goal;
    if (goal) {
      this.beacon.position.set(goal.x, g.world.groundHeight(goal.x, goal.z) - 1, goal.z);
      this.beacon.material.opacity = 0.7 + Math.sin(performance.now() / 300) * 0.12;
    }
    if (!a) return this.renderTracker();

    if (a.kind === 'story') {
      const st = a.m.steps[a.step];
      a.t += dt;
      if (a.limit && a.t > a.limit) return this.fail('Out of time.');
      const okMode = !st.need || (st.need === 'bike' ? g.player.mode === 'bike' : g.player.mode !== 'bike');
      if (a.target.test(p) && okMode) {
        if (st.hold && (a.hold += dt) < st.hold) return this.renderTracker();
        if (a.step + 1 < a.m.steps.length) {
          g.hud.toast(`Done: ${st.text}`);
          this.nextStep();
        } else this.complete();
      } else if ((a.tick = (a.tick || 0) - dt) < 0) (a.tick = 0.25), this.renderTracker();
    } else if (a.kind === 'race') {
      // (the race clock is wall time, so a slow frame rate doesn't make anyone faster in a group race)
      const now = performance.now(), left = (a.goAt - now) / 1000;
      if (a.phase === 'count') {
        if (Math.hypot(p.x - a.start.x, p.z - a.start.z) > 1.2) {
          g.player.place(a.start.x, a.start.z, g.player.heading);
          if (!a.group) a.goAt = now + 3000; // solo: start the count again; together: the clock is everyone's
          g.hud.toast('False start! Wait for GO.');
        }
        // hosting: keep inviting while the lobby is open (late arrivals, lost messages)
        if (a.group?.host && left > 3 && (a.openT -= dt) <= 0) {
          a.openT = 2;
          g.others?.sendRace({ rc: 'open', i: a.r.id, k: a.group.key, w: +left.toFixed(2) });
        }
        g.hud.setCountdown(left > 3 ? null : left > 0 ? String(Math.ceil(left)) : 'GO!');
        if (left > 3 && (a.tick = (a.tick || 0) - dt) < 0) (a.tick = 0.25), this.renderTracker();
        if (left <= 0) a.phase = 'run';
        return;
      }
      a.t = -left;
      if (a.t > 0.8 && !a.goCleared) (a.goCleared = true), g.hud.setCountdown(null);
      if (!a.r.bike && g.player.mode === 'bike') return this.fail('No bikes in a foot race.');
      if (a.target.test(p)) return this.finishRace();
      if ((a.tick = (a.tick || 0) - dt) < 0) (a.tick = 0.1), this.renderTracker();
    } else if (a.kind === 'hunt') {
      const found = this.data.hunts[a.hn.id] || (this.data.hunts[a.hn.id] = []);
      for (const it of a.items) {
        if (it.found) {
          if (it.mesh.scale.x > 0.01) it.mesh.scale.multiplyScalar(Math.max(0, 1 - dt * 6)), (it.mesh.position.y += dt * 3);
          continue;
        }
        it.mesh.rotation.y += dt * 1.4;
        it.mesh.position.y = it.y + 0.15 + Math.sin(performance.now() / 400 + it.i) * 0.12;
        if (Math.hypot(it.x - p.x, it.z - p.z) < 2.4 && Math.abs(it.y - p.y) < 3) {
          it.found = true;
          found.push(it.i);
          writeSave(g.save);
          const n = found.length, total = a.hn.spots.length;
          if (n >= total) return this.complete();
          g.hud.toast(`Found ${it.name}! ${n} of ${total}`);
        }
      }
      if ((a.tick = (a.tick || 0) - dt) < 0) (a.tick = 0.5), this.renderTracker();
    }
  }

  complete() {
    const g = this.game, a = this.active;
    const what = a.m || a.hn;
    this.data.done[what.id] = Date.now();
    writeSave(g.save);
    g.others?.announce(a.m ? 'story' : 'hunt', what.id);
    g.hud.bigMoment({ code: what.code || 'FOUND', label: 'MISSION COMPLETE', title: what.title, text: a.m ? a.m.done : `All ${a.hn.spots.length} found. Nice eyes.` });
    this.stop(true);
  }

  finishRace() {
    const g = this.game, a = this.active, r = a.r, t = a.t;
    a.finished = true;
    let place = null;
    if (a.group) {
      const racers = [...a.group.racers.values()];
      place = 1 + racers.filter((x) => x.t != null && x.t < t).length;
      a.group.racers.get('me').t = t;
      g.others?.sendRace({ rc: 'fin', k: a.group.key, t: Math.round(t * 100) / 100 });
      if (place === 1 && racers.length > 1) g.others?.announce('racewin', r.id, String(racers.length - 1));
      if (this.board) this.board.until = performance.now() + BOARD_SECS * 1000;
      this.renderBoard();
    }
    const prev = this.data.best[r.id];
    const medal = t <= r.medals[0] ? 'Gold' : t <= r.medals[1] ? 'Silver' : t <= r.medals[2] ? 'Bronze' : null;
    if (!prev || t < prev) this.data.best[r.id] = Math.round(t * 100) / 100;
    writeSave(g.save);
    if (medal && !(a.group && a.group.racers.size > 1)) g.others?.announce('race', r.id, medal);
    const pb = prev && t < prev ? ` New best (was ${fmt(prev)}).` : prev ? ` Your best is ${fmt(prev)}.` : '';
    const n = a.group?.racers.size || 1;
    g.hud.bigMoment({ code: fmt(t), label: n > 1 ? `${ordinal(place).toUpperCase()} OF ${n}` + (medal ? ` · ${medal.toUpperCase()} TIME` : '') : medal ? `${medal.toUpperCase()} MEDAL` : 'FINISHED', title: r.title, text: (medal ? `${medal}!` : `No medal this time: bronze is ${fmt(r.medals[2])}.`) + pb + ' R to race again.', ink: medal === 'Gold' ? '#b8860b' : medal === 'Silver' ? '#6b7a86' : medal === 'Bronze' ? '#8a5a2b' : null });
    this.stop(true);
  }

  /** Where the arrow and beacon point: the current step's target, nearest copy of it. */
  goal() {
    const a = this.active;
    if (!a && this.guide) return this.guide; // just showing the way somewhere (the "what's new" card)
    if (!a || a.kind === 'hunt' || !a.target) return null;
    return a.target.at(this.game.player.pos);
  }

  endGuide() {
    if (!this.guide) return;
    this.guide = null;
    if (this.active) return;
    this.beacon.visible = false;
    this.game.hud.setTracker(null);
  }

  renderTracker() {
    const g = this.game, a = this.active, p = g.player.pos;
    const dist = (q) => (q ? `${Math.max(0, Math.round(Math.hypot(q.x - p.x, q.z - p.z) / 5) * 5)} m` : '');
    if (!a) return g.hud.setTracker(this.guide ? { head: 'On your way', text: 'Walk to Thode Library’s doors', sub: dist(this.guide) } : null);
    if (a.kind === 'story') {
      const st = a.m.steps[a.step];
      const left = a.limit ? Math.max(0, a.limit - a.t) : null;
      g.hud.setTracker({ head: `Mission · ${a.m.title}`, text: st.text, sub: `Step ${a.step + 1} of ${a.m.steps.length} · ${dist(this.goal())}`, clock: left != null ? fmt(left) : null, hot: left != null && left < 10 });
    } else if (a.kind === 'race') {
      const lobby = a.phase === 'count' ? (a.goAt - performance.now()) / 1000 - 3 : 0;
      g.hud.setTracker({ head: `Race · ${a.r.title}`, text: lobby > 0 ? `Waiting for others to join… ${Math.ceil(lobby)} s` : a.phase === 'count' ? 'Get ready…' : `Get to the finish: ${dist(this.goal())}`, sub: `Gold ${fmt(a.r.medals[0])} · Silver ${fmt(a.r.medals[1])} · Bronze ${fmt(a.r.medals[2])}`, clock: fmt(a.t), hot: a.t > a.r.medals[2] });
    } else {
      const left = a.items.filter((it) => !it.found);
      let nd = Infinity;
      for (const it of left) nd = Math.min(nd, Math.hypot(it.x - p.x, it.z - p.z));
      const n = a.items.length - left.length;
      g.hud.setTracker({ head: `Hunt · ${a.hn.title}`, text: `${n} of ${a.items.length} found`, sub: left.length ? `Nearest one: about ${nd < 30 ? 'right here' : Math.round(nd / 10) * 10 + ' m'}` : '', clock: null });
    }
  }

  // ------------------------------------------------------------------------------------------------ hunts
  /** Spots on footpaths near the hunt's buildings, picked the same way every time. */
  huntSpots(hn) {
    const w = this.game.world, rnd = mulberry32(hn.seed * 7919 + 13);
    const blds = hn.near.map((n) => w.named.find((b) => b.name === n)).filter(Boolean);
    const pts = [];
    for (const r of w.data.roads) if (r.c <= 1) for (let i = 0; i < r.p.length; i += 2) pts.push([r.p[i], r.p[i + 1]]);
    const out = [], spread = hn.spread || 60;
    const order = blds.map((b) => [rnd(), b]).sort((x, y) => x[0] - y[0]).map((x) => x[1]);
    for (let k = 0; out.length < hn.count && k < order.length * 3; k++) {
      const b = order[k % order.length];
      const near = pts.filter(([x, z]) => Math.hypot(x - b.cx, z - b.cz) < spread + Math.sqrt(b.area) * 0.5);
      for (let tries = 0; tries < 30 && near.length; tries++) {
        const [x, z] = near[Math.floor(rnd() * near.length)];
        if (w.buildingAt(x, z, 1.5) || w.waterDepth(x, z) > 0.05) continue;
        if (out.some((q) => Math.hypot(q.x - x, q.z - z) < (hn.spread ? 22 : 60))) continue;
        out.push({ x, z });
        break;
      }
    }
    return out;
  }

  buildHunt(hn) {
    const w = this.game.world, found = new Set(this.data.hunts[hn.id] || []);
    this.huntGroup.clear();
    this.active.items = hn.spots.map((s, i) => {
      const y = w.groundHeight(s.x, s.z);
      const name = hn.names ? hn.names[i % hn.names.length] : hn.item === 'flag' ? 'a Marauder flag' : 'a rubber duck';
      const mesh = makeItem(hn.item, i);
      mesh.position.set(s.x, y, s.z);
      const done = found.has(i);
      if (done) mesh.scale.setScalar(0);
      this.huntGroup.add(mesh);
      return { i, x: s.x, z: s.z, y, name, mesh, found: done };
    });
  }

  // ------------------------------------------------------------------------------------------------ daily
  ensureDaily() {
    const key = today();
    if (this.data.daily?.date === key) {
      // an older version could pick a food spot inside a building: swap any that aren't done for an outdoor spot
      for (const t of this.data.daily.tasks) if (t.kind === 'eat') Object.assign(t, t.done ? { kind: 'spot', name: t.name } : { kind: 'spot', name: this.spotNames()[hash(key + t.name) % this.spotNames().length], prog: 0 });
      return;
    }
    const g = this.game, rnd = mulberry32(hash(key));
    const pick = (arr) => arr[Math.floor(rnd() * arr.length)];
    const kinds = DAILY_POOL.map((x) => [rnd(), x]).sort((x, y) => x[0] - y[0]).map((x) => x[1]);
    const tasks = [];
    for (const k of kinds) {
      if (tasks.length >= 3) break;
      let name = null;
      if (k.kind === 'visit') name = pick(DAILY_BUILDINGS.filter((n) => g.world.named.some((b) => b.name === n)));
      else if (k.kind === 'spot') name = pick(this.spotNames());
      else if (k.kind === 'art') name = pick(g.world.props.art.map((a) => a.name).filter(Boolean));
      if (['visit', 'spot', 'art'].includes(k.kind) && !name) continue;
      tasks.push({ kind: k.kind, name, amount: k.amount || 1, prog: 0, done: false });
    }
    this.data.daily = { date: key, tasks, all: false };
    writeSave(g.save);
  }

  /** The outdoor daily spots that are actually on the map. */
  spotNames() {
    return (this._spots ||= DAILY_SPOTS.filter((n) => this.game.world.places.some((p) => p.n.startsWith(n))));
  }

  dailyText(t) {
    const k = DAILY_POOL.find((x) => x.kind === t.kind);
    const g = this.game;
    return k.text(t.kind === 'visit' ? g.buildingInfo(g.world.named.find((b) => b.name === t.name) || { name: t.name }).title : t.name);
  }

  dailyTarget(t) {
    if (t.kind === 'visit') return this.game.resolveTarget({ building: t.name });
    if (t.kind === 'spot') return this.game.resolveTarget({ place: t.name });
    if (t.kind === 'art') return this.game.resolveTarget({ art: t.name, r: 12 });
    return null;
  }

  /** Events from the rest of the game: 'meet' (an alum, or chat with someone online). */
  event(kind) {
    for (const t of this.data.daily?.tasks || []) if (t.kind === kind && !t.done) this.progress(t, 1);
  }

  progress(t, add) {
    t.prog = Math.min(t.amount, t.prog + add);
    if (t.prog < t.amount || t.done) return;
    t.done = true;
    const d = this.data.daily;
    this.game.hud.toast(`Daily done: ${this.dailyText(t)}`);
    if (!d.all && d.tasks.every((x) => x.done)) {
      d.all = true;
      const y = new Date();
      y.setDate(y.getDate() - 1);
      this.data.streak = this.data.lastDaily === today(y) ? (this.data.streak || 0) + 1 : 1;
      this.data.lastDaily = d.date;
      this.game.others?.announce('daily');
      this.game.hud.bigMoment({ code: `${this.data.streak}`, label: 'DAY STREAK', title: 'Daily missions done', text: this.data.streak > 1 ? `${this.data.streak} days in a row. New ones tomorrow.` : 'All three done. New ones tomorrow.' });
    }
    writeSave(this.game.save);
  }

  trackDaily(dt) {
    const g = this.game, pl = g.player, p = pl.pos;
    if (this.data.daily?.date !== today()) this.ensureDaily();
    const tasks = this.data.daily.tasks;
    // distance walked or biked (a jump of more than a few metres is a teleport, not a stride)
    if (this.lastPos) {
      const d = Math.hypot(p.x - this.lastPos.x, p.z - this.lastPos.z);
      if (d < 3) for (const t of tasks) if (!t.done && ((t.kind === 'walk' && pl.mode === 'walk') || (t.kind === 'bike' && pl.mode === 'bike'))) t.prog = Math.min(t.amount, t.prog + d), t.prog >= t.amount && this.progress(t, 0);
    }
    this.lastPos = { x: p.x, z: p.z };
    for (const t of tasks) if (!t.done && t.kind === 'sit' && pl.mode === 'sit') this.progress(t, dt);
    if ((this.dailyT -= dt) > 0) return;
    this.dailyT = 0.5;
    for (const t of tasks) {
      if (t.done || !['visit', 'spot', 'art'].includes(t.kind)) continue;
      // (cached off the task: tasks are saved as JSON, and a saved target would come back as a plain {})
      let tg = this.tgCache.get(t);
      if (tg === undefined) this.tgCache.set(t, (tg = this.dailyTarget(t)));
      if (tg?.test(p)) this.progress(t, 1);
    }
  }
}

// ------------------------------------------------------------------------------------------------ helpers
export function fmt(t) {
  t = Math.max(0, t);
  const m = Math.floor(t / 60), s = t - m * 60;
  return t < 60 ? s.toFixed(1) + 's' : `${m}:${String(Math.floor(s)).padStart(2, '0')}`;
}

function today(d = new Date()) {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

function hash(s) {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619);
  return h >>> 0;
}

function mulberry32(a) {
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** A tall gold light column over the goal, fading out upwards. */
function makeBeacon() {
  const geo = new THREE.CylinderGeometry(1.3, 1.3, 90, 20, 8, true);
  geo.translate(0, 45, 0);
  const pos = geo.attributes.position, col = new Float32Array(pos.count * 4);
  for (let i = 0; i < pos.count; i++) {
    const y = pos.getY(i) / 90;
    col.set([1, 0.6, 0.06, Math.pow(1 - y, 0.9)], i * 4);
  }
  geo.setAttribute('color', new THREE.BufferAttribute(col, 4));
  const mat = new THREE.MeshBasicMaterial({ vertexColors: true, transparent: true, depthWrite: false, side: THREE.DoubleSide, fog: false, toneMapped: false });
  const m = new THREE.Mesh(geo, mat);
  m.renderOrder = 5;
  m.frustumCulled = false;
  // a brighter core down the middle
  const core = new THREE.Mesh(geo.clone().scale(0.35, 1, 0.35), new THREE.MeshBasicMaterial({ vertexColors: true, transparent: true, depthWrite: false, fog: false, toneMapped: false, color: 0xffe9b0 }));
  core.renderOrder = 6;
  core.frustumCulled = false;
  m.add(core);
  return m;
}

const LOST_COLORS = [0xf4f4f2, 0x7a003c, 0x3d8bfd, 0x2e3338, 0x1f3b70, 0x2f6b4f];

/** Hunt items: a Marauder flag, a lost thing, or a rubber duck, each on a glowing ring so it reads at a distance. */
function makeItem(kind, i) {
  const g = new THREE.Group();
  const std = (c, e = 0) => new THREE.MeshStandardMaterial({ color: c, roughness: 0.55, emissive: c, emissiveIntensity: e });
  const ring = new THREE.Mesh(new THREE.TorusGeometry(0.75, 0.05, 6, 32), new THREE.MeshBasicMaterial({ color: 0xfdbf57, transparent: true, opacity: 0.85 }));
  ring.rotation.x = Math.PI / 2;
  ring.position.y = 0.05 - 0.15;
  g.add(ring);
  if (kind === 'flag') {
    const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.03, 2.3, 6), std(0xcfcfcf));
    pole.position.y = 1.15;
    const cloth = new THREE.Mesh(new THREE.BoxGeometry(0.95, 0.6, 0.03), std(0x7a003c, 0.25));
    cloth.position.set(0.5, 1.95, 0);
    const stripe = new THREE.Mesh(new THREE.BoxGeometry(0.95, 0.14, 0.04), std(0xfdbf57, 0.35));
    stripe.position.set(0.5, 1.95, 0);
    g.add(pole, cloth, stripe);
  } else if (kind === 'duck' || kind === 'gold') {
    const gold = kind === 'gold';
    if (gold) g.scale.setScalar(1.5), (ring.material.opacity = 1);
    const mat = (c, e) => (gold ? new THREE.MeshStandardMaterial({ color: c === 0xff7a1a ? 0xc2571a : 0xffc93c, roughness: 0.25, metalness: 0.8, emissive: 0xb8860b, emissiveIntensity: 0.35 }) : std(c, e));
    const body = new THREE.Mesh(new THREE.SphereGeometry(0.32, 14, 10), mat(0xffd21f, 0.2));
    body.scale.set(1.25, 0.85, 1);
    body.position.y = 0.3;
    const head = new THREE.Mesh(new THREE.SphereGeometry(0.19, 12, 9), mat(0xffd21f, 0.2));
    head.position.set(0.25, 0.65, 0);
    const beak = new THREE.Mesh(new THREE.ConeGeometry(0.07, 0.18, 8), mat(0xff7a1a));
    beak.rotation.z = -Math.PI / 2;
    beak.position.set(0.47, 0.62, 0);
    g.add(body, head, beak);
  } else {
    const c = LOST_COLORS[i % LOST_COLORS.length];
    const box = new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.32, 0.36), std(c, 0.15));
    box.position.y = 0.5;
    const tag = new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.04, 0.37), std(0xfdbf57, 0.3));
    tag.position.y = 0.68;
    g.add(box, tag);
  }
  g.traverse((o) => o.isMesh && (o.castShadow = true));
  return g;
}
