import { readFileSync } from 'node:fs'
import { DatabaseSync } from 'node:sqlite'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import worker from '../src/index.js'
import { clean } from '../src/reviews.js'

// Runs the real queries on a real database, with the same few calls that Cloudflare's D1 has.
function database() {
  const db = new DatabaseSync(':memory:')
  for (const f of ['0001_reports', '0002_station_reports', '0003_reviews']) db.exec(readFileSync(new URL(`../migrations/${f}.sql`, import.meta.url), 'utf8'))
  const q = (sql, args = []) => ({ bind: (...a) => q(sql, a), all: async () => ({ results: db.prepare(sql).all(...args).map(r => ({ ...r })) }), run: async () => db.prepare(sql).run(...args),
    first: async k => { const r = db.prepare(sql).get(...args); return r ? (k ? r[k] : { ...r }) : null } })
  return { raw: db, prepare: sql => q(sql), batch: async list => { db.exec('BEGIN'); try { const out = []; for (const x of list) out.push(await x.all()); db.exec('COMMIT'); return out } catch (e) { db.exec('ROLLBACK'); throw e } } }
}
const SITE = 'https://app.test', CLIENT = 'client-1', data = JSON.parse(readFileSync(new URL('../../shared/chargers.json', import.meta.url), 'utf8')), [A, B] = data.chargers.map(c => c[data.fields.indexOf('id')])
const enc = o => Buffer.from(typeof o === 'string' ? o : JSON.stringify(o)).toString('base64url'), RSA = { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256', modulusLength: 2048, publicExponent: new Uint8Array([1, 0, 1]) }
const pair = await crypto.subtle.generateKey(RSA, true, ['sign', 'verify']), other = await crypto.subtle.generateKey(RSA, true, ['sign', 'verify'])
const jwk = { ...(await crypto.subtle.exportKey('jwk', pair.publicKey)), kid: 'k1' }
async function note(change = {}, { head = {}, key = pair.privateKey } = {}) {
  const now = Math.floor(Date.now() / 1000), body = `${enc({ alg: 'RS256', kid: 'k1', ...head })}.${enc({ iss: 'https://accounts.google.com', aud: CLIENT, sub: 'g1', given_name: 'Asha', iat: now, exp: now + 3600, ...change })}`
  return `${body}.${Buffer.from(await crypto.subtle.sign('RSASSA-PKCS1-v1_5', key, new TextEncoder().encode(body))).toString('base64url')}`
}
let env
const call = async (way, body, { cookie, origin = SITE, type = 'application/json' } = {}) => {
  const [method, path] = way.split(' ')
  const r = await worker.fetch(new Request(`${SITE}/api/${path}`, { method, body: body === undefined ? undefined : typeof body === 'string' ? body : JSON.stringify(body), headers: { ...(origin && { origin }), ...(body !== undefined && { 'content-type': type }), ...(cookie && { cookie }) } }), env)
  return { status: r.status, body: await r.json(), cookie: r.headers.get('set-cookie') }
}
const signIn = async (sub = 'g1', given_name = 'Asha') => (await call('POST login', { credential: await note({ sub, given_name }) })).cookie.split(';')[0]
const review = (x = {}) => ({ charger: A, stars: 4, text: 'Both guns worked.', ...x })
const at = `reviews?charger=${encodeURIComponent(A)}`
beforeEach(() => { env = { GOOGLE_CLIENT_ID: CLIENT, DB: database(), LIMIT: { limit: async () => ({ success: true }) } }; vi.stubGlobal('fetch', async () => Response.json({ keys: [jwk] })) })
afterEach(() => vi.unstubAllGlobals())

describe('signing in', () => {
  it('accepts a real note from Google and keeps only a hash of the session', async () => {
    const r = await call('POST login', { credential: await note() })
    expect(r).toMatchObject({ status: 200, body: { user: { name: 'Asha', admin: false } } })
    for (const x of ['HttpOnly', 'Secure', 'SameSite=Lax', 'Path=/api']) expect(r.cookie).toContain(x)
    const cookie = r.cookie.split(';')[0]
    expect((await call('GET me', undefined, { cookie })).body).toEqual({ on: true, client: CLIENT, user: { name: 'Asha', admin: false } })
    expect(env.DB.raw.prepare('SELECT token FROM sessions').get().token).not.toBe(cookie.split('=')[1])
    expect((await call('POST logout', {}, { cookie })).status).toBe(200)
    expect((await call('GET me', undefined, { cookie })).body.user).toBeNull()
  })
  it('refuses notes that are forged, old, or meant for another app', async () => {
    const good = await note(), [h, , s] = good.split('.'), old = Math.floor(Date.now() / 1000) - 9999
    const bad = [undefined, '', 'a.b.c', `${good}.x`, `${h}.${enc({ iss: 'https://accounts.google.com', aud: CLIENT, sub: 'admin', iat: 1, exp: 9e9 })}.${s}`, `${enc({ alg: 'none' })}.${good.split('.')[1]}.`,
      await note({ aud: 'someone-else' }), await note({ aud: [CLIENT] }), await note({ iss: 'https://evil.test' }), await note({ exp: old }), await note({ exp: undefined }), await note({ iat: Date.now() }), await note({ sub: '' }), await note({}, { key: other.privateKey }), await note({}, { head: { kid: 'k2' } }), await note({}, { head: { alg: 'HS256' } })]
    for (const credential of bad) expect((await call('POST login', { credential })).status).toBe(401)
    expect(env.DB.raw.prepare('SELECT COUNT(*) AS n FROM users').get().n).toBe(0)
  })
  it('refuses other websites, expired sessions, and everything while it is switched off', async () => {
    const cookie = await signIn()
    for (const origin of ['https://evil.test', null, 'null']) expect((await call('POST reviews', review(), { cookie, origin })).status).toBe(403)
    expect((await call('POST reviews', JSON.stringify(review()), { cookie, type: 'text/plain' })).status).toBe(415)
    env.DB.raw.exec('UPDATE sessions SET expires = 1')
    expect((await call('POST reviews', review(), { cookie })).status).toBe(401)
    env.GOOGLE_CLIENT_ID = ''
    expect((await call('GET me')).body).toEqual({ on: false })
    for (const w of ['POST login', 'POST reviews', 'DELETE me']) expect((await call(w, w.startsWith('POST') ? {} : undefined, { cookie })).status).toBe(503)
  })
})

describe('reviews', () => {
  it('can be written, changed and deleted by their owner only', async () => {
    const asha = await signIn(), ravi = await signIn('g2', 'Ravi')
    expect((await call('POST reviews', review())).status).toBe(401)
    expect((await call('POST reviews', review({ checked: true, name: 'Asha K', car: 'nope' }), { cookie: asha })).status).toBe(201)
    await call('POST reviews', review({ stars: 2, text: 'Slow.' }), { cookie: ravi })
    let r = (await call(`GET ${at}`)).body
    expect(r).toMatchObject({ count: 2, stars: 3 }); expect(r.reviews[0]).toMatchObject({ name: 'Asha K', checked: true, car: '', stars: 4 }) // checked in leads
    expect(JSON.stringify(r)).not.toMatch(/g1|g2|"user"|mine/)
    await call('POST reviews', review({ stars: 5, text: 'Better now.' }), { cookie: asha })
    r = (await call(`GET ${at}`, undefined, { cookie: asha })).body
    expect(r.count).toBe(2); expect(r.reviews[0]).toMatchObject({ mine: true, stars: 5, checked: true })
    const id = r.reviews[0].id
    expect((await call(`DELETE reviews?id=${id}`, undefined, { cookie: ravi })).status).toBe(404)
    expect((await call(`DELETE reviews?id=${id}`, undefined, { cookie: asha })).status).toBe(200)
    expect((await call(`GET ${at}`)).body.count).toBe(1)
  })
  it('checks what is written', () => {
    const known = new Set([A]), ok = t => clean(review({ text: t }), known), err = x => clean(review(x), known).error
    for (const x of [{ stars: 0 }, { stars: 6 }, { stars: 4.5 }, { stars: '5' }, { charger: 'x' }, { text: 5 }, { text: 'a'.repeat(501) }, { text: 'see http://a.b' }, { text: 'visit spam.com now' }, { text: 'go spam.in/deal' }, { text: 'call 98765 43210' }, { text: 'me@x.yz' }, { checked: 'yes' }]) expect(err(x)).toBeTruthy()
    expect(ok('It works.in the evening it is busy. 60 kW, Rs 23.50 a unit, 2026-12-28').error).toBeUndefined()
    expect(ok('  ಚಾರ್ಜರ್   ಚೆನ್ನಾಗಿದೆ\u202e\n\n\n\nक्\u200dष ').text).toBe('ಚಾರ್ಜರ್ ಚೆನ್ನಾಗಿದೆ\n\nक्\u200dष')
    expect(clean(review({ text: undefined }), known).text).toBe('')
    expect(clean(review({ name: '<b>  A\u202e  B</b>' }), known).name).toBe('b A B/b')
  })
  it('limits how many one person can post in a day', async () => {
    const cookie = await signIn(), ids = data.chargers.slice(0, 11).map(c => c[data.fields.indexOf('id')]), got = []
    for (const charger of ids) got.push((await call('POST reviews', review({ charger }), { cookie })).status)
    expect(got).toEqual([...Array(10).fill(201), 429])
    expect((await call('POST reviews', review({ charger: ids[0], stars: 1 }), { cookie })).status).toBe(201) // correcting one is fine
  })
  it('hides a review after three people report it, and keeps it hidden', async () => {
    const asha = await signIn(), id = async () => (await call(`GET ${at}`, undefined, { cookie: asha })).body.reviews[0].id
    await call('POST reviews', review(), { cookie: asha })
    const rid = await id(), f = { review: rid, reason: 'spam' }
    expect((await call('POST flags', f)).status).toBe(401); expect((await call('POST flags', f, { cookie: asha })).status).toBe(400)
    const two = await signIn('g2'), three = await signIn('g3'), four = await signIn('g4')
    for (const cookie of [two, two, two, three]) await call('POST flags', f, { cookie }) // the same person counts once
    expect((await call(`GET ${at}`)).body.count).toBe(1)
    await call('POST flags', f, { cookie: four })
    expect((await call(`GET ${at}`)).body).toMatchObject({ count: 0, reviews: [] })
    expect((await call(`GET ${at}`, undefined, { cookie: asha })).body.reviews[0]).toMatchObject({ mine: true, hidden: true })
    expect((await call('POST reviews', review(), { cookie: asha })).status).toBe(403)
    await call(`DELETE reviews?id=${rid}`, undefined, { cookie: asha }); expect((await call('POST reviews', review(), { cookie: asha })).status).toBe(403)
  })
  it('lets only a moderator hide, restore and block', async () => {
    const asha = await signIn(), boss = await signIn('g9', 'Boss')
    await call('POST reviews', review(), { cookie: asha })
    const rid = (await call(`GET ${at}`)).body.reviews[0].id
    for (const w of ['GET moderate', 'POST moderate']) expect((await call(w, w[0] === 'P' ? { review: rid, state: 'hidden' } : undefined, { cookie: boss })).status).toBe(403)
    env.DB.raw.exec("UPDATE users SET admin = 1 WHERE google = 'g9'")
    await call('POST flags', { review: rid, reason: 'false' }, { cookie: boss })
    expect((await call('GET moderate', undefined, { cookie: boss })).body.reviews).toMatchObject([{ id: rid, flags: 1, reasons: 'false', name: 'Asha' }])
    await call('POST moderate', { review: rid, state: 'cleared' }, { cookie: boss })
    for (const g of ['g2', 'g3', 'g4']) await call('POST flags', { review: rid, reason: 'spam' }, { cookie: await signIn(g) })
    expect((await call(`GET ${at}`)).body.count).toBe(1) // already looked at
    await call('POST moderate', { review: rid, state: 'hidden', block: true }, { cookie: boss })
    expect((await call(`GET ${at}`)).body.count).toBe(0)
    expect((await call('POST reviews', review({ charger: B }), { cookie: asha })).status).toBe(403)
    await call('DELETE me', undefined, { cookie: asha })
    expect((await call('POST reviews', review(), { cookie: await signIn() })).status).toBe(403) // still blocked after starting again
  })
  it('deletes everything about a person', async () => {
    const asha = await signIn(), ravi = await signIn('g2', 'Ravi')
    await call('POST reviews', review(), { cookie: asha }); await call('POST reviews', review(), { cookie: ravi })
    const theirs = (await call(`GET ${at}`)).body.reviews.find(r => r.name === 'Ravi').id
    await call('POST flags', { review: theirs, reason: 'spam' }, { cookie: asha })
    expect((await call('DELETE me', undefined, { cookie: asha })).status).toBe(200)
    const n = t => env.DB.raw.prepare(`SELECT COUNT(*) AS n FROM ${t}`).get().n
    expect([n('users'), n('sessions'), n('reviews'), n('review_flags')]).toEqual([1, 1, 1, 0])
  })
  it('counts how often it worked lately', async () => {
    const add = env.DB.raw.prepare("INSERT INTO station_reports VALUES (?, ?, 'state', ?, NULL, 1, ?, 1)")
    add.run(A, 'd1', 'worked', Date.now()); add.run(A, 'd2', 'down', Date.now()); add.run(A, 'd3', 'worked', Date.now() - 100 * 864e5)
    expect((await call(`GET ${at}`)).body).toMatchObject({ count: 0, stars: null, tries: 2, worked: 1 })
  })
})
