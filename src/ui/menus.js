import { formatTime, h, put } from './dom.js';

/** Pause menu (a sign plate, like the title) and the settings / controls panels. */
export class Menus {
  constructor(root, game) {
    this.game = game;
    this.pause = h('div', { class: 'hidden', role: 'dialog', 'aria-label': 'Paused' });
    this.settingsEl = h('div', { class: 'overlay hidden', role: 'dialog', 'aria-label': 'Settings', onclick: (e) => e.target === this.settingsEl && game.closePanels() });
    root.append(this.pause, this.settingsEl);
  }

  get pauseOpen() {
    return !this.pause.classList.contains('hidden');
  }
  get settingsOpen() {
    return !this.settingsEl.classList.contains('hidden');
  }

  showPause() {
    const g = this.game;
    const item = (label, fn, primary) => h('button', { class: primary ? 'primary' : '', onclick: fn }, label);
    put(this.pause,
      h('div', { class: 'overlay', style: { background: 'rgb(20 4 12 / 0.35)' } }),
      h(
        'div',
        { class: 'plate', style: { zIndex: 6 } }, // above the backdrop (.overlay is z 5), or it blurs and blocks the menu
        h('div', { class: 'plate-head' }, h('div', { class: 'code' }, 'MAC'), h('div', {}, h('h1', {}, 'Paused'), h('p', {}, g.player ? g.world.describe(g.player.pos.x, g.player.pos.z).title : ''))),
        h('nav', { class: 'plate-menu' },
          item('Resume', () => g.closePanels(), true),
          item('Campus map', () => g.openMap()),
          item('Passport', () => g.openPassport()),
          item('Missions', () => g.openMissions()),
          item('Student card', () => g.openCard()),
          item('Settings', () => g.openSettings()),
          item('Back to title', () => g.toTitle()),
        ),
      ),
    );
    this.pause.classList.remove('hidden');
    this.pause.querySelector('.primary')?.focus();
  }

  hidePause() {
    this.pause.classList.add('hidden');
  }

  showSettings() {
    this.renderSettings();
    this.settingsEl.classList.remove('hidden');
  }

  hideSettings() {
    this.settingsEl.classList.add('hidden');
  }

  renderSettings() {
    const g = this.game, s = g.save.settings;
    const seg = (opts, cur, fn) => h('div', { class: 'seg', role: 'group' }, opts.map(([v, label]) => h('button', { 'aria-pressed': String(v === cur), onclick: () => (fn(v), this.renderSettings()) }, label)));
    const timeOut = h('output', {}, formatTime(g.hours));
    const [dawn, dusk] = g.dayWindow(); // daylight only: there's no night
    const time = h('input', { type: 'range', min: dawn.toFixed(2), max: dusk.toFixed(2), step: 0.05, value: g.hours, 'aria-label': 'Time of day' });
    time.addEventListener('input', () => {
      g.setHours(parseFloat(time.value));
      timeOut.textContent = formatTime(g.hours);
    });
    const range = (min, max, step, val, fn, label) => {
      const r = h('input', { type: 'range', min, max, step, value: val, 'aria-label': label });
      r.addEventListener('input', () => fn(parseFloat(r.value)));
      return r;
    };
    const check = (val, fn, label) => {
      const c = h('input', { type: 'checkbox', checked: val, 'aria-label': label });
      c.addEventListener('change', () => fn(c.checked));
      return c;
    };
    const row = (label, ...ctl) => h('label', { class: 'set' }, h('span', {}, label), h('div', {}, ...ctl));
    const k = (a, b) => [h('kbd', { class: 'k' }, a), h('span', {}, b)];
    put(this.settingsEl,
      h(
        'div',
        { class: 'settings' },
        h('button', { class: 'close-x', 'aria-label': 'Close settings', onclick: () => g.closePanels() }, '×'),
        h('h2', {}, 'Settings'),
        row('Time of day', h('div', { style: { display: 'flex', alignItems: 'center' } }, time, timeOut)),
        row('Clock speed', seg([[0, 'Stopped'], [1, 'Normal'], [6, 'Fast']], s.timeSpeed, (v) => g.setSetting('timeSpeed', v))),
        row('Season', seg([[0, 'Summer'], [1, 'Fall'], [2, 'Winter']], s.season, (v) => g.setSetting('season', v))),
        row('Graphics', seg([['auto', 'Auto'], ['low', 'Low'], ['medium', 'Medium'], ['high', 'High']], s.quality, (v) => g.setSetting('quality', v))),
        row('Look speed', range(0.3, 2.5, 0.05, s.sensitivity, (v) => g.setSetting('sensitivity', v), 'Look speed')),
        row('Invert look', check(s.invertY, (v) => g.setSetting('invertY', v), 'Invert vertical look')),
        row('Building names', check(s.labels, (v) => g.setSetting('labels', v), 'Show building names')),
        h('h2', { style: { fontSize: '24px', marginTop: '18px' } }, 'Controls'),
        h('div', { class: 'controls-list' },
          k('W A S D', 'Walk (or the arrow keys)'), k('Shift', 'Sprint, or pedal harder'), k('Space', 'Jump'), k('Mouse drag', 'Look around; scroll to zoom'),
          k('B', 'Hop on or off a bike'), k('E', 'Interact: read about places, sit on benches'), k('V', 'Switch first and third person'),
          k('M', 'Campus map'), k('J', 'Passport'), k('C', 'Student card'), k('H', 'Show or hide the key tips'), k('Esc', 'Pause'),
        ),
      ),
    );
  }
}
