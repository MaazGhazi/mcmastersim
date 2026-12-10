// Player feedback from the in-game "Feedback" tab.
// POST /api/feedback { text, name?, where?, build? }   saves one message (rate-limited per network)
// GET  /api/feedback?key=<FEEDBACK_KEY>                 the latest messages as a simple page, for the site owner only
import { createHash, timingSafeEqual } from 'node:crypto';

const URL_ = process.env.KV_REST_API_URL || process.env.UPSTASH_REDIS_REST_URL;
const TOKEN = process.env.KV_REST_API_TOKEN || process.env.UPSTASH_REDIS_REST_TOKEN;
const ADMIN = process.env.FEEDBACK_KEY || '';
const LIST = 'mcsim:feedback', KEEP = 2000, PER_HOUR = 6;

async function redis(cmds) {
  const r = await fetch(`${URL_}/pipeline`, { method: 'POST', headers: { Authorization: `Bearer ${TOKEN}` }, body: JSON.stringify(cmds) });
  if (!r.ok) throw new Error(`redis ${r.status}`);
  return (await r.json()).map((x) => x.result);
}

const clean = (v, n) => (typeof v === 'string' ? v.replace(/[\u0000-\u0008\u000b-\u001f\u007f]/g, '').trim().slice(0, n) : '');
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const same = (a, b) => a.length === b.length && timingSafeEqual(Buffer.from(a), Buffer.from(b));

export default async function handler(req, res) {
  if (!URL_ || !TOKEN) return res.status(503).json({ error: 'not configured' });
  res.setHeader('Cache-Control', 'no-store');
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
      const text = clean(body?.text, 1000);
      if (text.length < 2) return res.status(400).json({ error: 'empty' });
      const ip = String(req.headers['x-forwarded-for'] || '').split(',')[0].trim() || 'unknown';
      const kr = `mcsim:fbrl:${createHash('sha256').update(`mcsim-fb:${ip}`).digest('hex').slice(0, 24)}`;
      const [n] = await redis([['INCR', kr], ['EXPIRE', kr, 3600, 'NX']]);
      if (n > PER_HOUR) return res.status(429).json({ error: 'slow down' });
      const item = { at: new Date().toISOString(), text, name: clean(body?.name, 40), where: clean(body?.where, 80), build: clean(body?.build, 20) };
      await redis([['LPUSH', LIST, JSON.stringify(item)], ['LTRIM', LIST, 0, KEEP - 1]]);
      return res.status(200).json({ ok: true });
    }
    if (req.method !== 'GET') return res.status(405).json({ error: 'method' });
    const key = String(req.query?.key || '');
    if (!ADMIN || !same(key, ADMIN)) return res.status(404).send('Not found');
    const [rows] = await redis([['LRANGE', LIST, 0, 499]]);
    const items = (rows || []).map((r) => {
      try {
        return JSON.parse(r);
      } catch {
        return null;
      }
    }).filter(Boolean);
    const when = (iso) => new Date(iso).toLocaleString('en-CA', { timeZone: 'America/Toronto', dateStyle: 'medium', timeStyle: 'short' });
    res.setHeader('Content-Type', 'text/html; charset=utf-8');
    res.setHeader('X-Robots-Tag', 'noindex');
    return res.status(200).send(`<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex"><title>Feedback · McMaster Simulator</title>
<style>body{font:15px/1.5 system-ui,sans-serif;margin:0;background:#f6f2ea;color:#24000f}header{background:#7a003c;color:#fff;padding:18px 24px;border-bottom:5px solid #fdbf57}h1{margin:0;font-size:22px}main{max-width:760px;margin:0 auto;padding:16px}article{background:#fff;border-radius:6px;padding:12px 16px;margin:10px 0;box-shadow:0 1px 3px rgb(0 0 0/.08)}p{margin:0;white-space:pre-wrap;overflow-wrap:anywhere}small{color:#7a6a70}</style></head>
<body><header><h1>Player feedback (${items.length})</h1></header><main>${
      items.map((i) => `<article><p>${esc(i.text)}</p><small>${esc(i.name || 'Anonymous')} · ${esc(when(i.at))}${i.where ? ` · near ${esc(i.where)}` : ''}</small></article>`).join('') || '<p>No feedback yet.</p>'
    }</main></body></html>`);
  } catch {
    return res.status(502).json({ error: 'unavailable' });
  }
}
