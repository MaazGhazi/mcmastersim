// Real visitor totals from /api/stats (see api/stats.mjs). Quietly does nothing when the endpoint isn't there (local dev).
const KEY = 'mcsim-stats';
const day = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Toronto' }).format(new Date());

function load() {
  try {
    return JSON.parse(localStorage.getItem(KEY)) || {};
  } catch {
    return {};
  }
}

async function call(init) {
  if (import.meta.env.DEV) return null; // no API under the dev server
  try {
    const r = await fetch('/api/stats', init);
    if (!r.ok || !(r.headers.get('content-type') || '').includes('json')) return null;
    const j = await r.json();
    return Number.isFinite(j.today) && Number.isFinite(j.total) ? j : null;
  } catch {
    return null;
  }
}

export const fetchStats = () => call();

function browserId(s) {
  if (!/^[a-z0-9]{12,32}$/.test(s.id || '')) s.id = Array.from(crypto.getRandomValues(new Uint8Array(16)), (b) => (b % 36).toString(36)).join('');
  try {
    localStorage.setItem(KEY, JSON.stringify(s));
  } catch {}
  return s.id;
}

/** This browser found today's Golden Duck. Returns fresh totals (with `found`), or null. */
export function countFound() {
  return call({ method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ id: browserId(load()), found: true }) });
}

/** Count this browser as having played today (once a day). Returns fresh totals, or null. */
export async function countPlay() {
  const s = load();
  if (s.day === day()) return null;
  browserId(s);
  const out = await call({ method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ id: s.id }) });
  if (out) {
    s.day = day();
    try {
      localStorage.setItem(KEY, JSON.stringify(s));
    } catch {}
  }
  return out;
}
