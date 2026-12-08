// The canvas: React Flow, controlled from the sync, with aplat's keys in place of React Flow's.
import { parseId, projection, type Id, type Op, type Point } from '@aplat/engine'
import {
  Background,
  ReactFlow,
  ReactFlowProvider,
  SelectionMode,
  useReactFlow,
  useViewportStore,
  type NodeChangeset,
  type OnConnectEnd,
  type OnNodeDrag,
} from '@xyflow/react'
import { useEffect, useMemo, useRef, useState, type FocusEvent, type MouseEvent, type PointerEvent } from 'react'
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
import { detailAt, growth, OUTLINE, OVERVIEW } from './zoom.ts'
import styles from './canvas.module.css'
import { Confirm } from './Confirm.tsx'
import { Destination } from './Destination.tsx'
import {
  branchToNew,
  connectBranch,
  createBox,
  linkBoxes,
  pickTool,
  projected,
  selectedBox,
  startEdit,
  useGestures,
} from '../commands/gestures.ts'
import { chord, commandFor } from '../commands/table.ts'
import { mountView, view } from '../commands/view.ts'
import { HINT, SAID } from '../commands/words.ts'
import { edgeTypes, nodeTypes } from './kinds.ts'
import { isArrow, step } from './navigate.ts'
import { Projection } from './Projection.tsx'
import { WORDS } from './words.ts'

/** Fit stops at the outline, where every branch label still shows and decides (zoom.ts). */
const FLOOR = OVERVIEW
const PAD = 40
/** What the toolbar takes of the canvas's bottom: the view is framed above it. */
const TOOLBAR = 60
/** Near enough to read a box the user goes to, a note or a danger included. */
const NEAR = OUTLINE
/** The middle button moves the view; so does Space held with the left one, and the wheel. */
const MIDDLE = [1]
const SNAP: [number, number] = [8, 8]
/** How far, in px, the pointer may stray in a click. */
const STILL = 2

const set = (id: Id, { x, y }: Point): Op => ({
  type: 'set',
  path: `${id}.at`,
  value: { x: Math.round(x), y: Math.round(y) },
})

/** The grid boxes land on, moved or placed by hand. */
const GRID = 8
const onGrid = ({ x, y }: Point): Point => ({ x: Math.round(x / GRID) * GRID, y: Math.round(y / GRID) * GRID })

/** How far an arrow key moves what is selected, and with Shift. */
const NUDGE = { ArrowRight: [1, 0], ArrowLeft: [-1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] } as const
const FAR = 5

/** The box under a point of the screen, if one is. */
const boxUnder = (x: number, y: number): Id | null =>
  parseId(document.elementFromPoint(x, y)?.closest('.react-flow__node')?.getAttribute('data-id') ?? '')

