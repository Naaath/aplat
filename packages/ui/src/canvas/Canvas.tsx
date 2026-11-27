// The canvas: React Flow, controlled from the sync, with aplat's keys in place of React Flow's.
import { clearSpot, parseId, projection, type Id, type Op, type Point } from '@aplat/engine'
import {
  Background,
  ReactFlow,
  ReactFlowProvider,
  useReactFlow,
  useViewportStore,
  type NodeChangeset,
  type OnConnectEnd,
  type OnNodeDrag,
} from '@xyflow/react'
import { useEffect, useMemo, useRef, useState, type FocusEvent } from 'react'
import { send, syncState, useSync } from '../sync/page.ts'
import {
  anchorOf,
  FONTS,
  itemsOf,
  layout,
  room,
  toEdges,
  toNodes,
  type AttachmentEdge,
  type BoxNode,
  type BranchEdge,
} from './boxes.ts'
import { measured } from './measure.ts'
import { Menu } from './Menu.tsx'
import { Offscreen } from './Offscreen.tsx'
import { tidy } from './tidy.ts'
import { detailAt, growth, OVERVIEW } from './zoom.ts'
import styles from './canvas.module.css'
import { Confirm } from './Confirm.tsx'
import { Destination } from './Destination.tsx'
import { attach, branchToNew, connectBranch, projected, startEdit, useGestures } from '../commands/gestures.ts'
import { chord, commandFor } from '../commands/table.ts'
import { mountView, view } from '../commands/view.ts'
import { SAID } from '../commands/words.ts'
import { edgeTypes, nodeTypes } from './kinds.ts'
import { isArrow, step } from './navigate.ts'
import { Projection } from './Projection.tsx'
import { WORDS } from './words.ts'

