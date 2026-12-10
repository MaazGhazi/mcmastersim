// Visitor totals for the title screen: how many people played today, and how many have ever visited.
// Each browser sends a random id at most once a day; Redis HyperLogLogs count distinct ids, so nothing personal is kept.
// GET  /api/stats            -> { today, total }
// POST /api/stats { id }     -> counts this browser, then { today, total, found }
// POST /api/stats { id, found: true } -> this browser found today's Golden Duck
import { createHash } from 'node:crypto';

const URL_ = process.env.KV_REST_API_URL || process.env.UPSTASH_REDIS_REST_URL;
const TOKEN = process.env.KV_REST_API_TOKEN || process.env.UPSTASH_REDIS_REST_TOKEN;
/** Visitors from before this counter existed: the all-time total starts here. */
const TOTAL_BASE = 53;

/** Today in Hamilton, as YYYY-MM-DD. */
const day = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Toronto' }).format(new Date());

async function redis(cmds) {
  const r = await fetch(`${URL_}/pipeline`, { method: 'POST', headers: { Authorization: `Bearer ${TOKEN}` }, body: JSON.stringify(cmds) });
  if (!r.ok) throw new Error(`redis ${r.status}`);
  return (await r.json()).map((x) => x.result);
}

export default async function handler(req, res) {
  if (!URL_ || !TOKEN) return res.status(503).json({ error: 'not configured' });
  const kd = `mcsim:played:${day()}`, ka = 'mcsim:visited', kf = `mcsim:found:${day()}`;
  const reply = ([today, total, found]) => ({ today, total: total + TOTAL_BASE, found });
  const counts = [['PFCOUNT', kd], ['PFCOUNT', ka], ['PFCOUNT', kf]];
  try {
    if (req.method === 'POST') {
      let body = req.body;
      if (typeof body === 'string') {
        try {
          body = JSON.parse(body);
        } catch {
          body = null;
        }
      }
      const id = typeof body?.id === 'string' && /^[a-z0-9]{12,32}$/.test(body.id) ? body.id : null;
      if (!id) return res.status(400).json({ error: 'bad id' });
      res.setHeader('Cache-Control', 'no-store');
      // a light limit per network (hashed, kept for an hour) so one person can't run the numbers up
      const ip = String(req.headers['x-forwarded-for'] || '').split(',')[0].trim() || 'unknown';
      const kr = `mcsim:rl:${createHash('sha256').update(`mcsim:${ip}`).digest('hex').slice(0, 24)}`;
      const [n] = await redis([['INCR', kr], ['EXPIRE', kr, 3600, 'NX']]);
      if (n > 20) return res.status(200).json(reply(await redis(counts)));
      const add = body.found === true ? [['PFADD', kf, id], ['EXPIRE', kf, 60 * 60 * 24 * 3]] : [['PFADD', kd, id], ['EXPIRE', kd, 60 * 60 * 24 * 3], ['PFADD', ka, id]];
      const out = await redis([...add, ...counts]);
      return res.status(200).json(reply(out.slice(add.length)));
    }
    if (req.method !== 'GET') return res.status(405).json({ error: 'method' });
    const out = await redis(counts);
    res.setHeader('Cache-Control', 'public, max-age=0, s-maxage=60, stale-while-revalidate=300');
    return res.status(200).json(reply(out));
  } catch {
    return res.status(502).json({ error: 'unavailable' });
  }
}
