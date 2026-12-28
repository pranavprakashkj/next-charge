import { afterEach, describe, expect, it, vi } from 'vitest'
import { km, labelSpots, viewRadius } from './geo.js'
import { batteryFor, planTrip } from './planner.js'
import data from '../public/chargers.json'
import { closest, matches, networks, unpack } from './chargers.js'
import { fromEci, fromOcm, merge } from '../scripts/merge.mjs'
import { fresh } from './reports.js'
import { around, isNear, pending, visit } from './visits.js'
import { summarise, verdict } from './summary.js'
import worker, { check } from '../worker/index.js'
import { locate } from './locate.js'
import { around as nearby } from './amenities.js'
import { addAmenities, parse } from '../scripts/amenities.mjs'
import { tidy } from '../worker/places.js'
import { route as routeFor, toPlaces, toRoutes } from '../worker/geoapify.js'
import sightData from './data/sights.json'
import { mapsLinks } from './gmaps.js'
import { CARS, findCar } from './cars.js'
import { PLUGS, forTrip, isCar, packPlugs, plugText, tripPlugs, unpackPlugs } from './plugs.js'
import { chargeMinutes, totalHours } from './charging.js'
import { distinct, doublesBack, nameRoutes, viaTowns } from './routes.js'
import { CAR, read, slug, write } from './url.js'
import { netNames, waysOut } from './options.js'
import { FAQ, SEO, routes, seo } from '../seo.js'
import { spotAt } from './spot.js'
import { CITIES, GETAWAYS, find, loadTowns, nearest } from './places.js'

// A straight east-west road on the equator, so 1 degree is about 111.2 km.
const route = { km: 600, coords: Array.from({ length: 101 }, (_, i) => [(i * 6) / 111.195, 0]) }
const at = (km, x = {}) => ({ id: `c${km}`, lat: 0, lon: km / 111.195, ...x })
const car = { range: 300, start: 100, reserve: 15 }

const chargers = unpack(data)

describe('planTrip', () => {
  it('needs no stop when the car can make it', () => {
    const r = planTrip({ km: 120, coords: route.coords.slice(0, 21) }, [at(60)], car)
    expect(r.ok).toBe(true); expect(r.stops).toEqual([]); expect(r.arrive).toBe(60)
  })
  it('never drops below the reserve and uses the fewest stops', () => {
    const r = planTrip(route, [100, 200, 240, 300, 400, 420, 500].map(k => at(k)), car)
    expect(r.ok).toBe(true); expect(r.stops).toHaveLength(2)
    for (const s of r.stops) expect(s.arrive).toBeGreaterThanOrEqual(15)
    expect(r.arrive).toBeGreaterThanOrEqual(15)
  })
  it('reports the gap instead of inventing a plan', () => {
    const r = planTrip(route, [at(200)], car)
    expect(r.ok).toBe(false); expect(r.stops.map(s => s.id)).toEqual(['c200']); expect(r.gap).toMatchObject({ from: 200, to: 600 })
  })
  it('reports a gap right from the start', () => {
    const r = planTrip(route, [], { ...car, start: 10 })
    expect(r.ok).toBe(false); expect(r.stops).toEqual([]); expect(r.gap).toMatchObject({ from: 0, reach: 0 })
  })
  it('looks further off the road only when it has to, and never too far', () => {
    const off = km => ({ lat: km / 111.195 })
    expect(planTrip(route, [at(205, off(20)), at(210), at(400)], car).stops[0].id).toBe('c210')
    const wide = planTrip(route, [at(205, off(15)), at(300), at(410)], car)
    expect(wide.ok).toBe(true); expect(wide.stops[0].off).toBeGreaterThan(15)
    expect(planTrip(route, [at(205, off(40)), at(400)], car).ok).toBe(false)
  })
  it('prefers a charger that worked recently, and finds a reachable backup', () => {
    const r = planTrip({ km: 402, coords: route.coords.slice(0, 68) }, [at(210), at(212, { worked: true })], car)
    expect(r.stops[0].id).toBe('c212'); expect(r.stops[0].backup.id).toBe('c210')
  })
  it('prefers a charger on this side of the road, even over one across it that worked recently', () => {
    // The test route runs east, so north (positive latitude) is the left: the side India drives on.
    const by = (km, m, x) => at(km, { lat: m / 111195, ...x }), short = { km: 400, coords: route.coords.slice(0, 68) }
    const r = planTrip(short, [by(210, -60, { worked: true }), by(212, 60)], car)
    expect(r.stops[0]).toMatchObject({ id: 'c212', side: 'near' })
    expect(planTrip(short, [by(210, -60)], car).stops[0].side).toBe('far') // still used when it is the only one
    expect(planTrip(short, [by(210, 5, { id: 'close' })], car).stops[0].side).toBe('')
    expect(planTrip(short, [by(210, 900, { id: 'away' })], car).stops[0].side).toBe('')
  })
  it('does not leave the route for a charger just because it worked recently', () => {
    const short = { km: 400, coords: route.coords.slice(0, 68) }, off = (km, x) => at(210, { id: `off${km}`, lat: km / 111.195, worked: true, ...x })
    expect(planTrip(short, [off(3), at(212)], car).stops[0].id).toBe('c212')
    expect(planTrip(short, [off(0.3), at(212)], car).stops[0].id).toBe('off0.3') // right by the road, so it is worth it
    expect(planTrip(short, [off(6)], car).stops[0].id).toBe('off6') // still used when nothing is closer
  })
  it('uses a station the driver chose, unless the car cannot reach it', () => {
    const short = { km: 400, coords: route.coords.slice(0, 68) }, mine = (km, x) => at(km, { id: `mine${km}`, pinned: true, ...x }), ids = l => planTrip(short, l, car).stops.map(s => s.id)
    expect(ids([at(212), mine(215, { lat: 5 / 111.195, other: true, doubt: true })])).toEqual(['mine215'])
    expect(ids([at(212), mine(230, { lat: 14 / 111.195 })])).toEqual(['mine230']) // further off the route than we would look ourselves
    expect(ids([at(212), mine(300)])).toEqual(['c212', 'mine300'])
    expect(ids([at(212), mine(210, { lat: 60 / 111.195 })])).toEqual(['c212'])
    expect(planTrip(short, [at(212), mine(80)], car)).toMatchObject({ ok: true })
  })
  it('says what battery a chosen station needs, instead of adding a charge before it', () => {
    const short = { km: 200, coords: route.coords.slice(0, 35) }, low = { ...car, start: 40 } // 75 km before the reserve
    const need = (km, c = low, others = [at(60)]) => batteryFor(`c${km}`, short, [...others, { ...at(km), pinned: true }], [...others, at(km)], c)
    expect(planTrip(short, [at(60), { ...at(150), pinned: true }], low).stops.map(s => s.id)).toEqual(['c60', 'c150']) // what we don't want to offer
    expect(need(150).need).toBe(65)
    expect(need(150).works(65)).toBe(true)
    expect(need(70).need).toBe(40)
    expect(batteryFor('gone', short, [at(60)], [at(60)], low).need).toBeNull()
  })
  it('looks outside the filters for a backup, unless a matching one is about as close', () => {
    const short = { km: 400, coords: route.coords.slice(0, 68) }, stop = at(210), out = at(212, { other: true })
    expect(planTrip(short, [stop], car, [stop, out]).stops[0].backup.id).toBe('c212')
    expect(planTrip(short, [stop, at(206)], car, [stop, at(206), out]).stops[0].backup.id).not.toBe('c212')
  })
  it('prefers faster charging, and does not call the same site a backup', () => {
    const short = { km: 402, coords: route.coords.slice(0, 68) }
    expect(planTrip(short, [at(210, { kw: 25 }), at(213, { kw: 120 })], car).stops[0].id).toBe('c213')
    expect(planTrip(short, [at(210), at(210.1)], car).stops[0].backup).toBe(null)
  })
})

