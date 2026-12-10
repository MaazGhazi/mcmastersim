import { fmt } from '../game/missions.js';
import { h, put } from './dom.js';

const TABS = [
  ['story', 'Story'],
  ['races', 'Races'],
  ['hunts', 'Hunts'],
  ['daily', 'Daily'],
];

/** The missions board: story missions, races, scavenger hunts and today's dailies. */
export class MissionsView {
  constructor(root, game) {
    this.game = game;
    this.tab = 'story';
    this.el = h('div', { class: 'overlay hidden', role: 'dialog', 'aria-label': 'Missions', onclick: (e) => e.target === this.el && game.closePanels() });
    root.appendChild(this.el);
  }

  show() {
    this.render();
    this.el.classList.remove('hidden');
    this.el.querySelector('.tabs button[aria-selected="true"]')?.focus();
  }

  hide() {
    this.el.classList.add('hidden');
  }

  render() {
    const g = this.game, M = g.missions, D = M.data, act = M.active;
    const isActive = (kind, id) => act && act.kind === kind && (act.m || act.r || act.hn).id === id;
    const go = (fn) => () => {
      g.closePanels();
      fn();
    };
    const stopBtn = h('button', { class: 'btn quiet', onclick: () => (M.stop(), this.render()) }, 'Stop');

    let list;
    if (this.tab === 'story') {
      list = M.story.map((m) => {
        const done = D.done[m.id];
        return h('div', { class: 'mrow' + (done ? ' done' : '') },
          h('div', { class: 'badge' }, m.code),
          h('div', { class: 'body' }, h('h4', {}, m.title, done ? h('span', { class: 'tick' }, 'Done') : ''), h('p', {}, m.blurb), h('p', { class: 'meta' }, `${m.steps.length} steps${m.steps.some((s) => s.time) ? ' · timed' : ''}`)),
          isActive('story', m.id) ? stopBtn : h('button', { class: 'btn', onclick: go(() => M.startStory(m.id)) }, done ? 'Play again' : 'Start'),
        );
      });
    } else if (this.tab === 'races') {
      list = [
        h('p', { class: 'lead' }, 'Race the clock. If other players are on campus, they get an invite and 10 seconds to join, then everyone starts together. ',
          h('button', { class: 'btn quiet small', onclick: () => (M.muteInvites(!D.noInvites), this.render()) }, D.noInvites ? 'Invites from others: off. Turn on' : 'Invites from others: on. Turn off')),
        ...M.races.map((r) => {
        const best = D.best[r.id];
        const medal = best == null ? null : best <= r.medals[0] ? 'Gold' : best <= r.medals[1] ? 'Silver' : best <= r.medals[2] ? 'Bronze' : null;
        return h('div', { class: 'mrow' },
          h('div', { class: 'badge medal ' + (medal || 'none').toLowerCase() }, medal ? medal[0] : r.bike ? 'BIKE' : 'RUN'),
          h('div', { class: 'body' }, h('h4', {}, r.title), h('p', {}, r.blurb), h('p', { class: 'meta' }, `${Math.round(r.dist / 10) * 10} m as the crow flies · Gold ${fmt(r.medals[0])} · Silver ${fmt(r.medals[1])} · Bronze ${fmt(r.medals[2])}${best != null ? ` · Your best ${fmt(best)}` : ''}`)),
          isActive('race', r.id) ? stopBtn : h('button', { class: 'btn', onclick: () => M.startRace(r.id) }, best != null ? 'Race again' : 'Race'),
        );
      })];
    } else if (this.tab === 'hunts') {
      list = M.hunts.map((hn) => {
        const n = (D.hunts[hn.id] || []).length, total = hn.spots.length, done = D.done[hn.id];
        return h('div', { class: 'mrow' + (done ? ' done' : '') },
          h('div', { class: 'badge' }, `${n}/${total}`),
          h('div', { class: 'body' }, h('h4', {}, hn.title, done ? h('span', { class: 'tick' }, 'Done') : ''), h('p', {}, hn.blurb), h('p', { class: 'meta' }, 'No map markers. The tracker tells you how far the nearest one is.')),
          isActive('hunt', hn.id) ? stopBtn : h('button', { class: 'btn', onclick: go(() => M.startHunt(hn.id)) }, n >= total ? 'Hunt again' : n ? 'Keep hunting' : 'Start hunting'),
        );
      });
    } else {
      M.ensureDaily();
      const d = D.daily;
      list = [
        h('p', { class: 'lead' }, `Three new ones every day. They count while you play: no need to start them.${D.streak ? ` Streak: ${D.streak} day${D.streak > 1 ? 's' : ''}.` : ''}`),
        ...d.tasks.map((t) => {
          const target = M.dailyTarget(t);
          const pct = Math.round((t.prog / t.amount) * 100);
          const amount = t.kind === 'walk' || t.kind === 'bike' ? `${Math.floor(t.prog)} / ${t.amount} m` : t.kind === 'sit' ? `${Math.floor(t.prog)} / ${t.amount} s` : '';
          return h('div', { class: 'mrow' + (t.done ? ' done' : '') },
            h('div', { class: 'badge' }, t.done ? '✓' : `${pct}%`),
            h('div', { class: 'body' }, h('h4', {}, M.dailyText(t)), amount ? h('div', { class: 'bar' }, h('b', { style: { transform: `scaleX(${t.prog / t.amount})` } })) : '', amount ? h('p', { class: 'meta' }, amount) : ''),
            target && !t.done ? h('button', { class: 'btn quiet', onclick: () => g.showOnMap({ pos: target.at(g.player.pos), title: M.dailyText(t), description: 'Today’s daily mission.' }) }, 'Show on map') : '',
          );
        }),
      ];
    }

    const storyDone = M.story.filter((m) => D.done[m.id]).length;
    const golds = M.races.filter((r) => D.best[r.id] != null && D.best[r.id] <= r.medals[0]).length;
    put(this.el,
      h('div', { class: 'passport missions' },
        h('button', { class: 'close-x', 'aria-label': 'Close missions', onclick: () => g.closePanels() }, '×'),
        h('header', {}, h('div', {}, h('h2', {}, 'Missions'), h('p', {}, act ? `Now: ${M.title()}. R retries the last one.` : 'Pick one. A gold beam and the minimap diamond show where to go.')), h('div', { class: 'count' }, `${storyDone}/${M.story.length}`, h('small', {}, `story · ${golds} gold`))),
        h('div', { class: 'tabs', role: 'tablist' }, TABS.map(([k, label]) => h('button', { role: 'tab', 'aria-selected': String(this.tab === k), onclick: () => ((this.tab = k), this.render()) }, label))),
        h('div', { class: 'mlist' }, list),
      ),
    );
  }
}
