import path from 'node:path'
import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

const ROOT = process.cwd()
const LIB = path.join(ROOT, 'src/lib.js').replace(/\\/g, '/')

function demoAssets() {
  return {
    name: 'lol-demo-assets',
    enforce: 'pre',
    transform(code, id) {
      if (id.replace(/\\/g, '/') !== LIB) return null
      return code
        .replace(
          /export function tileUrl\(tilePath\) \{[\s\S]*?\n\}/,
          [
            'export function tileUrl(tilePath) {',
            "  if (!tilePath) return ''",
            "  const p = tilePath.replace(/^\\/+/, '')",
            '  const m = p.match(/Characters\\/([^/]+)\\/Skins\\/Skin(\\d+)/i)',
            "  if (m) return '../assets/skins/' + m[1].toLowerCase() + '_' + Number(m[2]) + '.webp'",
            "  return 'data:image/svg+xml,%3Csvg xmlns=%22http://www.w3.org/2000/svg%22/%3E'",
            '}',
          ].join('\n')
        )
        .replace(
          /export function championIconUrl\(championId\) \{[\s\S]*?\n\}/,
          ['export function championIconUrl() {', "  return ''", '}'].join('\n')
        )
    },
  }
}

export default defineConfig({
  root: path.join(ROOT, 'demo'),
  base: './',
  publicDir: false,
  plugins: [react(), demoAssets()],
  build: {
    outDir: path.join(ROOT, 'site/demo'),
    emptyOutDir: true,
    chunkSizeWarningLimit: 2000,
    commonjsOptions: { include: [/node_modules/, /core\/chat\/voice\.js/] },
  },
})
