import * as THREE from 'three';
import { beatClock, CLOTH, Character, DANCES, DEFAULT_LOOK, HAIR_STYLES, SKIN, TOPS } from '../player/character.js';
import { clamp, damp, dampAngle } from '../util/math.js';
import { ALUMNI } from '../data/alumni.js';
import { HUNTS, RACES, STORY } from '../data/missions.js';

/** What other players just did, as one line ("Sam just finished Welcome Week"). Null for anything we don't recognise. */
function activityText(name, m) {
  const id = typeof m.i === 'string' ? m.i : '';
  if (m.a === 'story') {
    const s = STORY.find((x) => x.id === id);
    return s && `${name} just finished ${s.title}`;
  }
  if (m.a === 'hunt') {
    const s = HUNTS.find((x) => x.id === id);
    return s && `${name} just finished the ${s.title} hunt`;
  }
  if (m.a === 'race') {
    const s = RACES.find((x) => x.id === id), medal = ['Gold', 'Silver', 'Bronze'].includes(m.x) ? m.x : null;
    return s && medal && `${name} won ${medal.toLowerCase()} in ${s.title}`;
  }
  if (m.a === 'alum') {
    const s = ALUMNI.find((x) => x.id === id);
    return s && `${name} just met ${s.name}`;
  }
  if (m.a === 'racewin') {
    const s = RACES.find((x) => x.id === id), n = Number(m.x);
    return s && Number.isInteger(n) && n >= 1 && n <= 30 && `${name} won ${s.title}, beating ${n} other${n > 1 ? 's' : ''}`;
  }
  if (m.a === 'study') {
    const n = Number(m.x);
    const where = { t: 'Thode', l: 'Mills', h: 'the Health Sciences Library' }[id] || 'Thode'; // (older games don't say)
    return Number.isInteger(n) && n >= 5 && n <= 180 && `${name} started a ${n}-minute focus session in ${where}`;
  }
  if (m.a === 'lab') return m.x === '12' ? `${name} got a perfect 12 in the MDCL lab` : m.x === 'boom' && `${name} blew up a titration in MDCL. There is pink foam everywhere`;
  if (m.a === 'dance') return `${name} is dancing at DJ Migz’s set on BSB Field`;
  if (m.a === 'challenge') return `${name} found today’s Golden Duck`;
  if (m.a === 'daily') return `${name} finished today’s daily missions`;
  return null;
}

/**
 * Other people on the same campus. Every player sends where they are (and what they look like) a few times a second
 * through a free public MQTT relay over a WebSocket, and draws everyone else it hears from. No server of our own: a
 * room is just a topic. Anything that arrives is untrusted (the relay is public), so it is checked field by field.
 * Open the game with ?room=<name> for a private room; ?online=0 to play alone.
 */
const BROKERS = ['wss://broker.hivemq.com:8884/mqtt', 'wss://test.mosquitto.org:8081/mqtt'];
const PREFIX = 'mcmaster-sim-fan/v1';
const SEND_HZ = 8, IDLE_HZ = 1, LOOK_EVERY = 3, TIMEOUT = 10, MAX_REMOTE = 30;
const MODES = new Set(['walk', 'bike', 'swim', 'sit', 'air', 'dance']);
const HEX = /^#[0-9a-f]{6}$/i;
const CODE = 'abcdefghjkmnpqrstuvwxyz23456789'; // room names: nothing that looks like something else

/** The room this tab made, if any (kept through a reload). Pass one to set it. */
function hosting(room) {
  try {
    if (room != null) sessionStorage.setItem('mcsim-host', room);
    return sessionStorage.getItem('mcsim-host') || '';
  } catch {
    return '';
  }
}

// ------------------------------------------------------------------------------------------------ minimal MQTT 3.1.1
const enc = new TextEncoder(), dec = new TextDecoder();
const str = (s) => {
  const b = enc.encode(s);
  return [b.length >> 8, b.length & 255, ...b];
};
const packet = (type, body) => {
  const len = [];
  let n = body.length;
  do {
    let d = n % 128;
    n = Math.floor(n / 128);
    if (n > 0) d |= 128;
    len.push(d);
  } while (n > 0);
  return new Uint8Array([type, ...len, ...body]);
};

