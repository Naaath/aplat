// The canvas: React Flow, controlled from the sync, its arrow keys off so a key press never moves a box.
import type { Id, Op, Point } from '@aplat/engine'
import {
  Background,
  ReactFlow,
  ReactFlowProvider,
  useReactFlow,
  type NodeChangeset,
  type OnNodeDrag,
} from '@xyflow/react'
import { useEffect, useMemo, useRef, useState } from 'react'
import { send, useSync } from '../sync/page.ts'
import { layout, toEdges, toNodes, type AttachmentEdge, type BoxNode, type BranchEdge } from './boxes.ts'
import styles from './canvas.module.css'
import { edgeTypes, nodeTypes } from './kinds.ts'

/** Fit view stops where fork text, 14 px at zoom 1, is about 12 px on screen. */
const FLOOR = 12 / 14
const PAD = 40

const motion = () => (matchMedia('(prefers-reduced-motion: reduce)').matches ? 0 : 180)

function Board() {
  const display = useSync((state) => state.display)
  const live = useSync((state) => state.live)
  const fresh = useSync((state) => state.fresh)
  const link = useSync((state) => state.link)
  const flow = useReactFlow<BoxNode, BranchEdge | AttachmentEdge>()
  const [nodes, setNodes] = useState<BoxNode[]>([])
  const drawn = useRef(new Map<Id, Point>())
  const wrapper = useRef<HTMLElement>(null)
  const edges = useMemo(() => toEdges(display, live), [display, live])

  useEffect(() => {
    drawn.current = layout(display, drawn.current)
    const at = drawn.current
    setNodes((previous) => toNodes(display, { live, fresh, at }, previous))
  }, [display, live, fresh])

  // The whole subject when it fits at a legible zoom; else its top, from the left, at the floor.
  const fit = () => {
    const shown = flow.getNodes()
    const box = wrapper.current
    if (!box || shown.length === 0) return
    const bounds = flow.getNodesBounds(shown)
    const [w, h] = [box.clientWidth, box.clientHeight]
    const zoom = Math.min(1, (w - 2 * PAD) / bounds.width, (h - 2 * PAD) / bounds.height)
    if (zoom >= FLOOR) {
      const x = (w - bounds.width * zoom) / 2 - bounds.x * zoom
      void flow.setViewport({ x, y: (h - bounds.height * zoom) / 2 - bounds.y * zoom, zoom }, { duration: motion() })
      return
    }
    const top = shown.toSorted((a, b) => a.position.x - b.position.x || a.position.y - b.position.y)[0]
    const middle = top ? top.position.y + (top.height ?? 0) / 2 : bounds.y
    void flow.setViewport({ x: PAD - bounds.x * FLOOR, y: h / 2 - middle * FLOOR, zoom: FLOOR }, { duration: motion() })
  }

  // The first boxes are framed once; after that only the user moves the view.
  const framed = useRef(false)
  useEffect(() => {
    if (framed.current || nodes.length === 0) return
    framed.current = true
    requestAnimationFrame(fit)
  })

  // A drag commits once, on release: one request for every box it moved.
  const dropped: OnNodeDrag<BoxNode> = (_event, _node, moved) => {
    const ops = moved.flatMap((node): Op[] => {
      const before = drawn.current.get(node.data.id)
      const at = { x: Math.round(node.position.x), y: Math.round(node.position.y) }
      return before?.x === at.x && before.y === at.y ? [] : [{ type: 'set', path: `${node.data.id}.at`, value: at }]
    })
    if (ops.length > 0) send(ops)
  }

  const empty = link !== 'connecting' && nodes.length === 0
  return (
    <main ref={wrapper} className={styles.canvas} aria-label="Canvas">
      <ReactFlow<BoxNode, BranchEdge | AttachmentEdge>
        nodes={nodes}
        edges={edges}
        nodeTypes={nodeTypes}
        edgeTypes={edgeTypes}
        onNodesChange={(changes: NodeChangeset<BoxNode>) => setNodes((all) => changes.applyTo(all))}
        onNodeDragStop={dropped}
        disableKeyboardA11y
        nodesConnectable={false}
        edgesFocusable={false}
        deleteKeyCode={null}
        zoomOnDoubleClick={false}
        minZoom={0.2}
        maxZoom={2}
        proOptions={{ hideAttribution: true }}
        zIndexMode="manual"
      >
        <Background color="var(--grid)" bgColor="var(--canvas)" gap={16} size={1.2} />
      </ReactFlow>
      {empty && (
        <div className={styles.empty}>
          <p>The agent is laying out this subject.</p>
          {display.framing.destination && <p className={styles.destination}>{display.framing.destination}</p>}
        </div>
      )}
    </main>
  )
}

export function Canvas() {
  return (
    <ReactFlowProvider>
      <Board />
    </ReactFlowProvider>
  )
}