describe('building the charger list', () => {
  const ref = { operators: new Map([[1, 'Zeon Charging'], [2, '(Unknown Operator)']]), usage: new Map([[1, 'Public'], [2, 'Private - Restricted Access']]), working: new Map([[50, true], [100, false]]), open: new Set([1]) }
  const ocm = (x = {}, plugs = [[33, 60]]) => fromOcm({ ID: 7, DataProviderID: 1, SubmissionStatusTypeID: 200, StatusTypeID: 50, UsageTypeID: 1, OperatorID: 1, DateLastStatusUpdate: '2025-01-01T00:00:00Z', AddressInfo: { Title: 'A', Latitude: 13, Longitude: 77 }, Connections: plugs.map(([ConnectionTypeID, PowerKW]) => ({ ConnectionTypeID, PowerKW })), ...x }, ref)
  const eci = (x = {}) => fromEci({ name: 'B', operator: 'Zeon', lat: 13, lng: 77, connectors: [{ type: 'CCS2', power_kw: 30 }], sources: ['MG eHUB'], last_updated: '2026-11-01T00:00:00Z', ...x })
  it('reads CCS2 power only', () => {
    expect(ocm({}, [[33, 30], [33, 120], [25, 250]])).toMatchObject({ id: 'ocm/7', kw: 120, network: 'Zeon Charging' })
    expect(ocm({}, [[33, 0]]).kw).toBe(null)
    expect(eci({ connectors: [{ type: 'CCS2', power_kw: 60 }, { type: 'Type2', power_kw: 200 }] }).kw).toBe(60)
  })
  it('leaves out unknown plugs, closed, private, unlicensed, Google-sourced and misplaced entries', () => {
    for (const x of [ocm({}, [[0, 22]]), ocm({ StatusTypeID: 100 }), ocm({ UsageTypeID: 2 }), ocm({ DataProviderID: 9 }), ocm({ GeneralComments: 'Google Place ID: x' }), ocm({ AddressInfo: { Title: 'A', Latitude: 51, Longitude: 0 } }),
      eci({ connectors: [{ type: 'Unknown' }] }), eci({ connectors: null }), eci({ sources: ['OpenChargeMap'] }), eci({ access: 'Private - For Staff, Visitors or Customers' })]) expect(x).toBe(null)
  })
  it('reads each plug with its own power, and drops impossible powers', () => {
    expect(ocm({}, [[33, 60], [1036, 22], [2, 25]]).power).toEqual({ c: 60, 2: 22, h: 25 })
    expect(eci({ connectors: [{ type: '3-pin/15A', power_kw: 60 }, { type: 'Type6', power_kw: 3 }] })).toMatchObject({ kw: 3, power: { w: null, 6: 3 } })
  })
  it('never lets a slower entry replace a car fast charger, but adds its plugs', () => {
    const slow = eci({ connectors: [{ type: 'Type2', power_kw: 7.4 }], operator: 'Zeon Charging', last_updated: '2026-12-01T00:00:00Z' })
    expect(merge([ocm()], [slow])).toMatchObject([{ id: 'ocm/7', kw: 60, plugs: 'c60,27.4' }])
    expect(merge([ocm()], [{ ...slow, network: 'Other' }]).map(c => c.plugs).sort()).toEqual(['27.4', 'c60'])
  })
  it('keeps the newer entry when both sources list one site', () => {
    expect(merge([ocm()], [eci()]).map(c => c.name)).toEqual(['B'])
    expect(merge([ocm()], [eci({ lat: 13.01 })])).toHaveLength(2)
    expect(merge([ocm()], [eci({ lat: 13.0015 })])).toHaveLength(2); expect(merge([ocm()], [eci({ lat: 13.0015, operator: 'Zeon Charging' })])).toHaveLength(1)
  })
})

it('filters by speed and network, joining different spellings', () => {
  const c = (network, kw) => ({ network, kw })
  expect(matches(c('Tata Power', null), { kw: 0, nets: [] })).toBe(true)
  expect(matches(c('Tata Power', null), { kw: 30, nets: [] })).toBe(false)
  expect(matches(c('Tata Power', 60), { kw: 60, nets: ['Tata Power'] })).toBe(true)
  expect(matches(c('Statiq', 60), { kw: 60, nets: ['Tata Power'] })).toBe(false)
  expect(networks([c('Chargezone'), c('ChargeZone'), c(''), c('Rare')], 2)).toEqual(['ChargeZone'])
  for (const n of networks(chargers)) expect(chargers.filter(x => matches(x, { kw: 0, nets: [n] })).length).toBeGreaterThanOrEqual(20)
})

