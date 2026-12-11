import * as THREE from 'three';
import { writeSave } from './save.js';

const DROP = 0.05, LIMIT = 120, MAX = 50; // mL a drop, seconds for the lab, mL in the burette
/** How far off (mL) you can be for each mark on McMaster's 12-point scale, from 12 down. */
const MARKS = [0.051, 0.11, 0.21, 0.31, 0.46, 0.61, 0.81, 1.01, 1.31, 1.61, 2.01, 2.51];
export const LETTER = ['F', 'D-', 'D', 'D+', 'C-', 'C', 'C+', 'B-', 'B', 'B+', 'A-', 'A', 'A+'];
const REMARK = [
  'The TA has asked you to sit down for a minute.', 'You did technically use the equipment.', 'A pass is a pass.', 'A pass is a pass.',
  'It’ll get curved. Probably.', 'Solidly in the middle of the class.', 'Not bad for a lab at 8:30.', 'Not bad for a lab at 8:30.',
  'Your lab partner would be pleased.', 'Your lab partner would be pleased.', 'The TA nodded at you.', 'One drop off perfect. Painful.', 'Perfect. The TA took a photo of your flask.',
];
const dayKey = () => new Date().toDateString();

/**
 * Lab work in MDCL: a titration. Let the base run into the flask and stop at the first faint pink that stays. The pink
 * takes longer and longer to clear as you get close, which is the only warning you get. Go far past it and it erupts.
 */
export class Lab {
  constructor(game) {
    this.game = game;
    this.stats = game.save.lab = { runs: 0, best: -1, day: '', today: -1, ...(game.save.lab || {}) };
    this.coat = 0; // 0 none, 1 white, 2 pink
    this.station = null;
    this.run = null; // { end (mL), vol, left (s), flash, pink, hold, pouring }
    this.result = null; // { mark, off (mL past the end point), vol, boom }
    this.tap = false; // the on-screen button is held down
    this.cam = 0;
  }

  // ------------------------------------------------------------------------------------------------ coming and going
  setCoat(c) {
    this.coat = c;
    this.game.player.char.setCoat(c);
    this.game.others.since = 1;
  }

  rack() {
    this.setCoat(this.coat === 1 ? 0 : 1);
    if (this.coat) this.game.hud.toast('Coat on, goggles down. Find a free spot at a bench.', 3400);
  }

  work(station) {
    const g = this.game;
    if (!this.coat) return g.hud.toast('No coat, no lab. The rack is just inside the door.', 3200);
    if (g.inside.stationTaken(station)) return;
    this.station = station;
    g.player.workAt(station);
    g.hideInfo();
    this.start();
  }

  start() {
    this.run = { end: 16 + Math.random() * 14, vol: 0, left: LIMIT, flash: 0, pink: 0, hold: 0, pouring: false };
    this.result = null;
    this.tap = false;
    this.game.others.since = 1;
  }

  /** Step away from the bench. */
  stop() {
    if (!this.station) return;
    this.station = this.run = this.result = null;
    this.tap = false;
    this.game.player.working = false;
    this.game.others.since = 1;
  }

  /** Out of the building: the coat stays here. */
  leave() {
    this.stop();
    this.cam = 0;
    if (this.coat) this.setCoat(0);
  }

  // ------------------------------------------------------------------------------------------------ the titration
  add(ml) {
    const r = this.run;
    r.vol = Math.min(MAX, r.vol + ml);
    r.flash = Math.max(r.flash, Math.min(0.5, 0.3 + ml));
  }

  drop() {
    if (this.run) this.add(DROP);
  }

  /** "That's the end point": mark it. */
  handIn() {
    const r = this.run;
    if (!r || r.vol < 0.01) return;
    const off = r.vol - r.end, i = MARKS.findIndex((m) => Math.abs(off) <= m);
    let mark = i < 0 ? 0 : 12 - i;
    if (off < 0) mark = Math.min(mark, 6); // no colour: you can't have seen an end point
    this.finish(mark, off, false);
  }

  finish(mark, off, boom) {
    const g = this.game, s = this.stats, vol = this.run.vol, pink = boom ? 1 : off < 0 ? 0 : this.run.pink;
    this.run = null;
    this.result = { mark, off, vol, pink, boom, best: mark > s.best && s.runs > 0 };
    s.runs++;
    if (s.day !== dayKey()) (s.day = dayKey()), (s.today = -1);
    s.today = Math.max(s.today, mark);
    s.best = Math.max(s.best, mark);
    writeSave(g.save);
    if (boom) {
      g.inside?.boom(this.station.i);
      this.setCoat(2);
      g.others.announce('lab', null, 'boom');
    } else if (mark === 12) g.others.announce('lab', null, '12');
    if (mark >= 10) g.hud.bigMoment({ code: String(mark), label: 'OUT OF 12', title: mark === 12 ? 'Perfect titration' : 'Nice titration', text: REMARK[mark], ink: '#b3246b' });
    g.others.since = 1;
    g.checkStamps();
  }

