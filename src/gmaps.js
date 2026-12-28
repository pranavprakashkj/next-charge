// Google Maps links for a whole trip. One link takes nine stops at most, so longer trips come in parts,
// each ending at a charger where the next one begins.
// No start is given: Google then starts from where the driver is, which is what turn-by-turn directions need.
const MOST = 9
const at = p => `${+p.lat.toFixed(5)},${+p.lon.toFixed(5)}`
export function mapsLinks(stops, to) {
  const all = [...stops, to], out = []
  for (let i = 0; i < all.length; i += MOST + 1) {
    const part = all.slice(i, i + MOST + 1), end = part.pop()
    out.push(`https://www.google.com/maps/dir/?api=1&travelmode=driving&destination=${encodeURIComponent(at(end))}${part.length ? `&waypoints=${encodeURIComponent(part.map(at).join('|'))}` : ''}`)
  }
  return out
}
