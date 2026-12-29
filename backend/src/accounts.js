// Signing in with Google. Google gives the browser a signed note saying who they are, and we check that note ourselves.
// On only when GOOGLE_CLIENT_ID is set.
const KEYS = 'https://www.googleapis.com/oauth2/v3/certs', DAYS = 90 * 864e5, COOKIE = 'ev_session'
export const on = env => !!env.GOOGLE_CLIENT_ID
const bytes = s => Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/')), c => c.charCodeAt(0))
const part = s => JSON.parse(new TextDecoder().decode(bytes(s)))
const hash = async s => [...new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s)))].map(b => b.toString(16).padStart(2, '0')).join('')

export const tidyName = s => String(s ?? '').normalize('NFC').replace(/[\p{C}<>]/gu, '').replace(/\s+/g, ' ').trim().slice(0, 30)

let keys = null, got = 0
async function keyFor(kid, now) {
  // Google changes its keys now and then, so an unknown one is worth another look, but not on every request.
  if (!keys || now - got > 36e5 || (!keys.some(k => k.kid === kid) && now - got > 6e4)) {
    const r = await fetch(KEYS, { signal: AbortSignal.timeout(5000) })
    if (!r.ok) throw new Error(`Google keys returned ${r.status}`)
    keys = (await r.json()).keys; got = now
  }
  return keys.find(k => k.kid === kid)
}
// Gives back { sub, name } if Google really signed this note, for our app, and it is still in date. Otherwise null.
export async function verify(token, client, now = Date.now()) {
  if (typeof token !== 'string' || token.length > 4000) return null
  const [h, p, s, extra] = token.split('.')
  if (!h || !p || !s || extra !== undefined) return null
  let head, who, sign
  try { head = part(h); who = part(p); sign = bytes(s) } catch { return null }
  if (head?.alg !== 'RS256' || !['https://accounts.google.com', 'accounts.google.com'].includes(who?.iss) || !client || who.aud !== client) return null
  if (!(who.exp * 1000 > now - 6e4) || !(who.iat * 1000 < now + 3e5) || typeof who.sub !== 'string' || !who.sub) return null
  const jwk = await keyFor(head.kid, now)
  if (!jwk) return null
  const key = await crypto.subtle.importKey('jwk', { kty: jwk.kty, n: jwk.n, e: jwk.e, alg: 'RS256', ext: true }, { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' }, false, ['verify'])
  return await crypto.subtle.verify('RSASSA-PKCS1-v1_5', key, sign, new TextEncoder().encode(`${h}.${p}`)) ? { sub: who.sub, name: who.given_name ?? who.name } : null
}

const cookie = (value, age) => `${COOKIE}=${value}; Path=/api; HttpOnly; Secure; SameSite=Lax; Max-Age=${age}`
const tokenOf = request => /(?:^|;\s*)ev_session=([0-9a-f]{64})(?:;|$)/.exec(request.headers.get('cookie') ?? '')?.[1]
export async function whoIs(request, env) {
  const token = tokenOf(request)
  return token ? env.DB.prepare('SELECT u.id, u.name, u.admin, u.blocked FROM sessions s JOIN users u ON u.id = s.user WHERE s.token = ? AND s.expires > ?').bind(await hash(token), Date.now()).first() : null
}
export const shown = u => (u ? { name: u.name, admin: !!u.admin } : null)

export async function login(body, env) {
  const who = await verify(body?.credential, env.GOOGLE_CLIENT_ID)
  if (!who) return [401, { error: 'Google couldn’t confirm who you are. Try again.' }]
  const now = Date.now()
  await env.DB.prepare('INSERT INTO users (id, google, name, created) VALUES (?, ?, ?, ?) ON CONFLICT (google) DO NOTHING').bind(crypto.randomUUID(), who.sub, tidyName(who.name) || 'EV driver', now).run()
  const user = await env.DB.prepare('SELECT id, name, admin, blocked FROM users WHERE google = ?').bind(who.sub).first()
  const token = [...crypto.getRandomValues(new Uint8Array(32))].map(b => b.toString(16).padStart(2, '0')).join('')
  await env.DB.batch([
    env.DB.prepare('DELETE FROM sessions WHERE expires < ?').bind(now),
    env.DB.prepare('INSERT INTO sessions (token, user, expires) VALUES (?, ?, ?)').bind(await hash(token), user.id, now + DAYS),
  ])
  return [200, { user: shown(user) }, cookie(token, DAYS / 1000)]
}
export async function logout(request, env) {
  const token = tokenOf(request)
  if (token) await env.DB.prepare('DELETE FROM sessions WHERE token = ?').bind(await hash(token)).run()
  return [200, { ok: true }, cookie('', 0)]
}
// Removes the account and everything tied to it. For a blocked account the bare Google number stays, so it can't start afresh.
export async function erase(user, env) {
  await env.DB.batch([
    'DELETE FROM review_flags WHERE review IN (SELECT id FROM reviews WHERE user = ?)', 'DELETE FROM review_flags WHERE user = ?',
    'DELETE FROM reviews WHERE user = ?', 'DELETE FROM sessions WHERE user = ?', 'DELETE FROM users WHERE id = ? AND blocked = 0', "UPDATE users SET name = 'EV driver' WHERE id = ?",
  ].map(q => env.DB.prepare(q).bind(user.id)))
  return [200, { ok: true }, cookie('', 0)]
}
