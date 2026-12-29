import data from '../../shared/chargers.json'
import { route } from './geoapify.js'
import { search } from './places.js'
import { accounts } from './reviews.js'
import { LATE, REASONS, WEEK, summarise } from '../../shared/summary.js'

const chargers = new Set(data.chargers.map(c => c[data.fields.indexOf('id')]))
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/
const DAILY_LIMIT = 20
const json = (body, status = 200) => Response.json(body, { status, headers: { 'cache-control': 'no-store' } })

export function check(body) {
  if (!body || typeof body !== 'object') return 'Send a report'
  if (!chargers.has(body.charger)) return 'Unknown charger'
  if (!['worked', 'down', 'busy'].includes(body.status)) return 'Unknown status'
  if (body.reason != null && (!Object.hasOwn(REASONS, body.reason) || REASONS[body.reason] !== body.status)) return 'Unknown reason'
  if (body.checked !== undefined && typeof body.checked !== 'boolean') return 'Unknown check-in'
  if (body.age !== undefined && !(Number.isFinite(body.age) && body.age >= 0 && body.age <= LATE)) return 'That visit was too long ago'
  if (typeof body.device !== 'string' || !UUID.test(body.device)) return 'Unknown device'
  return null
}

async function list(env) {
  const { results } = await env.DB.prepare('SELECT charger, status, reason, checked, at FROM station_reports WHERE at > ? ORDER BY at DESC LIMIT 20000').bind(Date.now() - WEEK).all()
  return json({ reports: summarise(results) })
}

async function add(request, env) {
  if (!request.headers.get('content-type')?.startsWith('application/json')) return json({ error: 'Send JSON' }, 415)
  const { success } = await env.LIMIT.limit({ key: request.headers.get('cf-connecting-ip') ?? 'local' })
  if (!success) return json({ error: 'Too many reports. Try again in a minute.' }, 429)
  const text = await request.text()
  let body = null
  if (text.length <= 1000) try { body = JSON.parse(text) } catch {}
  const problem = check(body)
  if (problem) return json({ error: problem }, 400)
  const now = Date.now()
  const today = await env.DB.prepare('SELECT COUNT(*) AS n FROM station_reports WHERE device = ? AND sent > ?').bind(body.device, now - 864e5).first('n')
  if (today >= DAILY_LIMIT) return json({ error: 'You’ve reached today’s limit for reports.' }, 429)
  // An older answer never replaces a newer one, and an unconfirmed one can't replace a check-in from the same day.
  await env.DB.prepare(`INSERT INTO station_reports (charger, device, kind, status, reason, checked, at, sent) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT (charger, device, kind) DO UPDATE SET status = excluded.status, reason = excluded.reason, checked = excluded.checked, at = excluded.at, sent = excluded.sent
    WHERE excluded.at >= station_reports.at - 60000 AND (excluded.checked >= station_reports.checked OR excluded.at - station_reports.at > 86400000)`)
    .bind(body.charger, body.device, body.status === 'busy' ? 'busy' : 'state', body.status, body.reason ?? null, body.checked ? 1 : 0, now - Math.round(body.age ?? 0), now).run()
  return json({ ok: true }, 201)
}

export default {
  async fetch(request, env) {
    const { pathname, origin } = new URL(request.url)
    if (pathname === '/api/places' && request.method === 'GET') {
      try {
        const [status, body] = await search(request, env, new URL(request.url))
        return Response.json(body, { status, headers: { 'cache-control': status === 200 ? 'public, max-age=86400' : 'no-store' } })
      } catch (e) { console.error(e); return json({ error: 'Search is busy. Try again shortly.' }, 502) }
    }
    if (pathname === '/api/route' && request.method === 'POST') {
      try { const [status, body] = await route(request, env); return json(body, status) } catch (e) { console.error(e.message); return json({ error: 'Routes are busy. Try again shortly.' }, 502) }
    }
    try {
      const got = await accounts(request, env, new URL(request.url), chargers)
      if (got) { const r = json(got[1], got[0]); if (got[2]) r.headers.append('set-cookie', got[2]); return r }
    } catch (e) { console.error(e); return json({ error: 'Something went wrong. Try again shortly.' }, 500) }
    if (pathname !== '/api/reports') {
      // People get the 404 page. Missing files and unknown API calls get a short answer.
      if (pathname.startsWith('/api/') || !(request.headers.get('accept') ?? '').includes('text/html')) return json({ error: 'Not found' }, 404)
      const page = await env.ASSETS.fetch(new Request(`${origin}/404`))
      return new Response(page.body, { status: 404, headers: { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store' } })
    }
    try {
      if (request.method === 'GET') return await list(env)
      if (request.method === 'POST') return await add(request, env)
      return json({ error: 'Method not allowed' }, 405)
    } catch (e) {
      console.error(e)
      return json({ error: 'Something went wrong. Try again shortly.' }, 500)
    }
  },
}