describe('the address', () => {
  const known = n => CITIES.find(p => p.name === n), none = { kw: 0, nets: [], extras: [], flex: false }, town = { name: 'Suntikoppa', lat: 12.4559, lon: 75.8297 }
  const full = { from: town, to: known('Mumbai'), route: slug('Via Hubballi and Belagavi'), station: 'eci/10.1,76.2', filters: { kw: 60, nets: ['Jio-bp Pulse'], extras: ['r', 's'], flex: true }, car: { ...CAR, range: 250, start: 80 } }
  it('brings back everything it was given', () => {
    const url = write(full, known), back = read(url.slice(1), known)
    expect(url).toBe('/?from=Suntikoppa@12.4559,75.8297&to=Mumbai&route=via-hubballi-and-belagavi&kw=60&network=Jio-bp+Pulse&near=food,rest-area&mix=1&range=250&battery=80&station=eci/10.1,76.2')
    expect(back).toMatchObject({ from: town, to: known('Mumbai'), route: full.route, station: full.station, filters: full.filters, car: { range: 250, start: 80 } })
  })
  it('stays short when nothing is changed, and never includes your own position', () => {
    expect(write({ from: known('Pune'), filters: none, car: CAR }, known)).toBe('/?from=Pune')
    expect(write({ from: { ...town, mine: true, name: 'Your location' }, to: town, filters: none, car: CAR }, known)).toBe('/?from=here&to=Suntikoppa@12.4559,75.8297')
    expect(write({ from: null, filters: none, car: CAR }, known)).toBe('/')
  })
  it('ignores nonsense in a link', () => {
    expect(read('?from=X@51,0&kw=7&near=gold&range=9999&battery=abc', known)).toMatchObject({ from: null, filters: none, car: { range: 300, start: 90 } })
    expect(read('?from=Nowhere', known).from).toEqual({ name: 'Nowhere', unknown: true })
  })
})

it('shows people a page for a missing address, and gives programs a short answer', async () => {
  const env = { ASSETS: { fetch: async r => new Response(`page ${new URL(r.url).pathname}`) } }
  const get = async (path, accept) => { const r = await worker.fetch(new Request(`https://x.test${path}`, { headers: { accept } }), env); return [r.status, await r.text()] }
  expect(await get('/nope', 'text/html,*/*')).toEqual([404, 'page /404'])
  expect(await get('/assets/old.js', '*/*')).toEqual([404, '{"error":"Not found"}'])
  expect(await get('/api/nope', 'text/html')).toEqual([404, '{"error":"Not found"}'])
})

it('opens Google Maps with every stop in order, in parts of nine', () => {
  const to = { lat: 19.076, lon: 72.8777 }, stops = n => Array.from({ length: n }, (_, i) => ({ lat: 12 + i / 10, lon: 75.5 }))
  const parse = u => { const q = new URL(u).searchParams; return [...(q.get('waypoints')?.split('|') ?? []), q.get('destination')] }
  expect(mapsLinks(stops(2), to).map(parse)).toEqual([['12,75.5', '12.1,75.5', '19.076,72.8777']])
  expect(mapsLinks(stops(9), to)).toHaveLength(1)
  for (const n of [1, 9, 10, 12, 25]) { const l = mapsLinks(stops(n), to).map(parse); expect(Math.max(...l.map(x => x.length))).toBeLessThanOrEqual(10); expect(l.flat()).toEqual([...stops(n), to].map(p => `${+p.lat.toFixed(5)},${p.lon}`)) }
  expect(mapsLinks(stops(2), to)[0]).not.toContain('origin')
})

it('accepts several networks, and keeps them in the address', () => {
  const c = (network, kw = 60) => ({ network, kw }), f = { kw: 0, nets: ['Tata Power', 'Statiq'], extras: [], plugs: [] }, known = () => undefined, from = { name: 'X', lat: 12, lon: 77 }
  expect([c('Tata Power'), c('Statiq'), c('Zeon'), c('')].map(x => matches(x, f))).toEqual([true, true, false, false])
  const a = write({ from, filters: f, car: CAR }, known)
  expect(a).toContain('network=Tata+Power,Statiq'); expect(read(a.slice(1), known).filters.nets).toEqual(f.nets)
  expect(read('?network=Tata+Power', known).filters.nets).toEqual(['Tata Power']); expect(read('?network=,,', known).filters.nets).toEqual([])
  for (const n of networks(chargers)) expect(n).not.toContain(',')
  expect(netNames(['A'])).toBe('A'); expect(netNames(['A', 'B', 'C'])).toBe('A, B or C'); expect(netNames(['A', 'B', 'C', 'D'])).toBe('your 4 networks')
})

it('puts route labels where the routes are apart, clear of the stops', () => {
  // Two routes that share their first and last parts and split in the middle.
  const line = up => Array.from({ length: 101 }, (_, i) => [77 + i / 50, 12 + (i > 30 && i < 70 ? up * Math.min(i - 30, 70 - i) / 40 : 0)])
  const [a, b] = labelSpots([line(1), line(-1)])
  expect(a.lat).toBeGreaterThan(12.2); expect(b.lat).toBeLessThan(11.8)
  // At this zoom a degree is about 182 pixels wide, so a stop at the same spot must push the label off it.
  const px = p => [p.lon * 182, -p.lat * 186], stop = { lat: 12.5, lon: 78 }, [c, d] = labelSpots([line(1), line(-1)], [stop], 7)
  const [x, y] = px(c), [sx, sy] = px(stop), left = x + { bottom: -53, top: -53, left: 9, right: -115 }[c.anchor], top = y + { bottom: -57, top: 9, left: -24, right: -24 }[c.anchor]
  expect(left < sx + 20 && left + 106 > sx - 20 && top < sy + 20 && top + 48 > sy - 20).toBe(false)
  expect(d.lat).toBeLessThan(12)
})

