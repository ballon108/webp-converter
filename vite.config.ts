import { resolve } from 'node:path'
import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'

export default defineConfig({
  root: 'src/renderer',
  resolve: { alias: { '@shared': resolve(import.meta.dirname, 'src/shared') } },
  plugins: [react(), tailwindcss()],
  clearScreen: false,
  server: { port: 5173, strictPort: true },
  // Safari 16.4 to silnik okna w najstarszym obsługiwanym macOS (13.3).
  build: { outDir: resolve(import.meta.dirname, 'out/renderer'), emptyOutDir: true, target: 'safari16.4' }
})