class Mqtt {
  constructor(clientId, onMessage, onState) {
    this.clientId = clientId;
    this.onMessage = onMessage;
    this.onState = onState;
    this.subs = [];
    this.broker = 0;
    this.buf = new Uint8Array(0);
    this.ready = false;
    this.closed = false;
    this.retry = 1;
    this.connect();
  }

  connect() {
    if (this.closed) return;
    let ws;
    try {
      ws = new WebSocket(BROKERS[this.broker % BROKERS.length], 'mqtt');
    } catch {
      this.broker++;
      return this.again();
    }
    ws.binaryType = 'arraybuffer';
    this.ws = ws;
    ws.onopen = () => {
      // CONNECT: clean session, keep-alive 30 s
      ws.send(packet(0x10, [...str('MQTT'), 4, 0x02, 0, 30, ...str(this.clientId)]));
    };
    ws.onmessage = (e) => this.feed(new Uint8Array(e.data));
    ws.onclose = () => {
      // a dropped connection goes back to the first relay, where everyone else is; one that never opened tries the next
      this.broker = this.ready ? 0 : this.broker + 1;
      this.ready = false;
      clearInterval(this.ping);
      this.onState?.(false);
      this.again();
    };
    ws.onerror = () => {};
  }

  again() {
    if (this.closed) return;
    setTimeout(() => this.connect(), Math.min(15, this.retry) * 1000);
    this.retry *= 2;
  }

  feed(chunk) {
    const b = new Uint8Array(this.buf.length + chunk.length);
    b.set(this.buf);
    b.set(chunk, this.buf.length);
    let p = 0;
    for (;;) {
      if (b.length - p < 2) break;
      let len = 0, mul = 1, q = p + 1, byte;
      do {
        if (q >= b.length) return void (this.buf = b.slice(p));
        byte = b[q++];
        len += (byte & 127) * mul;
        mul *= 128;
      } while (byte & 128);
      if (q + len > b.length) break;
      this.handle(b[p], b.subarray(q, q + len));
      p = q + len;
    }
    this.buf = b.slice(p);
  }

  handle(head, body) {
    const type = head >> 4;
    if (type === 2) {
      // CONNACK
      if (body[1] !== 0) return this.ws.close();
      this.ready = true;
      this.retry = 1;
      this.ping = setInterval(() => this.ws.readyState === 1 && this.ws.send(new Uint8Array([0xc0, 0])), 20000);
      this.subs.forEach((t, i) => this.ws.send(packet(0x82, [0, i + 1, ...str(t), 0])));
      this.onState?.(true);
    } else if (type === 3) {
      // PUBLISH (QoS 0 only: we never subscribe higher)
      const tl = (body[0] << 8) | body[1];
      const topic = dec.decode(body.subarray(2, 2 + tl));
      const qos = (head >> 1) & 3;
      const payload = body.subarray(2 + tl + (qos ? 2 : 0));
      this.onMessage(topic, payload);
    }
  }

  subscribe(topic) {
    this.subs.push(topic);
    if (this.ready) this.ws.send(packet(0x82, [0, this.subs.length, ...str(topic), 0]));
  }

  publish(topic, text) {
    if (!this.ready || this.ws.readyState !== 1 || this.ws.bufferedAmount > 64000) return;
    this.ws.send(packet(0x30, [...str(topic), ...enc.encode(text)]));
  }

  close() {
    this.closed = true;
    clearInterval(this.ping);
    try {
      if (this.ws?.readyState === 1) this.ws.send(new Uint8Array([0xe0, 0]));
      this.ws?.close();
    } catch {}
  }
}

// ------------------------------------------------------------------------------------------------ validation
const num = (v, lo, hi) => (typeof v === 'number' && Number.isFinite(v) ? clamp(v, lo, hi) : null);
const pick = (v, list, d) => (list.includes(v) ? v : d);
const colour = (v, d) => (typeof v === 'string' && HEX.test(v) ? v : d);
const cleanName = (v) => (typeof v === 'string' ? v.replace(/[\u0000-\u001f\u007f-\u009f]/g, '').trim().slice(0, 24) : '') || 'Student';

