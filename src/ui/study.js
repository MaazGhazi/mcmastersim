import { clock, LENGTHS } from '../game/study.js';
import { h, put } from './dom.js';

const hours = (m) => (m < 60 ? `${m} min` : `${Math.floor(m / 60)} h ${m % 60 ? `${m % 60} min` : ''}`.trim());
const endsAt = (ms) => new Date(ms).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });

/** The study card you see inside a library: the focus timer, and who else is in the library and what they're up to. */
export class StudyPanel {
  constructor(root, game) {
    this.game = game;
    this.body = h('div', { class: 'body' });
    this.people = h('div', { class: 'people' });
    this.count = h('span', { class: 'count' });
    this.title = h('span', {}, 'Study');
    this.el = h('div', { class: 'study off', role: 'region', 'aria-label': 'Study session' }, h('div', { class: 'hd' }, this.title, this.count), this.body, this.people);
    root.prepend(this.el); // (before the tag scoreboard, which moves out of its way)
    this.key = '';
    this.t = 0;
    this.confirm = false;
  }

  /** The others in the library, people with a focus timer on first. */
  others() {
    const now = performance.now(), out = [];
    const here = this.game.inside?.code;
    for (const [id, r] of this.game.others.remote) {
      if (!here || r.inside !== here) continue;
      const secs = r.study ? Math.max(0, (r.study.end - now) / 1000) : 0;
      out.push({ id, name: r.name, kind: secs > 0 ? r.study.kind : null, secs, mins: r.study?.mins || 0 });
    }
    return out.sort((a, b) => (a.kind === 'focus' ? 0 : 1) - (b.kind === 'focus' ? 0 : 1) || a.name.localeCompare(b.name));
  }

  update(dt) {
    const g = this.game, st = g.study, show = !!g.inside?.study || !!st.session;
    this.el.classList.toggle('off', !show);
    if (!show) return void (this.key = '');
    const label = `${g.inside?.short || st.where || 'Library'} · Study`;
    if (this.title.textContent !== label) this.title.textContent = label;
    const s = st.session, others = this.others();
    const joinable = !s && st.seat ? others.filter((o) => o.kind === 'focus' && o.secs > 90).slice(0, 2) : [];
    const key = [g.inside ? 1 : 0, st.seat?.i ?? '-', s?.kind, s?.end, st.result?.mins, st.result?.early, st.stats.len, st.stats.notify, st.stats.mins, this.confirm, joinable.map((o) => o.id + o.name).join('/')].join('|');
    if (key !== this.key) (this.key = key), this.render(joinable);
    // the clock, and the list of who's here, tick along without rebuilding the card
    if (s && this.timeEl) {
      this.timeEl.textContent = clock(st.remaining);
      this.barEl.style.transform = `scaleX(${Math.min(1, Math.max(0, 1 - (st.remaining / (s.total * 60))))})`;
    }
    for (const b of this.joinEls || []) {
      const o = others.find((q) => q.id === b.dataset.id);
      if (o) b.lastChild.textContent = `${clock(o.secs)} left`;
    }
    if ((this.t -= dt) > 0) return;
    this.t = 1;
    const me = g.player.char.look.name;
    const rows = [{ name: me, kind: s?.kind || null, secs: st.remaining, me: true }, ...others];
    this.count.textContent = g.inside ? `${rows.length + g.inside.npcs.length - 2} here` : '';
    put(
      this.people,
      others.length ? h('div', { class: 'lbl' }, 'In the library') : null,
      others.length ? rows.map((r) => h('div', { class: 'row' + (r.me ? ' me' : '') + (r.kind === 'focus' ? ' on' : '') }, h('span', {}, r.name), h('span', {}, r.kind === 'focus' ? `Focus ${clock(r.secs)}` : r.kind === 'break' ? `Break ${clock(r.secs)}` : 'Around'))) : null,
      !others.length && g.inside && g.others.net ? h('div', { class: 'alone' }, 'No other players in here yet. Send a friend the link and study together.') : null,
    );
  }

