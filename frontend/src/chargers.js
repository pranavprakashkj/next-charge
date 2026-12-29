import { has } from './amenities.js'
import { km } from './geo.js'
import { powerOf, unpackPlugs } from './plugs.js'
// Every entry has a known plug. Private and closed ones are left out when the data is built. kw is the CCS2 power, or the highest of the others.
export const FIELDS = ['id', 'name', 'lat', 'lon', 'network', 'address', 'kw', 'cost', 'updated', 'near', 'eat', 'plugs']
export const unpack = d => d.chargers.map(row => { const c = Object.fromEntries(d.fields.map((f, i) => [f, row[i]])); return c.plugs ? { ...c, power: unpackPlugs(c.plugs) } : c })
let loading
export const loadChargers = () => (loading ??= fetch('/chargers.json', { signal: AbortSignal.timeout(30000) })
  .then(r => { if (!r.ok) throw new Error(`Chargers returned ${r.status}`); return r.json() })
  .then(d => ({ list: unpack(d), fetched: d.fetched })).catch(e => { loading = null; throw e }))

// The sources spell some networks more than one way.
const SAME = { chargezone: 'ChargeZone', chargemod: 'chargeMOD', 'jio-bp pulse charge': 'Jio-bp Pulse', 'jio bp pulse': 'Jio-bp Pulse', 'relux': 'Relux Electric', 'hyundai (hmil)': 'Hyundai', 'adani gas-ev': 'Adani Total Energies', 'adani total energies limited': 'Adani Total Energies' }
export const networkOf = c => SAME[c.network.toLowerCase()] ?? c.network
// The chargers closest to a place, nearest first, each with its straight-line distance in away.
export const closest = (list, at) => list.map(c => ({ ...c, away: km(c, at) })).sort((a, b) => a.away - b.away)
// Networks worth listing in the filter, in A to Z order.
export function networks(list, least = 20) {
  const n = new Map()
  for (const c of list) { const k = networkOf(c); if (k) n.set(k, (n.get(k) ?? 0) + 1) }
  return [...n].filter(x => x[1] >= least).map(x => x[0]).sort((a, b) => a.localeCompare(b, 'en', { sensitivity: 'base' }))
}
// Chargers with no recorded power only show when no minimum power is set.
// f.nets: the networks wanted, or empty for any. f.plugs: the plugs wanted, or empty for any. The power has to be on one of those.
function fits(c, { kw, plugs = [] }) {
  const power = powerOf(c)
  for (const k in power) if ((!plugs.length || plugs.includes(k)) && (!kw || power[k] >= kw)) return true
  return false
}
// f.quick: leaves out CCS2 chargers recorded as too slow to be fast ones. Unknown power is kept.
export const SLOW = 15
export const matches = (c, f) => fits(c, f) && !(f.quick && (powerOf(c).c ?? SLOW) < SLOW) && (!f.nets?.length || f.nets.includes(networkOf(c))) && (f.extras ?? []).every(k => has(c, k))
