const R = 6371, rad = Math.PI / 180
export function km(a, b) {
  const dLat = (b.lat - a.lat) * rad, dLon = (b.lon - a.lon) * rad
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(a.lat * rad) * Math.cos(b.lat * rad) * Math.sin(dLon / 2) ** 2
  return 2 * R * Math.asin(Math.sqrt(h))
}

// Turns a [lon, lat] line into points that know how far along the drive they are.
export function measure(coords, totalKm) {
  let sum = 0
  const pts = coords.map(([lon, lat], i) => {
    if (i) sum += km({ lon: coords[i - 1][0], lat: coords[i - 1][1] }, { lon, lat })
    return { lon, lat, at: sum }
  })
  const scale = sum ? totalKm / sum : 1
  for (const p of pts) p.at *= scale
  return pts
}

// Long routes have tens of thousands of points. One every 200 m or so is plenty for finding chargers.
export const thin = (pts, gap = 0.2) => { let last = -Infinity; return pts.filter((p, i) => (i === pts.length - 1 || p.at - last >= gap) && ((last = p.at), true)) }

// Quick test for "could this be near the route?", so most of India's chargers can be skipped.
export function nearRoute(pts, within) {
  const S = 10, seen = new Set(), n = Math.ceil(within / 9) // a cell is at least 9 km wide in India
  for (const p of pts) { const a = Math.floor(p.lat * S), o = Math.floor(p.lon * S); for (let i = -n; i <= n; i++) for (let j = -n; j <= n; j++) seen.add((a + i) * 1e4 + o + j) }
  return c => seen.has(Math.floor(c.lat * S) * 1e4 + Math.floor(c.lon * S))
}

// How far to look around a place: enough to see its 5 nearest chargers, or the ones within 40 km if there
// are fewer, or the single nearest if there are none that close.
export function viewRadius(at, list, least = 8, most = 120) {
  const away = list.map(c => km(at, c)).sort((a, b) => a - b), close = away.filter(d => d <= 40)
  const reach = close.length ? close[Math.min(5, close.length) - 1] : away[0] ?? 40
  return Math.min(most, Math.max(least, reach * 1.15))
}

// Closest place on the route: distance off it, kilometres along it, and which side it is on (left: true or false).
export function project(point, pts) {
  let best = { off: Infinity, at: 0 }
  const kx = 111.32 * Math.cos(point.lat * rad), ky = 110.57
  for (let i = 1; i < pts.length; i++) {
    const a = pts[i - 1], b = pts[i]
    const ax = (a.lon - point.lon) * kx, ay = (a.lat - point.lat) * ky
    const dx = (b.lon - a.lon) * kx, dy = (b.lat - a.lat) * ky
    const len = dx * dx + dy * dy
    const t = len ? Math.max(0, Math.min(1, -(ax * dx + ay * dy) / len)) : 0
    const off = Math.hypot(ax + t * dx, ay + t * dy)
    if (off < best.off) best = { off, at: a.at + t * (b.at - a.at), left: ax * dy - ay * dx > 0 }
  }
  return best
}

// Where to put a label on each of several routes: where the routes are apart, without covering a marker or another label.
// lines: [[lon, lat], …] for each route. avoid: { lat, lon, box } for each marker, box being [left, top, right, bottom] in pixels.
// zoom: the map zoom it will be seen at. Gives back { lat, lon, anchor }, anchor being the side of the label that touches the route.
const SIDES = { bottom: [-0.5, -1, 0, -9], top: [-0.5, 0, 0, 9], left: [0, -0.5, 9, 0], right: [-1, -0.5, -9, 0] }
export function labelSpots(lines, avoid = [], zoom = 7, [w, h] = [106, 48]) {
  const world = 512 * 2 ** zoom, px = p => ({ ...p, x: (p.lon + 180) / 360 * world, y: (0.5 - Math.log(Math.tan(Math.PI / 4 + p.lat * rad / 2)) / (2 * Math.PI)) * world })
  const few = lines.map(l => Array.from({ length: 121 }, (_, i) => { const [lon, lat] = l[Math.round(i / 120 * (l.length - 1))]; return px({ lat, lon }) }))
  const taken = avoid.map(a => { const p = px(a), [l, t, r, b] = a.box ?? [-20, -20, 20, 20]; return [p.x + l, p.y + t, p.x + r, p.y + b] })
  const all = few.flat(), low = Math.min(...all.map(p => p.x)) - 40, high = Math.max(...all.map(p => p.x)) + 40 // about where the screen ends
  const hits = (a, b) => a[0] < b[2] && a[2] > b[0] && a[1] < b[3] && a[3] > b[1], under = (box, pts) => pts.filter(p => p.x > box[0] && p.x < box[2] && p.y > box[1] && p.y < box[3]).length
  return few.map((pts, i) => {
    const others = few.filter((_, j) => j !== i).flat()
    let best = { score: -Infinity }
    for (const p of pts.slice(12, 109)) {
      const apart = Math.min(100, others.reduce((d, q) => Math.min(d, Math.hypot(p.x - q.x, p.y - q.y)), Infinity))
      for (const [anchor, [ax, ay, dx, dy]] of Object.entries(SIDES)) {
        const x = p.x + ax * w + dx, y = p.y + ay * h + dy, box = [x, y, x + w, y + h]
        const score = apart * 2 - 500 * taken.filter(t => hits(box, t)).length - 12 * under(box, others) - 4 * under(box, pts) - (x < low || x + w > high ? 300 : 0) + (anchor === 'bottom' ? 3 : 0)
        if (score > best.score) best = { lat: p.lat, lon: p.lon, anchor, score, box }
      }
    }
    taken.push(best.box)
    return { lat: best.lat, lon: best.lon, anchor: best.anchor }
  })
}
