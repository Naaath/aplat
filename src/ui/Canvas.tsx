import { Background, ReactFlow } from '@xyflow/react'

// The skeleton: an empty canvas. The engine and the subject file format will fill it.
export function Canvas() {
  return (
    <main style={{ height: '100vh' }} aria-label="Canvas">
      <ReactFlow nodes={[]} edges={[]} fitView>
        <Background />
      </ReactFlow>
    </main>
  )
}