function cleanLook(l) {
  if (!l || typeof l !== 'object') return null;
  const D = DEFAULT_LOOK;
  return {
    ...D,
    name: cleanName(l.name),
    skin: Number.isInteger(l.skin) ? clamp(l.skin, 0, SKIN.length - 1) : D.skin,
    hair: pick(l.hair, HAIR_STYLES, D.hair),
    hairCol: Number.isInteger(l.hairCol) ? clamp(l.hairCol, 0, 9) : D.hairCol,
    top: pick(l.top, TOPS, D.top),
    topCol: colour(l.topCol, D.topCol),
    pants: colour(l.pants, D.pants),
    shoes: colour(l.shoes, D.shoes),
    backpack: !!l.backpack,
    backpackCol: colour(l.backpackCol, D.backpackCol),
    glasses: !!l.glasses,
    toque: !!l.toque,
    toqueCol: colour(l.toqueCol, D.toqueCol),
    headphones: !!l.headphones,
  };
}
const lookKey = (l) => JSON.stringify(l);

// ------------------------------------------------------------------------------------------------ name tags, bubbles
const TAG_STYLE = { plain: ['rgba(122, 0, 60, 0.88)', '#fff'], game: ['rgba(253, 191, 87, 0.95)', '#24000f'], it: ['rgba(224, 51, 47, 0.95)', '#fff'], study: ['rgba(24, 84, 70, 0.94)', '#fff'] };
function nameTag(text, style = 'plain') {
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 64;
  const g = c.getContext('2d');
  const label = style === 'it' ? `IT · ${text}` : text;
  g.font = '600 30px "Barlow Condensed", "Barlow", sans-serif';
  const w = Math.min(244, g.measureText(label).width + 28);
  g.fillStyle = TAG_STYLE[style][0];
  g.beginPath();
  g.roundRect((256 - w) / 2, 10, w, 44, 12);
  g.fill();
  g.fillStyle = TAG_STYLE[style][1];
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.fillText(label, 128, 33, 230);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, transparent: true, depthWrite: false }));
  s.scale.set(1.6, 0.4, 1);
  s.position.y = 2.15;
  s.renderOrder = 10;
  return s;
}

/** A speech bubble over someone's head (wrapped to three lines). */
export function bubble(text) {
  const c = document.createElement('canvas');
  c.width = 512;
  c.height = 192;
  const g = c.getContext('2d');
  g.font = '500 30px "Barlow", sans-serif';
  const words = text.split(/\s+/), lines = [];
  let cur = '';
  for (const wd of words) {
    const t = cur ? `${cur} ${wd}` : wd;
    if (g.measureText(t).width > 460 && cur) {
      lines.push(cur);
      cur = wd;
    } else cur = t;
  }
  if (cur) lines.push(cur);
  if (lines.length > 3) (lines.length = 3), (lines[2] += '…');
  const w = Math.min(500, Math.max(...lines.map((l) => g.measureText(l).width)) + 36), hgt = lines.length * 38 + 22;
  const x0 = (512 - w) / 2, y0 = 160 - hgt;
  g.fillStyle = 'rgba(255, 255, 255, 0.95)';
  g.beginPath();
  g.roundRect(x0, y0, w, hgt, 16);
  g.moveTo(244, 160);
  g.lineTo(256, 184);
  g.lineTo(268, 160);
  g.fill();
  g.fillStyle = '#24000f';
  g.textAlign = 'center';
  g.textBaseline = 'top';
  lines.forEach((l, i) => g.fillText(l, 256, y0 + 12 + i * 38, 470));
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, transparent: true, depthWrite: false }));
  s.scale.set(2.6, 0.975, 1);
  s.position.y = 2.85;
  s.renderOrder = 11;
  return s;
}
export const freeSprite = (s) => {
  if (!s) return;
  s.removeFromParent();
  s.material.map.dispose();
  s.material.dispose();
};
const cleanText = (v) => (typeof v === 'string' ? v.replace(/[\u0000-\u001f\u007f-\u009f‪-‮⁦-⁩]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 140) : '');

// tag: touch someone (within this many metres) to pass on IT; no tagging straight back for a few seconds
const TAG_REACH = 1.9, NO_TAGBACK = 3, ELECT_AFTER = 4;

