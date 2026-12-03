import { FACULTIES } from '../data/flavour.js';
import { CLOTH, DEFAULT_LOOK, HAIR_COL, HAIR_STYLES, SKIN, TOPS } from '../player/character.js';
import { h, put } from './dom.js';

const HAIR_NAMES = { short: 'Short', buzz: 'Buzz', long: 'Long', bun: 'Bun', curly: 'Curly', ponytail: 'Ponytail', none: 'None' };
const TOP_NAMES = { hoodie: 'Hoodie', tee: 'T-shirt', jacket: 'Jacket', coveralls: 'Coveralls' };
const SHOES = ['#ece8df', '#1b1b1d', '#7a003c', '#b3262d', '#1f3b70', '#c7a98a', '#fdbf57'];
const COLOUR_NAMES = { '#7a003c': 'Maroon', '#fdbf57': 'Gold', '#2e3338': 'Slate', '#ece8df': 'Off-white', '#1f3b70': 'Navy', '#2f6b4f': 'Forest', '#b3262d': 'Red', '#5b4a8a': 'Purple', '#d9772b': 'Orange', '#8fb3c9': 'Sky', '#1b1b1d': 'Black', '#c7a98a': 'Tan' };

/** A MacID in the familiar surname-plus-initial style, from the player's name. */
export function macId(name) {
  const parts = (name || '').toLowerCase().replace(/[^a-z\s-]/g, '').trim().split(/\s+/).filter(Boolean);
  if (!parts.length) return 'student1';
  const last = parts.length > 1 ? parts[parts.length - 1] : parts[0];
  const first = parts.length > 1 ? parts[0][0] : '';
  let n = 0;
  for (const c of name) n = (n * 31 + c.charCodeAt(0)) % 97;
  return `${last.slice(0, 7)}${first}${(n % 9) + 1}`;
}

export class StudentCard {
  constructor(root, game) {
    this.game = game;
    this.el = h('div', { class: 'cardview hidden', role: 'dialog', 'aria-label': 'Student card' });
    root.appendChild(this.el);
  }

  get open() {
    return !this.el.classList.contains('hidden');
  }

  show(look, { first = false } = {}) {
    this.original = { ...look };
    this.look = { ...DEFAULT_LOOK, ...look };
    this.first = first;
    this.render();
    this.el.classList.remove('hidden');
    this.el.querySelector('input')?.focus();
  }

  hide() {
    this.el.classList.add('hidden');
  }

  set(patch) {
    Object.assign(this.look, patch);
    this.game.previewLook(this.look);
    this.render();
  }

  render() {
    const L = this.look;
    const swatches = (list, cur, key, label, names) =>
      h('div', { class: 'swatches', role: 'group', 'aria-label': label }, list.map((c, i) => {
        const val = typeof cur === 'number' ? i : c;
        return h('button', { class: 'sw', style: { background: c }, 'aria-pressed': String(val === cur), 'aria-label': names?.[c] || `${label} ${i + 1}`, onclick: () => this.set({ [key]: val }) });
      }));
    const pills = (list, cur, key, names, label) =>
      h('div', { class: 'pills', role: 'group', 'aria-label': label }, list.map((v) => h('button', { class: 'pill', 'aria-pressed': String(v === cur), onclick: () => this.set({ [key]: v }) }, names[v] || v)));
    const toggle = (key, text) => h('button', { class: 'pill', 'aria-pressed': String(!!L[key]), onclick: () => this.set({ [key]: !L[key] }) }, text);

    const name = h('input', { id: 'card-name', value: L.name, maxlength: 28, autocomplete: 'off', spellcheck: 'false' });
    const idOut = h('div', { class: 'macid' }, macId(L.name));
    name.addEventListener('input', () => {
      this.look.name = name.value;
      idOut.textContent = macId(name.value);
    });
    name.addEventListener('keydown', (e) => e.stopPropagation());
    const fac = h('select', { id: 'card-fac', onchange: (e) => this.set({ faculty: e.target.value }) }, FACULTIES.map((f) => h('option', { value: f, selected: f === L.faculty }, f)));

    put(this.el,
      h('div', { class: 'card-hint' }, 'Drag the character to turn them around.'),
      h(
        'div',
        { class: 'card' },
        h('div', { class: 'card-top' }, h('h2', {}, 'Student card'), h('span', {}, this.first ? 'Make yours before you head out' : 'McMaster Simulator')),
        h('div', { class: 'card-id' },
          h('div', { class: 'field' }, h('label', { for: 'card-name' }, 'Name'), name),
          h('div', { class: 'field' }, h('span', { class: 'lbl' }, 'MacID'), idOut),
          h('div', { class: 'field wide' }, h('label', { for: 'card-fac' }, 'Faculty or program'), fac),
        ),
        h('div', { class: 'card-body' },
          h('div', { class: 'opt' }, h('span', { class: 'lbl' }, 'Skin'), swatches(SKIN, L.skin, 'skin', 'Skin tone')),
          h('div', { class: 'opt' }, h('span', { class: 'lbl' }, 'Hair'), pills(HAIR_STYLES, L.hair, 'hair', HAIR_NAMES, 'Hair style'), swatches(HAIR_COL, L.hairCol, 'hairCol', 'Hair colour')),
          h('div', { class: 'opt' }, h('span', { class: 'lbl' }, 'Top'), pills(TOPS, L.top, 'top', TOP_NAMES, 'Top'), swatches(CLOTH, L.topCol, 'topCol', 'Top colour', COLOUR_NAMES)),
          L.top !== 'coveralls' ? h('div', { class: 'opt' }, h('span', { class: 'lbl' }, 'Pants'), swatches(CLOTH, L.pants, 'pants', 'Pants colour', COLOUR_NAMES)) : null,
          h('div', { class: 'opt' }, h('span', { class: 'lbl' }, 'Shoes'), swatches(SHOES, L.shoes, 'shoes', 'Shoe colour', COLOUR_NAMES)),
          h('div', { class: 'opt' }, h('span', { class: 'lbl' }, 'Extras'), h('div', { class: 'pills' }, toggle('backpack', 'Backpack'), toggle('glasses', 'Glasses'), toggle('toque', 'Toque'), toggle('headphones', 'Headphones'))),
          L.backpack ? h('div', { class: 'opt' }, h('span', { class: 'lbl' }, 'Backpack colour'), swatches(CLOTH, L.backpackCol, 'backpackCol', 'Backpack colour', COLOUR_NAMES)) : null,
          L.toque ? h('div', { class: 'opt' }, h('span', { class: 'lbl' }, 'Toque colour'), swatches(CLOTH, L.toqueCol, 'toqueCol', 'Toque colour', COLOUR_NAMES)) : null,
        ),
        h('div', { class: 'card-actions' },
          !this.first ? h('button', { class: 'btn quiet', onclick: () => this.game.closeCard(false, this.original) }, 'Cancel') : null,
          h('button', { class: 'btn', onclick: () => this.game.closeCard(true, { ...this.look, name: this.look.name.trim() || 'Mac Student' }) }, this.first ? 'Save card and play' : 'Save card'),
        ),
      ),
    );
  }
}
