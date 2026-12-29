import { ASSUMED_KW, chargeMinutes } from './charging.js'
import { has } from './amenities.js'
import { km, measure, nearRoute, project, thin } from './geo.js'

// How far off the route a stop may be. The wider search runs only if the first finds no way through,
// which happens on expressways that bypass every town.
export const CORRIDORS_KM = [8, 25]
export const CHARGE_TO = 80       // charging slows sharply above this
const PINNED = 1e5                // a station the driver chose themselves is used whenever the car can reach it
const ROAD = 1.3                  // straight line to road distance
// India drives on the left, so a charger to the right of the route is across the road. Measured on the Bengaluru to
// Mysuru highway, those cost up to 4.7 km extra (23 km on Delhi to Jaipur), and ones on the left about 1 km at most.
const BESIDE = [0.015, 0.5]       // km from the route: any closer and the side is a guess, any further and you leave the road anyway
// Costs below are in points, 20 to a minute. A stop itself is 1000, about 50 minutes with charging.
const DETOUR = 60                 // for each km off the route: there and back is 2 km, about 3 minutes
const LEAVE = 60                  // for turning off the road at all (over 500 m away): side streets are slower and easier to get wrong
const ACROSS = 80                 // for a charger across the road: 4 minutes was typical on the trips measured
const U_TURN = 1.5                // km added on the way in, and again on the way out

// Finds the fewest stops that let the car reach each one, and the destination, with at least `reserve` percent.
// route: { coords: [[lon, lat]], km }   car: { range, start, reserve }
// Where chargers sit along a route doesn't change with the car or the filters, so it is worked out once per route.
const known = new WeakMap()
function along(route) {
  if (!known.has(route.coords)) { const full = measure(route.coords, route.km); known.set(route.coords, { full, pts: thin(full), maybe: {}, spots: new Map() }) }
  return known.get(route.coords)
}

// Which side of the road a charger is on: 'near', 'far', or '' if it can't be told. Uses every point of the route, as bends matter this close.
export function sideOf(c, spot, full) {
  if (spot.off > BESIDE[1] + 0.2) return ''
  const p = project(c, full.filter((x, i) => (full[i + 1]?.at ?? x.at) > spot.at - 1.5 && (full[i - 1]?.at ?? x.at) < spot.at + 1.5))
  return p.off >= BESIDE[0] && p.off <= BESIDE[1] ? (p.left ? 'near' : 'far') : ''
}

// spares: chargers that can be a backup, if that is more than the ones that can be a stop.
export function planTrip(route, chargers, car, spares = chargers) {
  const memo = along(route)
  const chosen = chargers.filter(c => c.pinned).length, used = p => p.stops.filter(s => s.pinned).length
  let plan
  // The wider search also runs when a chosen station isn't in the plan yet, but only replaces a working plan if it adds one.
  for (const corridor of CORRIDORS_KM) {
    const next = planWithin(corridor, memo, route, chargers, car, spares)
    if (!plan || (next.ok && (!plan.ok || used(next) > used(plan))) || (!plan.ok && !next.ok)) plan = next
    if (plan.ok && used(plan) === chosen) break
  }
  return plan
}

