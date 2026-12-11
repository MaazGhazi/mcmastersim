import * as THREE from 'three';
import { formatTime, h, ICON } from './dom.js';

export class HUD {
  constructor(root, game) {
    this.game = game;
    this.el = h('div', { id: 'hud', class: 'off' });
    root.appendChild(this.el);

    this.whereCode = h('div', { class: 'code' });
    this.whereName = h('div', { class: 'name' });
    this.where = h('div', { class: 'where', role: 'status', 'aria-live': 'polite' }, this.whereCode, this.whereName);

    this.timeText = h('span');
    this.timeIcon = h('span', { style: { display: 'grid' } }, ICON.sun());
    this.passText = h('span');
    this.chips = h(
      'div',
      { class: 'chips' },
      h('div', { class: 'chip', title: 'Time of day' }, this.timeIcon, this.timeText),
      (this.peopleChip = h('div', { class: 'chip off', title: 'Real players on campus right now' }, ICON.people(), (this.peopleText = h('span')))),
      (this.totalChip = h('div', { class: 'chip off', title: 'Everyone who has played McMaster Simulator so far' }, ICON.people(), (this.totalText = h('span')))),
      h('button', { class: 'chip', title: 'Missions (Q)', onclick: () => game.openMissions() }, ICON.flag(), h('span', { class: 'long' }, 'Missions')),
      h('button', { class: 'chip', title: 'Open your passport (J)', onclick: () => game.openPassport() }, ICON.stamp(), this.passText),
    );
    // the active mission: what to do next, how far, and the clock
    this.trackHead = h('div', { class: 'hd' });
    this.trackText = h('div', { class: 'tx' });
    this.trackSub = h('div', { class: 'sub' });
    this.trackClock = h('div', { class: 'clock' });
    this.tracker = h('div', { class: 'tracker off', role: 'status', 'aria-live': 'polite' }, h('div', { class: 'row' }, this.trackHead, this.trackClock), this.trackText, this.trackSub);
    this.countdown = h('div', { class: 'countdown off', 'aria-live': 'assertive' });

    this.mapCanvas = h('canvas', { width: 392, height: 392 });
    this.minimap = h('button', { class: 'minimap', title: 'Open the campus map (M)', 'aria-label': 'Open the campus map', onclick: () => game.openMap() }, this.mapCanvas, (this.north = h('div', { class: 'north' }, 'N')));

    const key = (k, t) => h('div', {}, h('kbd', { class: 'k' }, k), t);
    this.keys = h('div', { class: 'keys' }, key('W A S D', 'Walk'), key('Shift', 'Sprint'), key('Space', 'Jump'), key('Drag', 'Look around'), key('B', 'Bike'), key('E', 'Interact'), key('M', 'Map'), key('J', 'Passport'), key('Q', 'Missions'), key('V', 'First person'), key('Enter', 'Chat'), key('G', 'Play tag'), key('F', 'Snowball'), key('X', 'Push'), key('Esc', 'Menu'), key('H', 'Hide these tips'));

    this.promptText = h('span');
    this.prompt = h('div', { class: 'prompt off' }, h('kbd', { class: 'k' }, 'E'), this.promptText);
    this.labels = h('div', { class: 'labels', 'aria-hidden': 'true' });
    this.toasts = h('div', { class: 'toasts', role: 'status', 'aria-live': 'polite' });
    // chat with the others on campus, and the scoreboard while playing tag
    this.chatLog = h('div', { class: 'chat-log', role: 'log', 'aria-live': 'polite' });
    this.chatInput = h('input', { class: 'chat-input', type: 'text', maxlength: 140, enterkeyhint: 'send', placeholder: 'Say something (Enter to send, Esc to close)', 'aria-label': 'Chat message' });
    this.chat = h('div', { class: 'chat' }, this.chatLog, this.chatInput);
    this.chatInput.addEventListener('keydown', (e) => {
      e.stopPropagation();
      if (e.key === 'Enter') {
        const t = this.chatInput.value.trim();
        this.chatInput.value = '';
        if (t) this.onChat?.(t);
        this.closeChat();
      } else if (e.key === 'Escape') this.closeChat();
    });
    this.chatInput.addEventListener('blur', () => this.closeChat());
    this.board = h('div', { class: 'tagboard off', 'aria-live': 'polite' });
    // group races: the invite when someone starts one, and the results board
    this.raceBoard = h('div', { class: 'tagboard raceboard off', 'aria-live': 'polite' });
    this.inviteText = h('div', { class: 'tx' });
    this.inviteSub = h('div', { class: 'sub' });
    this.inviteJoin = h('button', { class: 'btn gold' }, 'Join ', h('kbd', {}, 'Y'));
    this.inviteIgnore = h('button', { class: 'btn quiet' }, 'Ignore');
    this.inviteMute = h('button', { class: 'mute', title: 'Stop getting race invites' }, 'Turn off invites');
    this.invite = h('div', { class: 'invite off', role: 'status', 'aria-label': 'Race invite' }, h('div', {}, this.inviteText, this.inviteSub, this.inviteMute), this.inviteJoin, this.inviteIgnore);
    // today's challenge, top and centre
    this.chText = h('div', { class: 'tx' });
    this.chSub = h('div', { class: 'sub' });
    this.challenge = h('div', { class: 'challenge off', role: 'status' }, h('div', { class: 'hd' }, 'Daily challenge'), this.chText, this.chSub);
    this.el.append(this.challenge);
    // what's new in this release, when you join
    this.news = h('div', { class: 'news off', role: 'status', 'aria-label': 'What’s new' });
    this.el.append(this.news);
    this.el.append(this.labels, this.where, this.tracker, this.countdown, this.chips, this.minimap, this.keys, this.chat, this.board, this.raceBoard, this.invite, this.prompt, this.toasts);

    this.lastWhere = '';
    this.tagPool = [];
    this.v3 = new THREE.Vector3();
    this.keysTimer = 0;
  }

