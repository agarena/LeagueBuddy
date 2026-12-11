import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

export default defineConfig({
  base: './',
  plugins: [
    react(),
    {

      name: 'chat-voice-cjs-esm',
      apply: 'serve',
      transform(code, id) {
        if (!/core[\\/]chat[\\/]voice\.js$/.test(id)) return null
        return { code: code.replace(/module\.exports\s*=/, 'const voiceExports = ') + '\nexport default voiceExports\n', map: null }
      },
    },
  ],

  build: { outDir: 'dist', emptyOutDir: true, chunkSizeWarningLimit: 1500, commonjsOptions: { include: [/node_modules/, /core\/chat\/voice\.js/] } },
  server: { port: 5199, strictPort: true, host: '127.0.0.1' },
})