// ------------------------------------------------------------------------------------------------ the network
export class Multiplayer {
  constructor(game) {
    this.game = game;
    this.group = new THREE.Group();
    this.group.name = 'others';
    game.scene.add(this.group);
    const q = new URLSearchParams(location.search);
    this.enabled = q.get('online') !== '0';
    this.room = (q.get('room') || 'campus').toLowerCase().replace(/[^a-z0-9-]/g, '').slice(0, 32) || 'campus';
    this.host = hosting() === this.room; // we made this room (so friends come to us)
    this.meetBy = 0; // until when to go and find the friend whose link we opened
    this.id = Math.random().toString(36).slice(2, 10);
    this.remote = new Map();
    this.since = 1;
    this.seq = 0;
    this.last = '';
    this.net = null;
    this.online = false;
    this.chatT = 0;
    this.chatFrom = new Map();
    // the game of tag: am I playing, am I IT, how long I've been IT, who I can't tag back yet
    this.tag = { on: false, it: false, secs: 0, noBack: null, noBackT: 0, nobodyT: 0, boardT: 0 };
    this.myBubble = null;
    this.myBubbleT = 0;
  }

  /** In a room of our own, from "Play with a friend", rather than on the campus everyone shares. */
  get private() {
    return this.enabled && this.room !== 'campus';
  }

  get link() {
    return `${location.origin}${location.pathname}?room=${this.room}`;
  }

  /** Move to a new room of our own, or back to the shared campus. The address changes too, so a reload stays here. */
  setRoom(mine) {
    this.stop();
    this.online = false;
    this.enabled = true;
    this.room = mine ? Array.from(crypto.getRandomValues(new Uint8Array(8)), (n) => CODE[n % CODE.length]).join('') : 'campus';
    this.host = mine;
    hosting(mine ? this.room : '');
    history.replaceState(null, '', mine ? this.link : location.pathname);
  }

  get count() {
    return this.remote.size;
  }

  /** Called when the player starts playing: join the room. */
  start() {
    if (!this.enabled || this.net) return;
    const base = `${PREFIX}/${this.room}`;
    this.topic = `${base}/${this.id}`;
    this.net = new Mqtt(`mcsim-${this.id}`, (t, p) => this.receive(t, p), (on) => {
      this.online = on;
      if (on) (this.since = 1), (this.seq = 0);
    });
    this.net.subscribe(`${base}/+`);
    this.meetBy = this.private && !this.host ? performance.now() + 120000 : 0;
    addEventListener('pagehide', () => this.stop());
  }

  stop() {
    if (!this.net) return;
    this.net.publish(this.topic, '{"bye":1}');
    this.net.close();
    this.net = null;
    for (const id of [...this.remote.keys()]) this.drop(id);
  }

  // -------------------------------------------------------------------------------------------- chat
  /** Send a chat line (rate-limited); it shows in everyone's chat and as a bubble over your head. */
  say(text) {
    const t = cleanText(text);
    if (!t) return;
    const hud = this.game.hud;
    if (this.chatT > 0) return hud.addChat({ note: true, text: 'Slow down a little…' });
    this.chatT = 1.2;
    hud.addChat({ name: this.game.player.char.look.name, text: t, me: true });
    freeSprite(this.myBubble);
    this.myBubble = bubble(t);
    this.game.player.char.root.add(this.myBubble);
    this.myBubbleT = 6;
    if (!this.net) return hud.addChat({ note: true, text: 'You are playing offline.' });
    if (!this.remote.size) hud.addChat({ note: true, text: 'Nobody else is here yet. Share the link!' });
    this.net.publish(this.topic, JSON.stringify({ c: t, n: this.game.player.char.look.name }));
  }

  /** Tell everyone on campus what we just did (a mission, a medal, meeting someone famous). */
  announce(a, i, x) {
    if (!this.net) return;
    const m = { a, n: this.game.player.char.look.name };
    if (i) m.i = i;
    if (x) m.x = x;
    this.net.publish(this.topic, JSON.stringify(m));
  }

  /** The room only draws so many others, so past that the count is a floor. */
  get full() {
    return this.remote.size >= MAX_REMOTE;
  }