  get chatOpen() {
    return this.chat.classList.contains('open');
  }

  openChat(onSend) {
    this.onChat = onSend;
    this.chat.classList.add('open');
    this.chatInput.focus();
  }

  closeChat() {
    if (!this.chatOpen) return;
    this.chat.classList.remove('open');
    this.chatInput.blur();
    this.game.canvas?.focus();
  }

  /** A line in the chat: { name, text, me, note } (note: a system line, like someone joining). */
  addChat({ name, text, me, note }) {
    const line = h('div', { class: 'line' + (me ? ' me' : '') + (note ? ' note' : '') }, name ? h('b', {}, name) : '', text);
    this.chatLog.appendChild(line);
    while (this.chatLog.children.length > 8) this.chatLog.firstChild.remove();
    setTimeout(() => line.classList.add('old'), 14000);
  }

  /** Tag scoreboard: [{ name, it, secs, me }], least time as "it" first; null hides it. */
  setTagBoard(rows) {
    if (!rows) return this.board.classList.add('off');
    this.board.classList.remove('off');
    const fmt = (t) => `${Math.floor(t / 60)}:${String(Math.floor(t % 60)).padStart(2, '0')}`;
    const me = rows.find((r) => r.me);
    this.board.replaceChildren(
      h('div', { class: 'head' + (me?.it ? ' hot' : '') }, me?.it ? "You're IT! Tag someone" : 'Tag: stay away from IT'),
      ...rows.map((r) => h('div', { class: 'row' + (r.it ? ' it' : '') + (r.me ? ' me' : '') }, h('span', {}, (r.it ? 'IT · ' : '') + r.name), h('span', {}, fmt(r.secs)))),
      h('div', { class: 'foot' }, 'Time spent as IT. On the map: gold ring = in tag, red = IT. G to leave'),
    );
  }

  show(on) {
    this.el.classList.toggle('off', !on);
  }

  setKeysVisible(v) {
    this.keys.classList.toggle('faded', !v);
  }

  setWhere(info) {
    const key = info.title + '|' + (info.sub || '') + '|' + (info.note || '');
    if (key === this.lastWhere) return;
    this.lastWhere = key;
    this.where.classList.add('swap');
    setTimeout(() => {
      this.whereCode.replaceChildren(info.sub ? info.sub : info.kind === 'street' ? ICON.road() : info.kind === 'water' ? ICON.water() : ICON.tree());
      this.whereName.replaceChildren(info.title, info.note ? h('small', {}, info.note) : '');
      this.where.classList.remove('swap');
    }, 180);
  }

