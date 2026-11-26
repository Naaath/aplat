import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'

// The UI is a static page: `vite build` writes it to dist/, which the CLI will serve.
export default defineConfig({
  server: { port: 5180 },
  preview: { port: 5181 },
  plugins: [react()],
  // React Flow imports `c` from react-compiler-runtime, a React 18 polyfill whose "use no memo" directive
  // makes the build warn. React 19 ships the same `c` as react/compiler-runtime.
  resolve: { alias: { 'react-compiler-runtime': 'react/compiler-runtime' } },
})
