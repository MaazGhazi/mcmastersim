import { h } from './dom.js';

/** On-screen controls for touch devices: a floating joystick (left half) and action buttons. */
export class TouchControls {
  static wanted() {
    return matchMedia('(pointer: coarse)').matches || 'ontouchstart' in window;
  }

  constructor(root, game) {
    this.game = game;
    const input = game.input;
    this.knob = h('i');
    this.stick = h('div', { class: 'stick' }, this.knob);
    const tap = (label, key, aria) =>
      h('button', {
        'aria-label': aria || label,
        onpointerdown: (e) => {
          e.preventDefault();
          input.press(key);
        },
      }, label);
    this.runBtn = h('button', {
      'aria-label': 'Run',
      'aria-pressed': 'false',
      onpointerdown: (e) => {
        e.preventDefault();
        const on = !input.down.has('Shift');
        if (on) input.down.add('Shift');
        else input.down.delete('Shift');
        this.runBtn.setAttribute('aria-pressed', String(on));
      },
    }, 'Run');
    this.el = h('div', { class: 'touch hidden' }, this.stick, h('div', { class: 'btns' }, tap('Jump', 'Space'), this.runBtn, tap('Bike', 'KeyB'), tap('Snow', 'KeyF', 'Throw a snowball'), tap('Use', 'KeyE', 'Interact'), tap('Map', 'KeyM'), tap('Missions', 'KeyQ'), tap('Menu', 'Escape')));
    root.appendChild(this.el);
    input.onStick = (x, y, dx, dy, on) => {
      this.stick.style.display = on ? 'block' : 'none';
      if (!on) return;
      this.stick.style.left = `${x}px`;
      this.stick.style.top = `${y}px`;
      this.knob.style.transform = `translate(${dx}px, ${dy}px)`;
    };
  }

  show(on) {
    this.el.classList.toggle('hidden', !on);
  }
}