function planWithin(corridor, { full, pts, maybe: tests, spots }, route, chargers, car, spares) {
  const { range, start, reserve } = car
  const maybe = (tests[corridor] ??= nearRoute(pts, corridor))
  const spot = c => { if (!spots.has(c.id)) { const p = project(c, pts); spots.set(c.id, { ...p, side: sideOf(c, p, full) }) } return spots.get(c.id) }
  const near = chargers.filter(maybe)
    .map(c => { const p = spot(c); return { ...c, at: p.at, off: p.off * ROAD, straight: p.off, side: p.side } })
    .filter(c => c.straight <= corridor)
    .sort((a, b) => a.at - b.at)
  const nodes = [{ at: 0, off: 0 }, ...near, { at: route.km, off: 0 }]
  const last = nodes.length - 1
  // Minutes a slower charger adds, compared with a 60 kW one.
  const slows = new Map() // most chargers share a few powers
  const slow = kw => { if (!slows.has(kw)) slows.set(kw, chargeMinutes(car, reserve, CHARGE_TO, kw) - chargeMinutes(car, reserve, CHARGE_TO, Math.max(kw || ASSUMED_KW, 60))); return slows.get(kw) }
  const extra = nodes.map(n => (n.id ? 20 * slow(n.kw) : 0))
  const reach = i => (Math.max(0, (i ? CHARGE_TO : start) - reserve) / 100) * range
  const turn = n => (n.side === 'far' ? U_TURN : 0)
  const leg = (i, j) => nodes[j].at - nodes[i].at + nodes[i].off + nodes[j].off + turn(nodes[i]) + turn(nodes[j])

  const cost = nodes.map((_, i) => (i ? Infinity : 0)), prev = nodes.map(() => -1)
  for (let i = 0; i < last; i++) {
    if (cost[i] === Infinity) continue
    for (let j = i + 1; j <= last; j++) {
      const d = leg(i, j)
      if (d > reach(i)) continue
      // Stops outside the driver's filters (other) are a last resort. Otherwise fewest stops first; then chargers on this side of the road, ones that worked recently, faster charging, short detours, food nearby and evenly spaced legs.
      const stop = j === last ? 0 : 1000 - (nodes[j].worked ? 80 : 0) + (nodes[j].doubt ? 400 : 0) + (nodes[j].other ? 3000 : 0) + extra[j] + nodes[j].off * DETOUR + (nodes[j].straight > BESIDE[1] ? LEAVE : 0) + (nodes[j].side === 'far' ? ACROSS : 0) - (nodes[j].pinned ? PINNED : 0) - (has(nodes[j], 'r') ? 30 : 0)
      const c = cost[i] + stop + 100 * (d / range) ** 2
      if (c < cost[j]) { cost[j] = c; prev[j] = i }
    }
  }

  const ok = cost[last] < Infinity
  let end = last
  if (!ok) { end = 0; for (let i = 0; i < last; i++) if (cost[i] < Infinity && nodes[i].at + reach(i) - nodes[i].off > nodes[end].at + reach(end) - nodes[end].off) end = i }
  const path = []
  for (let i = end; i > 0; i = prev[i]) path.unshift(i)

  let pct = start, from = 0
  const stops = []
  for (const i of path) {
    pct -= (leg(from, i) / range) * 100
    if (i === last) break
    const arrive = Math.round(pct)
    // A backup only counts if the car can still get there on what is left in the battery.
    const spare = ((pct - 3) / 100) * range
    let backup = null, best = Infinity
    for (const c of spares) {
      if (Math.abs(c.lat - nodes[i].lat) * 110 * ROAD > spare || c.id === nodes[i].id || c.doubt) continue // the first test is quick, and rules out most of India
      const away = km(c, nodes[i]) * ROAD, rank = away + (c.other ? 5 : 0) // one outside the filters only if clearly closer
      if (away <= spare && away >= 0.5 && rank < best) { best = rank; backup = { ...c, away } } // at the same site it would share the same power cut
    }
    stops.push({ ...nodes[i], arrive, leave: CHARGE_TO, minutes: chargeMinutes(car, pct, CHARGE_TO, nodes[i].kw), backup })
    pct = CHARGE_TO
    from = i
  }
  if (ok) return { ok, stops, arrive: Math.round(pct), near }

  const gapEnd = nodes.slice(end + 1).find(n => n.at > nodes[end].at + 1 && leg(end, nodes.indexOf(n)) > reach(end)) ?? nodes[last]
  return { ok, stops, near, gap: { from: Math.round(nodes[end].at), to: Math.round(gapEnd.at), reach: Math.round(reach(end)) } }
}

// The battery the car has to leave with to use a chosen station, or null if no amount is enough.
// pool has the station pinned, rest is the same chargers without the pin.
// If it only fits by charging somewhere else first, it counts as out of range, unless a fuller battery wouldn't change that.
export function batteryFor(id, route, pool, rest, car) {
  const tried = new Map()
  const fit = start => {
    if (tried.has(start)) return tried.get(start)
    const at = { ...car, start }, plan = planTrip(route, pool, at), i = plan.stops.findIndex(s => s.id === id)
    let v = { works: false, direct: false }
    if (i >= 0) { const base = planTrip(route, rest, at), works = plan.ok || !base.ok; v = { works, direct: works && (i === 0 || plan.stops.length <= base.stops.length) } }
    tried.set(start, v)
    return v
  }
  let need = null
  for (let b = car.start; b <= 100 && need === null; b += 5) if (fit(b).direct) need = b
  if (need === null && fit(car.start).works) need = car.start
  return { need, works: b => fit(b).works }
}
