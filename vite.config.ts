import { cpSync, mkdirSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import react from '@vitejs/plugin-react'
import { defineConfig, type Plugin } from 'vite'

function pdfjsAssets(): Plugin {
  const root = dirname(fileURLToPath(import.meta.url))
  const copy = () => {
    const srcRoot = resolve(root, 'node_modules/pdfjs-dist')
    const destRoot = resolve(root, 'public/pdfjs')
    for (const dir of ['wasm', 'cmaps', 'standard_fonts', 'iccs']) {
      mkdirSync(resolve(destRoot, dir), { recursive: true })
      cpSync(resolve(srcRoot, dir), resolve(destRoot, dir), { recursive: true })
    }
  }

  return {
    name: 'pdfjs-assets',
    buildStart() {
      copy()
    },
  }
}

export default defineConfig({
  base: './',
  plugins: [react(), pdfjsAssets()],
})
