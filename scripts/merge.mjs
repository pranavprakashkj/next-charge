// Turns the two open sources into one list of chargers with a known plug. See src/plugs.js for the plug letters.
import { km } from '../frontend/src/geo.js'
import { networkOf } from '../frontend/src/chargers.js'
import { PLUGS, isCar, packPlugs } from '../frontend/src/plugs.js'
const inIndia = (lat, lon) => lat > 6 && lat < 37.5 && lon > 68 && lon < 97.5
const OCM_PLUG = { 33: 'c', 25: '2', 1036: '2', 2: 'h', 1038: 'g', 1039: 'g', 1040: 'g', 16: 'i', 17: 'i', 34: 'i', 35: 'i', 4: 'i', 1041: 'i', 3: 'w', 1043: 'w', 1: '1' }
const ECI_PLUG = { CCS2: 'c', Type2: '2', CHAdeMO: 'h', 'GB/T': 'g', 'Bharat DC-001': 'g', 'Bharat AC-001': 'i', 'IEC-60309': 'i', 'Industrial Socket': 'i', 'Blue Commando (2P+E)': 'i', 'Three Phase 5-Pin (AS/NZ 3123)': 'i', '3-pin/15A': 'w', 'Type M': 'w', Type6: '6', Type1: '1' }
const MAX = Object.fromEntries(PLUGS.map(p => [p.id, p.max]))
// pairs: [plug letter, kW]. Keeps the highest power for each plug, and drops powers that plug can't deliver.
function powers(pairs) {
  const out = {}
  for (const [k, kw] of pairs) if (k) { const n = +kw > 0 && +kw <= MAX[k] ? (kw >= 10 ? Math.round(kw) : +(+kw).toFixed(1)) : null; out[k] = Math.max(out[k] ?? 0, n ?? 0) || null }
  return out
}
const main = p => ('c' in p ? p.c : Math.max(0, ...Object.values(p)) || null)
const round = n => +(+n).toFixed(5)

// Open Charge Map: ref holds its lookup tables as Maps.
export function fromOcm(p, ref) {
  const a = p.AddressInfo, power = powers((p.Connections ?? []).map(c => [OCM_PLUG[c.ConnectionTypeID], c.PowerKW])), op = ref.operators.get(p.OperatorID)
  if (!Object.keys(power).length || !inIndia(a.Latitude, a.Longitude)) return null
  if (!ref.open.has(p.DataProviderID) || ![100, 200].includes(p.SubmissionStatusTypeID)) return null
  if (/google|place id/i.test(JSON.stringify(p))) return null // Google's terms don't allow reuse
  if (ref.working.get(p.StatusTypeID) === false || /^Private/.test(ref.usage.get(p.UsageTypeID) ?? '')) return null
  return {
    id: `ocm/${p.ID}`, name: a.Title.trim(), lat: round(a.Latitude), lon: round(a.Longitude), network: op && !op.startsWith('(') ? op.replace(/ \((IN|India|TR)\)$/, '') : '',
    address: [a.AddressLine1, a.Town].filter(Boolean).join(', '), power, kw: main(power), cost: p.UsageCost?.trim() ?? '', updated: p.DateLastStatusUpdate?.slice(0, 10) ?? '',
  }
}

// EV Charge India. Records it took only from Open Charge Map are skipped: we read that source directly.
export function fromEci(s) {
  const power = powers((s.connectors ?? []).map(c => [ECI_PLUG[c.type], c.power_kw]))
  if (!Object.keys(power).length || !inIndia(s.lat, s.lng) || /google|place id/i.test(JSON.stringify(s))) return null
  if (s.sources.every(x => x === 'OpenChargeMap') || /^Private/.test(String(s.access))) return null
  const lat = round(s.lat), lon = round(s.lng)
  return {
    id: `eci/${lat},${lon}`, name: (s.name || s.operator || 'Unnamed charger').trim(), lat, lon, network: (s.operator ?? '').replace(/ \((IN|India|TR)\)$/, ''),
    address: s.address ?? s.city ?? '', power, kw: main(power), cost: s.pricing ?? '', updated: s.last_updated?.slice(0, 10) ?? '',
  }
}

// Keeps the entry updated most recently when both sources list the same site (within 75 m, or 200 m for the same network),
// so drivers' reports about one station aren't split in two.
// Car fast chargers go first, so a slower entry at the same place never replaces one. It only adds its plugs.
export function merge(ocm, eci) {
  const together = (a, b) => !a.network || !b.network || networkOf(a) === networkOf(b)
  const cell = (a, o) => `${Math.floor(a * 100)},${Math.floor(o * 100)}`, grid = new Map(), out = new Map()
  for (const c of [...ocm, ...eci].sort((a, b) => isCar(b) - isCar(a) || (a.updated < b.updated ? 1 : a.updated > b.updated ? -1 : a.id < b.id ? -1 : 1))) {
    let same = null
    for (const da of [-0.01, 0, 0.01]) for (const dl of [-0.01, 0, 0.01]) for (const o of grid.get(cell(c.lat + da, c.lon + dl)) ?? []) if (o.id.slice(0, 3) !== c.id.slice(0, 3) && km(o, c) < (c.network && networkOf(o) === networkOf(c) ? 0.2 : 0.075) && (isCar(c) || together(o, c))) same ??= o
    same ??= out.get(c.id)
    if (same) { if (together(same, c)) same.power = { ...c.power, ...same.power }; continue }
    out.set(c.id, c)
    const k = cell(c.lat, c.lon)
    grid.set(k, [...(grid.get(k) ?? []), c])
  }
  for (const c of out.values()) c.plugs = packPlugs(c.power)
  return [...out.values()].sort((a, b) => (a.id < b.id ? -1 : 1))
}
