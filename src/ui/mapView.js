import { h, put } from './dom.js';
import { MAPC } from './mapRender.js';

/** Full-screen campus map: drag to pan, wheel/pinch to zoom, search, click a building, go there. */
export class MapView {
  constructor(root, game) {
    this.game = game;
    this.canvas = h('canvas');
    this.search = h('input', { class: 'map-search', type: 'search', placeholder: 'Find a building or place', 'aria-label': 'Find a building or place', autocomplete: 'off' });
    this.results = h('div', { class: 'map-results', role: 'listbox' });
    this.card = h('div', { class: 'map-card hidden' });
    const legend = (c, t) => h('span', {}, h('i', { style: { background: c } }), t);
    const dot = (style, t) => h('span', {}, h('i', { style: { ...style, borderRadius: '50%', width: '10px', height: '10px', margin: '0 2px' } }), t);
    this.el = h(
      'div',
      { class: 'mapview hidden', role: 'dialog', 'aria-label': 'Campus map' },
      this.canvas,
      h('div', { class: 'map-top' }, this.search, this.results),
      h('button', { class: 'btn gold map-close', onclick: () => game.closeMap() }, 'Close map'),
      h('button', { class: 'btn map-sv', title: 'Open the real place in Google Street View (new tab)', onclick: () => game.openStreetViewHere() }, 'Street View here'),
      h('div', { class: 'map-legend' }, legend(MAPC.campus, 'McMaster buildings'), legend(MAPC.bld, 'Other buildings'), legend(MAPC.wood, 'Woods'), legend(MAPC.water, 'Water'), legend('#fdbf57', 'Passport stamp to find'),
        dot({ background: '#3d8bfd', boxShadow: '0 0 0 2px #fff' }, 'Player'),
        dot({ background: '#3d8bfd', boxShadow: '0 0 0 2.5px #fdbf57, 0 0 0 4.5px #24000f' }, 'Playing tag'),
        dot({ background: '#e0332f', boxShadow: '0 0 0 2.5px #fdbf57, 0 0 0 4.5px #24000f' }, 'IT'),
      ),
      this.card,
    );
    root.appendChild(this.el);
    this.view = { cx: 0, cz: 0, scale: 1, rot: 0, w: 1, h: 1 };
    this.selected = null;

    const pointers = new Map();
    let lastPinch = 0, moved = 0;
    this.canvas.addEventListener('pointerdown', (e) => {
      this.canvas.setPointerCapture(e.pointerId);
      pointers.set(e.pointerId, [e.clientX, e.clientY]);
      moved = 0;
    });
    this.canvas.addEventListener('pointermove', (e) => {
      if (!pointers.has(e.pointerId)) return;
      const prev = pointers.get(e.pointerId);
      pointers.set(e.pointerId, [e.clientX, e.clientY]);
      if (pointers.size === 1) {
        const dx = e.clientX - prev[0], dy = e.clientY - prev[1];
        moved += Math.abs(dx) + Math.abs(dy);
        this.view.cx -= (dx * this.dpr) / this.view.scale;
        this.view.cz -= (dy * this.dpr) / this.view.scale;
      } else if (pointers.size === 2) {
        const [a, b] = [...pointers.values()];
        const d = Math.hypot(a[0] - b[0], a[1] - b[1]);
        if (lastPinch) this.zoomAt((a[0] + b[0]) / 2, (a[1] + b[1]) / 2, d / lastPinch);
        lastPinch = d;
        moved += 10;
      }
      this.draw();
    });
    const up = (e) => {
      pointers.delete(e.pointerId);
      if (pointers.size < 2) lastPinch = 0;
      if (moved < 6 && e.type === 'pointerup') this.pick(e.clientX, e.clientY);
    };
    this.canvas.addEventListener('pointerup', up);
    this.canvas.addEventListener('pointercancel', up);
    this.canvas.addEventListener('wheel', (e) => {
      e.preventDefault();
      this.zoomAt(e.clientX, e.clientY, Math.pow(1.0018, -e.deltaY));
    }, { passive: false });
    this.search.addEventListener('input', () => this.updateResults());
    this.search.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') this.results.querySelector('button')?.click();
      if (e.key === 'Escape') game.closeMap();
      e.stopPropagation();
    });
    addEventListener('resize', () => this.open && this.resize());
  }

  get open() {
    return !this.el.classList.contains('hidden');
  }

  show(center) {
    this.el.classList.remove('hidden');
    this.resize();
    this.view.cx = center.x;
    this.view.cz = center.z;
    this.view.scale = 1.4 * this.dpr;
    this.search.value = '';
    this.updateResults();
    this.draw();
  }

  hide() {
    this.el.classList.add('hidden');
    this.card.classList.add('hidden');
    this.selected = null;
  }

  resize() {
    this.dpr = Math.min(2, devicePixelRatio || 1);
    this.canvas.width = Math.round(innerWidth * this.dpr);
    this.canvas.height = Math.round(innerHeight * this.dpr);
    this.view.w = this.canvas.width;
    this.view.h = this.canvas.height;
  }

  zoomAt(sx, sy, f) {
    const v = this.view;
    const [wx, wz] = this.game.mapRenderer.toWorld(v, sx * this.dpr, sy * this.dpr);
    v.scale = Math.min(12 * this.dpr, Math.max(0.25 * this.dpr, v.scale * f));
    const [nx, nz] = this.game.mapRenderer.toWorld(v, sx * this.dpr, sy * this.dpr);
    v.cx += wx - nx;
    v.cz += wz - nz;
    this.draw();
  }

  draw() {
    if (!this.open) return;
    const g = this.canvas.getContext('2d');
    const R = this.game.mapRenderer;
    R.draw(g, this.view, { highlight: this.selected, labels: true, dpr: 1 });
    const v = this.view;
    // passport stamps still to find
    g.save();
    for (const m of this.game.passportMarkers()) {
      const [sx, sy] = R.toScreen(v, m.x, m.z);
      g.beginPath();
      g.arc(sx, sy, 9 * this.dpr, 0, Math.PI * 2);
      g.fillStyle = m.got ? '#7a003c' : '#fdbf57';
      g.fill();
      g.lineWidth = 2.5 * this.dpr;
      g.strokeStyle = '#24000f';
      g.stroke();
      if (m.got) {
        g.strokeStyle = '#fdbf57';
        g.beginPath();
        g.moveTo(sx - 4 * this.dpr, sy);
        g.lineTo(sx - 1 * this.dpr, sy + 3.5 * this.dpr);
        g.lineTo(sx + 4.5 * this.dpr, sy - 3.5 * this.dpr);
        g.stroke();
      }
    }
    // everyone else on campus
    // (playing tag: thick gold ring; IT: red; while you play tag, everyone else fades back)
    for (const o of [...(this.game.others?.positions() || [])].sort((a, b) => (a.tag ? 1 : 0) - (b.tag ? 1 : 0))) {
      const [sx, sy] = R.toScreen(v, o.x, o.z);
      g.save();
      g.globalAlpha = o.dim ? 0.35 : 1;
      const r = (o.it ? 10 : o.tag ? 9 : 7) * this.dpr;
      if (o.tag) {
        g.beginPath();
        g.arc(sx, sy, r + 4 * this.dpr, 0, Math.PI * 2);
        g.fillStyle = '#24000f';
        g.fill();
      }
      g.beginPath();
      g.arc(sx, sy, r, 0, Math.PI * 2);
      g.fillStyle = o.it ? '#e0332f' : '#3d8bfd';
      g.fill();
      g.lineWidth = (o.tag ? 4 : 2.5) * this.dpr;
      g.strokeStyle = o.tag ? '#fdbf57' : '#fff';
      g.stroke();
      g.font = `600 ${13 * this.dpr}px "Barlow Condensed", sans-serif`;
      g.textAlign = 'center';
      g.lineWidth = 3 * this.dpr;
      g.strokeStyle = 'rgba(36,0,15,0.85)';
      const label = o.it ? `IT · ${o.name}` : o.name;
      g.strokeText(label, sx, sy - 13 * this.dpr);
      g.fillStyle = o.it ? '#ff8c86' : o.tag ? '#fdbf57' : '#fff';
      g.fillText(label, sx, sy - 13 * this.dpr);
      g.restore();
    }
    // you are here
    const p = this.game.player.pos;
    const [px, py] = R.toScreen(v, p.x, p.z);
    const yaw = this.game.rig.yaw;
    g.translate(px, py);
    g.rotate(-yaw);
    g.scale(this.dpr, this.dpr);
    g.beginPath();
    g.moveTo(0, -15);
    g.lineTo(10, 11);
    g.lineTo(0, 6);
    g.lineTo(-10, 11);
    g.closePath();
    g.fillStyle = '#fdbf57';
    g.fill();
    g.lineWidth = 3;
    g.strokeStyle = '#24000f';
    g.stroke();
    g.restore();
  }

  pick(sx, sy) {
    const [x, z] = this.game.mapRenderer.toWorld(this.view, sx * this.dpr, sy * this.dpr);
    const b = this.game.mapRenderer.buildingAt(x, z);
    if (b) this.select(b);
    else {
      // drop the little Street View person anywhere: a card for that spot
      const d = this.game.world.describe(x, z);
      this.focusPoint({ name: d.title || 'This spot', x, z, keepView: true });
    }
  }

  select(b, center = false) {
    this.selected = b;
    if (center) {
      this.view.cx = b.cx;
      this.view.cz = b.cz;
      this.view.scale = Math.max(this.view.scale, 2.2 * this.dpr);
    }
    const info = this.game.buildingInfo(b);
    put(this.card,
      h('div', { class: 'hd' }, info.code ? h('div', { class: 'code' }, info.code) : null, h('h3', {}, info.title)),
      info.blurb ? h('p', {}, info.blurb) : null,
      h('div', { class: 'row' },
        h('button', { class: 'btn', onclick: () => this.game.goTo(b) }, 'Go there'),
        h('button', { class: 'btn quiet', title: 'Open the real building in Google Street View (new tab)', onclick: () => this.game.openStreetViewOf(b) }, 'Street View'),
        h('button', { class: 'btn quiet', onclick: () => (this.card.classList.add('hidden'), (this.selected = null), this.draw()) }, 'Close')),
    );
    this.card.classList.remove('hidden');
    this.draw();
  }

  updateResults() {
    const q = this.search.value.trim().toLowerCase();
    this.results.replaceChildren();
    if (!q) return;
    const items = this.game.searchIndex().filter((it) => it.text.includes(q)).slice(0, 8);
    for (const it of items) {
      this.results.appendChild(
        h('button', { role: 'option', onclick: () => { this.search.value = ''; this.results.replaceChildren(); if (it.building) this.select(it.building, true); else this.focusPoint(it); } }, it.code ? h('span', { class: 'code' }, it.code) : null, it.name),
      );
    }
    if (!items.length) this.results.appendChild(h('div', { style: { padding: '12px 14px', fontSize: '15px' } }, `Nothing on the map matches “${this.search.value}”. Try a building code like JHE or MDCL.`));
  }

  focusPoint(it) {
    if (!it.keepView) {
      this.view.cx = it.x;
      this.view.cz = it.z;
      this.view.scale = Math.max(this.view.scale, 2.4 * this.dpr);
    }
    this.selected = null;
    put(this.card,
      h('div', { class: 'hd' }, h('h3', {}, it.name)),
      it.blurb ? h('p', {}, it.blurb) : null,
      h('div', { class: 'row' },
        h('button', { class: 'btn', onclick: () => this.game.goToPoint(it.x, it.z) }, 'Go there'),
        h('button', { class: 'btn quiet', title: 'Open this spot in Google Street View (new tab)', onclick: () => this.game.openStreetView(it.x, it.z) }, 'Street View')),
    );
    this.card.classList.remove('hidden');
    this.draw();
  }
}