it('keeps chosen stations in the address', () => {
  const none = { kw: 0, nets: [], extras: [], plugs: [] }, use = ['eci/12.9,77.6', 'ocm/309293'], from = { name: 'X', lat: 12, lon: 77 }, a = write({ from, to: { name: 'Y', lat: 13, lon: 77 }, use, filters: none, car: CAR }, () => undefined)
  expect(a).toContain('use=eci/12.9,77.6~ocm/309293'); expect(read(a.slice(1), () => undefined).use).toEqual(use); expect(read('?from=X@12,77', () => undefined).use).toEqual([])
})

describe('a spot tapped on the map', () => {
  const towns = [{ name: 'Maddur', state: 'Karnataka', lat: 12.584, lon: 77.0435 }], sights = [{ name: 'Abbey Falls', state: 'Karnataka', lat: 12.4581, lon: 77.1 }]
  it('goes to the exact spot, named after the nearest town', () => {
    const p = spotAt({ lat: 12.61234567, lon: 77.05 }, undefined, 1, towns, sights)
    expect(p).toEqual({ name: 'Spot near Maddur', lat: 12.6123, lon: 77.05, state: 'Karnataka' })
  })
  it('uses the town or sight under the finger, but only a sight that is really there', () => {
    expect(spotAt({ lat: 12.6, lon: 77.05 }, { name: 'Maddur', lat: 12.58, lon: 77.04 }, 1, towns, sights)).toMatchObject({ name: 'Maddur', lat: 12.584 })
    expect(spotAt({ lat: 12.6, lon: 77.05 }, { name: 'Tiny Place', lat: 12.59, lon: 77.04 }, 1, towns, sights)).toMatchObject({ name: 'Tiny Place', lat: 12.59 })
    expect(spotAt({ lat: 12.459, lon: 77.1 }, undefined, 0.3, towns, sights).name).toBe('Abbey Falls')
    expect(spotAt({ lat: 12.49, lon: 77.1 }, undefined, 30, towns, sights).name).toBe('Spot near Maddur')
  })
  it('refuses places far from India, and survives a refresh', () => {
    expect(spotAt({ lat: 25.2, lon: 55.27 }, undefined, 1, towns, sights)).toBe(null)
    const to = spotAt({ lat: 12.6, lon: 77.05 }, undefined, 1, towns, sights), url = write({ from: { name: 'X', lat: 12, lon: 77 }, to, filters: { kw: 0, nets: [], extras: [], plugs: [] }, car: CAR }, () => undefined)
    expect(read(url.slice(1), () => undefined).to).toEqual({ name: to.name, lat: to.lat, lon: to.lon })
  })
})

describe('finding exact places', () => {
  const sights = sightData.sights.map(([name, kind, lat, lon, near, state, also]) => ({ name, kind, lat, lon, near, state, also, district: '' }))
  const top = async q => { const { all } = await loadTowns(); return find([...all, ...sights], q, 12).list }
  it('finds famous places by any of their names', async () => {
    for (const q of ['abbe falls', 'Abbi Falls', 'abbey falls madikeri', 'abbe fa']) expect((await top(q))[0]).toMatchObject({ name: 'Abbey Falls', near: 'Madikeri' })
    expect((await top('mysore palace'))[0].name).toBe('Mysore Palace'); expect((await top('raja’s seat'))[0].near).toBe('Madikeri')
    const f = (await top('abbe falls'))[0]; expect(Math.abs(f.lat - 12.458) + Math.abs(f.lon - 75.717)).toBeLessThan(0.01)
  })
  it('still puts towns first', async () => {
    for (const q of ['madikeri', 'goa', 'hampi', 'mumbai', 'ooty', 'mysuru', 'agra']) expect((await top(q))[0].kind, q).toBeUndefined()
  })
  it('has a sensible position and town for every place', () => {
    expect(sights.length).toBeGreaterThan(5000)
    for (const p of sights) { expect(p.lat > 6 && p.lat < 37.5 && p.lon > 68 && p.lon < 97.5, p.name).toBe(true); expect(p.near && p.state && p.kind && !p.name.includes('@') && p.name.length <= 60, p.name).toBeTruthy() }
  })
  it('tidies live results: India only, no bus stops, no doubles', () => {
    const f = (name, osm_key, osm_value, x = {}, at = [72.8345, 18.9219]) => ({ properties: { name, osm_key, osm_value, countrycode: 'IN', city: 'Mumbai', state: 'Maharashtra', ...x }, geometry: { coordinates: at } })
    expect(tidy({ features: [f('Gateway of India', 'historic', 'monument'), f('Gateway of India', 'building', 'yes'), f('Gate stop', 'highway', 'bus_stop'), f('MG Road', 'highway', 'primary'), f('Far', 'tourism', 'hotel', { countrycode: 'LK' }), f('', 'shop', 'mall'), f('Hotel A', 'tourism', 'hotel', { district: 'Fort' })] }))
      .toEqual([{ name: 'Gateway of India', kind: 'Monument', lat: 18.9219, lon: 72.8345, near: 'Mumbai', state: 'Maharashtra' }, { name: 'MG Road', kind: 'Road', lat: 18.9219, lon: 72.8345, near: 'Mumbai', state: 'Maharashtra' }, { name: 'Hotel A', kind: 'Hotel', lat: 18.9219, lon: 72.8345, near: 'Fort, Mumbai', state: 'Maharashtra' }])
    expect(tidy(null)).toEqual([])
  })
})