  setTime(hours, night) {
    this.timeText.textContent = formatTime(hours);
    const want = night ? 'moon' : 'sun';
    if (this.timeIcon.dataset.i !== want) {
      this.timeIcon.dataset.i = want;
      this.timeIcon.replaceChildren(ICON[want]());
    }
  }

  setPassport(n, total) {
    this.passText.replaceChildren(h('span', { class: 'long' }, 'Passport '), `${n}/${total}`);
  }

  setPrompt(text) {
    if (!text) return this.prompt.classList.add('off');
    this.promptText.textContent = text;
    this.prompt.classList.remove('off');
  }

  toast(text, ms = 2800) {
    const t = h('div', { class: 'toast' }, text);
    this.toasts.appendChild(t);
    setTimeout(() => t.classList.add('out'), ms);
    setTimeout(() => t.remove(), ms + 500);
  }

  stampMoment(item, n, total) {
    const rot = (Math.random() * 16 - 12).toFixed(1) + 'deg';
    const stamp = h('div', { class: 'stamp', style: { '--rot': rot } }, item.code, h('small', {}, 'MAC PASSPORT'));
    const box = h('div', { class: 'stamp-moment' }, stamp, h('div', { class: 'caption' }, h('strong', {}, item.title), `Stamp ${n} of ${total}. Press J to see your passport.`));
    this.el.appendChild(box);
    setTimeout(() => box.classList.add('out'), 3600);
    setTimeout(() => box.remove(), 4200);
  }

  /** The mission tracker: { head, text, sub, clock, hot } or null to hide it. */
  setTracker(t) {
    if (!t) return this.tracker.classList.add('off');
    this.tracker.classList.remove('off');
    this.trackHead.textContent = t.head;
    this.trackText.textContent = t.text;
    this.trackSub.textContent = t.sub || '';
    this.trackClock.textContent = t.clock || '';
    this.trackClock.classList.toggle('hot', !!t.hot);
  }

  /** Big centre text for a race start ('3', '2', '1', 'GO!'), null to clear. */
  /** Someone started a race: Join (Y) or Ignore. Null hides it. */
  setChallenge(v) {
    if (!v) return this.challenge.classList.add('off');
    this.chText.textContent = v.text;
    this.chSub.textContent = v.sub || '';
    this.challenge.classList.toggle('done', !!v.done);
    this.challenge.classList.toggle('hot', !!v.hot);
    this.challenge.classList.remove('off');
  }

  /** The "what's new" card: { head, title, text, how, onGo, onGuide, onClose }. Null hides it. */
  setAnnouncement(v) {
    if (!v) return this.news.classList.add('off');
    this.news.replaceChildren(
      h('button', { class: 'close-x', 'aria-label': 'Close', onclick: v.onClose }, '×'),
      h('div', { class: 'hd' }, v.head),
      h('div', { class: 'ti' }, v.title),
      h('p', {}, v.text),
      h('p', { class: 'how' }, v.how),
      h('div', { class: 'btns' }, h('button', { class: 'btn gold', onclick: v.onGo }, v.go || 'Take me there'), v.onGuide ? h('button', { class: 'btn quiet', onclick: v.onGuide }, 'I’ll walk, show me the way') : h('button', { class: 'btn quiet', onclick: v.onClose }, 'Maybe later')),
    );
    this.news.classList.remove('off');
  }

  setInvite(v) {
    if (!v) return this.invite.classList.add('off');
    this.inviteText.textContent = v.text;
    this.inviteSub.textContent = v.sub;
    this.inviteJoin.onclick = v.onJoin;
    this.inviteIgnore.onclick = v.onIgnore;
    this.inviteMute.onclick = v.onMute;
    this.invite.classList.remove('off');
  }

