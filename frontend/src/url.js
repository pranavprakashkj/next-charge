// The address holds the whole trip, so refresh, back and shared links bring back the same screen.
// use: chargers the driver chose as stops themselves.
// view=nearby is the list of closest chargers, and all=1 adds the slow ones to it.
// arrive=30 is the least battery to have left when reaching a stop or the destination.
// Example: /?from=Suntikoppa@12.4559,75.8297&to=Mumbai&route=via-hubballi&kw=60&near=food,toilets&range=250
import { KINDS } from './amenities.js'
import { findCar } from '../../shared/cars.js'
import { PLUGS, plugName } from './plugs.js'

export const CAR = { range: 300, start: 90, reserve: 15, model: null }
export const slug = s => s.toLowerCase().normalize('NFD').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '')
const word = k => slug(KINDS.find(x => x[0] === k)[1])
const within = (v, low, high, step, or) => { const n = Number(v); return v && n >= low && n <= high ? Math.round(n / step) * step : or }

// The driver's own position is written as "here" and never put in the address, because addresses get shared.
// known(name) finds one of our main places. Others carry their position, because town names repeat.
const place = (p, known) => (p.mine ? 'here' : known(p.name)?.lat === p.lat ? p.name : `${p.name}@${+p.lat.toFixed(4)},${+p.lon.toFixed(4)}`)
function readPlace(text, known) {
  if (!text) return null
  if (text === 'here') return { mine: true }
  const [, name, lat, lon] = /^(.{1,60})@(-?[\d.]+),(-?[\d.]+)$/.exec(text) ?? []
  if (!name) return known(text) ?? { name: text.slice(0, 60), unknown: true }
  return +lat > 6 && +lat < 37.5 && +lon > 68 && +lon < 97.5 ? { name, lat: +lat, lon: +lon } : null
}

export function write({ from, to, route, use, near, all, filters, car, station }, known) {
  if (!from) return '/'
  const q = [['from', place(from, known)], ['to', to && place(to, known)], ['view', near && 'nearby'], ['all', near && all && 1], ['route', to && route], ['use', to && (use ?? []).join('~')], ['kw', filters.kw], ['network', (filters.nets ?? []).join(',')], ['plugs', (filters.plugs ?? []).map(k => slug(plugName(k))).join(',')], ['near', filters.extras.map(word).join(',')], ['mix', filters.flex && 1],
    ['car', car.model?.id], ['range', car.range !== (car.model ?? CAR).range && car.range], ['battery', car.start !== CAR.start && car.start], ['arrive', car.reserve !== CAR.reserve && car.reserve], ['station', station]].filter(x => x[1])
  return `/?${q.map(([k, v]) => `${k}=${encodeURIComponent(v).replace(/%20/g, '+').replace(/%2C/g, ',').replace(/%40/g, '@').replace(/%2F/g, '/')}`).join('&')}`
}
export function read(search, known) {
  const q = new URLSearchParams(search), near = (q.get('near') ?? '').split(','), plugs = (q.get('plugs') ?? '').split(','), model = findCar(q.get('car'))
  return {
    from: readPlace(q.get('from'), known), to: readPlace(q.get('to'), known), near: q.get('view') === 'nearby', all: q.get('all') === '1', route: q.get('route') ?? '', use: [...new Set((q.get('use') ?? '').split('~').filter(Boolean))].slice(0, 20), station: q.get('station') ?? '',
    filters: { kw: [30, 60, 120].includes(+q.get('kw')) ? +q.get('kw') : 0, nets: [...new Set((q.get('network') ?? '').split(',').map(x => x.trim()).filter(Boolean))], extras: KINDS.map(x => x[0]).filter(k => near.includes(word(k))), plugs: (l => (l.length === PLUGS.length ? [] : l))(PLUGS.map(p => p.id).filter(k => plugs.includes(slug(plugName(k))))), flex: q.get('mix') === '1' },
    car: { model, range: within(q.get('range'), 120, 600, 10, (model ?? CAR).range), start: within(q.get('battery'), 20, 100, 5, CAR.start), reserve: within(q.get('arrive'), 10, 50, 5, CAR.reserve) },
  }
}
