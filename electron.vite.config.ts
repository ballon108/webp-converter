import { resolve } from 'node:path'
import { defineConfig } from 'electron-vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'

export default defineConfig({
  main: {},
  preload: {
    build: {
      // Preload w sandboxie musi być jednym plikiem CommonJS.
      rollupOptions: { output: { format: 'cjs', entryFileNames: 'index.cjs' } }
    }
  },
  renderer: {
    resolve: { alias: { '@shared': resolve(import.meta.dirname, 'src/shared') } },
    plugins: [react(), tailwindcss()]
  }
})