/** Fit stops at the outline, where every branch label still shows and decides (zoom.ts). */
const FLOOR = OVERVIEW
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
  const createdBy = useSync((state) => state.createdBy)
  const warnings = useSync((state) => state.warnings)
  const ranking = useSync((state) => state.ranking)
  const changesNothing = useSync((state) => state.changesNothing)
  const link = useSync((state) => state.link)
  const log = useSync((state) => state.log)
  const said = useGestures((state) => state.said)
  const projecting = useGestures(projected)
  const confirming = useGestures((state) => state.confirming !== null)
  const flow = useReactFlow<BoxNode, BranchEdge | AttachmentEdge>()
  // The level of detail follows the zoom; the words a box keeps grow with it (zoom.ts).
  const zoomed = useViewportStore((state) => state.transform[2])
  const detail = detailAt(zoomed)
  const wide = detail === 'overview'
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
  // The destination, anchored before the first fork from the left.
  const anchor = useMemo(
    () =>
      anchorOf(
        display,
        nodes.map((node) => ({ id: node.data.id, at: node.position, h: node.height ?? 0 })),
        measured,
      ),
    [display, nodes],
  )
  const rootNode = anchor ? nodes.find((node) => node.data.id === anchor.root) : undefined

  // Boxes are sized from their text, so they are laid out once the fonts they are measured in have loaded.
  const [fonts, setFonts] = useState(false)
  useEffect(() => {
    void Promise.all(FONTS.map((font) => document.fonts.load(font))).then(() => setFonts(true))
  }, [])

  useEffect(() => {
    // An item an entry deleted, even one it created again with the same id, is placed anew.
    for (const { patch } of log.slice(laidOut.current))
      for (const { path, from } of patch) {
        const id = path.endsWith('.$item') && from !== null ? parseId(path.split('.')[0] ?? '') : null
        if (id) drawn.current.delete(id)
      }
    laidOut.current = log.length
    if (!fonts) return
    const { at, drawn: remembered } = layout(display, drawn.current, measured)
    drawn.current = remembered
    where.current = at
    setNodes((previous) => {
      const next = toNodes(
        display,
        { rejected, fresh, createdBy, warnings, at, ranking, changesNothing, wide },
        previous,
        measured,
      )
      // The confirmation, drawn over the page, belongs to the walk, and so does a focus a closing dialog let fall.
      const active = document.activeElement
      const walking =
        !active ||
        active === document.body ||
        active.closest('[role="alertdialog"]') ||
        wrapper.current?.contains(active)
      if (!walking) return next
      // While the focus walks the canvas, the order Tab follows holds, so a fork just decided keeps its place and the
      // forks after it stay reachable; a new box goes last. Leaving the canvas sorts again.
      const was = new Map(previous.map((node, index) => [node.id, index]))
      const place = (id: string) => was.get(id) ?? previous.length
      return next.toSorted((a, b) => place(a.id) - place(b.id))
    })
  }, [display, rejected, fresh, createdBy, warnings, ranking, changesNothing, log, fonts, wide])

  // A box opened for writing is read at the detail level: below it a note or a danger folds into a count on its box,
  // and its text could not take the focus. The view first comes close to the box; declared after the layout, so a box
  // just created is already placed.
  const editing = useGestures((state) => state.editing)
  useEffect(() => {
    const at = editing ? where.current.get(editing) : undefined
    const item = editing ? syncState().display.items[editing] : undefined
    if (!at || !item || detailAt(flow.getViewport().zoom) === 'detail') return
    const { w, h } = room(item, measured)
    void flow.setCenter(at.x + w / 2, at.y + h / 2, { zoom: 1, duration: 0 })
  }, [editing, flow])

  // The whole subject when it fits at a legible zoom, else as much as the floor shows from its left; from its top
  // either way, so no empty band sits above it, unless that would hide the first box from the left, where the
  // reading starts.
  const fit = (duration = motion()) => {
    const shown = flow.getNodes()
    const box = wrapper.current
    if (!box || shown.length === 0) return
    const shownBounds = flow.getNodesBounds(shown)
    // The destination before the first fork belongs to what the opening view frames.
    const left = anchor ? Math.min(shownBounds.x, anchor.x) : shownBounds.x
    const top = anchor ? Math.min(shownBounds.y, anchor.y) : shownBounds.y
    const bottom = Math.max(shownBounds.y + shownBounds.height, anchor ? anchor.y + anchor.h : -Infinity)
    const bounds = { x: left, y: top, width: shownBounds.x + shownBounds.width - left, height: bottom - top }
    const [w, h] = [box.clientWidth, box.clientHeight]
    const scale = Math.max(FLOOR, Math.min(1, (w - 2 * PAD) / bounds.width, (h - 2 * PAD) / bounds.height))
    const x = bounds.width * scale <= w - 2 * PAD ? (w - bounds.width * scale) / 2 : PAD
    const first = shown.toSorted((a, b) => a.position.x - b.position.x || a.position.y - b.position.y)[0]
    const middle = (first ? first.position.y + (first.height ?? 0) / 2 : bounds.y) - bounds.y
    const y = middle * scale + PAD > h - PAD ? h / 2 - middle * scale : PAD
    void flow.setViewport({ x: x - bounds.x * scale, y: y - bounds.y * scale, zoom: scale }, { duration })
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

  const focusBox = (id: Id) => element(id)?.focus({ preventScroll: true })

  // A box out of view comes to the middle, at the same zoom. Measured in flow coordinates: when the focus lands, the
  // browser has already scrolled the wrapper to the box, so the box's DOM rect lies.
  const show = (id: Id) => {
    const node = flow.getNode(id)
    const box = wrapper.current
    if (!node || !box) return
    const { x, y, zoom } = flow.getViewport()
    const [width, height] = [node.width ?? 0, node.height ?? 0]
    const [left, top] = [node.position.x * zoom + x, node.position.y * zoom + y]
    if (left >= 0 && top >= 0 && left + width * zoom <= box.clientWidth && top + height * zoom <= box.clientHeight)
      return
    void flow.setCenter(node.position.x + width / 2, node.position.y + height / 2, { zoom, duration: motion() })
  }

  // What a drawn box keeps clear around it (boxes.ts).
  const roomOf = (id: Id) => {
    const item = display.items[id]
    return item ? room(item, measured) : { w: 0, h: 0 }
  }

  // The box as the canvas draws it, which tidy lays out.
  const drawnSize = (id: Id) => {
    const node = flow.getNode(id)
    return { w: node?.width ?? 0, h: node?.height ?? 0 }
  }
  const tidied = async () => {
    const ops = [...tidy(display, drawnSize)].flatMap(([id, at]) => {
      const was = where.current.get(id)
      return was?.x === at.x && was.y === at.y ? [] : [set(id, at)]
    })
    if (ops.length === 0 || !(await send(ops))) return
    useGestures.setState({ said: SAID.tidied(ops.length) })
    // Framed as the canvas now draws it: this render's `fit` still holds the destination where it stood before.
    requestAnimationFrame(() => view.fit())
  }

  useEffect(() => {
    mountView({
      reach: focusBox,
      show: (ids) =>
        requestAnimationFrame(() => {
          const id = ids.find((one) => element(one))
          if (id) focusBox(id)
        }),
      fit: () => fit(),
      fitSelection: () => {
        const chosen = flow.getNodes().filter((node) => node.selected)
        if (chosen.length === 0) fit()
        else void flow.fitView({ nodes: chosen, maxZoom: 1.5, padding: 0.3, duration: motion() })
      },
      deselect: () => setNodes((all) => all.map((node) => ({ ...node, selected: false }))),
      center: () => {
        const box = wrapper.current?.getBoundingClientRect()
        const at = flow.screenToFlowPosition({
          x: (box?.left ?? 0) + (box?.width ?? 0) / 2,
          y: (box?.top ?? 0) + (box?.height ?? 0) / 2,
        })
        return { x: Math.round(at.x), y: Math.round(at.y) }
      },
      // A frame keeps clear of frames, any other box of the boxes a frame may hold.
      clear: (at, item) => {
        const frame = item.kind === 'frame'
        const others = [...where.current].filter(([id]) => (display.items[id]?.kind === 'frame') === frame)
        return clearSpot(new Map(others), roomOf, at, room(item, measured))
      },
      selected: () => flow.getNodes().find((node) => node.selected)?.data.id ?? null,
      tidy: () => void tidied(),
      toCanvas: (x, y) => {
        const at = flow.screenToFlowPosition({ x, y })
        return { x: Math.round(at.x), y: Math.round(at.y) }
      },
    })
  })

  // A box reached with Tab is selected, as a click selects it: the keys act on it and its Reopen shows. A focus
  // anywhere in a box out of view brings it into view, since `disableKeyboardA11y` also turns off React Flow's own.
  const focused = (event: FocusEvent) => {
    const target = event.target instanceof Element ? event.target.closest('.react-flow__node') : null
    const id = target ? parseId(target.getAttribute('data-id') ?? '') : null
    if (!id) return
    if (target === event.target) setNodes((all) => all.map((node) => ({ ...node, selected: node.id === id })))
    show(id)
  }

  // The focus leaving the canvas sorts the boxes again in the order of the ranking.
  const blurred = (event: FocusEvent) => {
    if (event.relatedTarget instanceof Node && wrapper.current?.contains(event.relatedTarget)) return
    setNodes((all) =>
      toNodes(
        display,
        { rejected, fresh, createdBy, warnings, at: where.current, ranking, changesNothing, wide },
        all,
        measured,
      ),
    )
  }

  // Each key press runs its command from the table; the arrow keys walk the branches from the box with the focus.
  const keys = (event: globalThis.KeyboardEvent) => {
    const at =
      event.target instanceof Element ? event.target.closest('.react-flow__node')?.getAttribute('data-id') : null
    const id = at ? parseId(at) : null
    const target = { box: id, self: event.target instanceof Element && event.target.matches('.react-flow__node') }
    const command = commandFor(chord(event), target)
    if (command) {
      event.preventDefault()
      command.run(target)
      return
    }
    if (!id || !isArrow(event.key)) return
    event.preventDefault()
    const next = step(syncState().display, id, event.key, cameFrom.current.get(id))
    if (!next) return
    if (next.through) cameFrom.current.set(next.to, next.through)
    focusBox(next.to)
  }

  // The keys work wherever the page has the focus, a button clicked outside a box or the page itself, unless the user
  // is typing or a menu or a dialog is open.
  const pressed = useRef(keys)
  useEffect(() => {
    pressed.current = keys
  })
  useEffect(() => {
    const press = (event: globalThis.KeyboardEvent) => {
      const target = event.target instanceof HTMLElement ? event.target : null
      if (event.defaultPrevented || target?.isContentEditable || target?.closest('input, textarea, select')) return
      // While a menu or a dialog is open, it takes the keys alone, Escape included, wherever the focus went.
      if (document.querySelector('[role="menu"], [role="dialog"], [role="alertdialog"]')) return
      pressed.current(event)
    }
    document.addEventListener('keydown', press)
    return () => document.removeEventListener('keydown', press)
  }, [])

  // A wire drawn from a branch or a note ends on a box, on its handle or anywhere over it: the branch leads there, the
  // note hangs there. A branch dropped on nothing gets a new outcome where it was dropped.
  const wired: OnConnectEnd = (event, state) => {
    const from = state.fromNode ? parseId(state.fromNode.id) : null
    if (!from) return
    const point = 'clientX' in event ? event : event.changedTouches[0]
    if (!point) return
    const under = document.elementFromPoint(point.clientX, point.clientY)?.closest('.react-flow__node')
    const to =
      (state.isValid && state.toNode ? parseId(state.toNode.id) : null) ?? parseId(under?.getAttribute('data-id') ?? '')
    const branch = state.fromHandle?.id === 'b0' ? 0 : state.fromHandle?.id === 'b1' ? 1 : null
    if (to === from) return
    if (branch === null) {
      if (to) attach(from, to)
      return
    }
    const kind = to ? display.items[to]?.kind : undefined
    if (to && (kind === 'fork' || kind === 'outcome')) connectBranch(from, branch, to)
    else if (!to) branchToNew(from, branch, flow.screenToFlowPosition({ x: point.clientX, y: point.clientY }))
  }

  // A drag commits once, on release, in one request: every box it moved, and every box still unplaced where it is
  // drawn, since the user arranged the canvas they see. Nothing moves on the next load.
  // A frame carries what it holds: the forks and outcomes wholly inside it when its drag starts, with their notes and
  // dangers, follow it and land with it.
  const carried = useRef(new Map<string, { from: Point; frame: Point }>())
  const lifted: OnNodeDrag<BoxNode> = (_event, _node, moving) => {
    carried.current = new Map()
    for (const frame of moving.filter((node) => node.type === 'frame')) {
      const [x, y, w, h] = [frame.position.x, frame.position.y, frame.width ?? 0, frame.height ?? 0]
      const held = flow.getNodes().filter((node) => node.type === 'fork' || node.type === 'outcome')
      for (const node of held) {
        const [nw, nh] = [node.width ?? 0, node.height ?? 0]
        const inside = node.position.x >= x && node.position.y >= y
        if (inside && node.position.x + nw <= x + w && node.position.y + nh <= y + h)
          carried.current.set(node.id, { from: node.position, frame: frame.position })
      }
      // A note or a danger goes where its box goes, inside the frame or not.
      for (const node of flow.getNodes()) {
        const item = display.items[node.data.id]
        const on = item?.kind === 'note' || item?.kind === 'danger' ? item.on : null
        if (on && carried.current.has(on)) carried.current.set(node.id, { from: node.position, frame: frame.position })
      }
    }
  }
  const carry: OnNodeDrag<BoxNode> = (_event, _node, moving) => {
    if (carried.current.size === 0) return
    const frame = moving.find((node) => node.type === 'frame')
    if (!frame) return
    setNodes((all) =>
      all.map((node) => {
        const held = carried.current.get(node.id)
        if (!held) return node
        const [dx, dy] = [frame.position.x - held.frame.x, frame.position.y - held.frame.y]
        return { ...node, position: { x: held.from.x + dx, y: held.from.y + dy } }
      }),
    )
  }

  const dropped: OnNodeDrag<BoxNode> = (_event, _node, dragged) => {
    const held = flow.getNodes().filter((node) => carried.current.has(node.id))
    carried.current = new Map()
    const moved = [...dragged, ...held.filter((node) => !dragged.some((one) => one.id === node.id))]
    const ops = moved.flatMap((node) => {
      const before = where.current.get(node.data.id)
      const at = { x: Math.round(node.position.x), y: Math.round(node.position.y) }
      return before?.x === at.x && before.y === at.y ? [] : [set(node.data.id, at)]
    })
    if (ops.length === 0) return
    const placed = new Set(moved.map((node) => node.data.id))
    const unplaced = itemsOf(display).flatMap(([id, item]) => {
      const at = where.current.get(id)
      return item.at === null && !placed.has(id) && at ? [set(id, at)] : []
    })
    void send([...ops, ...unplaced])
  }

  // The selection, for the panels beside the canvas.
  const chosen = nodes.find((node) => node.selected)?.data.id ?? null
  useEffect(() => useGestures.setState({ selected: chosen }), [chosen])

  const empty = link !== 'connecting' && nodes.length === 0
  return (
    <Menu select={(id) => setNodes((all) => all.map((node) => ({ ...node, selected: node.id === id })))}>
      <main
        ref={wrapper}
        className={`${styles.canvas} ${framed ? '' : styles.unframed}`}
        data-detail={detail}
        style={{ '--grow': growth(zoomed) }}
        aria-label={WORDS.canvas}
        tabIndex={-1}
        onFocus={focused}
        onBlur={blurred}
      >
        <ReactFlow<BoxNode, BranchEdge | AttachmentEdge>
          nodes={boxes}
          edges={edges}
          nodeTypes={nodeTypes}
          edgeTypes={edgeTypes}
          onNodesChange={(changes: NodeChangeset<BoxNode>) => setNodes((all) => changes.applyTo(all))}
          onNodeDragStart={lifted}
          onNodeDrag={carry}
          onNodeDragStop={dropped}
          onNodeDoubleClick={(_event, node) => startEdit(node.data.id)}
          nodesDraggable={link !== 'stopped'}
          onPaneClick={() => wrapper.current?.focus({ preventScroll: true })}
          disableKeyboardA11y
          nodesConnectable={link !== 'stopped'}
          onConnectEnd={wired}
          edgesFocusable={false}
          deleteKeyCode={null}
          zoomOnDoubleClick={false}
          minZoom={0.2}
          maxZoom={2}
          proOptions={{ hideAttribution: true }}
          zIndexMode="manual"
        >
          {anchor && rootNode && (
            <Destination
              anchor={anchor}
              text={display.framing.destination.trim()}
              to={{ x: rootNode.position.x, y: rootNode.position.y + (rootNode.height ?? 0) / 2 }}
            />
          )}
          <Background color="var(--grid)" bgColor="var(--canvas)" gap={16} size={1.2} />
        </ReactFlow>
        {empty && (
          <div className={styles.empty}>
            <p>{WORDS.laying}</p>
            {display.framing.destination && <p className={styles.destination}>{display.framing.destination}</p>}
          </div>
        )}
        {framed && !confirming && <Offscreen nodes={nodes} reach={focusBox} />}
        <Projection falls={falls} />
        <Confirm settled={focusBox} />
        <div className="visually-hidden" role="status" aria-live="polite">
          {said}
        </div>
      </main>
    </Menu>
  )
}

export function Canvas() {
  return (
    <ReactFlowProvider>
      <Board />
    </ReactFlowProvider>
  )
}
