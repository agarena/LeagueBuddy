import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import { fileURLToPath } from 'node:url'
import path from 'node:path'

const ROOT = path.dirname(fileURLToPath(import.meta.url))

export default defineConfig({
  base: './',
  plugins: [
    react(),
    {

      name: 'chat-voice-cjs-esm',
      apply: 'serve',
      transform(code, id) {
        if (/core[\\/]chat[\\/]voice\.js$/.test(id)) {
          return { code: code.replace(/module\.exports\s*=/, 'const voiceExports = ') + '\nexport default voiceExports\n', map: null }
        }
        if (/core[\\/]lcu[\\/]loot-plan\.js$/.test(id)) {
          return { code: code.replace(/module\.exports\s*=/, 'const lootPlanExports = ') + '\nexport default lootPlanExports\n', map: null }
        }
        if (/core[\\/]claim-text\.js$/.test(id)) {
          return { code: code.replace(/module\.exports\s*=/, 'const claimTextExports = ') + '\nexport default claimTextExports\n', map: null }
        }
        if (/core[\\/]chat[\\/]hotkeys\.js$/.test(id)) {
          return { code: code.replace(/module\.exports\s*=/, 'const hotkeyExports = ') + '\nexport default hotkeyExports\n', map: null }
        }
        if (/core[\\/]chat[\\/]template\.js$/.test(id)) {
          return { code: code.replace(/module\.exports\s*=/, 'const templateExports = ') + '\nexport default templateExports\n', map: null }
        }
        if (/core[\\/]matches[\\/]mvp\.js$/.test(id)) {
          return { code: code.replace(/module\.exports\s*=/, 'const mvpExports = ') + '\nexport default mvpExports\n', map: null }
        }
        if (/core[\\/]send-presets[\\/]scripts\.js$/.test(id)) {
          return { code: code.replace(/module\.exports\s*=/, 'const sendPresetScriptsExports = ') + '\nexport default sendPresetScriptsExports\n', map: null }
        }
        return null
      },
    },
  ],

  build: {
    outDir: 'dist',
    emptyOutDir: true,
    chunkSizeWarningLimit: 1500,
    commonjsOptions: { include: [/node_modules/, /core\/chat\/voice\.js/, /core\/chat\/template\.js/, /core\/chat\/hotkeys\.js/, /core\/lcu\/loot-plan\.js/, /core\/claim-text\.js/, /core\/matches\/mvp\.js/, /core\/send-presets\/scripts\.js/] },
    rollupOptions: {
      input: {
        main: path.resolve(ROOT, 'index.html'),
        float: path.resolve(ROOT, 'float.html'),
      },
    },
  },
  server: { port: 5199, strictPort: true, host: '127.0.0.1' },
})
