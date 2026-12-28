// Finds up to three sensible ways to drive between two places.
import { km, measure, thin } from './geo.js'

const API = 'https://router.project-osrm.org/route/v1/driving/'
const MOST = 3
const line = r => thin(measure(r.coords, r.km), 1)
const cell = p => [Math.floor(p.lat * 40), Math.floor(p.lon * 40)] // about 2.7 km
function cells(pts) { const s = new Set(); for (const p of pts) { const [a, o] = cell(p); for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) s.add((a + i) * 1e5 + o + j) } return s }
const shared = (pts, area) => pts.filter(p => { const [a, o] = cell(p); return area.has(a * 1e5 + o) }).length / pts.length

// True if the route drives into a place and back out the same way.
export function doublesBack(pts, most = 8) {
  const seen = new Map(); let again = 0
  for (const p of pts) { const k = `${Math.round(p.lat * 250)},${Math.round(p.lon * 250)}`, at = seen.get(k); if (at !== undefined && p.at - at > 3) again++; else if (at === undefined) seen.set(k, p.at) }
  return again > most
}
// Keeps routes that are really different and not much slower than the fastest.
export function distinct(routes) {
  const best = Math.min(...routes.map(r => r.hours)), kept = []
  for (const r of [...routes].sort((a, b) => a.hours - b.hours)) {
    if (kept.length === MOST) break
    const pts = line(r)
    if (r.hours > best * 1.2 + 0.25 || (r.via && doublesBack(pts))) continue
    if (kept.some(k => shared(pts, k.area) > 0.75)) continue
    kept.push({ ...r, pts, area: cells(pts) })
  }
  return kept
}
// Big towns roughly on the way that no route passes yet. The routing service misses some main highways by itself.
export function viaTowns(towns, from, to, routes, most = 2) {
  const straight = km(from, to), areas = routes.map(r => line(r)), out = []
  if (straight < 200) return []
  for (const t of towns.map(p => ({ p, extra: (km(from, p) + km(p, to)) / straight })).filter(x => x.extra < 1.18).sort((a, b) => a.extra - b.extra)) {
    if (out.length === most) break
    if (Math.min(km(t.p, from), km(t.p, to)) < straight * 0.2) continue
    if (areas.some(pts => pts.some(q => km(q, t.p) < 30)) || out.some(o => km(o, t.p) < straight * 0.25)) continue
    out.push(t.p)
  }
  return out
}
// "Hubballi and Belagavi": towns only this route passes, in driving order.
export function nameRoutes(routes, towns, from, to) {
  return routes.map((r, i) => {
    const on = towns.map((p, rank) => { let off = Infinity, at = 0; for (const q of r.pts) { const d = km(q, p); if (d < off) { off = d; at = q.at } } return { p, rank, off, at } })
      .filter(x => x.off < 10 && km(x.p, from) > 30 && km(x.p, to) > 30)
    const own = on.filter(x => routes.every((o, j) => j === i || o.pts.every(q => km(q, x.p) > 15)))
    const pick = (own.length ? own : on).sort((a, b) => a.rank - b.rank).slice(0, 2).sort((a, b) => a.at - b.at).map(x => x.p.name)
    return pick.length ? `Via ${pick.join(' and ')}` : i ? `Route ${i + 1}` : 'Main route'
  })
}

// Our own server first. If it is switched off or fails, the free public one answers instead.
let ours = true
async function askOurs(points, more) {
  const r = await fetch('/api/route', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ points: points.map(p => [+p.lat.toFixed(3), +p.lon.toFixed(3)]), more }), signal: AbortSignal.timeout(10000) })
  const d = await r.json()
  if (d.off) ours = false
  if (!r.ok) throw new Error(`Our route service returned ${r.status}`)
  return d.routes
}
async function ask(points, extra, ms) {
  if (ours) try { return await askOurs(points, !!extra) } catch (e) { if (ours) console.warn(e) }
  // Three decimals is about 100 m: enough to route from, without passing on an exact address.
  const r = await fetch(`${API}${points.map(p => `${+p.lon.toFixed(3)},${+p.lat.toFixed(3)}`).join(';')}?overview=full&geometries=geojson${extra}`, { signal: AbortSignal.timeout(ms) })
  if (!r.ok) throw new Error(`Route service returned ${r.status}`)
  const d = await r.json()
  if (!d.routes?.length) throw new Error('No route found')
  return d.routes.map(x => ({ km: x.distance / 1000, hours: x.duration / 3600, coords: x.geometry.coordinates }))
}
// cities: the biggest places, tried first. towns: everything routes can be named after, cities included.
export async function findRoutes(from, to, cities, towns) {
  const first = await ask([from, to], '&alternatives=2', 20000)
  let vias = viaTowns(cities, from, to, first)
  if (!vias.length && first.length === 1) vias = viaTowns(towns, from, to, first)
  const more = await Promise.allSettled(vias.map(async t => (await ask([from, t, to], '', 7000)).map(r => ({ ...r, via: t.name }))))
  const kept = distinct([...first, ...more.flatMap(m => (m.status === 'fulfilled' ? m.value : []))])
  const names = nameRoutes(kept, towns, from, to)
  return kept.map(({ pts, area, ...r }, i) => ({ ...r, name: names[i] }))
}
