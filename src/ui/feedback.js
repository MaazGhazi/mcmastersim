import { h } from './dom.js';

/* global __BUILD__ */

/** The "Feedback" tab on the right edge, and the little form it opens. Messages go to /api/feedback. */
export class Feedback {
  constructor(root, game) {
    this.game = game;
    this.tab = h('button', { class: 'feedback-tab', title: 'Share feedback', onclick: () => this.open() }, 'Feedback');
    this.text = h('textarea', { maxlength: 1000, rows: 5, placeholder: 'Something broken? Something you’d love to see on campus? Tell us.', 'aria-label': 'Your feedback' });
    this.name = h('input', { type: 'text', maxlength: 40, placeholder: 'Your name (optional)', 'aria-label': 'Your name (optional)' });
    this.status = h('p', { class: 'fb-status', role: 'status', 'aria-live': 'polite' });
    this.send = h('button', { class: 'btn gold', onclick: () => this.submit() }, 'Send');
    this.panel = h(
      'div',
      { class: 'feedback-panel hidden', role: 'dialog', 'aria-label': 'Share feedback' },
      h('button', { class: 'close-x', 'aria-label': 'Close', onclick: () => this.close() }, '×'),
      h('h3', {}, 'Share your feedback'),
      h('p', { class: 'fb-lead' }, 'What should we fix or add next? We read every one.'),
      this.text,
      this.name,
      h('div', { class: 'fb-row' }, this.status, this.send),
    );
    // typing here mustn't walk the player around (and Esc closes the form)
    for (const el of [this.text, this.name]) {
      el.addEventListener('keydown', (e) => {
        e.stopPropagation();
        if (e.key === 'Escape') this.close();
        if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) this.submit();
      });
      el.addEventListener('keyup', (e) => e.stopPropagation());
    }
    root.append(this.tab, this.panel);
  }

  open() {
    if (!this.panel.classList.contains('hidden')) return this.close();
    this.name.value ||= this.game.save?.look?.name || '';
    this.status.textContent = '';
    this.send.disabled = false;
    this.panel.classList.remove('hidden');
    this.text.focus();
  }

  close() {
    this.panel.classList.add('hidden');
    this.game.canvas?.focus();
  }

  async submit() {
    const text = this.text.value.trim();
    if (text.length < 2) return void (this.status.textContent = 'Write a little something first.');
    this.send.disabled = true;
    this.status.textContent = 'Sending…';
    const g = this.game;
    let where = '';
    try {
      if (g.state !== 'title' && g.player) where = g.world.describe(g.player.pos.x, g.player.pos.z).title || '';
    } catch {}
    try {
      const r = await fetch('/api/feedback', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ text, name: this.name.value.trim(), where, build: typeof __BUILD__ === 'string' ? __BUILD__ : '' }),
      });
      if (r.status === 429) throw new Error('That’s a lot of feedback! Try again in a little while.');
      if (!r.ok) throw new Error('Couldn’t send that. Try again in a bit.');
      this.text.value = '';
      this.status.textContent = 'Thanks! Got it.';
      setTimeout(() => this.panel.classList.contains('hidden') || this.close(), 1800);
    } catch (e) {
      this.status.textContent = e.message.startsWith('That') || e.message.startsWith('Couldn') ? e.message : 'Couldn’t send that. Try again in a bit.';
      this.send.disabled = false;
    }
  }
}
