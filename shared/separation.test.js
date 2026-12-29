import { existsSync, readFileSync, readdirSync } from 'node:fs'
import { dirname, relative, resolve } from 'node:path'
import { expect, it } from 'vitest'

// The two sides may only meet through shared/ and the /api addresses.
const root = resolve(import.meta.dirname, '..')
const files = dir => readdirSync(resolve(root, dir), { recursive: true, withFileTypes: true }).filter(f => f.isFile() && /\.m?js$/.test(f.name)).map(f => resolve(f.parentPath, f.name)).filter(f => !/[\\/](dist|node_modules|\.wrangler)[\\/]/.test(f))
const reaches = f => [...readFileSync(f, 'utf8').matchAll(/(?:from |import |import\(|new URL\()['"](\.{1,2}\/[^'"?]+)/g)].map(m => resolve(dirname(f), m[1])).filter(existsSync).map(x => relative(root, x).split(/[\\/]/)[0])
const MAY = { frontend: ['frontend', 'shared'], backend: ['backend', 'shared'], shared: ['shared'] }
it.each(Object.keys(MAY))('%s only uses what it may', side => {
  const all = files(side), wrong = all.flatMap(f => reaches(f).filter(to => !MAY[side].includes(to) && !(to === 'scripts' && f.endsWith('.test.js'))).map(to => `${relative(root, f)} uses ${to}`))
  expect(all.length).toBeGreaterThan(1)
  expect(wrong).toEqual([])
})
