import { writeSave } from './save.js';

/** Focus session lengths on offer, in minutes. */
export const LENGTHS = [15, 25, 45, 60, 90];
const PAGE_TITLE = document.title;
const pad = (n) => String(n).padStart(2, '0');
const dayKey = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
export const clock = (secs) => `${Math.floor(Math.max(0, secs) / 60)}:${pad(Math.floor(Math.max(0, secs) % 60))}`;

/** Something that calls `fn` every couple of seconds even while the tab is in the background (page timers get throttled there, a worker's don't). */
function ticker(fn) {
  try {
    const url = URL.createObjectURL(new Blob(['setInterval(() => postMessage(0), 2000)'], { type: 'text/javascript' }));
    const w = new Worker(url);
    w.onmessage = fn;
    return () => (w.terminate(), URL.revokeObjectURL(url));
  } catch {
    const id = setInterval(fn, 2000);
    return () => clearInterval(id);
  }
}

/**
 * Studying in a library (Thode, Mills, the HSL): sit down, start a focus timer, and you (and anyone else in the library) can see it count down.
 * Everything runs on the wall clock, so the session carries on while you work in another tab or window: that's the
 * point. Minutes studied are kept in the save (total, per day for the streak).
 */
export class Study {
  constructor(game) {
    this.game = game;
    const s = (game.save.study ||= {});
    s.mins ||= 0;
    s.sessions ||= 0;
    s.days ||= {};
    if (!LENGTHS.includes(s.len)) s.len = 25;
    this.stats = s;
    this.seat = null; // the library seat we're sitting in
    this.session = null; // { kind: 'focus' | 'break', total (min), at, end (ms, wall clock), with }
    this.result = null; // the session that just finished: { mins, early }
    this.stopTicker = null;
    this.titleShown = '';
    addEventListener('pagehide', () => this.bank());
    const back = () => !document.hidden && !this.session && this.setTitle(PAGE_TITLE);
    document.addEventListener('visibilitychange', back);
    addEventListener('focus', back);
  }

  get focusing() {
    return this.session?.kind === 'focus';
  }

  /** Seconds left in the running session. */
  get remaining() {
    return this.session ? Math.max(0, (this.session.end - Date.now()) / 1000) : 0;
  }

  today() {
    return this.stats.days[dayKey(new Date())] || 0;
  }

  /** Days in a row with some studying done (today, or up to yesterday if today hasn't started yet). */
  streak() {
    const d = new Date();
    if (!this.stats.days[dayKey(d)]) d.setDate(d.getDate() - 1);
    let n = 0;
    while (this.stats.days[dayKey(d)]) n++, d.setDate(d.getDate() - 1);
    return n;
  }

  // ------------------------------------------------------------------------------------------------ sitting
  sit(seat) {
    const g = this.game;
    if (g.player.mode !== 'walk' || g.inside?.taken(seat)) return;
    g.player.sitAt(seat);
    this.seat = seat;
    this.result = null;
    g.hideInfo();
  }

  stand() {
    if (this.focusing) this.finish(true);
    this.game.player.stand();
    this.seat = null;
    this.result = null;
  }

  /** Walking out of the library (or being whisked off somewhere): whatever was running stops. */
  leave() {
    if (this.focusing) this.finish(true);
    this.session = null;
    this.seat = null;
    this.result = null;
    this.run(false);
    this.setTitle(PAGE_TITLE);
  }

  // ------------------------------------------------------------------------------------------------ sessions
  /** Start focusing for `mins`, or alongside someone else: `sync` = { name, secs (left on their timer), mins }. */
  start(mins, sync = null) {
    const g = this.game, p = g.player;
    if (!this.seat || p.mode !== 'sit') return;
    const now = Date.now();
    this.session = { kind: 'focus', total: sync ? sync.mins : mins, at: now, end: now + (sync ? sync.secs : mins * 60) * 1000, with: sync?.name || null };
    this.result = null;
    if (!sync) (this.stats.len = mins), writeSave(g.save);
    p.sitLock = true;
    p.studyPose = !!this.seat.desk;
    g.hideInfo();
    this.run(true);
    g.others.since = 1;
    this.where = g.inside?.short || 'the library';
    if (!sync) g.others.announce('study', g.inside?.code, mins);
  }

  startBreak(mins = 5) {
    const now = Date.now();
    this.session = { kind: 'break', total: mins, at: now, end: now + mins * 60000 };
    this.result = null;
    this.run(true);
    this.game.others.since = 1;
  }

