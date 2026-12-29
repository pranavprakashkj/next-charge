import { readFileSync } from 'node:fs'
import { defineConfig } from 'vite'
import { seo } from './seo.js'
// The charger list lives in shared/, because the backend checks against it too. This serves it at /chargers.json.
const list = () => readFileSync(new URL('../shared/chargers.json', import.meta.url))
const chargers = () => ({
  name: 'chargers',
  configureServer: s => { s.middlewares.use('/chargers.json', (_, res) => { res.setHeader('content-type', 'application/json'); res.end(list()) }) },
  generateBundle() { this.emitFile({ type: 'asset', fileName: 'chargers.json', source: list() }) },
})
export default defineConfig({
  root: import.meta.dirname,
  plugins: [seo(), chargers()],
  worker: { format: 'es' },
  build: { chunkSizeWarningLimit: 1500 },
  server: { proxy: { '/api': 'http://localhost:8787' } },
})
