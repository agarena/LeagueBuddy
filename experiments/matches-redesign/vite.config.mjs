import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

const experimentRoot = path.dirname(fileURLToPath(import.meta.url))
const projectRoot = path.resolve(experimentRoot, '../..')

// 现状回放只读复用主项目源码，不改磁盘文件：
// 现有代码通过 lcu:// 协议取游戏图标，实验页把它们重写到本地缓存的 /game-assets/。
function rewriteLcuAssetUrls() {
  return {
    name: 'matches-redesign-lcu-assets',
    enforce: 'pre',
    transform(code, id) {
      if (id.includes('node_modules')) return null
      if (!code.includes('lcu://lol-game-data/assets/')) return null
      return { code: code.replaceAll('lcu://lol-game-data/assets/', '/game-assets/'), map: null }
    },
  }
}

export default defineConfig({
  root: experimentRoot,
  base: './',
  plugins: [react(), rewriteLcuAssetUrls()],
  server: {
    host: '127.0.0.1',
    port: 5280,
    strictPort: true,
    fs: { allow: [projectRoot] },
    watch: {
      ignored: ['**/.tmp/**', '**/screenshots/**', '**/public/**', '**/dist/**'],
    },
  },
  build: {
    outDir: 'dist',
    emptyOutDir: true,
    chunkSizeWarningLimit: 1500,
    rollupOptions: {
      input: {
        baseline: path.join(experimentRoot, 'index.html'),
        redesign: path.join(experimentRoot, 'redesign.html'),
      },
    },
  },
})
