// Builds one page per major city and one per popular route, from the charger list and src/data/routes.json.
import { readFileSync } from 'node:fs'
import { networkOf } from './src/chargers.js'
import { km } from './src/geo.js'
import { CITIES, GETAWAYS } from './src/places.js'

const { routes } = JSON.parse(readFileSync(new URL('./src/data/routes.json', import.meta.url), 'utf8'))
const places = new Map([...CITIES, ...GETAWAYS].map(p => [p.name, p]))
// The names people usually type into a search box.
const USUAL = { Bengaluru: 'Bangalore', Mysuru: 'Mysore', Mangaluru: 'Mangalore', Panaji: 'Goa', Madikeri: 'Coorg', Thiruvananthapuram: 'Trivandrum', Visakhapatnam: 'Vizag', Puducherry: 'Pondicherry', Hubballi: 'Hubli', Tiruchirappalli: 'Trichy', Kozhikode: 'Calicut', Chikkamagaluru: 'Chikmagalur', Varanasi: 'Varanasi' }
const usual = name => USUAL[name] ?? name
const both = name => (usual(name) === name ? name : `${name} (${usual(name)})`)
const slug = name => usual(name).toLowerCase().replace(/[^a-z0-9]+/g, '-')
export const cityPath = name => `ev-charging/${slug(name)}/`
export const routePath = r => `ev-route/${slug(r.from)}-to-${slug(r.to)}/`

const n = x => x.toLocaleString('en-IN'), s = (x, word) => `${n(x)} ${word}${x === 1 ? '' : 's'}`
const time = h => { const m = Math.round(h * 12) * 5; return `${Math.floor(m / 60)} h${m % 60 ? ` ${m % 60} min` : ''}` }
const power = c => (c.kw ? `${c.kw} kW` : 'power not listed')
const list = a => (a.length < 2 ? a.join('') : `${a.slice(0, -1).join(', ')} and ${a.at(-1)}`)