const onCanvas = ({ target }: { target: EventTarget }) =>
  target instanceof Element && target.closest('.react-flow') !== null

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
  const tool = useGestures((state) => state.tool)
  const hiding = useGestures((state) => state.hiding)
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
    const gone: ReadonlySet<string> = hiding ? rejected : new Set<string>()
    for (const edge of all) {
      if (ghosts.has(edge.source) || ghosts.has(edge.target)) edge.className = styles.ghost
      edge.hidden = gone.has(edge.source) || gone.has(edge.target)
    }
    return all
  }, [display, rejected, falls, hiding])
  const boxes = useMemo(
    () =>
      nodes.map((node) => {
        const ghost = falls.has(node.data.id)
        const hidden = hiding && rejected.has(node.data.id)
        return ghost || hidden ? { ...node, hidden, className: ghost ? styles.ghost : undefined } : node
      }),
    [nodes, falls, hiding, rejected],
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
    const [w, h] = [box.clientWidth, box.clientHeight - TOOLBAR]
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

  const select = (ids: readonly Id[]) => {
    const chosen: ReadonlySet<string> = new Set(ids)
    setNodes((all) => all.map((node) => ({ ...node, selected: chosen.has(node.id) })))
  }

  // The lasso takes boxes, never the frames around them.
  const lassoing = useRef(false)
  const lassoed = (next: BoxNode[], before: readonly BoxNode[]) => {
    if (!lassoing.current) return next
    const was = new Map(before.map((node) => [node.id, node.selected]))
    return next.map((node) => (node.type === 'frame' ? { ...node, selected: was.get(node.id) } : node))
  }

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
      select,
      selectAll: () => select(flow.getNodes().flatMap((node) => (node.type === 'frame' ? [] : [node.data.id]))),
      goTo: (id) => {
        const node = flow.getNode(id)
        if (!node) return
        select([id])
        focusBox(id)
        const { x, y } = node.position
        const zoom = Math.max(flow.getViewport().zoom, NEAR)
        void flow.setCenter(x + (node.width ?? 0) / 2, y + (node.height ?? 0) / 2, { zoom, duration: motion() })
      },
      center: () => {
        const box = wrapper.current?.getBoundingClientRect()
        const at = flow.screenToFlowPosition({
          x: (box?.left ?? 0) + (box?.width ?? 0) / 2,
          y: (box?.top ?? 0) + (box?.height ?? 0) / 2,
        })
        return { x: Math.round(at.x), y: Math.round(at.y) }
      },
      at: (id) => where.current.get(id) ?? null,
      around: (ids) => {
        const held: ReadonlySet<string> = new Set(ids)
        const inside = flow.getNodes().filter((node) => {
          const item = display.items[node.data.id]
          if (!item || item.kind === 'frame') return false
          return held.has(node.id) || ('on' in item && item.on !== null && held.has(item.on))
        })
        if (inside.length === 0) return null
        const { x, y, width, height } = flow.getNodesBounds(inside)
        const at = { x: Math.round(x) - 24, y: Math.round(y) - 24 }
        return { at, size: { w: Math.round(width) + 48, h: Math.round(height) + 48 } }
      },
      nudge: (ids, by) =>
        void send(
          ids.flatMap((id) => {
            const at = where.current.get(id)
            return at ? [set(id, { x: at.x + by.x, y: at.y + by.y })] : []
          }),
        ),
      tidy: () => void tidied(),
      toCanvas: (x, y) => {
        const at = flow.screenToFlowPosition({ x, y })
        return { x: Math.round(at.x), y: Math.round(at.y) }
      },
    })
  })

  // A box reached with Tab is selected, as a click selects it: the keys act on it and its Reopen shows. A focus
  // anywhere in a box out of view brings it into view, since `disableKeyboardA11y` also turns off React Flow's own.
  // Under the pointer, React Flow selects: one box, one more with Shift, or the lasso's.
  const pointing = useRef(false)
  const pressedAt = useRef<Point>({ x: 0, y: 0 })
  const focused = (event: FocusEvent) => {
    const target = event.target instanceof Element ? event.target.closest('.react-flow__node') : null
    const id = target ? parseId(target.getAttribute('data-id') ?? '') : null
    if (!id || pointing.current) return
    if (target === event.target) select([id])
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
    const { selection } = useGestures.getState()
    const id = at ? parseId(at) : selectedBox(useGestures.getState())
    const onButton = event.target instanceof Element && event.target.closest('button, a, [role="tab"]') !== null
    const target = { box: id, self: !onButton }
    const command = commandFor(chord(event), target)
    if (command) {
      event.preventDefault()
      command.run(target)
      return
    }
    // From a fork, Tab goes to the next one to decide, from a decided one to the first; after the last (or from a
    // world / changes-nothing fork) it goes on as any Tab does, so it never traps the focus.
    const item = id ? display.items[id] : undefined
    if (
      event.key === 'Tab' &&
      !event.shiftKey &&
      id &&
      target.self &&
      item?.kind === 'fork' &&
      item.decidedBy === 'user'
    ) {
      const index = ranking.findIndex((one) => one.fork === id)
      const next = index >= 0 ? ranking[index + 1] : item.chosen !== null ? ranking[0] : undefined
      if (!next) return
      event.preventDefault()
      view.goTo(next.fork)
      return
    }
    if (!isArrow(event.key) || onButton) return
    // The arrows move what is selected; with Alt, they walk the branches from the box with the focus.
    if (!event.altKey) {
      if (selection.length === 0 || link === 'stopped') return
      event.preventDefault()
      const [dx, dy] = NUDGE[event.key]
      const by = event.shiftKey ? GRID * FAR : GRID
      view.nudge(selection, { x: dx * by, y: dy * by })
      return
    }
    if (!id) return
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
      if (document.querySelector('[role="menu"], dialog[open], [role="alertdialog"]')) return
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
      if (to) linkBoxes(from, to)
      return
    }
    const kind = to ? display.items[to]?.kind : undefined
    if (to && (kind === 'fork' || kind === 'outcome')) connectBranch(from, branch, to)
    else if (!to) branchToNew(from, branch, onGrid(flow.screenToFlowPosition({ x: point.clientX, y: point.clientY })))
  }

  // With a tool other than Select, the left button acts for the tool and for nothing else: React Flow neither moves a
  // box nor draws a lasso, and no label under the pointer decides. The middle button and the wheel still move the view.
  const armed = tool !== 'select' && link !== 'stopped'
  const [wire, setWire] = useState<{ from: Id; x1: number; y1: number; x2: number; y2: number } | null>(null)
  const mute = (event: MouseEvent) => {
    if (!armed || event.button !== 0 || !onCanvas(event)) return
    event.stopPropagation()
    event.preventDefault()
  }
  const pressedTool = (event: PointerEvent) => {
    pointing.current = true
    pressedAt.current = { x: event.clientX, y: event.clientY }
    if (!armed || event.button !== 0 || !onCanvas(event)) return
    event.stopPropagation()
    event.preventDefault()
    const under = boxUnder(event.clientX, event.clientY)
    if (tool === 'link') {
      if (!under) return
      const { clientX: x, clientY: y } = event
      setWire({ from: under, x1: x, y1: y, x2: x, y2: y })
      const move = (next: globalThis.PointerEvent) =>
        setWire((now) => now && { ...now, x2: next.clientX, y2: next.clientY })
      const drop = (next: globalThis.PointerEvent) => {
        document.removeEventListener('pointermove', move)
        setWire(null)
        const to = boxUnder(next.clientX, next.clientY)
        if (to) linkBoxes(under, to)
        pickTool('select')
      }
      document.addEventListener('pointermove', move)
      document.addEventListener('pointerup', drop, { once: true })
      return
    }
    const host = under ? display.items[under] : undefined
    const on = host && host.kind !== 'frame' && (tool === 'note' || tool === 'danger') ? under : null
    const at = onGrid(flow.screenToFlowPosition({ x: event.clientX, y: event.clientY }))
    createBox(tool, on, at)
  }
  useEffect(() => {
    const released = () => {
      pointing.current = false
    }
    document.addEventListener('pointerup', released)
    document.addEventListener('pointercancel', released)
    return () => {
      document.removeEventListener('pointerup', released)
      document.removeEventListener('pointercancel', released)
    }
  }, [])

  // Two clicks on nothing create an outcome there.
  const doubled = (event: MouseEvent) => {
    const bare = event.target instanceof Element && event.target.matches('.react-flow__pane')
    if (!bare || armed || link === 'stopped') return
    createBox('outcome', null, onGrid(flow.screenToFlowPosition({ x: event.clientX, y: event.clientY })))
  }

  // A drag commits once, on release, in one request: every box it moved, and every box still unplaced where it is
  // drawn, since the user arranged the canvas they see. Nothing moves on the next load.
  // What moves carries what belongs to it: a frame the forks and outcomes wholly inside it when its drag starts, a box
  // its notes and dangers, inside the frame or not. They follow it and land with it.
  const carried = useRef(new Map<string, Point>())
  const lead = useRef<{ id: string; from: Point } | null>(null)
  const lifted: OnNodeDrag<BoxNode> = (_event, grabbed, moving) => {
    const all = flow.getNodes()
    const moved = new Set(moving.map((node) => node.id))
    const held = new Map<string, Point>()
    for (const frame of moving.filter((node) => node.type === 'frame')) {
      const [x, y, w, h] = [frame.position.x, frame.position.y, frame.width ?? 0, frame.height ?? 0]
      for (const node of all.filter((one) => one.type === 'fork' || one.type === 'outcome')) {
        const [nw, nh] = [node.width ?? 0, node.height ?? 0]
        const inside = node.position.x >= x && node.position.y >= y
        if (inside && node.position.x + nw <= x + w && node.position.y + nh <= y + h && !moved.has(node.id))
          held.set(node.id, node.position)
      }
    }
    for (const node of all) {
      const item = display.items[node.data.id]
      const on = item?.kind === 'note' || item?.kind === 'danger' ? item.on : null
      if (on && (moved.has(on) || held.has(on)) && !moved.has(node.id)) held.set(node.id, node.position)
    }
    carried.current = held
    lead.current = { id: grabbed.id, from: grabbed.position }
  }
  const carry: OnNodeDrag<BoxNode> = (_event, _node, moving) => {
    const from = lead.current?.from
    const now = moving.find((node) => node.id === lead.current?.id)?.position
    if (carried.current.size === 0 || !from || !now) return
    const [dx, dy] = [now.x - from.x, now.y - from.y]
    setNodes((all) =>
      all.map((node) => {
        const held = carried.current.get(node.id)
        return held ? { ...node, position: { x: held.x + dx, y: held.y + dy } } : node
      }),
    )
  }

  const dropped: OnNodeDrag<BoxNode> = (event, _node, dragged) => {
    const held = flow.getNodes().filter((node) => carried.current.has(node.id))
    carried.current = new Map()
    // A click moves nothing, even a box that stands off the grid, which React Flow has just snapped.
    const up = 'clientX' in event ? event : event.changedTouches[0]
    const { x, y } = pressedAt.current
    if (up && Math.abs(up.clientX - x) + Math.abs(up.clientY - y) <= STILL) {
      setNodes((all) =>
        all.map((node) => ({ ...node, position: where.current.get(node.data.id) ?? node.position, dragging: false })),
      )
      return
    }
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

  // The selection, for the sheet beside the canvas and the commands, and the zoom, for the top bar.
  const chosen = nodes
    .filter((node) => node.selected)
    .map((node) => node.id)
    .join(' ')
  useEffect(() => useGestures.setState({ selection: chosen.split(' ').flatMap((id) => parseId(id) ?? []) }), [chosen])
  useEffect(() => useGestures.setState({ zoom: zoomed }), [zoomed])

  const empty = link !== 'connecting' && nodes.length === 0
  return (
    <Menu select={(id) => select([id])}>
      <main
        ref={wrapper}
        className={`${styles.canvas} ${framed ? '' : styles.unframed}`}
        data-detail={detail}
        data-tool={tool}
        style={{ '--grow': growth(zoomed) }}
        aria-label={WORDS.canvas}
        tabIndex={-1}
        onFocus={focused}
        onBlur={blurred}
        onPointerDownCapture={pressedTool}
        onMouseDownCapture={mute}
        onClickCapture={mute}
        onDoubleClick={doubled}
      >
        <ReactFlow<BoxNode, BranchEdge | AttachmentEdge>
          nodes={boxes}
          edges={edges}
          nodeTypes={nodeTypes}
          edgeTypes={edgeTypes}
          onNodesChange={(changes: NodeChangeset<BoxNode>) => setNodes((all) => lassoed(changes.applyTo(all), all))}
          onSelectionStart={() => (lassoing.current = true)}
          onSelectionEnd={() => (lassoing.current = false)}
          onNodeDragStart={lifted}
          onNodeDrag={carry}
          onNodeDragStop={dropped}
          onNodeDoubleClick={(_event, node) => startEdit(node.data.id)}
          nodesDraggable={link !== 'stopped' && !armed}
          selectionOnDrag={!armed}
          selectionMode={SelectionMode.Partial}
          selectionKeyCode={null}
          multiSelectionKeyCode="Shift"
          panOnDrag={MIDDLE}
          panOnScroll
          // A drag counts from where the pointer went down, so a box lands where the grid says.
          nodeDragThreshold={0}
          snapToGrid
          snapGrid={SNAP}
          onPaneClick={() => wrapper.current?.focus({ preventScroll: true })}
          disableKeyboardA11y
          nodesConnectable={link !== 'stopped'}
          onConnectEnd={wired}
          edgesFocusable={false}
          deleteKeyCode={null}
          zoomOnDoubleClick={false}
          minZoom={0.1}
          maxZoom={3}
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
          <Background color="var(--grid)" bgColor="var(--canvas)" gap={16} size={2} />
        </ReactFlow>
        {empty && (
          <div className={styles.empty}>
            <p>{WORDS.laying}</p>
            {display.framing.destination && <p className={styles.destination}>{display.framing.destination}</p>}
          </div>
        )}
        {framed && !confirming && <Offscreen nodes={nodes} reach={focusBox} />}
        <p className={styles.hint} aria-hidden="true">
          {tool === 'select' ? HINT.select : tool === 'link' ? HINT.link : HINT.place(tool)}
        </p>
        {wire && (
          <svg className={styles.drawn} aria-hidden="true">
            <line x1={wire.x1} y1={wire.y1} x2={wire.x2} y2={wire.y2} />
          </svg>
        )}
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
