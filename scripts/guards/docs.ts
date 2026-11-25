import { spawnSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { dirname, join, normalize } from 'node:path'
import { listFiles, type Violation } from './guard.ts'

// The docs stay true: a path a Markdown file cites, as a relative link, between backquotes or in
// a `[guard: <path>]` marker, exists; an AGENTS.md fits in MAX_LINES, since an agent loads it
// whole every session. Ported from tcd_tracker's scripts/docs.ts.
//
// A cited path resolves from the Markdown file's folder or one of its parents; a guard marker
// from the repository root. It exists if it is in the repository, file or folder, or ignored by
// git (generated, local). Between backquotes it may also name a file by the end of its path
// (`standards/tests.md`). Templates, absolute paths, URLs and git revisions are not checked.
const MAX_LINES = 200
const EXCLUDED = /^\.claude\//
const EXTENSIONS = new Set('ts tsx js mjs cjs md sh json jsonc yaml yml toml html css txt lock'.split(' '))
const TEMPLATE = /[<>*{}$…|[\]\s]|\.\.\./
const FENCE = /^(```|~~~)[^]*?^\1/gm

export function check(root: string): Violation[] {
  const files = new Set(listFiles(root))
  const folders = new Set(
    [...files].flatMap((file) =>
      file
        .split('/')
        .slice(0, -1)
        .map((_, i, parts) => parts.slice(0, i + 1).join('/')),
    ),
  )
  const ignored = new Map<string, boolean>()
  const isIgnored = (path: string) => {
    if (!ignored.has(path))
      ignored.set(path, spawnSync('git', ['check-ignore', '-q', path], { cwd: root }).status === 0)
    return ignored.get(path)!
  }
  const exists = (path: string, from: string[]) =>
    from.some((base) => {
      const target = normalize(join(base, path)).replace(/\/$/, '')
      return !target.startsWith('..') && (files.has(target) || folders.has(target) || isIgnored(target))
    })
  const endsAPath = (word: string) => {
    const tail = word.replace(/\/$/, '')
    return [...files, ...folders].some((path) => path === tail || path.endsWith(`/${tail}`))
  }
  // A word between backquotes is a path if it ends with a known extension, or starts with a folder of the repository.
  const isAPath = (word: string, from: string[]) => {
    if (TEMPLATE.test(word) || /^[/~@]/.test(word) || word.includes('=') || word.includes(':')) return false
    const extension = /^[^.].*\.(\w+)$/.exec(word.split('/').at(-1)!)?.[1]
    if (extension) return EXTENSIONS.has(extension)
    return word.includes('/') && exists(word.split('/')[0]!, from)
  }

  const violations: Violation[] = []
  for (const doc of [...files].filter((file) => file.endsWith('.md') && !EXCLUDED.test(file)).toSorted()) {
    const text = readFileSync(join(root, doc), 'utf8')
    const violation = (line: number, message: string, fix: string) =>
      violations.push({ file: doc, line, rule: 'docs', message, fix })
    if (doc.split('/').at(-1) === 'AGENTS.md') {
      const count = text.split('\n').length - 1
      if (count > MAX_LINES) {
        violation(
          MAX_LINES + 1,
          `${count} lines, the ceiling is ${MAX_LINES}`,
          'move the detail to a page loaded on demand',
        )
      }
    }
    const from = [dirname(doc)]
    while (from.at(-1) !== '.') from.push(dirname(from.at(-1)!))
    // Code blocks and comments are blanked, newlines kept, so line numbers stay true.
    const prose = text
      .replace(FENCE, (block) => block.replace(/[^\n]/g, ''))
      .replace(/<!--[^]*?-->/g, (c) => c.replace(/[^\n]/g, ''))
    prose.split('\n').forEach((line, index) => {
      for (const [, target] of line.matchAll(/\]\(\s*<?([^)\s>]+)>?(?:\s+"[^"]*")?\s*\)/g)) {
        const path = decodeURI(target!.split('#')[0]!)
        if (!path || /^[a-z]+:/.test(path) || path.startsWith('/') || TEMPLATE.test(path)) continue
        if (!exists(path, [dirname(doc)])) violation(index + 1, `dead link ${target}`, 'fix the link, or the doc')
      }
      for (const [, raw] of line.matchAll(/`([^`]+)`/g)) {
        const word = raw!.trim().replace(/^\.\//, '')
        if (isAPath(word, from) && !exists(word, from) && !endsAPath(word)) {
          violation(index + 1, `dead path \`${raw}\``, 'fix the path, or the doc')
        }
      }
      for (const [, path] of line.matchAll(/\[guard: ([^\]]+)\]/g)) {
        if (!TEMPLATE.test(path!) && !files.has(path!))
          violation(index + 1, `guard ${path} does not exist`, 'point the marker at the file that enforces the rule')
      }
    })
  }
  return violations
}
