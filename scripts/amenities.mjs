// Works out what is around each charger.
import { km } from '../frontend/src/geo.js'
const OSM = { restaurant: 'r', fast_food: 'r', cafe: 'r', food_court: 'r', fuel: 'f', toilets: 't', rest_area: 's', services: 's', hotel: 'h', motel: 'h', mall: 'm' }
const WITHIN = { r: 0.25, f: 0.08, t: 0.2, s: 0.3, h: 0.2, m: 0.15 } // km in a straight line
// "Hotel" is often a restaurant in South India, so it only counts as a hotel, never as food.
const NAMES = [
  ['r', /\b(restaurants?|dhaba|caf[eé]|food ?(court|plaza|mall)|bhavan|veg|kitchen|mcdonald'?s?|kfc|starbucks|burger king|a2b|adyar ananda)\b/i],
  ['h', /\b(hotels?|resorts?|residency|inn|marriott|radisson|novotel|ibis|taj|oberoi|lemon tree)\b/i],
  ['f', /\b(petrol(eum)?s?|petro|fuels?|filling|service station|petrol pump|coco|hpcl|bpcl|iocl|indian ?oil|bharat petroleum|nayara|shell)\b/i],
  ['m', /\b(mall|forum|phoenix)\b/i], ['s', /\b(rest ?(area|stop)|wayside|way side|food ?plaza|highway tadka)\b/i],
]
const FUEL_NETWORKS = /^(hpcl|bpcl|edrive bpcl|iocl|indian ?oil|shell|nayara)/i

// One line per place: lat, lon, amenity, highway, tourism, shop, name.
export const parse = text => text.split('\n').map(l => l.split('\t')).filter(a => +a[0] && +a[1])
  .map(a => ({ lat: +a[0], lon: +a[1], kind: OSM[a[2]] ?? OSM[a[3]] ?? OSM[a[4]] ?? OSM[a[5]], name: (a[6] ?? '').trim() })).filter(p => p.kind)

// checked(c) is false where map data is missing. Those chargers get a '?', so the app doesn't claim nothing is there.
export function addAmenities(chargers, places, checked = () => true) {
  const cell = (a, o) => `${Math.floor(a * 200)},${Math.floor(o * 200)}`, grid = new Map()
  for (const p of places) { const k = cell(p.lat, p.lon); grid.has(k) ? grid.get(k).push(p) : grid.set(k, [p]) }
  return chargers.map(c => {
    const kinds = new Set(NAMES.filter(([, re]) => re.test(c.name)).map(x => x[0])); let eat = null
    if (FUEL_NETWORKS.test(c.network)) kinds.add('f')
    for (const a of [-0.005, 0, 0.005]) for (const o of [-0.005, 0, 0.005]) for (const p of grid.get(cell(c.lat + a, c.lon + o)) ?? []) {
      const d = km(c, p)
      if (d > WITHIN[p.kind]) continue
      kinds.add(p.kind)
      // A named place is more use than a slightly closer unnamed one.
      if (p.kind === 'r') { const score = d + (p.name ? 0 : 0.15); if (!eat || score < eat.score) eat = { score, d, name: p.name } }
    }
    return { ...c, near: [...'rtshmf'].filter(k => kinds.has(k)).join('') + (checked(c) ? '' : '?'), eat: eat ? [eat.name.slice(0, 40), Math.round(eat.d * 1000)] : null }
  })
}