  /** A group-race message (see Missions: open, join, fin, dnf), with our name on it. */
  /** A small message to everyone in the room (snowballs, pushes, stumbles). */
  send(m) {
    if (!this.net) return;
    this.net.publish(this.topic, JSON.stringify(m));
  }

  sendRace(m) {
    if (!this.net) return;
    this.net.publish(this.topic, JSON.stringify({ ...m, n: this.game.player.char.look.name }));
  }

  /** How many real people are here, counting us. */
  get people() {
    return this.online ? this.remote.size + 1 : 0;
  }

  // -------------------------------------------------------------------------------------------- tag
  toggleTag() {
    const T = this.tag, hud = this.game.hud;
    if (!this.net) return hud.toast('Tag needs other players: you are offline');
    T.on = !T.on;
    T.it = false;
    T.secs = 0;
    T.nobodyT = 0;
    this.since = 1; // tell everyone straight away
    hud.toast(T.on ? 'You joined tag. Run from whoever is IT (red)!' : 'You left the game of tag');
    this.refreshTags();
    if (!T.on) hud.setTagBoard(null);
  }

  becomeIt(by) {
    const T = this.tag;
    T.it = true;
    T.nobodyT = 0;
    if (by) {
      T.noBack = by;
      T.noBackT = NO_TAGBACK;
    }
    this.since = 1;
    this.refreshTags();
  }

  /** Name tags show who is playing tag (gold), who is IT (red), and who has a focus timer running in a library (green, with how long they've studied today). */
  refreshTags() {
    const now = performance.now();
    for (const r of this.remote.values()) {
      const style = r.tagOn ? (r.it ? 'it' : 'game') : r.study ? 'study' : 'plain';
      // studying: how long they've put in today (older games only say the minutes left on the timer)
      const T = r.study?.today, today = T == null ? null : T < 60 ? `${T} min today` : `${Math.floor(T / 60)} h${T % 60 ? ` ${T % 60} min` : ''} today`;
      const label = style !== 'study' ? r.name : `${r.name} · ${r.study.kind === 'break' ? (today ? `break · ${today}` : 'break') : today || `${Math.max(1, Math.ceil((r.study.end - now) / 60000))} min`}`;
      const key = style + label;
      if (key === r.tagStyle) continue;
      freeSprite(r.tag);
      r.tag = nameTag(label, style);
      r.tagStyle = key;
      r.char.root.add(r.tag);
    }
  }

  stepTag(dt) {
    const T = this.tag, hud = this.game.hud, p = this.game.player;
    if (!T.on) return;
    T.noBackT = Math.max(0, T.noBackT - dt);
    const players = [...this.remote.entries()].filter(([, r]) => r.tagOn);
    if (T.it) {
      T.secs += dt;
      // touch someone to pass it on
      for (const [id, r] of players) {
        if (r.it || (id === T.noBack && T.noBackT > 0)) continue;
        const q = r.char.root.position;
        if (Math.hypot(q.x - p.pos.x, q.z - p.pos.z) < TAG_REACH && Math.abs(q.y - p.pos.y) < 2) {
          this.net.publish(this.topic, JSON.stringify({ tag: id }));
          T.it = false;
          r.it = true; // until their own word arrives
          r.itGrace = 2;
          this.since = 1;
          hud.toast(`You tagged ${r.name}!`);
          this.refreshTags();
          break;
        }
      }
      // two people IT at once (a crossed message): the lower id keeps it
      for (const [id, r] of players) if (r.it && !(r.itGrace > 0) && id < this.id) {
        T.it = false;
        this.refreshTags();
        break;
      }
    } else if (players.length) {
      // nobody IT for a while (they left, or a message got lost): the lowest id among the players takes it
      // (wall-clock time: frame time is capped, so a slow machine would wait far longer)
      const now = performance.now();
      if (players.some(([, r]) => r.it) || !T.nobodyT) T.nobodyT = now;
      if (now - T.nobodyT > ELECT_AFTER * 1000 && players.every(([id]) => id > this.id)) {
        this.becomeIt(null);
        hud.toast("Nobody was IT, so now you're IT!");
      }
    }
    for (const [, r] of players) r.itGrace = Math.max(0, (r.itGrace || 0) - dt);
    // the scoreboard, a few times a second
    if ((T.boardT -= dt) < 0) {
      T.boardT = 0.3;
      const rows = [{ name: p.char.look.name, it: T.it, secs: T.secs, me: true }, ...players.map(([, r]) => ({ name: r.name, it: r.it, secs: r.secs || 0 }))];
      rows.sort((a, b) => a.secs - b.secs);
      hud.setTagBoard(players.length ? rows : [...rows, { name: 'Waiting for others to press G…', it: false, secs: 0 }]);
    }
  }

