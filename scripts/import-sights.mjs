// Refreshes src/data/sights.json: famous places in India, from Wikidata (CC0), each with its other names and nearest town.
// Run: npm run sights
import { readFileSync, writeFileSync } from 'node:fs'
import { km } from '../frontend/src/geo.js'
import { CITIES, GETAWAYS, SPOTS } from '../frontend/src/places.js'

// Wikidata's number for each kind, and the word we show.
const GROUPS = [
  { Q842402: 'Temple', Q44539: 'Temple', Q2613100: 'Temple' },
  { Q34038: 'Waterfall', Q40080: 'Beach', Q23397: 'Lake', Q131681: 'Reservoir', Q12323: 'Dam', Q23442: 'Island', Q35509: 'Cave', Q133056: 'Mountain pass', Q8502: 'Mountain', Q54050: 'Hill', Q1006733: 'Viewpoint', Q6017969: 'Viewpoint', Q39816: 'Valley' },
  { Q1785071: 'Fort', Q57821: 'Fort', Q16560: 'Palace', Q839954: 'Historic site', Q4989906: 'Monument', Q5003624: 'Memorial', Q381885: 'Tomb', Q162875: 'Mausoleum', Q570116: 'Sight', Q23413: 'Fort', Q39715: 'Lighthouse', Q12518: 'Tower', Q180987: 'Stupa', Q9259: 'World Heritage Site', Q1497364: 'Historic site', Q2319498: 'Landmark', Q143912: 'Monument', Q53060: 'Monument', Q1081138: 'Historic site' },
  { Q16970: 'Church', Q2977: 'Cathedral', Q163687: 'Church', Q32815: 'Mosque', Q697295: 'Shrine', Q857393: 'Dargah', Q337986: 'Gurdwara', Q44613: 'Monastery', Q5393308: 'Buddhist temple', Q160742: 'Abbey', Q24398318: 'Place of worship' },
  { Q46169: 'National park', Q473972: 'Wildlife area', Q1377575: 'Wildlife area', Q22698: 'Park', Q43501: 'Zoo', Q167346: 'Garden', Q1107656: 'Garden', Q194195: 'Amusement park', Q2416723: 'Theme park', Q33506: 'Museum', Q207694: 'Museum', Q11315: 'Mall', Q1248784: 'Airport', Q94993988: 'Airport', Q483110: 'Stadium', Q682943: 'Cricket ground', Q179049: 'Nature reserve', Q2281788: 'Aquarium' },
]
const KINDS = Object.assign({}, ...GROUPS)
const sparql = async query => {
  for (let i = 0; ; i++) {
    const r = await fetch('https://query.wikidata.org/sparql', { method: 'POST', body: new URLSearchParams({ query, format: 'json' }), headers: { 'user-agent': 'charger-data-check/0.1', accept: 'application/sparql-results+json' }, signal: AbortSignal.timeout(65000) }).catch(e => ({ status: e.name }))
    if (r.ok) return (await r.json()).results.bindings
    if (i === 2) throw new Error(`Wikidata: ${r.status}`)
    await new Promise(done => setTimeout(done, 3000 * (i + 1)))
  }
}
// A few small requests at a time keeps within Wikidata's limits.
async function each(list, work, at = 4) { const out = [], left = [...list]; await Promise.all(Array.from({ length: at }, async () => { for (let x; (x = left.shift());) out.push(...await work(x)) })); return out }
const items = new Map()
await each(Object.keys(KINDS), async k => { for (const b of await sparql(`SELECT ?i WHERE { ?i wdt:P31 wd:${k}; wdt:P17 wd:Q668; wikibase:sitelinks ?s. FILTER(?s > 0) }`)) if (!items.has(b.i.value)) items.set(b.i.value, KINDS[k]); return [] })
const ids = [...items.keys()].map(x => x.split('/').pop()), batches = []
while (ids.length) batches.push(ids.splice(0, 500))
const found = (await each(batches, list => sparql(`SELECT ?i (SAMPLE(?n) AS ?name) (SAMPLE(?p) AS ?c) (SAMPLE(?l) AS ?s) (GROUP_CONCAT(DISTINCT ?a; separator="|") AS ?also) WHERE {
  VALUES ?i { ${list.map(x => `wd:${x}`).join(' ')} } ?i rdfs:label ?n; wdt:P625 ?p; wikibase:sitelinks ?l. FILTER(LANG(?n) = "en")
  FILTER NOT EXISTS { ?i wdt:P576 [] } FILTER NOT EXISTS { ?i wdt:P3999 [] } OPTIONAL { ?i skos:altLabel ?a. FILTER(LANG(?a) = "en") } } GROUP BY ?i`))).map(b => ({ b, kind: items.get(b.i.value) }))
const towns = [...CITIES, ...GETAWAYS, ...SPOTS, ...JSON.parse(readFileSync(new URL('../frontend/src/data/places.json', import.meta.url))).places.map(([name, state, lat, lon]) => ({ name, state, lat, lon }))]
const plain = s => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim()
// Thousands of these have a page written by a robot and nothing else, so they need to be better known.
const COMMON = new Set(['Hill', 'Mountain', 'Reservoir', 'Mountain pass', 'Valley', 'Island'])
const seen = new Map()
for (const { b, kind } of found) {
  const [, lon, lat] = /Point\(([-\d.]+) ([-\d.]+)\)/.exec(b.c.value) ?? [], id = b.i.value, name = b.name.value.trim()
  if (!lat || name.length > 60 || name.length < 3 || /@/.test(name) || /^Q\d+$/.test(name) || (COMMON.has(kind) && +b.s.value < 3)) continue
  const p = { name, kind, lat: +(+lat).toFixed(4), lon: +(+lon).toFixed(4), known: +b.s.value, also: [...new Set(b.also.value.split('|').map(plain))].filter(a => a.length > 2 && a.length < 50 && a !== plain(name)).slice(0, 6) }
  // People know a sight by its city, so a big city within 20 km wins over a closer small town.
  const city = CITIES.map(t => [km(t, p), t]).filter(x => x[0] < 20).sort((a, b) => a[0] - b[0])[0]
  let best = null, away = 60
  for (const t of towns) { if (Math.abs(t.lat - p.lat) > 0.6) continue; const d = km(t, p); if (d < away) { best = t; away = d } }
  if (!best) continue
  // A town of the same name is already in the list.
  if (away < 5 && plain(best.name) === plain(name)) continue
  seen.set(id, { ...p, near: (city?.[1] ?? best).name, state: (city?.[1] ?? best).state })
}
const all = [...seen.values()].sort((a, b) => b.known - a.known || (a.name < b.name ? -1 : 1))
if (all.length < 3000) throw new Error(`Only ${all.length} places found, so the existing list was left unchanged.`)
writeFileSync(new URL('../frontend/src/data/sights.json', import.meta.url), JSON.stringify({ sights: all.map(p => [p.name, p.kind, p.lat, p.lon, p.near, p.state, p.also.join(' | ')]) }))
const n = {}; for (const p of all) n[p.kind] = (n[p.kind] ?? 0) + 1
console.log(all.length, n)