describe('plugs', () => {
  const c = plugs => ({ id: plugs, network: '', near: '', power: unpackPlugs(plugs) }), f = (plugs, kw = 0) => ({ kw, nets: [], extras: [], plugs })
  it('packs and unpacks', () => {
    for (const t of ['c60,27.4,w', '63', 'h25,g15,13.3']) expect(packPlugs(unpackPlugs(t))).toBe(t)
    for (const x of chargers) expect(Object.keys(x.power).length).toBeGreaterThan(0)
    expect(chargers.filter(isCar).length).toBeGreaterThan(8000)
  })
  it('shows everything by default, and checks the speed on the chosen plug', () => {
    expect(matches(c('w3'), f([]))).toBe(true); expect(matches(c('w3'), f(['2']))).toBe(false); expect(matches(c('c30,222,w'), f(['2', 'h']))).toBe(true)
    expect(matches(c('c60,27.4'), f(['2'], 30))).toBe(false); expect(matches(c('c60,27.4'), f([], 30))).toBe(true)
  })
  it('uses CCS2 for trips unless it is switched off, and never a slow plug by surprise', () => {
    expect(tripPlugs([])).toEqual(['c']); expect(tripPlugs(['c', 'w'])).toEqual(['c']); expect(tripPlugs(['h', 'w'])).toEqual(['h']); expect(tripPlugs(['2', 'w'])).toEqual(['2', 'w'])
    expect(forTrip(c('w3,27.4'), ['c'])).toBe(null); expect(forTrip(c('c60,h25'), ['h'])).toMatchObject({ used: 'h', kw: 25 }); expect(forTrip(c('222'), ['2', 'w'])).toMatchObject({ used: '2', kw: 7.4 })
    expect(plugText(forTrip(c('c60,222'), ['2']))).toBe('Type 2, 22 kW'); expect(plugText(c('c60,w'))).toBe('CCS2, 60 kW<br>Wall socket, power not recorded')
  })
  it('keeps the plugs in the address, and offers CCS2 when other plugs leave a gap', () => {
    const known = () => undefined, from = { name: 'X', lat: 12, lon: 77 }, a = write({ from, filters: f(['h', '2']), car: CAR }, known)
    expect(a).toContain('plugs=chademo,type-2'); expect(read(a.slice(1), known).filters.plugs).toEqual(['2', 'h'])
    expect(read(`?plugs=${PLUGS.map(p => p.name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/-$/, '')).join(',')}`, known).filters.plugs).toEqual([])
    const plan = x => (x.plugs?.includes('c') || !x.plugs?.length ? { ok: true, stops: [] } : { ok: false })
    expect(waysOut(plan, f(['h'])).map(w => w.label)).toEqual(['Use CCS2 chargers'])
    expect(waysOut(() => ({ ok: false }), f(['h']))).toBe(null)
  })
})

describe('cars', () => {
  const known = () => undefined, none = { kw: 0, nets: [], extras: [], flex: false }, from = { name: 'Suntikoppa', lat: 12.4559, lon: 75.8297 }
  it('lists each car once with a believable range the slider can show', () => {
    expect(new Set(CARS.map(c => c.id)).size).toBe(CARS.length)
    for (const c of CARS) { expect(c.id).toMatch(/^[a-z0-9-]+$/); expect(c.range % 10).toBe(0); expect(c.range).toBeGreaterThanOrEqual(120); expect(c.range).toBeLessThanOrEqual(600); expect(c.range / c.battery).toBeGreaterThan(4); expect(c.range / c.battery).toBeLessThan(8) }
  })
  it('keeps the car in the address, and the range only when changed', () => {
    const model = findCar('tata-nexon-ev-45-kwh')
    const a = write({ from, filters: none, car: { range: 340, start: 90, model } }, known)
    expect(a).toContain('&car=tata-nexon-ev-45-kwh'); expect(a).not.toContain('range=')
    expect(read(a.slice(1), known).car).toMatchObject({ model, range: 340 })
    const b = write({ from, filters: none, car: { range: 300, start: 90, model } }, known)
    expect(read(b.slice(1), known).car).toMatchObject({ model, range: 300 })
    expect(read('?car=batmobile', known).car).toMatchObject({ model: null, range: 300 })
  })
  it('uses the real battery size and measured speed for charging time', () => {
    const t = id => { const model = findCar(id); return chargeMinutes({ range: model.range, model }, 20, 80, 120) }
    expect(Math.round(t('hyundai-creta-electric-51-4-kwh'))).toBe(48)
    expect(chargeMinutes({ range: 200, model: findCar('mg-windsor-38-kwh') }, 20, 80, 30)).toBe(chargeMinutes({ range: 280, model: findCar('mg-windsor-38-kwh') }, 20, 80, 30))
  })
})

describe('charging time', () => {
  it('is longer on slow chargers, and limited by the car on fast ones', () => {
    const m = kw => Math.round(chargeMinutes({ range: 300 }, 20, 80, kw))
    expect(m(30)).toBeGreaterThan(60); expect(m(30)).toBeLessThan(85)
    expect(m(60)).toBeGreaterThan(30); expect(m(60)).toBeLessThan(45)
    expect(m(180)).toBe(m(120)); expect(m(null)).toBe(m(30)); expect(chargeMinutes({ range: 300 }, 85, 80, 60)).toBe(0)
  })
  it('adds stops, setup and detours to the driving time', () => {
    expect(totalHours({ hours: 5 }, { stops: [{ off: 0, minutes: 50 }, { off: 10, minutes: 20 }] })).toBeCloseTo(7)
  })
  it('prefers a faster charger to a slightly closer slow one', () => {
    expect(planTrip(route, [at(200, { kw: 30 }), at(230, { kw: 60 }), at(400, { kw: 60 })], car).stops.map(s => s.kw)).toEqual([60, 60])
  })
})

describe('choosing a route', () => {
  const line = (bend, km = 500, hours = 8, x = {}) => ({ km, hours, coords: Array.from({ length: 251 }, (_, i) => [i / 50, bend * Math.sin(Math.PI * i / 250)]), ...x })
  const from = { lat: 0, lon: 0, name: 'A' }, to = { lat: 0, lon: 5, name: 'B' }
  it('keeps different routes, fastest first, and drops near copies and slow ones', () => {
    expect(distinct([line(1, 520, 9), line(0), line(0.01, 501, 8.1), line(-1, 700, 13)]).map(r => r.hours)).toEqual([8, 9])
  })
  it('spots a route that goes into a town and back out', () => {
    const pts = [...Array(31).keys()].map(i => ({ lat: 0, lon: i / 100, at: i }))
    expect(doublesBack(pts)).toBe(false)
    expect(doublesBack([...pts, ...pts.slice(0, -1).reverse().map((p, i) => ({ ...p, at: 31 + i }))])).toBe(true)
  })
  it('tries towns on the way that no route passes, and names routes by the towns only they pass', () => {
    const towns = [{ name: 'On', lat: 0, lon: 2.5 }, { name: 'North', lat: 1, lon: 2.5 }, { name: 'Far', lat: 4, lon: 2.5 }, { name: 'Start', lat: 0.5, lon: 0.2 }]
    expect(viaTowns(towns, from, to, [line(0)]).map(t => t.name)).toEqual(['North'])
    expect(nameRoutes(distinct([line(0), line(1, 520, 9)]), towns, from, to)).toEqual(['Via On', 'Via North'])
  })
})

