import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'

// The UI is a static page: `vite build` writes it to dist/, which the CLI will serve.
export default defineConfig({
  root: 'src/ui',
  build: { outDir: '../../dist', emptyOutDir: true },
  server: { port: 5180 },
  preview: { port: 5181 },
  plugins: [react()],
})
