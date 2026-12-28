import { places, ready } from './geoapify.js'
// Turns results from Photon (photon.komoot.io, OpenStreetMap data) into a short, clean list of places in India.
const SKIP = { highway: 1, railway: ['platform', 'stop', 'switch', 'signal'], public_transport: 1, boundary: 1, landuse: 1, power: 1, barrier: 1 }
const WORDS = { place_of_worship: 'Place of worship', aerodrome: 'Airport', mall: 'Mall', yes: '', house: '', residential: '', attraction: 'Sight' }
export const word = v => WORDS[v] ?? (v ? v[0].toUpperCase() + v.slice(1).replace(/_/g, ' ') : '')
export const STATE = { Orissa: 'Odisha', Uttaranchal: 'Uttarakhand', Pondicherry: 'Puducherry' }
export function tidy(data) {
  const found = []
  for (const f of data?.features ?? []) {
    const p = f.properties ?? {}, [lon, lat] = f.geometry?.coordinates ?? [], skip = SKIP[p.osm_key], street = p.osm_key === 'highway' && ['primary', 'secondary', 'tertiary', 'residential', 'trunk', 'unclassified', 'living_street', 'pedestrian'].includes(p.osm_value)
    if (p.countrycode !== 'IN') continue
    if (!street && (skip === 1 || skip?.includes?.(p.osm_value))) continue
    found.push({ name: p.name, kind: street ? 'Road' : p.osm_key === 'place' || p.osm_key === 'building' ? '' : word(p.osm_value), lat, lon, near: [p.locality ?? p.district, p.city ?? p.county], state: STATE[p.state] ?? p.state ?? '' })
  }
  return clean(found)
}
// Tidies names and areas from any search service, and keeps the first six.
export function clean(found) {
  const out = []
  for (const p of found) {
    if (!p?.name || p.name.length > 60 || p.name.includes('@') || !Number.isFinite(p.lat) || !Number.isFinite(p.lon)) continue
    const c = { ...p, lat: +p.lat.toFixed(4), lon: +p.lon.toFixed(4), near: p.near.filter((x, i, a) => x && x !== p.name && a.indexOf(x) === i).join(', ') }
    // One place is often mapped twice, as a building and as a sight.
    if (out.some(o => o.name === c.name && Math.abs(o.lat - c.lat) < 0.02 && Math.abs(o.lon - c.lon) < 0.02)) continue
    out.push(c)
  }
  return out.slice(0, 6)
}
export async function search(request, env, url) {
  const q = (url.searchParams.get('q') ?? '').trim().toLowerCase().slice(0, 80), near = /^(\d{1,2}(?:\.\d)?),(\d{2}(?:\.\d)?)$/.exec(url.searchParams.get('near') ?? '')
  if (q.length < 3) return [400, { error: 'Type a longer name' }]
  const { success } = await env.SEARCHES.limit({ key: request.headers.get('cf-connecting-ip') ?? 'local' })
  if (!success) return [429, { error: 'Too many searches. Try again in a minute.' }]
  if (ready(env)) try { return [200, { places: await places(q, near, env) }] } catch (e) { console.error(e.message) } // then try the free one
  const ask = new URLSearchParams({ q, limit: '12', lang: 'en', bbox: '68,6,97.5,37.5' })
  if (near) { ask.set('lat', near[1]); ask.set('lon', near[2]); ask.set('zoom', '8') }
  // The same search is answered from Cloudflare's copy for a week, which keeps us light on a free service.
  const r = await fetch(`https://photon.komoot.io/api/?${ask}`, { headers: { 'user-agent': 'place-search/1.0' }, signal: AbortSignal.timeout(7000), cf: { cacheEverything: true, cacheTtlByStatus: { '200-299': 604800, '400-599': 0 } } })
  if (!r.ok) return [502, { error: 'Search is busy. Try again shortly.' }]
  return [200, { places: tidy(await r.json()) }]
}