describe('what is near a charger', () => {
  const c = (x = {}) => ({ id: 'a', lat: 12, lon: 76, name: 'Charger', network: '', ...x })
  const places = parse(['12.001\t76\trestaurant\t\t\t\tUdupi Upahar', '12.0005\t76\tcafe\t\t\t\t', '12.001\t76.0005\ttoilets\t\t\t\t', '12.01\t76\t\t\thotel\t\tToo Far', 'bad line'].join('\n'))
  it('finds food and toilets close by, and prefers a place with a name', () => {
    const [x] = addAmenities([c()], places)
    expect(x).toMatchObject({ near: 'rt', eat: ['Udupi Upahar', 111] })
    expect(nearby(x)).toEqual(['Food: Udupi Upahar, about 110 m away', 'Also here or close by: toilets'])
  })
  it('reads fuel stations and hotels from names and networks, without guessing food from "Hotel"', () => {
    const near = x => addAmenities([c(x)], [])[0].near
    expect([near({ name: 'SNS FUELS' }), near({ network: 'HPCL eCharge' }), near({ name: 'Hotel Poorvi Residency' }), near()]).toEqual(['f', 'f', 'h', ''])
    expect(nearby({ near: 'f' })).toEqual(['Fuel station. No food or toilets listed nearby'])
    expect(nearby({ near: '' })).toEqual(['No food or rest stop listed nearby'])
    expect(nearby(addAmenities([c({ name: 'SNS FUELS' })], [], () => false)[0])).toEqual(['At a fuel station', 'Not checked yet for food and toilets nearby'])
  })
  it('filters by what is nearby, and offers to drop that filter when it blocks a trip', () => {
    expect(matches({ network: '', kw: 60, near: 'rt' }, { kw: 0, nets: [], extras: ['r', 't'] })).toBe(true)
    expect(matches({ network: '', kw: 60, near: 'r' }, { kw: 0, nets: [], extras: ['r', 't'] })).toBe(false)
    const l = [at(225, { kw: 60, network: '', near: 'r' }), at(410, { kw: 60, network: '', near: '' })]
    const plan = f => planTrip(route, l.filter(x => f.flex || matches(x, f)).map(x => ({ ...x, other: !!f.flex && !matches(x, f) })), car)
    expect(waysOut(plan, { kw: 0, nets: [], extras: ['r'] }).map(w => w.label)).toEqual(['Keep food and fill the gaps with other chargers', 'Don’t require food'])
  })
})

describe('finding the driver', () => {
  // Plays back events as [ms, precise?, accuracy in metres or { code }].
  const device = events => {
    const live = new Map(); let n = 0
    return { live, clearWatch: id => live.delete(id), watchPosition(ok, no, o) {
      const id = ++n; live.set(id, 1)
      for (const [ms, high, x] of events) if (high === o.enableHighAccuracy) setTimeout(() => live.has(id) && (typeof x === 'number' ? ok({ coords: { accuracy: x } }) : no(x)), ms)
      return id
    } }
  }
  const run = (events, o) => { const geo = device(events); return locate({ geo, settle: 40, giveUp: 200, ...o }).then(p => p.coords.accuracy, e => `error ${e.code}`).then(r => [r, geo.live.size]) }
  it('keeps going after a temporary error, then stops watching', async () => {
    expect(await run([[1, false, { code: 2 }], [10, false, 60]])).toEqual([60, 0])
    expect(await run([[1, false, { code: 2 }], [5, true, 20]])).toEqual([20, 0])
  })
  it('uses the best position it has instead of failing', async () => {
    expect(await run([[1, false, 5000], [5, true, 900], [8, true, { code: 3 }]])).toEqual([900, 0])
    expect(await run([[1, false, 40000]])).toEqual([40000, 0])
  })
  it('reports blocked straight away, and gives up when nothing comes', async () => {
    expect(await run([[1, false, { code: 1 }]])).toEqual(['error 1', 0])
    expect(await run([[1, false, { code: 2 }], [1, true, { code: 2 }]])).toEqual(['error 2', 0])
    expect(await run([])).toEqual(['error 3', 0])
  })
})

describe('ways out of a gap caused by filters', () => {
  const c = (km, kw, network) => at(km, { kw, network })
  const plan = list => f => planTrip(route, list.filter(x => f.flex || matches(x, f)).map(x => ({ ...x, other: !!f.flex && !matches(x, f) })), car)
  it('offers only changes that complete the trip, and keeps matching stops where it can', () => {
    const ways = waysOut(plan([c(225, 120, 'Statiq'), c(230, 60, 'Tata Power'), c(410, 60, 'Tata Power')]), { kw: 120, nets: [] })
    expect(ways.map(w => w.label)).toEqual(['Keep 120+ kW and fill the gaps with other chargers', 'Lower the speed to 60+ kW'])
    expect(ways[0]).toMatchObject({ stops: 2, other: 1, f: { flex: true } })
  })
  it('suggests other networks when a network is chosen', () => {
    const list = [c(225, 120, 'Statiq'), c(410, 120, 'Statiq'), c(235, 120, 'Tata Power')]
    expect(waysOut(plan(list), { kw: 120, nets: ['Tata Power'] }, ['Tata Power', 'Statiq', 'Zeon']).map(w => w.label)).toEqual(['Keep Tata Power, 120+ kW and fill the gaps with other chargers', 'Use any network', 'Also use Statiq'])
  })
  it('relaxes both filters if neither alone is enough, and admits when nothing helps', () => {
    expect(waysOut(plan([c(225, 30, 'Statiq'), c(410, 30, 'Statiq')]), { kw: 120, nets: ['Tata Power'] }).map(w => w.label)[1]).toBe('Any network, 30+ kW')
    expect(waysOut(plan([c(225, 30, 'Statiq')]), { kw: 120, nets: [] })).toBe(null)
  })
})