  /** Group race results: { title, rows: [{ pos, name, time, me }], foot }. Null hides it. */
  setRaceBoard(b) {
    if (!b) return this.raceBoard.classList.add('off');
    this.raceBoard.classList.remove('off');
    this.raceBoard.replaceChildren(
      h('div', { class: 'head' }, `Race · ${b.title}`),
      ...b.rows.map((r) => h('div', { class: 'row' + (r.me ? ' me' : '') }, h('span', {}, h('span', { class: 'pos' }, r.pos), r.name), h('span', {}, r.time))),
      h('div', { class: 'foot' }, b.foot),
    );
  }

  /** The all-time player count (from the server). */
  setTotal(st) {
    const show = st?.total >= 20;
    this.totalChip.classList.toggle('off', !show);
    if (show) this.totalText.textContent = `${st.total.toLocaleString('en-CA')} Marauders so far`;
  }

  /** Real players here now, counting you. Shown only once there are a few: an empty-looking count helps nobody. */
  setPeople(n, capped) {
    const show = n >= 5;
    this.peopleChip.classList.toggle('off', !show);
    if (show) this.peopleText.textContent = `${n}${capped ? '+' : ''} on campus`;
  }

  setCountdown(text) {
    if (!text) return this.countdown.classList.add('off');
    if (this.countdown.textContent !== text) {
      this.countdown.textContent = text;
      this.countdown.classList.remove('pop');
      void this.countdown.offsetWidth;
      this.countdown.classList.add('pop');
    }
    this.countdown.classList.remove('off');
  }

  /** A stamp-style moment for a finished mission or race. */
  bigMoment({ code, label, title, text, ink }) {
    this.el.querySelectorAll('.stamp-moment').forEach((e) => e.remove());
    const rot = (Math.random() * 16 - 12).toFixed(1) + 'deg';
    const stamp = h('div', { class: 'stamp', style: { '--rot': rot, ...(ink ? { '--ink': ink } : {}) } }, code, h('small', {}, label));
    const box = h('div', { class: 'stamp-moment' }, stamp, h('div', { class: 'caption' }, h('strong', {}, title), text));
    this.el.appendChild(box);
    setTimeout(() => box.classList.add('out'), 4600);
    setTimeout(() => box.remove(), 5200);
  }