  /** Whole minutes of the running focus session done so far. */
  minutesIn(early) {
    const s = this.session, m = (Math.min(Date.now(), s.end) - s.at) / 60000;
    return early ? Math.floor(m) : Math.max(1, Math.round(m));
  }

  credit(mins, whole) {
    const st = this.stats;
    if (mins < 1) return;
    const k = dayKey(new Date());
    st.mins += mins;
    st.days[k] = (st.days[k] || 0) + mins;
    if (whole) st.sessions++;
    const keys = Object.keys(st.days).sort();
    for (const old of keys.slice(0, Math.max(0, keys.length - 90))) delete st.days[old];
    writeSave(this.game.save);
  }

  /** The focus session ends: on time, or early (you keep the whole minutes you did). */
  finish(early) {
    const g = this.game, s = this.session;
    if (!s || s.kind !== 'focus') return;
    const mins = this.minutesIn(early);
    this.credit(mins, !early);
    this.session = null;
    this.result = { mins, early };
    g.player.sitLock = false;
    g.player.studyPose = false;
    this.run(false);
    g.others.since = 1;
    if (early) return this.setTitle(PAGE_TITLE);
    g.hud.bigMoment({ code: String(mins), label: 'MINUTES', title: 'Focus session done', text: `${this.today()} min today. Take a break, or go again.`, ink: '#1c5446' });
    g.checkStamps();
    // (away: in another tab, or in another window with this one still on screen)
    if (document.hidden || !document.hasFocus()) {
      this.setTitle(`Session done · ${PAGE_TITLE}`);
      if (this.stats.notify && window.Notification?.permission === 'granted') {
        try {
          new Notification('Focus session done', { body: `${mins} minutes at ${this.where || 'the library'}. Time for a break.`, tag: 'mcsim-study' });
        } catch {}
      }
    } else this.setTitle(PAGE_TITLE);
  }

  /** Closing the tab mid-session: keep the minutes done so far. */
  bank() {
    if (!this.focusing) return;
    this.credit(this.minutesIn(true), false);
    this.session = null;
  }

  /** Ask the browser for permission to pop up a notification when the timer ends. */
  async setNotify(on) {
    let ok = false;
    if (on && window.Notification) {
      try {
        ok = (Notification.permission === 'granted' ? 'granted' : await Notification.requestPermission()) === 'granted';
      } catch {}
      if (!ok) this.game.hud.toast('Notifications are blocked for this site in your browser', 3600);
    }
    this.stats.notify = ok;
    writeSave(this.game.save);
  }

  // ------------------------------------------------------------------------------------------------ ticking
  run(on) {
    if (on === !!this.stopTicker) return;
    if (on) {
      // in a background tab nothing draws, so this keeps the timer honest and tells the others we're still here
      this.stopTicker = ticker(() => {
        if (!document.hidden) return;
        this.tick();
        this.game.others.pulse();
      });
    } else {
      this.stopTicker();
      this.stopTicker = null;
    }
  }

  setTitle(t) {
    if (t !== this.titleShown) document.title = this.titleShown = t;
  }

  tick() {
    const s = this.session;
    if (!s) return;
    if (Date.now() >= s.end) {
      if (s.kind === 'focus') return this.finish(false);
      this.session = null;
      this.run(false);
      this.setTitle(document.hidden ? `Break over · ${PAGE_TITLE}` : PAGE_TITLE);
      this.game.hud.toast('Break’s over. Back to it?', 4200);
      this.game.others.since = 1;
      return;
    }
    this.setTitle(`${clock(this.remaining)} · ${s.kind === 'focus' ? 'Focus' : 'Break'} · ${PAGE_TITLE}`);
  }

  /** Every frame. */
  update() {
    const p = this.game.player;
    // got up by walking off
    if (this.seat && (p.mode !== 'sit' || p.sitting !== this.seat)) {
      if (this.focusing) this.finish(true);
      this.seat = null;
      this.result = null;
    }
    this.tick();
  }

  /** Minutes studied today, counting the session that's running. */
  todayNow() {
    return this.today() + (this.focusing ? this.minutesIn(true) : 0);
  }

  /** What the others are told: [seconds left, length in minutes, seat, 0 focus / 1 break, minutes studied today]. */
  wire() {
    const s = this.session;
    return s ? [Math.round(this.remaining), s.total, this.seat ? this.seat.i : -1, s.kind === 'focus' ? 0 : 1, this.todayNow()] : null;
  }
}
