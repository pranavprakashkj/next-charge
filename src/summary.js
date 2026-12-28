// Shared by the server and the app, so both judge reports the same way.
export const WEEK = 7 * 864e5
export const BUSY_FOR = 3 * 36e5 // a queue or a parked car says nothing about tomorrow
export const LATE = 3 * 864e5    // how long after a visit a driver may still answer
export const REASONS = { broken: 'down', missing: 'down', busy: 'busy', blocked: 'busy' }

// rows: [{ charger, status, reason, checked, at }], at most one working/not working row per device per charger.
// Reports from drivers who checked in at the station lead. The rest only fill in when there is nothing better.
export function summarise(rows) {
  const out = {}
  for (const r of [...rows].sort((a, b) => b.at - a.at)) {
    const s = (out[r.charger] ??= { down: 0, weak: 0 })
    if (r.status === 'busy') { s.busy ??= r.at; continue }
    if (s.status === undefined || (r.checked && !s.checked)) { s.status = r.status; s.at = r.at; s.checked = !!r.checked; if (r.reason) s.reason = r.reason; else delete s.reason }
    // Only failures since the last success count, and an unconfirmed success can't clear a confirmed failure.
    if (r.checked) { if (r.status === 'worked') s.up = true; else if (!s.up) s.down++ }
    else if (r.status === 'worked') s.weakUp = true
    else if (!s.up && !s.weakUp) s.weak++
  }
  for (const s of Object.values(out)) { delete s.up; delete s.weakUp }
  return out
}

// avoid: leave out of plans. doubt: use only if there is no equally good stop. good: prefer.
export function verdict(shared, mine) {
  if (mine?.status === 'down' && !(shared?.status === 'worked' && shared.checked && shared.at > mine.at)) return 'avoid'
  if (shared?.down >= 2) return 'avoid'
  if (shared?.down === 1 || shared?.weak >= 2) return 'doubt'
  if ((shared?.status === 'worked' && shared.checked) || mine?.status === 'worked') return 'good'
  return 'none'
}
