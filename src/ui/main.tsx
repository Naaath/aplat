import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { Canvas } from './Canvas.tsx'
import '@xyflow/react/dist/style.css'

const root = document.getElementById('app')
if (!root) throw new Error('index.html must contain an #app element')

createRoot(root).render(
  <StrictMode>
    <Canvas />
  </StrictMode>,
)
