import { LETTER } from '../game/lab.js';
import { pinkness } from '../world/mdcl.js';
import { clock } from '../game/study.js';
import { h, put } from './dom.js';

/** The card you see in MDCL's lab: what to do next, the titration, and who else is working. */
export class LabPanel {
  constructor(root, game) {
    this.game = game;
    this.body = h('div', { class: 'body' });
    this.people = h('div', { class: 'people' });
    this.el = h('div', { class: 'study lab gone', role: 'region', 'aria-label': 'Lab work' }, h('div', { class: 'hd' }, h('span', {}, 'MDCL · Lab'), (this.time = h('span', { class: 'count' }))), this.body, this.people);
    root.prepend(this.el);
    this.key = '';
    this.t = 0;
    const up = () => (game.lab.tap = false);
    addEventListener('pointerup', up);
    addEventListener('pointercancel', up);
    addEventListener('blur', up);
  }

  update(dt) {
    const g = this.game, lab = g.lab, show = g.inside?.code === 'm' && g.inside.inLab(g.player.pos);
    this.el.classList.toggle('gone', !show);
    if (!show) return void (this.key = '');
    const r = lab.run, key = r ? 'run' : lab.result ? 'done' + lab.stats.runs : 'idle' + lab.coat;
    if (key !== this.key) (this.key = key), this.render();
    if (r) {
      this.vol.textContent = r.vol.toFixed(2);
      this.hint.textContent = lab.hint();
      this.swatch.style.background = `#${pinkness(r.pink).getHexString()}`;
      this.time.textContent = `${clock(r.left)} left`;
      this.hand.disabled = r.vol < 0.01;
    } else this.time.textContent = lab.stats.best >= 0 ? `Best ${lab.stats.best}/12` : '';
    if ((this.t -= dt) > 0) return;
    this.t = 0.5;
    const rows = [];
    for (const q of g.others.remote.values()) {
      if (q.inside !== 'm' || !q.lab) continue;
      const l = q.lab;
      rows.push([q.name, l.phase === 1 ? `${l.vol.toFixed(1)} mL` : l.phase === 3 ? 'Pink everywhere' : l.phase === 2 ? `${l.mark}/12 (${LETTER[l.mark]})` : 'Around', l.phase]);
    }
    put(this.people, rows.length ? h('div', { class: 'lbl' }, 'In the lab') : null, rows.map(([n, s, p]) => h('div', { class: 'row' + (p ? ' on' : '') }, h('span', {}, n), h('span', {}, s))));
  }

  render() {
    const g = this.game, lab = g.lab, s = lab.stats, touch = !!g.touch;
    const k = (t) => (touch ? null : h('kbd', { class: 'k' }, t));
    const today = s.today >= 0 && s.day === new Date().toDateString() ? h('div', { class: 'stats' }, `Best today ${s.today}/12 · ${s.runs} ${s.runs === 1 ? 'titration' : 'titrations'} in all`) : null;
    if (lab.run) {
      const pour = h('button', {
        class: 'btn gold',
        onpointerdown: (e) => (e.preventDefault(), lab.drop(), (lab.tap = true)),
        onkeydown: (e) => e.key === 'Enter' && !e.repeat && lab.drop(),
        oncontextmenu: (e) => e.preventDefault(),
      }, 'Tap: one drop. Hold: pour', k('Space'));
      put(this.body,
        h('div', { class: 'read' }, (this.swatch = h('i', { class: 'swatch', 'aria-hidden': 'true' })), h('div', { class: 'time' }, (this.vol = h('span', {}, '0.00')), h('small', {}, ' mL'))),
        (this.hint = h('div', { class: 'sub big', role: 'status' })),
        h('div', { class: 'btns' }, pour),
        h('div', { class: 'btns' }, (this.hand = h('button', { class: 'btn join', onclick: () => (lab.handIn(), g.canvas.focus()) }, 'That’s it, mark it', k('F')))),
        h('div', { class: 'sub' }, 'Stop at the first faint pink that stays. ', h('button', { class: 'linky', onclick: () => (lab.stop(), g.canvas.focus()) }, 'Walk away')),
      );
    } else if (lab.result) {
      const r = lab.result;
      put(this.body,
        h('div', { class: 'done' }, `${r.mark}/12 `, h('small', {}, LETTER[r.mark])),
        h('div', { class: 'sub big' }, lab.remark()),
        r.boom ? null : h('div', { class: 'sub' }, `You added ${r.vol.toFixed(2)} mL. The end point was ${(r.vol - r.off).toFixed(2)} mL.${r.best ? ' New personal best!' : ''}`),
        today,
        h('div', { class: 'btns' }, h('button', { class: 'btn gold', onclick: () => (lab.start(), g.canvas.focus()) }, 'Go again'), h('button', { class: 'btn quiet', onclick: () => (lab.stop(), g.canvas.focus()) }, 'Done')),
      );
    } else {
      put(this.body,
        h('div', { class: 'sub big' }, lab.coat ? 'Walk up to a free spot at a bench and start a titration.' : 'First, grab a lab coat and goggles from the rack by the door.'),
        today,
      );
    }
    this.t = 0;
  }
}
