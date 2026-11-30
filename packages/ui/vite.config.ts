import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'

// The UI is a static page: `vite build` writes it to dist/, which the CLI will serve.
export default defineConfig({
  server: { port: 5180 },
  plugins: [react()],
  // React Flow imports `c` from react-compiler-runtime, a React 18 polyfill whose "use no memo" directive
  // makes the build warn. React 19 ships the same `c` as react/compiler-runtime.
  resolve: { alias: { 'react-compiler-runtime': 'react/compiler-runtime' } },
  // The CLI serves the page from the user's own machine, over loopback: a chunk's size costs no download, so
  // the 500 kB default, set for pages fetched over a network, is the wrong rule here.
  build: {
    chunkSizeWarningLimit: 2048,
    // How long the build took says how loaded the machine is, not whether the page is right: a warning fails the build.
    rolldownOptions: { checks: { bundlerTimings: false, pluginTimings: false } },
  },
})
