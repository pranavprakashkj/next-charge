// Routes and place search from Geoapify (OpenStreetMap data). Needs the secret GEOAPIFY_KEY and GEOAPIFY set to "on".
// While either is missing, the browser and worker/places.js use the free public servers instead.
import { STATE, clean, word } from './places.js'
const API = 'https://api.geoapify.com/v1/'
export const ready = env => env.GEOAPIFY === 'on' && !!env.GEOAPIFY_KEY

async function get(path, params, env, ms, keep) {
  const r = await fetch(`${API}${path}?${new URLSearchParams({ ...params, apiKey: env.GEOAPIFY_KEY })}`, { signal: AbortSignal.timeout(ms), cf: { cacheEverything: true, cacheTtlByStatus: { '200-299': keep, '400-599': 0 } } })
  if (!r.ok) throw new Error(`Geoapify ${path} returned ${r.status}`) // never log the address, it holds the key
  return r.json()
}

const round = n => +n.toFixed(5)
// One line per leg comes back. They are joined into one, without repeating the point where they meet.
export function toRoutes(data) {
  return (data?.features ?? []).flatMap(f => {
    const g = f.geometry ?? {}, p = f.properties ?? {}, legs = g.type === 'LineString' ? [g.coordinates] : g.coordinates ?? []
    const coords = []
    for (const c of legs.flat()) { const at = [round(c[0]), round(c[1])], was = coords.at(-1); if (!was || was[0] !== at[0] || was[1] !== at[1]) coords.push(at) }
    return coords.length > 1 && p.distance > 0 && p.time > 0 ? [{ km: p.distance / 1000, hours: p.time / 3600, coords }] : []
  })
}

const inIndia = p => Array.isArray(p) && p.length === 2 && p.every(Number.isFinite) && p[0] > 6 && p[0] < 37.5 && p[1] > 68 && p[1] < 97.5
// Body: { points: [[lat, lon], ...], more: true to also try a second way }. Sent as a POST so that places stay out of the logs.
export async function route(request, env) {
  if (!ready(env)) return [503, { off: true }]
  const text = await request.text()
  let body = null
  if (text.length <= 500) try { body = JSON.parse(text) } catch {}
  const points = body?.points
  if (!Array.isArray(points) || points.length < 2 || points.length > 3 || !points.every(inIndia)) return [400, { error: 'Send two or three places in India' }]
  const { success } = await env.ROUTES.limit({ key: request.headers.get('cf-connecting-ip') ?? 'local' })
  if (!success) return [429, { error: 'Too many trips. Try again in a minute.' }]
  const waypoints = points.map(p => p.map(n => +n.toFixed(3)).join(',')).join('|')
  // It has no setting for alternatives, so a second style of route stands in for one. Each costs 1 credit, plus 1 for every 500 km.
  const got = await Promise.allSettled(['balanced', ...(body.more === true ? ['less_maneuvers'] : [])].map(type => get('routing', { waypoints, mode: 'drive', type, intermediate_waypoint_mode: 'pass_through' }, env, 9000, 86400)))
  if (got[0].status === 'rejected') throw got[0].reason
  const routes = got.flatMap(g => (g.status === 'fulfilled' ? toRoutes(g.value) : []))
  return routes.length ? [200, { routes }] : [404, { error: 'No route found' }]
}

const KIND = { street: 'Road', suburb: '', district: '', city: '', county: 'District', postcode: null, state: null, country: null }
export function toPlaces(data) {
  return clean((data?.results ?? []).map(p => {
    const kind = p.result_type in KIND ? KIND[p.result_type] : word(String(p.category ?? '').split('.').at(-1))
    if (kind === null || p.country_code !== 'in') return null
    return { name: p.name ?? p.street ?? p.suburb ?? p.city ?? p.address_line1, kind, lat: p.lat, lon: p.lon, near: [p.suburb ?? p.district, p.city ?? p.county], state: STATE[p.state] ?? p.state ?? '' }
  }))
}
export async function places(q, near, env) {
  return toPlaces(await get('geocode/autocomplete', { text: q, format: 'json', limit: '12', lang: 'en', filter: 'countrycode:in', ...(near && { bias: `proximity:${near[2]},${near[1]}` }) }, env, 5000, 604800))
}
