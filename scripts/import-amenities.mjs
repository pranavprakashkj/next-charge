// Adds what is near each charger (food, toilets, rest areas, hotels, malls, fuel) from OpenStreetMap to public/chargers.json.
// Run: npm run amenities   or, with map data you already have: npm run amenities -- <folder>
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { FIELDS, unpack } from '../frontend/src/chargers.js'
import { addAmenities, parse } from './amenities.mjs'

const file = new URL('../shared/chargers.json', import.meta.url), data = JSON.parse(readFileSync(file)), chargers = unpack(data), SIZE = 3
const dir = process.argv[2] ?? mkdtempSync(join(tmpdir(), 'amenities-')), wait = ms => new Promise(r => setTimeout(r, ms))
mkdirSync(dir, { recursive: true })
const wanted = [...new Set(chargers.map(c => `${Math.floor(c.lat / SIZE) * SIZE},${Math.floor(c.lon / SIZE) * SIZE}`))], left = wanted.filter(t => !existsSync(join(dir, `${t}.tsv`)))
const hosts = ['https://overpass-api.de/api/interpreter', 'https://overpass.private.coffee/api/interpreter']
// These servers are free and shared, so ask for one area at a time from each.
await Promise.all(hosts.map(async (_, h) => {
  for (let t; (t = left.shift());) {
    const [a, o] = t.split(',').map(Number)
    const query = `[out:csv(::lat,::lon,amenity,highway,tourism,shop,name;false)][timeout:80][bbox:${a - 0.01},${o - 0.01},${a + SIZE + 0.01},${o + SIZE + 0.01}];(nwr[amenity~"^(restaurant|fast_food|cafe|food_court|fuel|toilets)$"];nwr[highway~"^(rest_area|services)$"];nwr[tourism~"^(hotel|motel)$"];nwr[shop=mall];);out center;`
    for (let i = 0; i < (process.argv.includes('--no-fetch') ? 0 : 4); i++) {
      try {
        const r = await fetch(hosts[(h + i) % 2], { method: 'POST', body: new URLSearchParams({ data: query }), headers: { 'user-agent': 'charger-data-check/0.1' }, signal: AbortSignal.timeout(90000) }), text = await r.text()
        if (r.ok && !/^\s*</.test(text) && !/runtime error/i.test(text)) { writeFileSync(join(dir, `${t}.tsv`), text); break }
      } catch {}
      await wait(8000)
    }
    if (!process.argv.includes('--no-fetch')) await wait(1000)
  }
}))
const tile = c => `${Math.floor(c.lat / SIZE) * SIZE},${Math.floor(c.lon / SIZE) * SIZE}`, missing = new Set(wanted.filter(t => !existsSync(join(dir, `${t}.tsv`)))), unchecked = chargers.filter(c => missing.has(tile(c))).length
// The free servers are often busy. A few unchecked chargers are fine, because the app says so.
if (unchecked > chargers.length * 0.05) throw new Error(`Map data is missing for ${unchecked} chargers, so the charger list was left unchanged. Run again with this folder: ${dir}`)
const places = readdirSync(dir).filter(f => f.endsWith('.tsv')).flatMap(f => parse(readFileSync(join(dir, f), 'utf8'))), done = addAmenities(chargers, places, c => !missing.has(tile(c)))
writeFileSync(file, JSON.stringify({ ...data, fields: FIELDS, chargers: done.map(c => FIELDS.map(f => c[f])) }))
const n = k => done.filter(c => c.near.includes(k)).length
console.log({ places: places.length, chargers: done.length, food: n('r'), toilets: n('t'), restArea: n('s'), hotel: n('h'), mall: n('m'), fuel: n('f'), nothing: done.filter(c => !c.near).length, unchecked })
