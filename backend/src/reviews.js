// Written reviews of charging stations. Anyone can read them. Writing and flagging need an account.
import { erase, login, logout, on, shown, tidyName, whoIs } from './accounts.js'
import { CARS } from '../../shared/cars.js'
export const LONGEST = 500, HIDE_AT = 3, A_DAY = 10
const FLAGS = ['spam', 'abuse', 'false', 'private'], ID = /^[0-9a-f-]{36}$/
const cars = new Set(CARS.map(c => c.id))
const no = (status, error) => [status, { error }]

// Gives back the cleaned review, or { error }.
export function clean(b, chargers) {
  if (!b || typeof b !== 'object' || !chargers.has(b.charger)) return { error: 'Unknown charger' }
  if (![1, 2, 3, 4, 5].includes(b.stars)) return { error: 'Choose 1 to 5 stars' }
  if (typeof (b.text ?? '') !== 'string' || typeof (b.name ?? '') !== 'string' || typeof (b.checked ?? false) !== 'boolean') return { error: 'Something in the review isn’t right' }
  const text = (b.text ?? '').normalize('NFC').replace(/[^\P{C}\n\u200c\u200d]/gu, '').replace(/[^\S\n]+/g, ' ').replace(/\n\s*\n\s*/g, '\n\n').trim() // keeps the joiners that Indian scripts need
  if (text.length > LONGEST) return { error: `Keep it under ${LONGEST} characters` }
  if (/https?:|www\.|\b[a-z0-9-]+\.(com|org|net|xyz|io)\b|\b[a-z0-9-]+\.(in|co|me|app|link)\//i.test(text)) return { error: 'Leave out links and web addresses' }
  if (/(?:\+?\d[\s-]?){10,}|\S+@\S+\.\S+/.test(text)) return { error: 'Leave out phone numbers and email addresses' }
  return { charger: b.charger, stars: b.stars, text, car: cars.has(b.car) ? b.car : '', checked: b.checked ? 1 : 0, name: tidyName(b.name) }
}

async function list(charger, user, env) {
  const [rows, sums, tries] = await env.DB.batch([
    // Newest first, but being checked in at the station is worth 60 days.
    env.DB.prepare(`SELECT r.id, u.name, r.stars, r.text, r.car, r.checked, r.edited AS at, r.state, r.user = ?1 AS mine FROM reviews r JOIN users u ON u.id = r.user
      WHERE r.charger = ?2 AND (r.state != 'hidden' OR r.user = ?1) ORDER BY mine DESC, r.edited + r.checked * 5184000000 DESC LIMIT 50`).bind(user?.id ?? '', charger),
    env.DB.prepare("SELECT COUNT(*) AS n, AVG(stars) AS stars FROM reviews WHERE charger = ? AND state != 'hidden'").bind(charger),
    env.DB.prepare("SELECT status FROM station_reports WHERE charger = ? AND kind = 'state' AND at > ? ORDER BY at DESC LIMIT 10").bind(charger, Date.now() - 90 * 864e5),
  ])
  const { n, stars } = sums.results[0]
  return [200, { count: n, stars: n ? Math.round(stars * 10) / 10 : null, tries: tries.results.length, worked: tries.results.filter(r => r.status === 'worked').length,
    reviews: rows.results.map(({ state, mine, checked, ...r }) => ({ ...r, checked: !!checked, ...(mine && { mine: true, hidden: state === 'hidden' }) })) }]
}
async function add(body, user, env, chargers) {
  const r = clean(body, chargers), now = Date.now()
  if (r.error) return no(400, r.error)
  const { n } = await env.DB.prepare('SELECT COUNT(*) AS n FROM reviews WHERE user = ? AND edited > ? AND charger != ?').bind(user.id, now - 864e5, r.charger).first()
  if (n >= A_DAY) return no(429, 'You’ve reached today’s limit for reviews.')
  const was = await env.DB.prepare('SELECT id, state FROM reviews WHERE charger = ? AND user = ?').bind(r.charger, user.id).first()
  if (was?.state === 'hidden') return no(403, 'Your review of this station was hidden, so it can’t be changed.')
  await env.DB.batch([
    // Once a review that was looked at changes, it has to earn that again.
    env.DB.prepare(`INSERT INTO reviews (id, charger, user, stars, text, car, checked, at, edited) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT (charger, user) DO UPDATE SET stars = excluded.stars, text = excluded.text, car = excluded.car, checked = MAX(checked, excluded.checked), edited = excluded.edited, state = 'shown' WHERE state != 'hidden'`)
      .bind(crypto.randomUUID(), r.charger, user.id, r.stars, r.text, r.car, r.checked, now, now),
    ...(was?.state === 'cleared' ? [env.DB.prepare('DELETE FROM review_flags WHERE review = ?').bind(was.id)] : []),
    ...(r.name ? [env.DB.prepare('UPDATE users SET name = ? WHERE id = ?').bind(r.name, user.id)] : []),
  ])
  return [201, { ok: true }]
}
async function remove(id, user, env) {
  // A hidden review keeps its place, emptied, so it can't simply be posted again.
  const r = await env.DB.prepare('SELECT state FROM reviews WHERE id = ? AND user = ?').bind(id, user.id).first()
  if (!r) return no(404, 'That review is no longer there.')
  await env.DB.batch(r.state === 'hidden' ? [env.DB.prepare("UPDATE reviews SET text = '', car = '' WHERE id = ?").bind(id)]
    : [env.DB.prepare('DELETE FROM review_flags WHERE review = ?').bind(id), env.DB.prepare('DELETE FROM reviews WHERE id = ?').bind(id)])
  return [200, { ok: true }]
}
async function flag(b, user, env) {
  if (!ID.test(b?.review ?? '') || !FLAGS.includes(b.reason)) return no(400, 'Choose what is wrong with it')
  const r = await env.DB.prepare('SELECT user, state FROM reviews WHERE id = ?').bind(b.review).first()
  if (!r || r.state === 'hidden') return no(404, 'That review is no longer there.')
  if (r.user === user.id) return no(400, 'This is your own review. You can delete it instead.')
  const { n } = await env.DB.prepare('SELECT COUNT(*) AS n FROM review_flags WHERE user = ? AND at > ?').bind(user.id, Date.now() - 864e5).first()
  if (n >= 20) return no(429, 'You’ve reported a lot of reviews today. Try again tomorrow.')
  await env.DB.batch([
    env.DB.prepare('INSERT INTO review_flags (review, user, reason, at) VALUES (?, ?, ?, ?) ON CONFLICT DO NOTHING').bind(b.review, user.id, b.reason, Date.now()),
    // Enough different people hide it until someone has looked at it.
    env.DB.prepare("UPDATE reviews SET state = 'hidden' WHERE id = ?1 AND state = 'shown' AND (SELECT COUNT(*) FROM review_flags WHERE review = ?1) >= ?2").bind(b.review, HIDE_AT),
  ])
  return [201, { ok: true }]
}
async function queue(env) {
  const { results } = await env.DB.prepare(`SELECT r.id, r.charger, r.stars, r.text, r.state, r.edited AS at, u.name, u.blocked, COUNT(f.user) AS flags, GROUP_CONCAT(DISTINCT f.reason) AS reasons
    FROM reviews r JOIN users u ON u.id = r.user LEFT JOIN review_flags f ON f.review = r.id WHERE r.state != 'cleared' GROUP BY r.id HAVING flags > 0 OR r.state = 'hidden' ORDER BY r.edited DESC LIMIT 100`).all()
  return [200, { reviews: results }]
}
async function decide(b, env) {
  if (!ID.test(b?.review ?? '') || !['hidden', 'cleared'].includes(b.state) || typeof (b.block ?? false) !== 'boolean') return no(400, 'Unknown choice')
  await env.DB.batch([
    env.DB.prepare('UPDATE reviews SET state = ? WHERE id = ?').bind(b.state, b.review),
    // Blocking never touches someone who can hide reviews.
    ...(b.block === undefined ? [] : [env.DB.prepare('UPDATE users SET blocked = ? WHERE admin = 0 AND id = (SELECT user FROM reviews WHERE id = ?)').bind(b.block ? 1 : 0, b.review)]),
  ])
  return [200, { ok: true }]
}

// Handles /api/me, login, logout, reviews, flags and moderate. Gives back [status, body, cookie], or null if the address isn't one of them.
export async function accounts(request, env, url, chargers) {
  const path = url.pathname.slice(5), way = `${request.method} ${path}`
  if (!['me', 'login', 'logout', 'reviews', 'flags', 'moderate'].includes(path)) return null
  if (!on(env)) return way === 'GET me' ? [200, { on: false }] : no(503, 'Reviews aren’t available yet.')
  const reads = request.method === 'GET'
  let body = null
  if (!reads) {
    // Only our own pages may change anything.
    if (request.headers.get('origin') !== url.origin) return no(403, 'Not allowed')
    if (!(await env.LIMIT.limit({ key: `account:${request.headers.get('cf-connecting-ip') ?? 'local'}` })).success) return no(429, 'Too many tries. Wait a minute.')
    if (request.method === 'POST') {
      if (!request.headers.get('content-type')?.startsWith('application/json')) return no(415, 'Send JSON')
      const text = await request.text()
      if (text.length > 6000) return no(413, 'That is too long')
      try { body = JSON.parse(text) } catch { return no(400, 'Send JSON') }
    }
  }
  if (way === 'POST login') return login(body, env)
  if (way === 'POST logout') return logout(request, env)
  const user = await whoIs(request, env)
  if (way === 'GET me') return [200, { on: true, client: env.GOOGLE_CLIENT_ID, user: shown(user) }]
  if (way === 'GET reviews') { const id = url.searchParams.get('charger'); return chargers.has(id) ? list(id, user, env) : no(404, 'Unknown charger') }
  if (!user) return no(401, 'Sign in first')
  if (way === 'DELETE me') return erase(user, env)
  if (way === 'DELETE reviews') return remove(url.searchParams.get('id') ?? '', user, env)
  if (path === 'moderate') { if (!user.admin) return no(403, 'Not allowed'); if (reads) return queue(env); if (request.method === 'POST') return decide(body, env) }
  if (way === 'POST reviews' || way === 'POST flags') {
    if (user.blocked) return no(403, 'This account can’t post any more.')
    return path === 'flags' ? flag(body, user, env) : add(body, user, env, chargers)
  }
  return no(405, 'Method not allowed')
}
