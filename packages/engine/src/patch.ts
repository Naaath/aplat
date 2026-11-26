import { empty, type Change, type Entry, type Json, type Path, type Subject } from './model.ts'

// The subject seen as the plain JSON it is, so a path can walk it.
type Tree = null | boolean | number | string | Tree[] | { [key: string]: Tree }
type Node = Tree[] | { [key: string]: Tree }

const isNode = (tree: Tree | undefined): tree is Node => typeof tree === 'object' && tree !== null

/** A copy of the subject to `write` into: its own object and item record, every item still shared. */
export function writable(subject: Subject): Subject {
  return { ...subject, items: { ...subject.items } }
}

// `f1.branches.0.to` lives at items.f1.branches.0.to; `f1.$item` is items.f1 itself.
function keys(path: Path): string[] {
  if (path === 'title' || path.startsWith('framing.')) return path.split('.')
  const [id = '', ...field] = path.split('.')
  return ['items', id, ...(field[0] === '$item' ? [] : field)]
}

const child = (node: Node, key: string): Tree | undefined => (Array.isArray(node) ? node[Number(key)] : node[key])

/** The value at a path; `null` for a missing item. */
export function read(subject: Subject, path: Path): Json {
  let tree: Tree | undefined = subject
  for (const key of keys(path)) tree = isNode(tree) ? child(tree, key) : undefined
  return tree ?? null
}

const copyOf = (node: Node): Node => (Array.isArray(node) ? [...node] : { ...node })

/**
 * Writes a value at a path into a `writable` subject; `null` on `$item` removes the item. Each node on the way below
 * the item record is copied before it changes, so nothing another subject shares is touched.
 */
export function write(subject: Subject, path: Path, value: Json): void {
  const all = keys(path)
  const last = all.pop() ?? ''
  let tree: Node = subject
  for (const key of all) {
    const inner = child(tree, key)
    if (!isNode(inner)) return
    const own: Node = tree === subject && key === 'items' ? inner : copyOf(inner)
    if (Array.isArray(tree)) tree[Number(key)] = own
    else tree[key] = own
    tree = own
  }
  const copy: Tree = JSON.parse(JSON.stringify(value))
  if (Array.isArray(tree)) tree[Number(last)] = copy
  else if (value === null && path.endsWith('.$item')) delete tree[last]
  else tree[last] = copy
}

// JSON with sorted keys, so two values compare whatever the order of their keys.
function canonical(value: Json): string {
  return JSON.stringify(value, (_, inner: Json) =>
    typeof inner === 'object' && inner !== null && !Array.isArray(inner)
      ? Object.fromEntries(Object.entries(inner).toSorted(([a], [b]) => (a < b ? -1 : 1)))
      : inner,
  )
}

export function same(a: Json, b: Json): boolean {
  return canonical(a) === canonical(b)
}

export function applyPatch(subject: Subject, patch: readonly Change[]): Subject {
  const next = writable(subject)
  for (const change of patch) write(next, change.path, change.to)
  return next
}

/**
 * The subject the log gives: each entry's patch in order, from the empty subject or from `from`, the subject it
 * continues (the owner's, or the page's last snapshot). An entry at or below `from`'s version is already in it and
 * is skipped, so a subject never goes back.
 */
export function replay(log: readonly Entry[], from: Subject = empty()): Subject {
  return log
    .filter((entry) => entry.v > from.version)
    .reduce((subject, entry) => ({ ...applyPatch(subject, entry.patch), version: entry.v }), from)
}