export function buildPages(chargers, esc, date) {
  const link = (path, text) => `<a href="/${path}">${esc(text)}</a>`
  const routeLink = r => `${link(routePath(r), `${usual(r.from)} to ${usual(r.to)}`)} <span>${n(r.km)} km</span>`
  const app = (from, to) => `/?from=${encodeURIComponent(from)}${to ? `&amp;to=${encodeURIComponent(to)}` : ''}`
  const row = c => `<tr><th scope="row">${esc(c.name)}${c.address ? `<span>${esc(c.address)}</span>` : ''}</th><td>${esc(networkOf(c) || 'Not listed')}</td><td>${c.kw ?? '?'}</td></tr>`
  const sources = `<p class="hint">From open charger listings, refreshed on ${date}. Listings can be out of date, so check the network’s own app before you rely on a charger.</p>`

  const cities = CITIES.map(c => {
    const near = chargers.filter(x => Math.abs(x.lat - c.lat) < 0.3).map(x => ({ ...x, away: km(x, c) })).filter(x => x.away <= 30).sort((a, b) => a.away - b.away)
    const fast = near.filter(x => x.kw >= 60), rapid = near.filter(x => x.kw >= 120), nets = new Map()
    for (const x of near) if (networkOf(x)) nets.set(networkOf(x), (nets.get(networkOf(x)) ?? 0) + 1)
    const top = [...nets].sort((a, b) => b[1] - a[1]).slice(0, 8), out = routes.filter(r => r.from === c.name || r.to === c.name)
    const close = CITIES.filter(x => x !== c).map(x => ({ x, d: km(x, c) })).sort((a, b) => a.d - b.d).slice(0, 5), name = usual(c.name)
    const strongest = [...near].filter(x => x.kw).sort((a, b) => b.kw - a.kw || a.away - b.away).slice(0, 10)
    return {
      path: cityPath(c.name), name, crumb: name, title: `EV Charging Stations in ${name}: ${n(near.length)} Fast Chargers`,
      description: `${s(near.length, 'car fast charger')} within 30 km of ${name}, ${n(fast.length)} of them 60 kW or faster. See networks, power and addresses, and plan trips from ${name}.`,
      body: `<h1>EV charging stations in ${esc(both(c.name))}</h1>
    <p>There are <b>${s(near.length, 'car fast charging station')}</b> listed within 30 km of central ${esc(c.name)}. ${n(fast.length)} of them ${fast.length === 1 ? 'is' : 'are'} 60 kW or faster${rapid.length ? `, and ${n(rapid.length)} ${rapid.length === 1 ? 'is' : 'are'} 120 kW or faster` : ''}. All have a CCS2 plug, which most electric cars sold in India use.${top[0] ? ` ${esc(list(top.slice(0, 3).map(x => x[0])))} ${top.length === 1 ? 'has' : 'have'} the most stations here.` : ''}</p>
    <a class="primary" rel="nofollow" href="${app(c.name)}">Open the ${esc(name)} charger map</a>
    <h2>Fastest chargers near ${esc(name)}</h2>
    <table><thead><tr><th scope="col">Station</th><th scope="col">Network</th><th scope="col">kW</th></tr></thead><tbody>${strongest.map(row).join('')}</tbody></table>
    <h2>Closest to the city centre</h2>
    <table><thead><tr><th scope="col">Station</th><th scope="col">Network</th><th scope="col">kW</th></tr></thead><tbody>${near.filter(x => !strongest.includes(x)).slice(0, 15).map(row).join('')}</tbody></table>
    ${sources}
    <h2>Charging networks in ${esc(name)}</h2>
    <table><thead><tr><th scope="col">Network</th><th scope="col">Stations</th></tr></thead><tbody>${top.map(([k, v]) => `<tr><th scope="row">${esc(k)}</th><td>${n(v)}</td></tr>`).join('')}</tbody></table>
    ${out.length ? `<h2>Electric car trips from and to ${esc(name)}</h2><ul class="links">${out.map(r => `<li>${routeLink(r)}</li>`).join('')}</ul>` : ''}
    <h2>Nearby cities</h2><ul class="links">${close.map(({ x }) => `<li>${link(cityPath(x.name), `EV charging in ${usual(x.name)}`)}</li>`).join('')}</ul>`,
    }
  })

  const trips = routes.map(r => {
    const a = usual(r.from), b = usual(r.to), big = r.plans[350], small = r.plans[250]
    const count = p => (p.gap ? 'a gap in the listed chargers' : p.stops.length ? s(p.stops.length, 'charging stop') : 'no charging stop')
    const lead = p => (p.gap ? '' : p.stops.length ? `Leaving with a full battery, you’d arrive with about ${p.arrive}%.` : `Leaving with a full battery, you can drive straight through and arrive with about ${p.arrive}%.`)
    const plan = (range, p) => `<h3>Car with a real highway range of ${range} km: ${p.stops ? (p.stops.length ? s(p.stops.length, 'stop') : 'no stop needed') : 'not fully covered'}</h3>
    ${p.gap ? `<p>We couldn’t plan this fully. From km ${p.gap.from}, no listed charger is within the ${p.gap.reach} km this car can safely drive.</p>` : `<p>${lead(p)}</p>${p.stops.length ? `<ol class="stops">${p.stops.map(x => `<li><b>Km ${n(x.at)}: ${esc(x.name)}</b><p>${esc([x.network, power(x)].filter(Boolean).join(', '))}${x.off >= 1 ? `, about ${x.off} km off the route` : ''}. Arrive with ${x.arrive}%, charge to ${x.leave}%.</p></li>`).join('')}</ol>` : ''}`}`
    const more = routes.filter(x => x !== r && (x.from === r.from || x.to === r.to)).sort((x, y) => Math.abs(x.km - r.km) - Math.abs(y.km - r.km)).slice(0, 6)
    return {
      path: routePath(r), name: `${a} to ${b}`, crumb: `${a} to ${b}`, title: `${a} to ${b} by Electric Car: Charging Stops`,
      description: `${a} to ${b} by EV: ${n(r.km)} km, about ${time(r.hours)} of driving, with ${count(big)} in a 350 km car. See where to charge and plan it for your own car.`,
      body: `<h1>${esc(both(r.from))} to ${esc(both(r.to))} by electric car</h1>
    <p>The drive is about <b>${n(r.km)} km</b> and takes around ${time(r.hours)} without stops or heavy traffic. ${big.stops?.length === 0 && small.stops?.length === 0 ? 'Leaving with a full battery, a car that does 250 km or more on the highway can make it without charging.' : `A car that does 350 km on the highway needs ${count(big)}, and one that does 250 km needs ${count(small)}.`} There are ${s(r.near, 'car fast charger')} listed within 5 km of the road, ${n(r.fast)} of them 60 kW or faster.</p>
    <a class="primary" rel="nofollow" href="${app(r.from, r.to)}">Plan this trip for your car</a>
    <h2>Where to charge</h2>
    ${plan(350, big)}
    ${plan(250, small)}
    <p class="hint">Both plans keep at least 15% in the battery. Hills, rain, heavy loads and high speed all cut range.</p>
    ${r.picks.length ? `<h2>Fast chargers along the way</h2><p>Useful if you leave with less than a full battery. These are the fastest listed within 3 km of the road on each stretch.</p>
    <table><thead><tr><th scope="col">Station</th><th scope="col">From ${esc(a)}</th><th scope="col">kW</th></tr></thead><tbody>${r.picks.map(x => `<tr><th scope="row">${esc(x.name)}${x.network ? `<span>${esc(x.network)}</span>` : ''}</th><td>${n(x.at)} km</td><td>${x.kw ?? '?'}</td></tr>`).join('')}</tbody></table>` : ''}
    ${sources}
    <h2>More trips</h2><ul class="links">${more.map(x => `<li>${routeLink(x)}</li>`).join('')}</ul>
    <ul class="links">${[r.from, r.to].filter(x => CITIES.includes(places.get(x))).map(x => `<li>${link(cityPath(x), `EV charging stations in ${usual(x)}`)}</li>`).join('')}</ul>`,
    }
  })
  return { cities, trips, routeLink, routes }
}
