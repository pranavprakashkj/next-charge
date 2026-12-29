// Plans major routes across India with real roads, to show where the data has gaps.
import { readFileSync } from 'node:fs'
import { isCar } from '../frontend/src/plugs.js'
import { unpack } from '../frontend/src/chargers.js'
import { planTrip } from '../frontend/src/planner.js'
import { find, loadTowns } from '../frontend/src/places.js'
const chargers = unpack(JSON.parse(readFileSync(new URL('../shared/chargers.json', import.meta.url)))).filter(isCar)
const { all } = await loadTowns()
const PAIRS = ['Bengaluru-Hyderabad', 'Bengaluru-Visakhapatnam', 'Bengaluru-Mumbai', 'Bengaluru-Delhi', 'Mumbai-Panaji', 'Mumbai-Ahmedabad', 'Delhi-Jaipur', 'Delhi-Manali', 'Delhi-Lucknow', 'Delhi-Srinagar', 'Manali-Leh', 'Jaipur-Jaisalmer', 'Ahmedabad-Dwarka', 'Nagpur-Raipur', 'Bhopal-Varanasi', 'Kolkata-Patna', 'Kolkata-Puri', 'Kolkata-Darjeeling', 'Guwahati-Shillong', 'Guwahati-Tawang']
for (const pair of process.argv.slice(2).length ? process.argv.slice(2) : PAIRS) {
  const [a, b] = pair.split('-').map(n => find(all, n, 1).list[0]), t = Date.now()
  try {
    const r = await fetch(`https://router.project-osrm.org/route/v1/driving/${a.lon},${a.lat};${b.lon},${b.lat}?overview=full&geometries=geojson`, { signal: AbortSignal.timeout(12000), headers: { 'User-Agent': 'charger-data-check/0.1' } })
    const { routes: [x] } = await r.json(), route = { km: x.distance / 1000, coords: x.geometry.coordinates }
    let ms = 0
    const show = range => { const s = performance.now(), p = planTrip(route, chargers, { range, start: 100, reserve: 15 }); ms = Math.max(ms, performance.now() - s); return (p.ok ? `${p.stops.length} stops` : `GAP km ${p.gap.from}-${p.gap.to}`).padEnd(16) }
    console.log(pair.padEnd(26), `${Math.round(route.km)} km`.padEnd(8), '250:', show(250), '350:', show(350), `${Math.round(ms)} ms`)
  } catch (e) { console.log(pair, 'failed', e.message) }
  await new Promise(s => setTimeout(s, Math.max(0, 1000 - (Date.now() - t))))
}
