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
import { itemsOf, layout, toEdges, toNodes, type AttachmentEdge, type BoxNode, type BranchEdge } from './boxes.ts'
import styles from './canvas.module.css'
import { edgeTypes, nodeTypes } from './kinds.ts'

/** Fit view stops where the smallest text a box writes, 13 px at zoom 1, is 12 px on screen. */
const FLOOR = 12 / 13
const PAD = 40

const set = (id: Id, { x, y }: Point): Op => ({
  type: 'set',
  path: `${id}.at`,
  value: { x: Math.round(x), y: Math.round(y) },
})

const motion = () => (matchMedia('(prefers-reduced-motion: reduce)').matches ? 0 : 180)

function Board() {
  const display = useSync((state) => state.display)
  const rejected = useSync((state) => state.rejected)
  const fresh = useSync((state) => state.fresh)
  const link = useSync((state) => state.link)
  const flow = useReactFlow<BoxNode, BranchEdge | AttachmentEdge>()
  const [nodes, setNodes] = useState<BoxNode[]>([])
  const drawn = useRef(new Map<Id, Point>())
  const where = useRef(new Map<Id, Point>())
  const wrapper = useRef<HTMLElement>(null)
  const edges = useMemo(() => toEdges(display, rejected), [display, rejected])

  useEffect(() => {
    const { at, drawn: remembered } = layout(display, drawn.current)
    drawn.current = remembered
    where.current = at
    setNodes((previous) => toNodes(display, { rejected, fresh, at }, previous))
  }, [display, rejected, fresh])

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

  // A drag commits once, on release, in one request: every box it moved, and every box still unplaced where it is
  // drawn, since the user arranged the canvas they see. Nothing moves on the next load.
  const dropped: OnNodeDrag<BoxNode> = (_event, _node, moved) => {
    const ops = moved.flatMap((node) => {
      const before = where.current.get(node.data.id)
      const at = { x: Math.round(node.position.x), y: Math.round(node.position.y) }
      return before?.x === at.x && before.y === at.y ? [] : [set(node.data.id, at)]
    })
    if (ops.length === 0) return
    const dragged = new Set(moved.map((node) => node.data.id))
    const unplaced = itemsOf(display).flatMap(([id, item]) => {
      const at = where.current.get(id)
      return item.at === null && !dragged.has(id) && at ? [set(id, at)] : []
    })
    void send([...ops, ...unplaced])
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
        nodesDraggable={link !== 'stopped'}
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
