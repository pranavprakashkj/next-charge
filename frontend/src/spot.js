// Names a spot tapped on the map, using only the lists already in the app, so nothing is sent anywhere.
import { km } from './geo.js'
import { nearest } from './places.js'

const SPOT = 'Spot near '
const closest = (list, at, within) => list.reduce((best, p) => { if (Math.abs(p.lat - at.lat) > within / 100) return best; const d = km(p, at); return d <= within && d < (best?.d ?? Infinity) ? { p, d } : best }, null)?.p
// at: { lat, lon }. label: a town name printed on the map under the finger, with its own position.
// reach: how many km a fingertip covers at this zoom. Gives back a place to drive to, or null outside India.
export function spotAt(at, label, reach, places, sights) {
  const town = nearest(places, label ?? at, 80)
  if (!town) return null
  const plain = p => ({ name: p.name, lat: p.lat, lon: p.lon, state: p.state ?? town.state })
  if (label) return plain(closest(places.filter(p => p.name.toLowerCase() === label.name.toLowerCase()), label, 10) ?? { ...label, name: label.name.slice(0, 60) })
  const sight = closest(sights, at, Math.min(1, Math.max(0.15, reach)))
  if (sight) return plain(sight)
  return { name: `${SPOT}${town.name}`, lat: +at.lat.toFixed(4), lon: +at.lon.toFixed(4), state: town.state }
}
