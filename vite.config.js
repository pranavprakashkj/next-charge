import { defineConfig } from 'vite'
import { seo } from './seo.js'
export default defineConfig({
  plugins: [seo()],
  worker: { format: 'es' },
  build: { chunkSizeWarningLimit: 1500 },
  server: { proxy: { '/api': 'http://localhost:8787' } },
})