  remark() {
    const r = this.result;
    if (r.boom) return 'That isn’t supposed to happen. Nobody knows how you did that. Your coat is pink now.';
    if (r.off < 0) return 'Still colourless. You stopped too early.';
    return REMARK[r.mark];
  }

  /** What the pink is doing, in words (for anyone who can't go by the colour). */
  hint() {
    const r = this.run;
    if (r.vol < 0.01) return 'Colourless. Let some base in.';
    if (r.vol >= r.end) return r.vol - r.end < 0.35 ? 'Faint pink, and it’s staying.' : 'Very pink. Oh no.';
    const left = r.end - r.vol;
    if (r.flash > 0.05) return left < 0.7 ? 'The pink is really hanging around…' : left < 2.5 ? 'The pink is slower to clear…' : 'A flash of pink, gone right away.';
    return 'Colourless again.';
  }

  /** Every frame. */
  update(dt) {
    const g = this.game, r = this.run, inp = g.input;
    // the coat goes back on the rack when you walk out of the lab
    if (this.coat && g.inside?.inLab && !g.inside.inLab(g.player.pos)) (this.setCoat(0), g.hud.toast('You hung your lab coat back up.'));
    this.cam += ((this.station ? 1 : 0) - this.cam) * (1 - Math.exp(-5 * dt));
    if (this.cam < 0.002) this.cam = 0;
    if (!r || g.state !== 'play') return;
    if (inp.hit('KeyF')) return this.handIn();
    // a tap is one drop; keep holding and it runs, faster the longer you hold
    const held = inp.held('Space') || this.tap;
    if (inp.hit('Space')) this.drop();
    r.hold = held ? r.hold + dt : 0;
    r.pouring = r.hold > 0.28;
    if (r.pouring) this.add(Math.min(2.6, 0.25 + (r.hold - 0.28) * 0.9) * dt);
    const left = r.end - r.vol;
    if (left > 0) r.flash *= Math.exp(-dt / (0.12 + 1.9 * Math.exp(-left / 1.1)));
    r.pink = left > 0 ? r.flash : Math.max(r.flash * 0.6, Math.min(1, 0.24 + -left / 2.2));
    r.left -= dt;
    if (-left > 4) return this.finish(0, -left, true);
    if (r.left <= 0) {
      g.hud.toast('Time! The TA is collecting the flasks.', 3200);
      r.vol = Math.max(r.vol, 0.01);
      this.handIn();
    }
  }

  /** Over the shoulder, close enough to see the flask. Called after the usual camera has had its say. */
  camera(cam) {
    const st = this.station || this.last;
    if (!st || !this.cam || !this.game.inside) return;
    this.last = st;
    const g = this.game.inside, f = { x: Math.sin(st.rot), z: Math.cos(st.rot) }, side = { x: -f.z, z: f.x };
    const fx = g.ox + st.fx, fz = g.oz + st.fz, k = this.cam * this.cam * (3 - 2 * this.cam);
    _p.set(fx - f.x * 0.82 + side.x * 0.52, g.floor + 1.62, fz - f.z * 0.82 + side.z * 0.52);
    _t.set(fx + side.x * 0.16, g.floor + 1.2, fz + side.z * 0.16);
    _o.position.copy(_p);
    _o.lookAt(_t);
    cam.position.lerp(_p, k);
    cam.quaternion.slerp(_o.quaternion, k);
  }

  /** What the others are told: [coat, place, mL × 100, pink × 100, 0 idle | 1 working | 2 done | 3 erupted, mark]. */
  wire() {
    if (!this.coat && !this.station) return null;
    const r = this.run, d = this.result;
    return [this.coat, this.station ? this.station.i : -1, Math.round((r || d)?.vol * 100 || 0), Math.round((r || d)?.pink * 100 || 0), r ? 1 : d ? (d.boom ? 3 : 2) : 0, d ? d.mark : -1];
  }
}
const _p = new THREE.Vector3(), _t = new THREE.Vector3(), _o = new THREE.PerspectiveCamera();
