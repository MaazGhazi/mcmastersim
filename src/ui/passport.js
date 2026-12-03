import { h, put } from './dom.js';

const INKS = ['#7a003c', '#1f3b70', '#2f6b4f', '#7a003c', '#5b2a86'];

export class PassportView {
  constructor(root, game) {
    this.game = game;
    this.el = h('div', { class: 'overlay hidden', role: 'dialog', 'aria-label': 'Mac passport', onclick: (e) => e.target === this.el && game.closePanels() });
    root.appendChild(this.el);
  }

  get open() {
    return !this.el.classList.contains('hidden');
  }

  show() {
    this.render();
    this.el.classList.remove('hidden');
    this.el.querySelector('button')?.focus();
  }

  hide() {
    this.el.classList.add('hidden');
  }

  render(selectedId) {
    const g = this.game;
    const items = g.passport.items;
    const got = items.filter((i) => g.passport.stamps[i.id]).length;
    const look = g.save.look || {};
    const detail = h('div', { class: 'detail' });
    const sel = items.find((i) => i.id === selectedId);
    if (sel) {
      const when = g.passport.stamps[sel.id];
      detail.append(...[].concat(
        h('p', {}, h('strong', {}, sel.title + '. '), sel.description, when ? ` Stamped ${new Date(when).toLocaleDateString()}.` : ''),
        sel.pos ? h('button', { class: 'btn', onclick: () => g.showOnMap(sel) }, 'Show on map') : null,
      ).filter(Boolean));
    } else detail.append(...[].concat(h('p', {}, got === items.length ? 'Every stamp collected. You’ve seen the whole campus, Marauder.' : 'Walk, bike or swim (please don’t) to each place to collect its stamp. Pick a slot to see where it is.')).filter(Boolean));

    const slots = items.map((it, i) => {
      const when = g.passport.stamps[it.id];
      const ink = INKS[i % INKS.length];
      const rot = (((i * 37) % 19) - 11) + 'deg';
      return h(
        'button',
        { class: 'slot' + (when ? ' got' : ''), 'aria-label': `${it.title}${when ? ', stamped' : ', not yet stamped'}`, onclick: () => this.render(it.id) },
        when ? h('div', { class: 'stamp', style: { '--ink': ink, '--rot': rot } }, it.code, h('small', {}, new Date(when).toLocaleDateString(undefined, { month: 'short', day: 'numeric' }))) : h('div', { class: 'empty' }, it.code),
        h('div', { class: 't' }, it.title),
      );
    });

    put(this.el,
      h(
        'div',
        { class: 'passport' },
        h('button', { class: 'close-x', 'aria-label': 'Close passport', onclick: () => g.closePanels() }, '×'),
        h('header', {}, h('div', {}, h('h2', {}, 'Mac Passport'), h('p', {}, `${look.name || 'Mac Student'}${look.faculty ? ', ' + look.faculty : ''}`)), h('div', { class: 'count' }, `${got}/${items.length}`, h('small', {}, 'stamps'))),
        h('div', { class: 'stamps' }, slots),
        detail,
      ),
    );
  }
}
