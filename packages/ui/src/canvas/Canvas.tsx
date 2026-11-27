// The canvas: React Flow, controlled from the sync, with aplat's keys in place of React Flow's.
import { parseId, projection, type Id, type Op, type Point } from '@aplat/engine'
import {
  Background,
  ReactFlow,
  ReactFlowProvider,
  useReactFlow,
  type NodeChangeset,
  type OnNodeDrag,
} from '@xyflow/react'
import { useEffect, useMemo, useRef, useState, type FocusEvent, type KeyboardEvent } from 'react'
import { send, syncState, useSync } from '../sync/page.ts'
import { itemsOf, layout, toEdges, toNodes, type AttachmentEdge, type BoxNode, type BranchEdge } from './boxes.ts'
import styles from './canvas.module.css'
import { Confirm } from './Confirm.tsx'
import { cancel, decide, useGestures } from './gestures.ts'
import { edgeTypes, nodeTypes } from './kinds.ts'
import { isArrow, step } from './navigate.ts'
import { Projection } from './Projection.tsx'
import { Verdict } from './Verdict.tsx'

/** Fit view stops where the smallest text a box writes, 13 px at zoom 1, is 12 px on screen. */
const FLOOR = 12 / 13
const PAD = 40

const set = (id: Id, { x, y }: Point): Op => ({
  type: 'set',
  path: `${id}.at`,
  value: { x: Math.round(x), y: Math.round(y) },
})

/** Moves the canvas to a box and selects it, from outside the canvas; the mounted board answers it. */
let reach: (id: Id) => void = () => {}
export const goTo = (id: Id) => reach(id)

const motion = () => (matchMedia('(prefers-reduced-motion: reduce)').matches ? 0 : 180)

