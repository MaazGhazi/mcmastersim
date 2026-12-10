import { TRIVIA } from '../data/flavour.js';
import { h, put } from './dom.js';

export class TitleScreen {
  constructor(root, game) {
    this.game = game;
    this.bar = h('b');
    this.step = h('div', { class: 'load-step' }, 'Loading the map');
    this.error = h('div', { class: 'load-error', role: 'alert' });
    this.load = h('div', { class: 'plate-load' }, h('div', { class: 'bar', role: 'progressbar', 'aria-label': 'Loading' }, this.bar), this.step, this.error);
    this.menu = h('nav', { class: 'plate-menu hidden' });
    this.stats = h('div', { class: 'plate-stats hidden', 'aria-live': 'polite' });
    this.triviaText = h('span');
    this.chText = h('div', { class: 'tx' });
    this.chSub = h('div', { class: 'sub' });
    this.challenge = h('button', { class: 'title-challenge hidden', onclick: () => this.game.state === 'title' && game.play() }, h('span', { class: 'hd' }, 'Daily challenge'), h('div', {}, this.chText, this.chSub), h('span', { class: 'go' }, 'Play'));
    this.el = h(
      'div',
      { id: 'title', class: 'loading' },
      h(
        'div',
        { class: 'plate' },
        h('div', { class: 'plate-head' }, h('div', { class: 'code' }, 'MAC'), h('div', {}, h('h1', {}, 'McMaster Simulator'), h('p', {}, 'The whole campus at 1:1, from University Hall to Cootes Paradise. Walk it, bike it, stamp your passport.'))),
        this.load,
        this.menu,
        this.stats,
      ),
      this.challenge,
      h('div', { class: 'title-trivia' }, h('strong', {}, 'Did you know?'), this.triviaText),
      h('div', { class: 'fineprint' }, 'Unofficial fan project, not affiliated with McMaster University.', h('br'), 'Map data © ', h('a', { href: 'https://www.openstreetmap.org/copyright', target: '_blank', rel: 'noopener' }, 'OpenStreetMap contributors'), '. Elevation: AWS Terrain Tiles.'),
    );
    root.appendChild(this.el);
    this.nextTrivia();
    this.triviaTimer = setInterval(() => this.nextTrivia(), 9000);
  }

  nextTrivia() {
    this.triviaText.textContent = TRIVIA[Math.floor(Math.random() * TRIVIA.length)];
  }

  progress(f, label) {
    this.bar.style.transform = `scaleX(${Math.max(0, Math.min(1, f)).toFixed(3)})`;
    if (label) this.step.textContent = label;
  }

  /** The real all-time player count from the server. */
  setStats(st) {
    const f = (n) => n.toLocaleString('en-CA');
    // everyone who has ever played ("so far": it's a running total, not who's on right now)
    const show = st?.total >= 20;
    this.stats.textContent = show ? `${f(st.total)} Marauders in the game so far` : '';
    this.stats.classList.toggle('hidden', !show);
  }

  /** Today's Golden Duck, at the very top of the title screen. */
  setChallenge(text, sub) {
    this.chText.textContent = text;
    this.chSub.textContent = sub || '';
    this.challenge.classList.toggle('hidden', !text || this.el.classList.contains('loading'));
  }

  fail(msg) {
    this.error.textContent = msg;
  }

  ready(hasCard) {
    this.el.classList.remove('loading');
    this.load.classList.add('hidden');
    const g = this.game;
    put(this.menu,
      h('button', { class: 'primary', onclick: () => g.play() }, hasCard ? 'Play' : 'Make your student card and play', h('kbd', {}, 'Enter')),
      hasCard ? h('button', { onclick: () => g.openCard() }, 'Edit your student card') : null,
      h('button', { onclick: () => g.openSettings() }, 'Settings'),
    );
    this.menu.classList.remove('hidden');
    this.menu.querySelector('button')?.focus();
  }

  show() {
    this.el.classList.remove('off');
  }
  hide() {
    this.el.classList.add('off');
  }
  get visible() {
    return !this.el.classList.contains('off');
  }
}
