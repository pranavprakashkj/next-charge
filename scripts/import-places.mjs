// Refreshes src/data/places.json from GeoNames (CC BY 4.0).
// Run: npm run places            (downloads about 16 MB to a temporary folder)
//  or: npm run places -- <path>  (a folder that already has cities500.zip and admin2Codes.txt)
import { execFileSync } from 'node:child_process'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { CITIES, GETAWAYS, SPOTS } from '../frontend/src/places.js'
import { km } from '../frontend/src/geo.js'

const STATES = {
  '01': 'Andaman and Nicobar', '02': 'Andhra Pradesh', '03': 'Assam', '05': 'Chandigarh', '07': 'Delhi', '09': 'Gujarat', 10: 'Haryana', 11: 'Himachal Pradesh', 12: 'Jammu and Kashmir', 13: 'Kerala',
  14: 'Lakshadweep', 16: 'Maharashtra', 17: 'Manipur', 18: 'Meghalaya', 19: 'Karnataka', 20: 'Nagaland', 21: 'Odisha', 22: 'Puducherry', 23: 'Punjab', 24: 'Rajasthan', 25: 'Tamil Nadu', 26: 'Tripura', 28: 'West Bengal',
  29: 'Sikkim', 30: 'Arunachal Pradesh', 31: 'Mizoram', 33: 'Goa', 34: 'Bihar', 35: 'Madhya Pradesh', 36: 'Uttar Pradesh', 37: 'Chhattisgarh', 38: 'Jharkhand', 39: 'Uttarakhand', 40: 'Telangana', 41: 'Ladakh', 52: 'Dadra and Nagar Haveli and Daman and Diu',
}
const given = process.argv[2], dir = given ?? mkdtempSync(join(tmpdir(), 'places-'))
try {
  if (!given) await Promise.all(['cities500.zip', 'admin2Codes.txt'].map(async f => {
    const r = await fetch(`https://download.geonames.org/export/dump/${f}`, { signal: AbortSignal.timeout(90000) })
    if (!r.ok) throw new Error(`${f}: HTTP ${r.status}`)
    writeFileSync(join(dir, f), Buffer.from(await r.arrayBuffer()))
  }))
  const districts = new Map(readFileSync(join(dir, 'admin2Codes.txt'), 'utf8').split('\n').map(l => l.split('\t')).map(r => [r[0], r[2]]))
  const india = execFileSync('unzip', ['-p', join(dir, 'cities500.zip'), 'cities500.txt'], { maxBuffer: 2e8 }).toString().split('\n').map(l => l.split('\t')).filter(r => r[8] === 'IN')
  const plain = s => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase()
  const main = [...CITIES, ...GETAWAYS, ...SPOTS]
  const rows = india.filter(r => STATES[r[10]]).map(r => {
    const name = r[2] || r[1]
    // Keep other spellings in Latin and Indian scripts, once each.
    const also = [...new Set(r[3].split(',').map(plain))].filter(a => a.length > 2 && a !== plain(name) && /^[a-z\u0900-\u0d7f .'-]+$/.test(a))
    return { name, state: STATES[r[10]], lat: +(+r[4]).toFixed(4), lon: +(+r[5]).toFixed(4), pop: +r[14], district: districts.get(`IN.${r[10]}.${r[11]}`) ?? '', also }
  }).filter(p => !main.some(m => km(m, p) < 15 && [p.name, ...p.also].some(n => plain(n) === plain(m.name) || ` ${m.also} `.includes(` ${plain(n)} `))))
    .sort((a, b) => b.pop - a.pop)
  // Name the district only where two places in a state share a name.
  const same = new Map(main.map(m => [m.name + m.state, 1]))
  for (const p of rows) same.set(p.name + p.state, (same.get(p.name + p.state) ?? 0) + 1)
  if (rows.length < 6000) throw new Error(`Only ${rows.length} towns found, so the existing list was left unchanged.`)
  writeFileSync(new URL('../frontend/src/data/places.json', import.meta.url), JSON.stringify({ places: rows.map(p => [p.name, p.state, p.lat, p.lon, same.get(p.name + p.state) > 1 ? p.district : '', p.also.join(' ')]) }))
  console.log({ towns: rows.length })
} finally { if (!given) rmSync(dir, { recursive: true, force: true }) }