  render(joinable) {
    const g = this.game, st = g.study, s = st.session, S = st.stats;
    this.timeEl = this.barEl = null;
    this.joinEls = [];
    const stats = S.mins ? h('div', { class: 'stats' }, [`${hours(st.today())} today`, st.streak() > 1 ? `${st.streak()}-day streak` : null, `${hours(S.mins)} in all`].filter(Boolean).join(' · ')) : null;
    const timer = (label, sub) => [
      h('div', { class: 'lbl' }, label),
      (this.timeEl = h('div', { class: 'time', role: 'timer' }, clock(st.remaining))),
      h('div', { class: 'bar' }, (this.barEl = h('b'))),
      h('div', { class: 'sub' }, sub),
    ];
    let kids;
    if (s?.kind === 'focus') {
      kids = [
        timer(s.with ? `Focusing with ${s.with}` : 'Focusing', `Until ${endsAt(s.end)}. Go do your work in another tab or window: the timer keeps running and everyone here still sees you studying.`),
        h('div', { class: 'btns' }, this.confirm
          ? [h('button', { class: 'btn', onclick: () => ((this.confirm = false), st.finish(true)) }, 'Yes, end it now'), h('button', { class: 'btn quiet', onclick: () => (this.confirm = false) }, 'Keep going')]
          : h('button', { class: 'btn quiet', onclick: () => (this.confirm = true) }, 'End session early')),
      ];
    } else if (s?.kind === 'break') {
      kids = [timer('On a break', `Until ${endsAt(s.end)}. ${g.inside?.breakTip || 'Stretch your legs.'}`), h('div', { class: 'btns' }, h('button', { class: 'btn quiet', onclick: () => ((st.session.end = Date.now()), st.tick()) }, 'End break'))];
    } else if (st.result && st.seat) {
      const r = st.result;
      kids = [
        h('div', { class: 'lbl' }, r.early ? 'Session ended' : 'Session done'),
        h('div', { class: 'done' }, r.mins >= 1 ? `+${r.mins} min` : 'Under a minute'),
        stats,
        h('div', { class: 'btns' }, h('button', { class: 'btn gold', onclick: () => st.start(S.len) }, `Go again · ${S.len} min`), h('button', { class: 'btn quiet', onclick: () => st.startBreak(5) }, '5 min break')),
        h('div', { class: 'sub' }, 'Move, or press E, to stand up.'),
      ];
    } else if (st.seat) {
      this.confirm = false;
      const note = window.Notification && !g.touch // (phones don't allow a page to do this)
        ? h('label', { class: 'check' }, h('input', { type: 'checkbox', checked: !!S.notify && Notification.permission === 'granted', onchange: (e) => st.setNotify(e.target.checked).then(() => (this.key = '')) }), 'Notify me when the timer ends')
        : null;
      kids = [
        h('div', { class: 'lbl' }, 'Focus for'),
        h('div', { class: 'pills', role: 'group', 'aria-label': 'Session length' }, LENGTHS.map((m) => h('button', { class: 'pill', 'aria-pressed': String(S.len === m), onclick: () => ((S.len = m), (this.key = '')) }, `${m}`)), h('span', {}, 'min')),
        h('div', { class: 'btns' }, h('button', { class: 'btn gold', onclick: () => st.start(S.len) }, 'Start focusing')),
        joinable.map((o) => {
          const b = h('button', { class: 'btn join', 'data-id': o.id, onclick: () => st.start(0, { name: o.name, secs: o.secs - (performance.now() - b._t) / 1000, mins: o.mins }) }, h('span', {}, `Join ${o.name}’s timer`), h('small', {}, `${clock(o.secs)} left`));
          b._t = performance.now();
          this.joinEls.push(b);
          return b;
        }),
        note,
        stats,
        h('div', { class: 'sub' }, 'Move, or press E, to stand up.'),
      ];
    } else {
      kids = [h('div', { class: 'sub big' }, 'Find a free seat and press ', h('kbd', { class: 'k' }, 'E'), ' to sit down. Then start a focus timer and study alongside everyone else in here.'), stats];
    }
    put(this.body, kids);
    this.t = 0;
  }
}
