import { afterEach, describe, expect, it, vi } from 'vitest'
import worker, { check } from '../src/index.js'
import { route as routeFor, toPlaces, toRoutes } from '../src/geoapify.js'
import { tidy } from '../src/places.js'
import data from '../../shared/chargers.json'

it('shows people a page for a missing address, and gives programs a short answer', async () => {
  const env = { ASSETS: { fetch: async r => new Response(`page ${new URL(r.url).pathname}`) } }
  const get = async (path, accept) => { const r = await worker.fetch(new Request(`https://x.test${path}`, { headers: { accept } }), env); return [r.status, await r.text()] }
  expect(await get('/nope', 'text/html,*/*')).toEqual([404, 'page /404'])
  expect(await get('/assets/old.js', '*/*')).toEqual([404, '{"error":"Not found"}'])
  expect(await get('/api/nope', 'text/html')).toEqual([404, '{"error":"Not found"}'])
})
it('tidies live results: India only, no bus stops, no doubles', () => {
  const f = (name, osm_key, osm_value, x = {}, at = [72.8345, 18.9219]) => ({ properties: { name, osm_key, osm_value, countrycode: 'IN', city: 'Mumbai', state: 'Maharashtra', ...x }, geometry: { coordinates: at } })
  expect(tidy({ features: [f('Gateway of India', 'historic', 'monument'), f('Gateway of India', 'building', 'yes'), f('Gate stop', 'highway', 'bus_stop'), f('MG Road', 'highway', 'primary'), f('Far', 'tourism', 'hotel', { countrycode: 'LK' }), f('', 'shop', 'mall'), f('Hotel A', 'tourism', 'hotel', { district: 'Fort' })] }))
    .toEqual([{ name: 'Gateway of India', kind: 'Monument', lat: 18.9219, lon: 72.8345, near: 'Mumbai', state: 'Maharashtra' }, { name: 'MG Road', kind: 'Road', lat: 18.9219, lon: 72.8345, near: 'Mumbai', state: 'Maharashtra' }, { name: 'Hotel A', kind: 'Hotel', lat: 18.9219, lon: 72.8345, near: 'Fort, Mumbai', state: 'Maharashtra' }])
  expect(tidy(null)).toEqual([])
})
it('rejects anything that is not a real report', () => {
  const good = { charger: data.chargers[0][data.fields.indexOf('id')], status: 'down', device: '3f1c9b1e-8a4d-4c55-9f3a-0123456789ab' }
  expect(check(good)).toBe(null); expect(check({ ...good, status: 'busy', reason: 'blocked', checked: true, age: 5000 })).toBe(null)
  for (const x of [null, 'hi', { ...good, charger: 'ocm/0' }, { ...good, status: 'x' }, { ...good, device: "' OR 1=1" }, { ...good, reason: 'busy' }, { ...good, reason: 'toString' }, { ...good, checked: 1 }, { ...good, age: -1 }, { ...good, age: 9e9 }]) expect(check(x)).toBeTruthy()
})

describe('Geoapify', () => {
  const answer = { features: [{ geometry: { type: 'MultiLineString', coordinates: [[[77, 12], [77.1, 12.1]], [[77.1, 12.1], [77.2, 12.2]]] }, properties: { distance: 30000, time: 1800 } }] }
  const send = (body, env = {}) => routeFor(new Request('https://x.test/api/route', { method: 'POST', body: JSON.stringify(body) }), { GEOAPIFY: 'on', GEOAPIFY_KEY: 'test', ROUTES: { limit: async () => ({ success: true }) }, ...env })
  afterEach(() => vi.unstubAllGlobals())
  it('joins the legs into one road', () => {
    expect(toRoutes(answer)).toEqual([{ km: 30, hours: 0.5, coords: [[77, 12], [77.1, 12.1], [77.2, 12.2]] }])
    expect(toRoutes({})).toEqual([])
  })
  it('stays off without the switch or the key, and turns away odd requests', async () => {
    const calls = vi.fn(async () => Response.json(answer)); vi.stubGlobal('fetch', calls)
    const points = [[12, 77], [12.2, 77.2]]
    expect((await send({ points }, { GEOAPIFY: 'off' }))[0]).toBe(503)
    expect((await send({ points }, { GEOAPIFY_KEY: undefined }))[0]).toBe(503)
    for (const bad of [null, {}, { points: [[12, 77]] }, { points: [[12, 77], [51, 0]] }, { points: [[12, 77], ['12', 77]] }, { points: Array(4).fill([12, 77]) }]) expect((await send(bad))[0]).toBe(400)
    expect((await send({ points }, { ROUTES: { limit: async () => ({ success: false }) } }))[0]).toBe(429)
    expect(calls).not.toHaveBeenCalled()
  })
  it('asks for a second way only when wanted, and copes if that one fails', async () => {
    const asked = []; vi.stubGlobal('fetch', async u => { asked.push(new URL(u).searchParams); return asked.length === 3 ? new Response('', { status: 500 }) : Response.json(answer) })
    expect((await send({ points: [[12, 77], [12.2, 77.2]] }))[1].routes).toHaveLength(1)
    expect(asked[0].get('waypoints')).toBe('12,77|12.2,77.2')
    expect(await send({ points: [[12, 77], [12.2, 77.2]], more: true })).toMatchObject([200, { routes: [{ km: 30 }] }])
    expect(asked.map(a => a.get('type'))).toEqual(['balanced', 'balanced', 'less_maneuvers'])
  })
  it('tidies places', () => {
    const p = { name: 'Abbey Falls', result_type: 'amenity', category: 'natural.water', country_code: 'in', lat: 12.45678, lon: 75.71, city: 'Madikeri', state: 'Karnataka' }
    expect(toPlaces({ results: [p, p, { ...p, country_code: 'np' }, { ...p, name: 'Karnataka', result_type: 'state' }] })).toEqual([{ name: 'Abbey Falls', kind: 'Water', lat: 12.4568, lon: 75.71, near: 'Madikeri', state: 'Karnataka' }])
  })
})
