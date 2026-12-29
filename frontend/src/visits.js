// Remembers, on this phone only, which stations the driver headed for or checked in at, so we can ask how it went.
import { km } from './geo.js'
import { LATE } from '../../shared/summary.js'

const KEY = 'ev-visits', HOUR = 36e5
export const NEAR_KM = 0.3
export const read = () => { try { return JSON.parse(localStorage.getItem(KEY)) ?? {} } catch { return {} } }
const write = v => { try { localStorage.setItem(KEY, JSON.stringify(v)); return true } catch { return false } }
const change = (id, f) => { const v = read(); v[id] = f(v[id] ?? {}); return write(v) }

// Weak GPS gets some benefit of the doubt, but a very rough position proves nothing.
export const isNear = (charger, { latitude, longitude, accuracy = 0 }) =>
  accuracy <= 500 && km(charger, { lat: latitude, lon: longitude }) - Math.min(accuracy / 1000, 0.2) <= NEAR_KM
export const around = (chargers, coords) => chargers.filter(c => Math.abs(c.lat - coords.latitude) < 0.01 && isNear(c, coords))
  .map(c => ({ c, away: km(c, { lat: coords.latitude, lon: coords.longitude }) })).sort((a, b) => a.away - b.away).slice(0, 6)

export const checkIn = (id, now = Date.now()) => change(id, () => ({ checked: now }))
export const headed = (id, due, trip = false) => change(id, v => (v.checked && Date.now() - v.checked < 12 * HOUR ? v : { due, ...(trip && { trip }) }))
// Starting a new trip forgets the stops of the last one that weren't reached yet.
export function drive(stops, now = Date.now()) {
  const v = read()
  for (const [id, x] of Object.entries(v)) if (x.trip && x.due > now) delete v[id]
  const saved = write(v)
  for (const s of stops) headed(s.id, s.due, true)
  return saved
}
export const quiet = (id, hours, now = Date.now()) => change(id, () => ({ quiet: now + hours * HOUR }))
// Keeps the check-in so an answer can be corrected, but stops asking.
export const answered = id => change(id, v => ({ ...v, asked: 3, quiet: Date.now() + 12 * HOUR }))
export const later = (id, now = Date.now()) => change(id, v => ({ ...v, snooze: now + 6 * HOUR, asked: (v.asked ?? 0) + 1 }))

// A visit we can still take an answer for. checked: their phone placed them there.
export function visit(id, now = Date.now(), v = read()[id]) {
  const at = v?.checked ?? v?.due
  return at !== undefined && now >= at && now - at < LATE ? { at, checked: v.checked !== undefined } : null
}
// The next station to ask about. Check-ins come first, a little after arriving. We ask three times at most.
export function pending(all = read(), now = Date.now()) {
  return Object.entries(all).map(([id, v]) => ({ id, v, seen: visit(id, now, v) }))
    .filter(({ v, seen }) => seen && !(v.snooze > now) && (v.asked ?? 0) < 3 && (!seen.checked || now - seen.at > HOUR / 4))
    .sort((a, b) => b.seen.checked - a.seen.checked || b.seen.at - a.seen.at)[0]?.id ?? null
}
export const hushed = (id, now = Date.now(), v = read()[id]) => v?.quiet > now || v?.snooze > now
export function tidy(now = Date.now()) {
  const v = read()
  for (const [id, x] of Object.entries(v)) if (!(x.quiet > now) && now - (x.checked ?? x.due ?? 0) >= LATE) delete v[id]
  write(v)
}
// True for a while after checking in, so we don't ask the same person to check in twice in one stop.
export const isHere = (id, now = Date.now(), v = read()[id]) => v?.checked !== undefined && now - v.checked < 12 * HOUR