it('zooms close where chargers are common and wider where they are rare', () => {
  const at = { lat: 13, lon: 77 }, up = d => ({ lat: 13 + d / 111.195, lon: 77 })
  expect(viewRadius(at, [1, 2, 3, 4, 5].map(up))).toBe(8)
  expect(viewRadius(at, [10, 20, 30, 35, 38, 300].map(up))).toBeCloseTo(43.7, 0)
  expect(viewRadius(at, [up(3), up(300)])).toBe(8) // one close by: stay close
  expect(viewRadius(at, [up(70), up(90)])).toBeCloseTo(80.5, 0)
  expect(viewRadius(at, [up(500)])).toBe(120); expect(viewRadius(at, [])).toBeCloseTo(46, 0)
})

it('has clean charger data covering all of India', () => {
  expect(new Set(chargers.map(c => c.id)).size).toBe(chargers.length)
  expect(chargers.length).toBeGreaterThan(9000)
  expect(chargers.every(c => c.name && c.lat > 6 && c.lat < 37.5 && c.lon > 68 && c.lon < 97.5)).toBe(true)
  expect(JSON.stringify(data)).not.toMatch(/google place/i)
})
it('expires reports after a week', () => {
  expect(fresh({ at: 0 }, 6 * 864e5)).toBeTruthy(); expect(fresh({ at: 0 }, 8 * 864e5)).toBe(null)
})
describe('place search', async () => {
  const { all } = await loadTowns()
  const names = (q, n = 5) => find(all, q, n).list.map(p => p.name)
  it('finds places by current, older and alternative names', () => {
    for (const [q, name] of [['madikeri', 'Madikeri'], ['Kushalanagar', 'Kushalnagar'], [' Bangalore ', 'Bengaluru'], ['hassan', 'Hassan'], ['Sakleshpur', 'Sakleshpur'], ['hosur', 'Hosur'], ['coonoor', 'Coonoor'], ['dharmasthala', 'Dharmasthala'], ['periyar', 'Thekkady'], ['tranquebar', 'Tharangambadi'], ['bombay', 'Mumbai'], ['patna', 'Patna'], ['gurgaon', 'Gurugram'], ['noida', 'Noida'], ['spiti', 'Kaza'], ['statue of unity', 'Kevadia'], ['manali', 'Manali'], ['goa', 'Panaji'], ['baroda', 'Vadodara'], ['kashi', 'Varanasi'], ['bir', 'Bir Billing'], ['bandipura', 'Bandipura']]) expect(names(q)[0]).toBe(name)
    expect(names('coorg').slice(0, 2)).toEqual(['Madikeri', 'Kushalnagar'])
  })
  it('guesses through small typos, but not from nothing', () => {
    expect(find(all, 'sakleshpoor', 5)).toMatchObject({ guess: true }); expect(names('sakleshpoor')).toContain('Sakleshpur')
    expect(names('xqzwvy')).toEqual([])
  })
  it('names the town near a position, and knows when it is outside India', () => {
    expect(nearest(all, { lat: 13.01, lon: 76.1 }).name).toBe('Hassan'); expect(nearest(all, { lat: 28.63, lon: 77.22 }).state).toBe('Delhi')
    for (const far of [{ lat: 25.2, lon: 55.27 }, { lat: 6.93, lon: 79.86 }, { lat: 12, lon: 70 }]) expect(nearest(all, far)).toBe(null)
  })
  it('lists each main place once, all with valid positions and states', () => {
    for (const p of [...CITIES, ...GETAWAYS]) expect(all.filter(x => x.name === p.name && km(x, p) < 15)).toHaveLength(1)
    expect(all.length).toBeGreaterThan(7000)
    expect(all.every(p => p.state && p.lat > 6 && p.lat < 37.5 && p.lon > 68 && p.lon < 97.5)).toBe(true)
  })
})

describe('shared reports', () => {
  const row = (status, at, x = {}) => ({ charger: 'a', status, at, checked: 1, ...x }), one = (...r) => summarise(r).a
  it('leads with the latest checked-in report and counts failures since the last success', () => {
    expect(one(row('down', 1), row('worked', 2), row('down', 4, { reason: 'missing' }), row('down', 3))).toEqual({ status: 'down', at: 4, checked: true, reason: 'missing', down: 2, weak: 0 })
    expect(one(row('worked', 5), row('down', 9, { checked: 0, reason: 'broken' }))).toEqual({ status: 'worked', at: 5, checked: true, down: 0, weak: 1 })
  })
  it('gives unconfirmed reports less weight', () => {
    const weak = { checked: 0 }, v = (...r) => verdict(one(...r), null)
    expect(v(row('down', 1))).toBe('doubt'); expect(v(row('down', 1), row('down', 2))).toBe('avoid')
    expect(v(row('down', 1, weak))).toBe('none'); expect(v(...[1, 2, 3, 4, 5].map(n => row('down', n, weak)))).toBe('doubt')
    expect(v(row('worked', 1))).toBe('good'); expect(v(row('worked', 1, weak))).toBe('none')
    expect(v(row('down', 1), row('down', 2), row('worked', 3, weak))).toBe('avoid')
  })
  it('never treats a busy charger as broken', () => {
    expect(one(row('busy', 3), row('busy', 2))).toEqual({ busy: 3, down: 0, weak: 0 })
    expect(verdict(one(row('worked', 1), row('busy', 3), row('busy', 2)), null)).toBe('good')
  })
  it('trusts your own problem report until someone checks in and it works', () => {
    expect(verdict(null, { status: 'down', at: 5 })).toBe('avoid')
    expect(verdict(one(row('worked', 9)), { status: 'down', at: 5 })).toBe('good')
    expect(verdict(one(row('worked', 9, { checked: 0 })), { status: 'down', at: 5 })).toBe('avoid')
  })
  it('uses a doubtful charger only when there is no equal alternative', () => {
    const short = { km: 402, coords: route.coords.slice(0, 68) }
    expect(planTrip(short, [at(210, { doubt: true }), at(214)], car).stops[0].id).toBe('c214')
    expect(planTrip(short, [at(210, { doubt: true })], car).ok).toBe(true)
  })
  it('checks distance, allowing for weak GPS', () => {
    const c = { lat: 13, lon: 77 }, away = km => ({ latitude: 13 + km / 111.195, longitude: 77 })
    expect(isNear(c, away(0.25))).toBe(true); expect(isNear(c, away(0.4))).toBe(false)
    expect(isNear(c, { ...away(0.4), accuracy: 150 })).toBe(true); expect(isNear(c, { ...away(0.6), accuracy: 400 })).toBe(false)
    expect(isNear(c, { ...away(0), accuracy: 900 })).toBe(false)
    expect(around([{ id: 'far', lat: 13.002, lon: 77 }, { id: 'near', ...c }, { id: 'out', lat: 13.1, lon: 77 }], away(0)).map(f => f.c.id)).toEqual(['near', 'far'])
  })
  it('asks about check-ins first, at a sensible time, and not forever', () => {
    const H = 36e5, now = 100 * H
    expect(pending({ a: { due: now - H }, b: { checked: now - 2 * H } }, now)).toBe('b')
    expect(pending({ b: { checked: now - H / 10 } }, now)).toBe(null); expect(pending({ a: { due: now + H } }, now)).toBe(null)
    for (const x of [{ snooze: now + 1 }, { asked: 3 }, { due: now - 80 * H }]) expect(pending({ a: { due: now - H, ...x } }, now)).toBe(null)
    expect(visit('a', now, { due: now - H })).toEqual({ at: now - H, checked: false }); expect(visit('a', now, { quiet: now + H })).toBe(null)
  })
  it('rejects anything that is not a real report', () => {
    const good = { charger: chargers[0].id, status: 'down', device: '3f1c9b1e-8a4d-4c55-9f3a-0123456789ab' }
    expect(check(good)).toBe(null); expect(check({ ...good, status: 'busy', reason: 'blocked', checked: true, age: 5000 })).toBe(null)
    for (const x of [null, 'hi', { ...good, charger: 'ocm/0' }, { ...good, status: 'x' }, { ...good, device: "' OR 1=1" }, { ...good, reason: 'busy' }, { ...good, reason: 'toString' }, { ...good, checked: 1 }, { ...good, age: -1 }, { ...good, age: 9e9 }]) expect(check(x)).toBeTruthy()
  })
})

