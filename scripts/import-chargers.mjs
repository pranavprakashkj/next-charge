// Refreshes public/chargers.json from two open sources. No keys needed.
// Run: npm run data   or, with copies you already have: npm run data -- <ocm-export folder> <charging_stations.json>
import { execFileSync } from 'node:child_process'
import { mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { FIELDS } from '../frontend/src/chargers.js'
import { isCar } from '../frontend/src/plugs.js'
import { fromEci, fromOcm, merge } from './merge.mjs'

const [ocmGiven, eciGiven] = process.argv.slice(2), tmp = mkdtempSync(join(tmpdir(), 'chargers-')), dir = ocmGiven ?? join(tmp, 'ocm')
const git = (...a) => execFileSync('git', a, { stdio: ['ignore', 'pipe', 'inherit'], timeout: 120000 })
try {
  const [eci] = await Promise.all([
    eciGiven ? JSON.parse(readFileSync(eciGiven)) : fetch('https://raw.githubusercontent.com/reclaimchennai/india-ev-charging-dataset/HEAD/data/charging_stations.json', { signal: AbortSignal.timeout(90000) }).then(r => { if (!r.ok) throw new Error(`EV Charge India: HTTP ${r.status}`); return r.json() }),
    ocmGiven || (async () => { git('clone', '-q', '--depth', '1', '--filter=blob:none', '--sparse', 'https://github.com/openchargemap/ocm-export.git', dir); git('-C', dir, 'sparse-checkout', 'set', '--no-cone', '/data/IN/', '/data/referencedata.json') })(),
  ])
  const read = f => JSON.parse(readFileSync(join(dir, 'data', f))), r = read('referencedata.json')
  const ref = {
    operators: new Map(r.Operators.map(x => [x.ID, x.Title])), usage: new Map(r.UsageTypes.map(x => [x.ID, x.Title])),
    working: new Map(r.StatusTypes.map(x => [x.ID, x.IsOperational])), open: new Set(r.DataProviders.filter(d => d.IsOpenDataLicensed).map(d => d.ID)),
  }
  const a = readdirSync(join(dir, 'data', 'IN')).filter(f => f.endsWith('.json')).map(f => fromOcm(read(join('IN', f)), ref)).filter(Boolean)
  const b = eci.map(fromEci).filter(Boolean), all = merge(a, b)
  if (all.filter(isCar).length < 8000) throw new Error(`Only ${all.length} chargers found, so the existing data was left unchanged.`)
  writeFileSync(new URL('../shared/chargers.json', import.meta.url), JSON.stringify({
    licence: 'Open Database License (ODbL) 1.0, https://opendatacommons.org/licenses/odbl/1-0/',
    credit: 'EV Charge India dataset (ev.reclaim.city, ODbL), including OpenStreetMap contributors (ODbL); Open Charge Map contributors (CC BY 4.0). Entries with a known plug, merged by Next Charge.',
    fetched: new Date().toISOString().slice(0, 10), fields: FIELDS, chargers: all.map(c => FIELDS.map(f => c[f])),
  }))
  console.log({ openChargeMap: a.length, evChargeIndia: b.length, merged: all.length, ccs2: all.filter(isCar).length })
} finally { rmSync(tmp, { recursive: true, force: true }) }
