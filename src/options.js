import { kindName } from './amenities.js'
// When the driver's own filters leave a gap, finds the changes that really complete the trip.
const SPEEDS = [60, 30, 0]
export const speed = kw => (kw ? `${kw}+ kW` : 'any speed')

export const netNames = nets => (nets.length > 3 ? `your ${nets.length} networks` : nets.length > 1 ? `${nets.slice(0, -1).join(', ')} or ${nets.at(-1)}` : nets[0] ?? '')

// plan(filters) plans the trip. others: networks worth adding, biggest first.
// Returns null when no filter change can help, because the gap is in the listings themselves.
export function waysOut(plan, now, others = []) {
  const tried = (f, label) => { const p = plan(f); return p.ok ? { f, label, stops: p.stops.length, other: p.stops.filter(s => s.other).length } : null }
  const { kw, nets = [], extras = [], plugs = [] } = now, base = { kw, nets, extras, plugs }, some = nets.length > 0, wants = extras.map(k => kindName(k).toLowerCase()).join(', ')
  const noCcs = plugs.length > 0 && !plugs.includes('c'), ccs = noCcs ? tried({ ...base, plugs: [...plugs, 'c'] }, 'Use CCS2 chargers') ?? tried({ kw: 0, nets: [], extras: [], plugs: [...plugs, 'c'] }, 'Use any CCS2 charger') : null
  const narrow = kw || some || extras.length, mix = narrow && tried({ ...base, flex: true }, `Keep ${[netNames(nets), kw && speed(kw), wants].filter(Boolean).join(', ')} and fill the gaps with other chargers`)
  if (!mix) return ccs && [ccs]
  const slower = keep => { for (const k of SPEEDS) if (k < kw) { const o = tried({ ...base, kw: k, nets: keep }, keep === nets ? `Lower the speed to ${speed(k)}` : `Any network, ${speed(k)}`); if (o) return o } return null }
  const lower = slower(nets), any = some ? tried({ ...base, nets: [] }, 'Use any network') : null, plain = extras.length ? tried({ ...base, extras: [] }, `Don’t require ${wants}`) : null
  const out = [mix, plain, lower, any, ccs].filter(Boolean)
  if (some && !lower && !any) { const both = slower([]); if (both) out.push(both) }
  if (some) out.push(...others.filter(n => !nets.includes(n)).slice(0, 6).map(n => tried({ ...base, nets: [...nets, n] }, `Also use ${n}`)).filter(Boolean).sort((a, b) => a.stops - b.stops).slice(0, 2))
  if (out.length === 1) { const clear = tried({ kw: 0, nets: [], extras: [], plugs: [] }, 'Clear all filters'); if (clear) out.push(clear) }
  return out
}
