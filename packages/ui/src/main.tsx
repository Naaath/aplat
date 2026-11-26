import '@fontsource/atkinson-hyperlegible/400.css'
import '@fontsource/atkinson-hyperlegible/400-italic.css'
import '@fontsource/atkinson-hyperlegible/700.css'
import '@fontsource/jetbrains-mono/700.css'
import '@xyflow/react/dist/base.css'
import './app/tokens.css'
import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { App } from './app/App.tsx'
import { start } from './sync/page.ts'

const root = document.getElementById('app')
if (!root) throw new Error('index.html must contain an #app element')

void start()
createRoot(root).render(
  <StrictMode>
    <App />
  </StrictMode>,
)