function Board() {
  const display = useSync((state) => state.display)
  const rejected = useSync((state) => state.rejected)
  const fresh = useSync((state) => state.fresh)
  const createdBy = useSync((state) => state.createdBy)
  const warnings = useSync((state) => state.warnings)
  const ranking = useSync((state) => state.ranking)
  const changesNothing = useSync((state) => state.changesNothing)
  const link = useSync((state) => state.link)
  const log = useSync((state) => state.log)
  const said = useGestures((state) => state.said)
  const projecting = useGestures((state) => state.projecting)
  const flow = useReactFlow<BoxNode, BranchEdge | AttachmentEdge>()
  const [nodes, setNodes] = useState<BoxNode[]>([])
  const drawn = useRef(new Map<Id, Point>())
  const laidOut = useRef(0)
  const where = useRef(new Map<Id, Point>())
  const cameFrom = useRef(new Map<Id, Id>())
  const wrapper = useRef<HTMLElement>(null)
  // What the branch under the pointer or the focus would reject recedes, with the wires in and out of it.
  const falls = useMemo(
    () => (projecting ? projection(display, projecting.fork, projecting.branch) : new Set<Id>()),
    [display, projecting],
  )
  const edges = useMemo(() => {
    const ghosts: ReadonlySet<string> = falls
    const all = toEdges(display, rejected)
    for (const edge of all) if (ghosts.has(edge.source) || ghosts.has(edge.target)) edge.className = styles.ghost
    return all
  }, [display, rejected, falls])
  const boxes = useMemo(
    () => nodes.map((node) => (falls.has(node.data.id) ? { ...node, className: styles.ghost } : node)),
    [nodes, falls],
  )

  useEffect(() => {
    // An item an entry deleted, even one it created again with the same id, is placed anew.
    for (const { patch } of log.slice(laidOut.current))
      for (const { path, from } of patch) {
        const id = path.endsWith('.$item') && from !== null ? parseId(path.split('.')[0] ?? '') : null
        if (id) drawn.current.delete(id)
      }
    laidOut.current = log.length
    const { at, drawn: remembered } = layout(display, drawn.current)
    drawn.current = remembered
    where.current = at
    setNodes((previous) =>
      toNodes(display, { rejected, fresh, createdBy, warnings, at, ranking, changesNothing }, previous),
    )
  }, [display, rejected, fresh, createdBy, warnings, ranking, changesNothing, log])

  // The whole subject when it fits at a legible zoom; else its top, from the left, at the floor.
  const fit = (duration = motion()) => {
    const shown = flow.getNodes()
    const box = wrapper.current
    if (!box || shown.length === 0) return
    const bounds = flow.getNodesBounds(shown)
    const [w, h] = [box.clientWidth, box.clientHeight]
    const zoom = Math.min(1, (w - 2 * PAD) / bounds.width, (h - 2 * PAD) / bounds.height)
    if (zoom >= FLOOR) {
      const x = (w - bounds.width * zoom) / 2 - bounds.x * zoom
      void flow.setViewport({ x, y: (h - bounds.height * zoom) / 2 - bounds.y * zoom, zoom }, { duration })
      return
    }
    const top = shown.toSorted((a, b) => a.position.x - b.position.x || a.position.y - b.position.y)[0]
    const middle = top ? top.position.y + (top.height ?? 0) / 2 : bounds.y
    void flow.setViewport({ x: PAD - bounds.x * FLOOR, y: h / 2 - middle * FLOOR, zoom: FLOOR }, { duration })
  }

  // The first boxes show already framed, so none moves under a pointer on its way to it. After that only the user
  // moves the view.
  const framing = useRef(false)
  const [framed, setFramed] = useState(false)
  useEffect(() => {
    if (framing.current || nodes.length === 0) return
    framing.current = true
    requestAnimationFrame(() => {
      fit(0)
      setFramed(true)
    })
  })

  const element = (id: Id) => wrapper.current?.querySelector<HTMLElement>(`.react-flow__node[data-id="${id}"]`)

  const focusBox = (id: Id) => {
    const target = element(id)
    if (!target || !wrapper.current) return
    target.focus({ preventScroll: true })
    setNodes((all) => all.map((node) => ({ ...node, selected: node.id === id })))
    const seen = wrapper.current.getBoundingClientRect()
    const box = target.getBoundingClientRect()
    if (box.left < seen.left || box.right > seen.right || box.top < seen.top || box.bottom > seen.bottom) {
      const node = flow.getNode(id)
      if (node) {
        const x = node.position.x + (node.width ?? 0) / 2
        void flow.setCenter(x, node.position.y + (node.height ?? 0) / 2, { zoom: flow.getZoom(), duration: motion() })
      }
    }
  }

  useEffect(() => {
    reach = focusBox
  })

  // A box reached with Tab is selected, as a click selects it: the keys act on it and its Reopen shows.
  const focused = (event: FocusEvent) => {
    const target = event.target instanceof Element && event.target.matches('.react-flow__node') ? event.target : null
    const id = target ? parseId(target.getAttribute('data-id') ?? '') : null
    if (id) setNodes((all) => all.map((node) => ({ ...node, selected: node.id === id })))
  }

  const keys = (event: KeyboardEvent) => {
    if (event.shiftKey && (event.code === 'Digit1' || event.code === 'Digit2')) {
      event.preventDefault()
      const chosen = flow.getNodes().filter((node) => node.selected)
      if (event.code === 'Digit1' || chosen.length === 0) fit()
      else void flow.fitView({ nodes: chosen, maxZoom: 1.5, padding: 0.3, duration: motion() })
      return
    }
    if (event.key === 'Escape') {
      const { confirming } = useGestures.getState()
      if (confirming) {
        cancel()
        focusBox(confirming.fork)
      } else setNodes((all) => all.map((node) => ({ ...node, selected: false })))
      return
    }
    const at =
      event.target instanceof Element ? event.target.closest('.react-flow__node')?.getAttribute('data-id') : null
    const id = at ? parseId(at) : null
    if (!id) return
    if (event.key === '1' || event.key === '2') {
      event.preventDefault()
      decide(id, event.key === '1' ? 0 : 1)
    } else if (isArrow(event.key)) {
      event.preventDefault()
      const next = step(syncState().display, id, event.key, cameFrom.current.get(id))
      if (!next) return
      if (next.through) cameFrom.current.set(next.to, next.through)
      focusBox(next.to)
    }
  }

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
    <main
      ref={wrapper}
      className={`${styles.canvas} ${framed ? '' : styles.unframed}`}
      aria-label="Canvas"
      tabIndex={-1}
      onKeyDown={keys}
      onFocus={focused}
    >
      <ReactFlow<BoxNode, BranchEdge | AttachmentEdge>
        nodes={boxes}
        edges={edges}
        nodeTypes={nodeTypes}
        edgeTypes={edgeTypes}
        onNodesChange={(changes: NodeChangeset<BoxNode>) => setNodes((all) => changes.applyTo(all))}
        onNodeDragStop={dropped}
        nodesDraggable={link !== 'stopped'}
        onPaneClick={() => wrapper.current?.focus({ preventScroll: true })}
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
      <Projection falls={falls} />
      <Verdict />
      <Confirm settled={focusBox} />
      <div className="visually-hidden" role="status" aria-live="polite">
        {said}
      </div>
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
