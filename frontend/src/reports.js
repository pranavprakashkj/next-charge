import { BUSY_FOR, LATE, WEEK, verdict } from '../../shared/summary.js'
import * as visits from './visits.js'

const KEY = 'ev-reports', DEVICE = 'ev-device', OUTBOX = 'ev-outbox'
let shared = {}, online = null

export const fresh = (r, now = Date.now()) => (r && now - r.at < WEEK ? r : null)
export const all = () => { try { return JSON.parse(localStorage.getItem(KEY)) ?? {} } catch { return {} } }
export const isOnline = () => online

// Everything known about one charger: what other drivers said, what you said, and what to do about it.
export function about(id) {
  const mine = fresh(all()[id]), others = fresh(shared[id])
  const busy = shared[id]?.busy
  return { mine, shared: others, busy: busy && Date.now() - busy < BUSY_FOR ? busy : null, verdict: verdict(others, mine) }
}

export async function refresh() {
  try {
    const r = await fetch('/api/reports', { signal: AbortSignal.timeout(6000) })
    if (!r.ok) throw new Error(`Reports returned ${r.status}`)
    shared = (await r.json()).reports
    online = true
  } catch (e) { console.warn(e); online = false }
}

function keep(id, status, at) {
  const r = all()
  r[id] = { status, at }
  try { localStorage.setItem(KEY, JSON.stringify(r)); return true } catch { return false }
}
function device() {
  let id = localStorage.getItem(DEVICE)
  if (!id) localStorage.setItem(DEVICE, id = crypto.randomUUID())
  return id
}
export const where = () => new Promise((ok, no) => navigator.geolocation
  ? navigator.geolocation.getCurrentPosition(ok, no, { enableHighAccuracy: true, timeout: 12000, maximumAge: 30000 }) : no(new Error('No location')))

const outbox = () => { try { return JSON.parse(localStorage.getItem(OUTBOX)) ?? [] } catch { return [] } }
const setOutbox = list => { try { localStorage.setItem(OUTBOX, JSON.stringify(list)); return true } catch { return false } }
const same = (a, b) => a.charger === b.charger && (a.status === 'busy') === (b.status === 'busy')

// Resolves to 'sent', 'offline', or the reason the server said no.
async function post({ at, ...r }) {
  let res
  try {
    res = await fetch('/api/reports', { method: 'POST', headers: { 'content-type': 'application/json' }, signal: AbortSignal.timeout(8000),
      body: JSON.stringify({ ...r, age: Math.max(0, Date.now() - at), device: device() }) })
  } catch { return 'offline' }
  if (res.ok) return 'sent'
  if (res.status === 429 || res.status >= 500) return 'offline' // worth another try later
  return (await res.json().catch(() => ({}))).error ?? 'The server had a problem.'
}

// Sends answers given without signal. One at a time, stopping at the first that doesn't get through.
let flushing = false
export async function flush() {
  if (flushing) return
  flushing = true
  try {
    for (const r of outbox()) {
      if (Date.now() - r.at < LATE && await post(r) === 'offline') break
      setOutbox(outbox().filter(x => !(same(x, r) && x.at === r.at && x.status === r.status)))
    }
  } finally { flushing = false }
}

// Resolves to { shared, message }. The phone's position is checked here and never sent anywhere.
// locate: false answers from an earlier check-in only, without asking the phone where it is.
export async function send(charger, status, reason = null, { locate = true } = {}) {
  const now = Date.now()
  let seen = visits.visit(charger.id, now)
  if (locate && !(seen?.checked && now - seen.at < 3 * 36e5)) {
    try { if (visits.isNear(charger, (await where()).coords)) { visits.checkIn(charger.id); seen = { at: Date.now(), checked: true } } } catch {}
  }
  const kept = status === 'busy' ? '' : keep(charger.id, status, seen?.at ?? now) ? ' Saved for your own trips only.' : ' Your browser blocked saving, so it was not kept.'
  if (!seen) return { shared: false, message: `Not shared, because we couldn’t confirm that you were at this charger.${kept}` }
  const r = { charger: charger.id, status, reason, checked: seen.checked, at: seen.at }, got = await post(r)
  if (got === 'offline') {
    if (!setOutbox([...outbox().filter(x => !same(x, r)), r])) return { shared: false, message: `Not shared, because you seem to be offline.${kept}` }
    visits.quiet(charger.id, 12)
    return { shared: true, message: 'Thanks. We couldn’t send it just now, so we’ll try again next time you open the app with signal.' }
  }
  if (got !== 'sent') return { shared: false, message: `Not shared. ${got}${kept}` }
  if (!seen.checked) visits.quiet(charger.id, 12) // a check-in stays, so they can correct their answer
  else visits.answered(charger.id)
  await refresh()
  return { shared: true, message: seen.checked ? 'Thanks. Other drivers can see this now.' : 'Thanks, your report is shared. We couldn’t confirm you were at the charger, so other drivers will see it marked “unconfirmed”.' }
}

export function ago(at, now = Date.now()) {
  const m = Math.round((now - at) / 6e4)
  if (m < 2) return 'just now'
  if (m < 60) return `${m} minutes ago`
  const h = Math.round(m / 60)
  if (h < 24) return h === 1 ? '1 hour ago' : `${h} hours ago`
  const d = Math.round(h / 24)
  return d === 1 ? 'yesterday' : `${d} days ago`
}