  // -------------------------------------------------------------------------------------------- receiving
  receive(topic, payload) {
    const id = topic.slice(topic.lastIndexOf('/') + 1);
    if (id === this.id || !/^[a-z0-9]{4,12}$/.test(id) || payload.length > 1500) return;
    let m;
    try {
      m = JSON.parse(dec.decode(payload));
    } catch {
      return;
    }
    if (!m || typeof m !== 'object') return;
    if (m.bye) return this.drop(id);
    let r = this.remote.get(id);
    const hud = this.game.hud;
    // a chat line
    if (typeof m.c === 'string') {
      // (they may not be drawn yet: chat can arrive before their first full update)
      const t = cleanText(m.c), now = performance.now();
      if (!t || now - (this.chatFrom.get(id) || 0) < 800) return;
      this.chatFrom.set(id, now);
      if (this.chatFrom.size > 200) this.chatFrom.clear();
      hud.addChat({ name: r?.name ?? cleanName(m.n), text: t });
      if (!r) return;
      freeSprite(r.bubble);
      r.bubble = bubble(t);
      r.char.root.add(r.bubble);
      r.bubbleT = 6;
      return;
    }
    // snowballs and shoving
    const sb = this.game.snowballs;
    if (m.sb) return sb?.onBall(id, m.sb);
    if (typeof m.push === 'string') return m.push === this.id && sb?.onPush(id, r, m.d);
    if (m.st) return sb?.onStumble(id, r, m);
    // a group race: someone opened one, joined, finished or dropped out
    if (typeof m.rc === 'string') return this.game.missions?.onRaceMsg(id, r?.name ?? cleanName(m.n), m);
    // someone did something worth hearing about (at most one every few seconds each)
    if (typeof m.a === 'string') {
      const now = performance.now(), key = `a:${id}`;
      if (now - (this.chatFrom.get(key) || 0) < 4000) return;
      this.chatFrom.set(key, now);
      const text = activityText(r?.name ?? cleanName(m.n), m);
      if (!text) return;
      hud.addChat({ note: true, text });
      if (this.game.state === 'play') hud.toast(text, 3200);
      return;
    }
    // someone tagged someone
    if (typeof m.tag === 'string') {
      if (!r) return;
      if (m.tag === this.id && this.tag.on && !this.tag.it && r.it) {
        this.becomeIt(id);
        hud.toast(`${r.name} tagged you. You're IT!`, 3200);
      }
      r.it = false;
      this.refreshTags();
      return;
    }
    const w = this.game.world.hf;
    const x = num(m.p?.[0], w.minX, w.maxX), y = num(m.p?.[1], -50, 400), z = num(m.p?.[2], w.minZ, w.maxZ);
    if (x == null || y == null || z == null) return;
    const look = m.l ? cleanLook(m.l) : null;
    if (!r) {
      if (this.remote.size >= MAX_REMOTE || !look) return; // wait for a message with their look
      r = this.add(id, look, x, y, z);
    } else if (look && lookKey(look) !== r.lookKey) {
      r.char.setLook(look);
      r.lookKey = lookKey(look);
      if (look.name !== r.name) {
        r.name = look.name;
        r.tagStyle = null;
      }
    }
    r.to.set(x, y, z);
    r.h = num(m.h, -100, 100) ?? r.h;
    r.mode = MODES.has(m.m) ? m.m : 'walk';
    r.speed = num(m.s, 0, 40) ?? 0;
    r.dance = Number.isInteger(m.dn) && m.dn >= 0 && m.dn < DANCES ? m.dn : 0;
    r.seen = 0;
    const was = `${r.tagOn}${r.it}`;
    r.tagOn = m.g === 1;
    if (!(r.itGrace > 0)) r.it = r.tagOn && m.it === 1;
    r.secs = num(m.t, 0, 1e6) ?? 0;
    // inside a building (a key of Game.interiors: t Thode, m MDCL, l Mills, h HSL), and maybe with a focus timer running: [seconds left, length in minutes, seat, 0 focus / 1 break]
    const wasIn = r.inside;
    r.inside = typeof m.in === 'string' && Object.hasOwn(this.game.interiors, m.in) ? m.in : false;
    if (r.inside !== wasIn) r.char.root.position.copy(r.to);
    const sd = Array.isArray(m.sd) ? m.sd : null, left = sd && num(sd[0], 0, 4 * 3600);
    const had = !!r.study;
    r.study = left > 0 ? { end: performance.now() + left * 1000, mins: Math.round(num(sd[1], 1, 240) ?? 25), seat: Number.isInteger(sd[2]) ? sd[2] : -1, kind: sd[3] === 1 ? 'break' : 'focus', today: Number.isInteger(sd[4]) && sd[4] >= 0 && sd[4] <= 1440 ? sd[4] : null } : null;
    if (had !== !!r.study) r.tagStyle = null;
    // in MDCL's lab: [coat, place, mL × 100, pink × 100, 0 idle | 1 working | 2 done | 3 erupted, mark]
    const lb = r.inside === 'm' && Array.isArray(m.lb) ? m.lb : null, before = r.lab?.phase;
    r.lab = lb && { coat: num(lb[0], 0, 2) === 2 ? 2 : lb[0] === 1 ? 1 : 0, station: Number.isInteger(lb[1]) ? lb[1] : -1, vol: (num(lb[2], 0, 5000) ?? 0) / 100, pink: (num(lb[3], 0, 100) ?? 0) / 100, phase: [1, 2, 3].includes(lb[4]) ? lb[4] : 0, mark: Number.isInteger(lb[5]) && lb[5] >= 0 && lb[5] <= 12 ? lb[5] : 0 };
    r.char.setCoat(r.lab?.coat || 0);
    if (r.lab?.phase === 3 && before === 1 && this.game.inside?.code === 'm') this.game.inside.boom(r.lab.station);
    if (r.tagOn && !was.startsWith('true') && this.tag.on) hud.addChat({ note: true, text: `${r.name} joined tag` });
    if (`${r.tagOn}${r.it}` !== was || !r.tagStyle) this.refreshTags();
  }

