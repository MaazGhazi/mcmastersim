import { h } from './dom.js';

/* global __BUILD__ */
const EVERY = 3 * 60 * 1000;

/**
 * Watches for a newer build of the site and offers a reload. Never reloads by itself (you might be mid-race).
 * Only on a real build: the dev server has no version.json.
 */
export function watchForUpdates(root) {
  if (import.meta.env.DEV || typeof __BUILD__ === 'undefined') return;
  let shown = false, last = 0;
  const banner = h(
    'div',
    { class: 'update-banner hidden', role: 'status', 'aria-live': 'polite' },
    h('span', {}, 'A new version of McMaster Simulator is out.'),
    h('button', { class: 'btn gold', onclick: () => location.reload() }, 'Reload'),
    h('button', { class: 'close-x', 'aria-label': 'Later', title: 'Later', onclick: () => banner.classList.add('hidden') }, '×'),
  );
  root.appendChild(banner);
  const check = async () => {
    if (shown || Date.now() - last < 30000) return;
    last = Date.now();
    try {
      const r = await fetch(`version.json?t=${Date.now()}`, { cache: 'no-store' });
      if (!r.ok) return;
      const { build } = await r.json();
      if (build && build !== __BUILD__) {
        shown = true;
        banner.classList.remove('hidden');
      }
    } catch {}
  };
  setInterval(check, EVERY);
  // coming back to the tab is a good moment to check
  document.addEventListener('visibilitychange', () => document.visibilityState === 'visible' && check());
}
