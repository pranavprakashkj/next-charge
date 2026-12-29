// Works out charging stops for the popular routes that have their own page. Run after refreshing chargers: npm run routes
// Uses the public OSRM demo server at one request a second. Saves only results, not the road itself.
import { readFileSync, writeFileSync } from 'node:fs'
import { isCar } from '../frontend/src/plugs.js'
import { networkOf, unpack } from '../frontend/src/chargers.js'
import { km, measure, project, thin } from '../frontend/src/geo.js'
import { planTrip } from '../frontend/src/planner.js'
import { CITIES, GETAWAYS } from '../frontend/src/places.js'

const ROUTES = {
  Bengaluru: ['Mysuru', 'Chennai', 'Hyderabad', 'Panaji', 'Ooty', 'Madikeri', 'Mangaluru', 'Coimbatore', 'Kochi', 'Munnar', 'Tirupati', 'Puducherry', 'Hampi', 'Chikkamagaluru', 'Wayanad', 'Kodaikanal', 'Mumbai'],
  Chennai: ['Puducherry', 'Tirupati', 'Madurai', 'Coimbatore', 'Kodaikanal'], Hyderabad: ['Vijayawada', 'Visakhapatnam', 'Tirupati'], Kochi: ['Munnar', 'Thiruvananthapuram'], Coimbatore: ['Ooty'],
  Mumbai: ['Pune', 'Panaji', 'Ahmedabad', 'Nashik', 'Shirdi', 'Mahabaleshwar', 'Lonavala'], Pune: ['Mahabaleshwar', 'Panaji', 'Shirdi'],
  Delhi: ['Jaipur', 'Agra', 'Chandigarh', 'Manali', 'Shimla', 'Rishikesh', 'Dehradun', 'Nainital', 'Lucknow', 'Amritsar', 'Udaipur', 'Mumbai'],
  Chandigarh: ['Manali', 'Shimla'], Jaipur: ['Udaipur', 'Jaisalmer'], Ahmedabad: ['Udaipur', 'Mount Abu'], Lucknow: ['Varanasi'], Kolkata: ['Puri', 'Darjeeling'], Guwahati: ['Shillong'],
}
const chargers = unpack(JSON.parse(readFileSync(new URL('../shared/chargers.json', import.meta.url)))).filter(isCar), places = new Map([...CITIES, ...GETAWAYS].map(p => [p.name, p]))
const out = []
for (const [a, list] of Object.entries(ROUTES)) for (const b of list) {
  const from = places.get(a), to = places.get(b), t = Date.now()
  if (!from || !to) throw new Error(`Unknown place in ${a} to ${b}`)
  const get = () => fetch(`https://router.project-osrm.org/route/v1/driving/${from.lon},${from.lat};${to.lon},${to.lat}?overview=full&geometries=geojson`, { signal: AbortSignal.timeout(15000), headers: { 'User-Agent': 'charger-data-check/0.1' } }).then(r => { if (!r.ok) throw new Error(`HTTP ${r.status}`); return r.json() })
  const x = (await get().catch(async () => { await new Promise(s => setTimeout(s, 2000)); return get() })).routes[0]
  const route = { km: x.distance / 1000, coords: x.geometry.coordinates }, pts = thin(measure(route.coords, route.km), 1)
  const near = chargers.filter(c => pts.some(p => Math.abs(p.lat - c.lat) < 0.05 && km(p, c) <= 5))
  // The fastest charger close to the road in each stretch, for drivers who leave with less than a full battery.
  const along = near.map(c => ({ c, ...project(c, pts) })).filter(x => x.off <= 3 && x.at > 10 && x.at < route.km - 10), parts = Math.min(8, Math.max(3, Math.round(route.km / 60))), picks = []
  for (let i = 0; i < parts; i++) { const best = along.filter(x => x.at >= route.km * i / parts && x.at < route.km * (i + 1) / parts).sort((p, q) => (q.c.kw ?? 0) - (p.c.kw ?? 0) || p.off - q.off)[0]; if (best) picks.push({ name: best.c.name, network: networkOf(best.c), kw: best.c.kw, at: Math.round(best.at) }) }
  const plan = range => {
    const p = planTrip(route, chargers, { range, start: 100, reserve: 15 })
    return p.ok ? { arrive: p.arrive, stops: p.stops.map(s => ({ name: s.name, network: networkOf(s), kw: s.kw, at: Math.round(s.at), off: Math.round(s.off), arrive: s.arrive, leave: s.leave })) } : { gap: { from: p.gap.from, reach: p.gap.reach } }
  }
  out.push({ from: a, to: b, km: Math.round(route.km), hours: +(x.duration / 3600).toFixed(2), near: near.length, fast: near.filter(c => c.kw >= 60).length, picks, plans: { 250: plan(250), 350: plan(350) } })
  await new Promise(s => setTimeout(s, Math.max(0, 1000 - (Date.now() - t))))
}
writeFileSync(new URL('../frontend/src/data/routes.json', import.meta.url), JSON.stringify({ planned: new Date().toISOString().slice(0, 10), routes: out }, null, 1))
console.log(out.map(r => `${r.from}-${r.to} ${r.km}km near ${r.near} | 250: ${r.plans[250].stops?.length ?? 'GAP'} | 350: ${r.plans[350].stops?.length ?? 'GAP'}`).join('\n'))
