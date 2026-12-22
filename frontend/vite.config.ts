import { defineConfig, type Plugin } from 'vite'
import react from '@vitejs/plugin-react'
import fs from 'node:fs'
import path from 'node:path'

// One id per build. The client compares it with GET /api/version to notice a new deploy
// and reload itself; sw.js gets it in its cache name, so every deploy drops the old cache.
const BUILD_ID = [(process.env.RAILWAY_GIT_COMMIT_SHA || '').slice(0, 12), Date.now().toString(36)]
  .filter(Boolean)
  .join('-')

function buildVersion(): Plugin {
  let outDir = 'dist'
  return {
    name: 'atlas-build-version',
    apply: 'build',
    configResolved(c) { outDir = path.resolve(c.root, c.build.outDir) },
    closeBundle() {
      fs.writeFileSync(path.join(outDir, 'version.json'), JSON.stringify({ build: BUILD_ID }))
      const sw = path.join(outDir, 'sw.js')
      if (fs.existsSync(sw)) {
        fs.writeFileSync(sw, fs.readFileSync(sw, 'utf8').replace(/__BUILD_ID__/g, BUILD_ID))
      }
    },
  }
}

export default defineConfig({
  plugins: [react(), buildVersion()],
  define: {
    __BUILD_ID__: JSON.stringify(BUILD_ID),
  },
  server: {
    port: 5173,
    proxy: {
      '/api': {
        target: 'http://localhost:3001',
        changeOrigin: true,
      }
    }
  }
})