  add(id, look, x, y, z) {
    const char = new Character(look, { bike: true, detail: 0.8 });
    char.root.position.set(x, y, z);
    this.group.add(char.root);
    const r = { char, tag: null, tagStyle: null, name: look.name, lookKey: lookKey(look), to: new THREE.Vector3(x, y, z), h: 0, mode: 'walk', speed: 0, seen: 0, tagOn: false, it: false, secs: 0, inside: false, study: null, lab: null };
    this.remote.set(id, r);
    this.game.hud?.addChat({ note: true, text: `${look.name} is on campus` });
    if (this.private && !this.meetBy) this.game.hud?.toast(`${look.name} is here!`, 4000);
    return r;
  }

  drop(id) {
    const r = this.remote.get(id);
    if (!r) return;
    freeSprite(r.tag);
    freeSprite(r.bubble);
    r.char.root.removeFromParent();
    r.char.mesh?.geometry.dispose();
    this.remote.delete(id);
    this.game.hud?.addChat({ note: true, text: `${r.name} left` });
  }

  /** Where everyone else is, for the maps. */
  positions() {
    const out = [];
    for (const r of this.remote.values()) out.push({ x: r.char.root.position.x, z: r.char.root.position.z, it: r.tagOn && r.it, tag: r.tagOn, name: r.name, dim: this.tag.on && !r.tagOn });
    return out;
  }

