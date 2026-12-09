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
    if (sel?.kind === 'alum' && !g.passport.stamps[sel.id]) {
      detail.append(h('p', {}, h('strong', {}, sel.creator ? 'A McMaster creator is out filming. ' : 'A famous alum is out for a walk. '), `Rumour has it they’ve been seen around ${sel.home}. Walk up to them to say hi.`));
    } else if (sel) {
      const when = g.passport.stamps[sel.id];
      detail.append(...[].concat(
        h('p', {}, h('strong', {}, sel.title + '. '), sel.description, when ? ` Stamped ${new Date(when).toLocaleDateString()}.` : ''),
        sel.pos ? h('button', { class: 'btn', onclick: () => g.showOnMap(sel) }, 'Show on map') : null,
      ).filter(Boolean));
    } else detail.append(...[].concat(h('p', {}, got === items.length ? 'Every stamp collected. You’ve seen the whole campus, Marauder.' : 'Walk, bike or swim (please don’t) to each place to collect its stamp. Pick a slot to see where it is.')).filter(Boolean));

    const slot = (it, i) => {
      const when = g.passport.stamps[it.id];
      const ink = INKS[i % INKS.length];
      const rot = (((i * 37) % 19) - 11) + 'deg';
      return h(
        'button',
        { class: 'slot' + (when ? ' got' : ''), 'aria-label': `${it.title}${when ? ', stamped' : ', not yet stamped'}`, onclick: () => this.render(it.id) },
        when ? h('div', { class: 'stamp', style: { '--ink': ink, '--rot': rot } }, it.code, h('small', {}, new Date(when).toLocaleDateString(undefined, { month: 'short', day: 'numeric' }))) : h('div', { class: 'empty' }, it.kind === 'alum' ? '?' : it.code),
        h('div', { class: 't' }, it.kind === 'alum' ? (when ? it.name : it.creator ? 'Mac creator, not yet met' : 'Famous alum, not yet met') : it.title),
      );
    };
    const places = items.filter((it) => it.kind !== 'alum'), alumni = items.filter((it) => it.kind === 'alum' && !it.creator), creators = items.filter((it) => it.creator);
    const metN = alumni.filter((it) => g.passport.stamps[it.id]).length, creatorN = creators.filter((it) => g.passport.stamps[it.id]).length;

    put(this.el,
      h(
        'div',
        { class: 'passport' },
        h('button', { class: 'close-x', 'aria-label': 'Close passport', onclick: () => g.closePanels() }, '×'),
        h('header', {}, h('div', {}, h('h2', {}, 'Mac Passport'), h('p', {}, `${look.name || 'Mac Student'}${look.faculty ? ', ' + look.faculty : ''}`)), h('div', { class: 'count' }, `${got}/${items.length}`, h('small', {}, 'stamps'))),
        h('div', { class: 'stamps' }, places.map(slot)),
        alumni.length ? h('h3', { class: 'section' }, `Alumni you’ve met ${metN}/${alumni.length}`) : '',
        alumni.length ? h('div', { class: 'stamps' }, alumni.map((it, i) => slot(it, i + places.length))) : '',
        creators.length ? h('h3', { class: 'section' }, `McMaster creators you’ve met ${creatorN}/${creators.length}`) : '',
        creators.length ? h('div', { class: 'stamps' }, creators.map((it, i) => slot(it, i + places.length + alumni.length))) : '',
        detail,
      ),
    );
  }
}
