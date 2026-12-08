// Builds a standalone single-file `aplat` binary with the built UI and SKILL.md embedded.
// Usage: `mise run build:binary` (or `bun scripts/build-binary.ts [--outfile <path>] [--target <bun-target>]`).
import { existsSync, mkdirSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { join, relative, resolve } from 'node:path'
import process from 'node:process'
import { parseArgs } from 'node:util'

const ROOT = resolve(import.meta.dir, '..')
const UI_DIST = join(ROOT, 'packages/ui/dist')
const SKILL_FILE = join(ROOT, 'plugin/skills/aplat/SKILL.md')
const ENTRY_DIR = join(ROOT, 'packages/cli/.build')

const { values } = parseArgs({
  options: {
    outfile: { type: 'string', default: join(ROOT, 'dist/aplat') },
    target: { type: 'string' },
  },
})

function collect(dir: string): string[] {
  const out: string[] = []
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = join(dir, entry.name)
    if (entry.isDirectory()) out.push(...collect(full))
    else if (entry.isFile()) out.push(full)
  }
  return out.toSorted()
}

if (!existsSync(join(UI_DIST, 'index.html'))) {
  console.error('packages/ui/dist/index.html is missing: run `mise run build` first.')
  process.exit(1)
}

const files = collect(UI_DIST)
mkdirSync(ENTRY_DIR, { recursive: true })
mkdirSync(resolve(values.outfile, '..'), { recursive: true })

const imports: string[] = []
const entries: string[] = []
files.forEach((file, index) => {
  const rel = relative(ENTRY_DIR, file).replaceAll('\\', '/')
  const route = `/${relative(UI_DIST, file).replaceAll('\\', '/')}`
  imports.push(`import asset${index} from ${JSON.stringify(rel)} with { type: 'file' }`)
  entries.push(`  [${JSON.stringify(route)}, asset${index}],`)
})
const skillRel = relative(ENTRY_DIR, SKILL_FILE).replaceAll('\\', '/')
imports.push(`import skillFile from ${JSON.stringify(skillRel)} with { type: 'file' }`)

const entryFile = join(ENTRY_DIR, 'entry.ts')
writeFileSync(
  entryFile,
  [
    ...imports,
    '',
    'const page = new Map<string, string>([',
    ...entries,
    '])',
    'const skill = await Bun.file(skillFile).text()',
    "import type { Embedded } from '../src/embedded.ts'",
    'declare global { var aplatEmbedded: Embedded | undefined }',
    'globalThis.aplatEmbedded = { page, skill }',
    "await import('../src/main.ts')",
    '',
  ].join('\n'),
)

try {
  const args = ['bun', 'build', '--compile', entryFile, '--outfile', values.outfile]
  if (values.target) args.push('--target', values.target)
  const built = Bun.spawnSync(args, { cwd: ROOT, stdio: ['inherit', 'inherit', 'inherit'] })
  if (built.exitCode !== 0) process.exit(built.exitCode ?? 1)
} finally {
  rmSync(ENTRY_DIR, { recursive: true, force: true })
}

if (!values.target) {
  const smoke = Bun.spawnSync([values.outfile, '--version'], { stdout: 'pipe', stderr: 'pipe' })
  if (smoke.exitCode !== 0) {
    console.error(`Compiled binary smoke test failed: ${smoke.stderr.toString()}`)
    process.exit(1)
  }
  console.log(`Built ${values.outfile} (${smoke.stdout.toString().trim()})`)
}