  // -------------------------------------------------------------------------------------------- every frame
  update(dt) {
    this.chatT = Math.max(0, this.chatT - dt);
    if (this.myBubble && (this.myBubbleT -= dt) < 0) (freeSprite(this.myBubble), (this.myBubble = null));
    if (!this.net) return;
    const here = this.game.inside || null, now = performance.now();
    // we opened a friend's link: start next to them, once we hear where they are
    if (this.meetBy && this.remote.size && this.game.state === 'play') {
      const friend = now < this.meetBy && [...this.remote.values()][0];
      this.meetBy = 0;
      if (friend) this.game.goToFriend(friend);
    }
    // the minutes left on the green name tags
    if ((this.tagT = (this.tagT || 0) - dt) < 0) (this.tagT = 1), this.refreshTags();
    // others: glide towards where they last said they were
    for (const [id, r] of this.remote) {
      r.seen += dt;
      if (r.study && now > r.study.end + 4000) (r.study = null), (r.tagStyle = null);
      // (someone mid-session whose tab has gone quiet in the background keeps their seat until their timer runs out)
      if (r.seen > TIMEOUT && !(r.inside && r.study?.kind === 'focus')) {
        this.drop(id);
        continue;
      }
      // people inside a building are drawn in there, and only for those who are in there too
      const same = (r.inside || null) === (here?.code || null), parent = same && here ? here.scene : this.group;
      if (r.char.root.parent !== parent) parent.add(r.char.root);
      r.char.root.visible = same;
      if (r.bubble && (r.bubbleT -= dt) < 0) (freeSprite(r.bubble), (r.bubble = null));
      const root = r.char.root;
      const far = root.position.distanceToSquared(r.to) > 30 * 30;
      if (far) root.position.copy(r.to);
      else {
        root.position.x = damp(root.position.x, r.to.x, 9, dt);
        root.position.y = damp(root.position.y, r.to.y, 9, dt);
        root.position.z = damp(root.position.z, r.to.z, 9, dt);
      }
      root.rotation.y = dampAngle(root.rotation.y, r.h, 10, dt);
      if (root.visible) r.char.animate(dt, { beat: beatClock(), style: r.dance, speed: r.speed, mode: r.mode, turn: 0, vy: 0, study: !!(here && r.mode === 'sit' && r.study?.kind === 'focus' && here.seats[r.study.seat]?.desk), lab: r.lab?.station >= 0 && r.lab.phase > 0 });
    }
    const g = this.game, p = g.player;
    if (g.state === 'title') return;
    this.stepTag(dt);
    // the full map, if open, follows everyone round
    if (g.state === 'map' && this.remote.size && (this.mapT = (this.mapT || 0) - dt) < 0) (this.mapT = 0.5), g.mapView?.draw();
    // us: a few times a second while moving, once a second standing still
    const mode = p.mode === 'walk' && !p.grounded && p.airTime > 0.12 ? 'air' : p.mode;
    const T = this.tag;
    const state = `${p.pos.x.toFixed(2)},${p.pos.y.toFixed(2)},${p.pos.z.toFixed(2)},${p.heading.toFixed(2)},${mode},${p.dancing?.style ?? '-'},${T.on},${T.it},${g.inside ? 1 : 0},${g.study?.session?.end || 0},${g.lab?.wire()}`;
    this.since += dt;
    if (this.since < (state !== this.last ? 1 / SEND_HZ : 1 / IDLE_HZ)) return;
    this.last = state;
    this.pulse();
  }

  /** Tell everyone where we are and what we're doing, now. (Also called from the study timer while the tab is in the background.) */
  pulse() {
    const g = this.game, p = g.player, T = this.tag;
    if (!this.net || g.state === 'title' || g.state === 'loading') return;
    this.since = 0;
    const mode = p.mode === 'walk' && !p.grounded && p.airTime > 0.12 ? 'air' : p.mode;
    const msg = { p: [+p.pos.x.toFixed(2), +p.pos.y.toFixed(2), +p.pos.z.toFixed(2)], h: +p.heading.toFixed(3), m: p.dancing ? 'dance' : mode, s: +p.speed.toFixed(1) };
    if (p.dancing) msg.dn = p.dancing.style;
    if (T.on) (msg.g = 1), (msg.it = T.it ? 1 : 0), (msg.t = Math.round(T.secs));
    if (g.inside) msg.in = g.inside.code;
    const lb = g.inside && g.lab?.wire();
    if (lb) msg.lb = lb;
    const sd = g.study?.wire();
    if (sd) msg.sd = sd;
    if (this.seq++ % LOOK_EVERY === 0) msg.l = p.char.look;
    this.net.publish(this.topic, JSON.stringify(msg));
  }
}
