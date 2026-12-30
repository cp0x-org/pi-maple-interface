import { readFileSync } from 'node:fs'
import { defineConfig } from 'vite'

export default defineConfig({
  build: { license: { fileName: 'licenses/dependencies.md' } },
  plugins: [{
    name: 'pi-ui-notices',
    apply: 'build',
    generateBundle() {
      for (const [fileName, path] of [
        ['pi-ui.txt', 'LICENSE'],
        ['NOTICE.txt', 'NOTICE'],
        ['OFL.txt', 'dist/OFL.txt'],
      ]) {
        const source = readFileSync(new URL('./vendor/pi-ui/' + path, import.meta.url))
        this.emitFile({ type: 'asset', fileName: 'licenses/' + fileName, source })
      }
    },
  }],
})
