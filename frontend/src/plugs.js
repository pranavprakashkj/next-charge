// Plug types found in India, in the order shown. Chargers keep them as short text, "c60,27.4,w" meaning
// CCS2 at 60 kW, Type 2 at 7.4 kW and a wall socket with no recorded power. One letter or digit for the plug, then the kW.
// dc: charges a car fast. kw: a usual power for the slow ones, used only to estimate time when none is recorded.
const dots = (r, ...at) => at.map(([x, y, R = r]) => `<circle cx="${x}" cy="${y}" r="${R}"/>`).join('')
const round = '<circle class="o" cx="24" cy="24" r="17"/>', flat = '<path class="o" d="M13.5 11h21a17 17 0 1 1-21 0z"/>'
export const PLUGS = [
  { id: 'c', name: 'CCS2', dc: true, max: 400, art: `<path class="o" d="M16.5 5h15a13 13 0 1 1-15 0z"/>${dots(1.9, [20.5, 9.5], [27.5, 9.5], [17.5, 15], [24, 15], [30.5, 15], [20.5, 20.5], [27.5, 20.5])}<rect class="o" x="8" y="32" width="32" height="12" rx="6"/>${dots(2.8, [16, 38], [32, 38])}` },
  { id: '2', name: 'Type 2', max: 43, kw: 7.4, art: `${flat}${dots(2.7, [20, 17], [28, 17], [15.5, 24], [24, 24], [32.5, 24], [19.5, 31.5], [28.5, 31.5])}` },
  { id: 'h', name: 'CHAdeMO', dc: true, max: 200, art: `${round}${dots(4, [15.5, 24], [32.5, 24])}<circle class="o thin" cx="24" cy="15.5" r="3"/><circle class="o thin" cx="24" cy="32.5" r="3"/>` },
  { id: 'g', name: 'GB/T', dc: true, max: 250, art: `${flat}${dots(1.6, [19, 15.5], [24, 15.5], [29, 15.5], [24, 20])}${dots(4, [16.5, 25], [31.5, 25])}${dots(2, [18.5, 33.5], [29.5, 33.5])}${dots(2.8, [24, 34])}` },
  { id: 'i', name: 'Bharat AC', max: 22, kw: 3.3, art: `${round}${dots(3, [16.5, 20], [31.5, 20])}${dots(3.8, [24, 32])}<path class="f" d="M21.5 5h5v4h-5z"/>` },
  { id: 'w', name: 'Wall socket', max: 3.7, kw: 3, art: `${round}${dots(3.6, [24, 15.5])}${dots(2.8, [16.5, 28], [31.5, 28])}` },
  { id: '6', name: 'Type 6', max: 12, kw: 3, art: `<path class="o" d="M24 7c8 0 17 15 17 22 0 8-9 12-17 12S7 37 7 29C7 22 16 7 24 7z"/>${dots(1.8, [20, 17], [28, 17], [24, 21])}<circle class="o thin" cx="16.5" cy="29" r="4.5"/><circle class="o thin" cx="31.5" cy="29" r="4.5"/>${dots(1.8, [24, 35.5])}` },
  { id: '1', name: 'Type 1', max: 19.2, kw: 3.3, art: `${round}${dots(3.4, [17, 18.5], [31, 18.5])}${dots(1.9, [15, 27], [33, 27])}${dots(3.4, [24, 33])}` },
].map(p => ({ ...p, art: `<svg viewBox="0 0 48 48" aria-hidden="true">${p.art}</svg>` }))
const by = new Map(PLUGS.map(p => [p.id, p]))
export const plugName = k => by.get(k).name
// power: { c: 60, 2: 7.4, w: null }
export const unpackPlugs = text => Object.fromEntries((text ?? '').split(',').filter(Boolean).map(x => [x[0], x.length > 1 ? +x.slice(1) : null]))
export const packPlugs = power => PLUGS.filter(p => p.id in power).map(p => p.id + (power[p.id] ?? '')).join(',')
export const powerOf = c => c.power ?? { c: c.kw ?? null }
export const isCar = c => 'c' in powerOf(c) // has the plug most electric cars in India fast charge with
const best = (power, keys) => keys.filter(k => k in power).sort((a, b) => (power[b] ?? 0) - (power[a] ?? 0))[0]

// Trips use CCS2 unless it is switched off. Then they use other fast plugs, and slow ones only when nothing else is chosen.
export function tripPlugs(chosen = []) {
  if (!chosen.length || chosen.includes('c')) return ['c']
  const dc = chosen.filter(k => by.get(k).dc)
  return dc.length ? dc : chosen
}
// The charger as a trip would use it: its best allowed plug and that plug's power. null when none fits.
export function forTrip(c, allowed) {
  const power = powerOf(c), used = best(power, allowed)
  if (!used) return null
  const p = by.get(used), kw = p.dc ? power[used] : Math.min(power[used] ?? p.kw, 7.4) // most cars take about 7 kW on a slow plug
  return { ...c, used, kw }
}
const text = (k, kw) => `${plugName(k)}${kw ? `, ${kw} kW` : ', power not recorded'}`
export const plugText = c => (c.used ? text(c.used, powerOf(c)[c.used]) : PLUGS.filter(p => p.id in powerOf(c)).map(p => text(p.id, powerOf(c)[p.id])).join('<br>'))