it('gives search engines and AI assistants complete, valid files', () => {
  const out = {}, html = seo().transformIndexHtml.handler('<!--seo-head--><!--seo-about-->')
  seo().generateBundle.call({ emitFile: f => { out[f.fileName] = f.source } }, null, { 'assets/index-x.css': {} })
  expect(SEO.url).toMatch(/^https:\/\/[^/]+$/); expect(SEO.title.length).toBeLessThanOrEqual(65); expect(SEO.description.length).toBeLessThanOrEqual(160)
  const graph = h => JSON.parse(h.match(/ld\+json">(.*?)<\/script>/)[1])['@graph'].map(x => x['@type'])
  expect(graph(html)).toEqual(['WebSite', 'WebApplication', 'FAQPage'])
  for (const [q] of FAQ) { expect(html).toContain(`<summary>${q}`); expect(out['llms.txt']).toContain(q) } // what we tell machines is also on the page
  expect(out['robots.txt']).toContain(`Sitemap: ${SEO.url}/sitemap.xml`)

  const pages = Object.keys(out).filter(f => f.endsWith('.html') && f !== '404.html'), titles = new Set(), known = new Set(['/', '/chargers.json', ...pages.map(f => `/${f.slice(0, -10)}`)])
  expect(pages.length).toBe(CITIES.length + routes.length)
  expect(out['404.html']).toContain('noindex'); expect(out['404.html']).toContain('run out of road')
  for (const f of pages) {
    const h = out[f], path = f.slice(0, -10)
    titles.add(h.match(/<title>(.*?)<\/title>/)[1])
    expect(h).toContain(`rel="canonical" href="${SEO.url}/${path}"`); expect(out['sitemap.xml']).toContain(`<loc>${SEO.url}/${path}</loc>`)
    expect(h).toContain('/assets/index-x.css'); expect(h.match(/<h1>/g)).toHaveLength(1); expect(graph(h)).toEqual(['WebPage', 'BreadcrumbList'])
    for (const [, to] of h.matchAll(/<a[^>]* href="(\/[^"]*)"/g)) if (!to.startsWith('/?from=')) expect(known).toContain(to)
    for (const [, from, , to] of h.matchAll(/href="\/\?from=([^"&]*)(&amp;to=([^"]*))?"/g)) for (const x of [from, to].filter(Boolean)) expect([...CITIES, ...GETAWAYS].map(p => p.name)).toContain(decodeURIComponent(x))
  }
  expect(titles.size).toBe(pages.length)
  for (const [f, text] of Object.entries(out)) expect(text, f).not.toMatch(/undefined|NaN|>null|\[object/)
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

it('lists the closest chargers first', () => {
  const list = [{ id: 'b', lat: 12.1, lon: 77 }, { id: 'a', lat: 12.01, lon: 77 }, { id: 'c', lat: 13, lon: 77 }], got = closest(list, { lat: 12, lon: 77 })
  expect(got.map(c => c.id)).toEqual(['a', 'b', 'c']); expect(got[0].away).toBeCloseTo(1.11, 1); expect(list[0].away).toBeUndefined()
})
it('leaves chargers too slow to be fast out of the fast list, but keeps unknown power', () => {
  const f = { kw: 0, nets: [], extras: [], plugs: ['c'], quick: true }, c = p => ({ network: '', power: p })
  expect([c({ c: 3 }), c({ c: null }), c({ c: 25 }), c({ 2: 22 })].map(x => matches(x, f))).toEqual([false, true, true, false])
  expect(matches(c({ c: 3 }), { ...f, quick: false })).toBe(true)
})
it('keeps the nearby list in the address', () => {
  const base = { from: { name: 'X', lat: 12, lon: 77 }, filters: { kw: 0, nets: [], extras: [], plugs: [] }, car: CAR }, un = () => undefined, a = write({ ...base, near: true, all: true }, un)
  expect(a).toContain('view=nearby&all=1'); expect(read(a.slice(1), un)).toMatchObject({ near: true, all: true })
  expect(write({ ...base, near: false, all: true }, un)).not.toMatch(/view|all/); expect(read('?from=X@12,77', un).near).toBe(false)
})