  /** Minimap: heading-up, drawn from a pre-rendered bitmap of the whole world. */
  drawMinimap(bitmap, bounds, x, z, yaw, ppm, markers = [], others = [], goal = null) {
    const c = this.mapCanvas, g = c.getContext('2d');
    const W = c.width, H = c.height, zoom = 1.6; // canvas px per bitmap px
    g.setTransform(1, 0, 0, 1, 0, 0);
    g.fillStyle = '#d9e2bf';
    g.fillRect(0, 0, W, H);
    g.translate(W / 2, H / 2);
    g.rotate(yaw);
    g.scale(zoom, zoom);
    g.drawImage(bitmap, -(x - bounds.minX) * ppm, -(z - bounds.minZ) * ppm);
    // passport markers
    for (const m of markers) {
      const mx = (m.x - x) * ppm, mz = (m.z - z) * ppm;
      if (Math.abs(mx) > 200 || Math.abs(mz) > 200) continue;
      g.save();
      g.translate(mx, mz);
      g.rotate(-yaw);
      g.beginPath();
      g.arc(0, 0, 5.5 / zoom * 1.6, 0, Math.PI * 2);
      g.fillStyle = m.got ? '#7a003c' : '#fdbf57';
      g.fill();
      g.lineWidth = 1.6 / zoom * 1.6;
      g.strokeStyle = '#24000f';
      g.stroke();
      g.restore();
    }
    // the other players: blue; playing tag, a thick gold ring (like their gold name tag); IT red.
    // While you're playing tag, everyone who isn't fades back. Tag players draw last, on top.
    for (const o of [...others].sort((a, b) => (a.tag ? 1 : 0) - (b.tag ? 1 : 0))) {
      let mx = (o.x - x) * ppm, mz = (o.z - z) * ppm;
      const d = Math.hypot(mx, mz), lim = 118 / zoom, k = 1.6 / zoom;
      if (d > lim) (mx *= lim / d), (mz *= lim / d); // far away: pinned to the rim
      g.save();
      g.translate(mx, mz);
      g.globalAlpha = o.dim ? 0.35 : d > lim ? 0.75 : 1;
      g.beginPath();
      const r = (o.it ? 7 : o.tag ? 6.5 : 5) * k;
      if (o.tag) {
        // a dark halo, then a thick gold ring: stands out from the gold passport dots
        g.beginPath();
        g.arc(0, 0, r + 3.2 * k, 0, Math.PI * 2);
        g.fillStyle = '#24000f';
        g.fill();
      }
      g.beginPath();
      g.arc(0, 0, r, 0, Math.PI * 2);
      g.fillStyle = o.it ? '#e0332f' : '#3d8bfd';
      g.fill();
      g.lineWidth = (o.tag ? 3.4 : 2) * k;
      g.strokeStyle = o.tag ? '#fdbf57' : '#fff';
      g.stroke();
      g.restore();
    }
    // the mission goal: a gold diamond, pinned to the rim when it's off the map
    if (goal) {
      let mx = (goal.x - x) * ppm, mz = (goal.z - z) * ppm;
      const d = Math.hypot(mx, mz), lim = 112 / zoom;
      if (d > lim) (mx *= lim / d), (mz *= lim / d);
      g.save();
      g.translate(mx, mz);
      g.rotate(-yaw);
      const s = 8 / zoom * 1.6;
      g.beginPath();
      g.moveTo(0, -s);
      g.lineTo(s * 0.75, 0);
      g.lineTo(0, s);
      g.lineTo(-s * 0.75, 0);
      g.closePath();
      g.fillStyle = '#fdbf57';
      g.fill();
      g.lineWidth = 2.2 / zoom * 1.6;
      g.strokeStyle = '#7a003c';
      g.stroke();
      g.restore();
    }
    g.setTransform(1, 0, 0, 1, 0, 0);
    // player arrow (map is heading-up, so it always points up)
    g.translate(W / 2, H / 2);
    g.beginPath();
    g.moveTo(0, -13);
    g.lineTo(9, 10);
    g.lineTo(0, 5);
    g.lineTo(-9, 10);
    g.closePath();
    g.fillStyle = '#fdbf57';
    g.fill();
    g.lineWidth = 2.5;
    g.strokeStyle = '#24000f';
    g.stroke();
    g.setTransform(1, 0, 0, 1, 0, 0);
    // north marker rides the rim
    const r = 0.42;
    this.north.style.left = `${50 + Math.sin(yaw) * r * 100}%`;
    this.north.style.top = `${50 - Math.cos(yaw) * r * 100}%`;
    this.north.style.transform = 'translate(-50%, -50%)';
  }

  /** Floating building name tags over nearby named buildings. */
  updateLabels(camera, items) {
    const vw = innerWidth, vh = innerHeight;
    while (this.tagPool.length < items.length) {
      const b = h('b'), s = h('span');
      const t = h('div', { class: 'tag' }, b, s);
      t._b = b;
      t._s = s;
      this.labels.appendChild(t);
      this.tagPool.push(t);
    }
    this.tagPool.forEach((t, i) => {
      const it = items[i];
      if (!it) return (t.style.display = 'none');
      this.v3.set(it.x, it.y, it.z).project(camera);
      if (this.v3.z > 1 || this.v3.x < -1.2 || this.v3.x > 1.2 || this.v3.y < -1.2 || this.v3.y > 1.2) return (t.style.display = 'none');
      t.style.display = 'flex';
      if (t._key !== it.key) {
        t._key = it.key;
        t._b.textContent = it.code || '';
        t._b.style.display = it.code ? '' : 'none';
        t._s.textContent = it.name;
      }
      const sx = (this.v3.x * 0.5 + 0.5) * vw, sy = (-this.v3.y * 0.5 + 0.5) * vh;
      const sc = Math.max(0.75, Math.min(1.1, 60 / Math.max(20, it.dist)));
      t.style.transform = `translate(${sx}px, ${sy}px) translate(-50%, -100%) scale(${sc.toFixed(3)})`;
      t.style.opacity = it.alpha.toFixed(2);
    });
  }
}
