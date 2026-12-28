// Live search for places that aren't in our own lists: hotels, malls, streets, smaller sights.
// Our server passes the words on to a public OpenStreetMap search, without anything about who is asking.
const kept = new Map()
export const LEAST = 4
export async function lookup(text, near, signal) {
  const q = text.trim().toLowerCase().replace(/\s+/g, ' ').slice(0, 80)
  if (q.length < LEAST) return []
  // Only a rough area, and never the driver's own position.
  const area = near && !near.mine ? `&near=${near.lat.toFixed(1)},${near.lon.toFixed(1)}` : '', key = q + area
  if (!kept.has(key)) {
    const r = await fetch(`/api/places?q=${encodeURIComponent(q)}${area}`, { signal: signal ? AbortSignal.any([signal, AbortSignal.timeout(8000)]) : AbortSignal.timeout(8000) })
    if (!r.ok) throw new Error(`Search returned ${r.status}`)
    kept.set(key, (await r.json()).places)
    if (kept.size > 60) kept.delete(kept.keys().next().value)
  }
  return kept.get(key)
}
