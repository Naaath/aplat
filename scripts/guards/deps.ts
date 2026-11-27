import { readFileSync } from 'node:fs'
import { isBuiltin } from 'node:module'
import { dirname, join, normalize } from 'node:path'
import { listFiles, type Violation } from './guard.ts'

// Bun's isolated installs still resolve packages declared at the root, and a Claude Code worktree
// resolves the main checkout's node_modules: an undeclared import can work locally and break elsewhere.
type Policy = { packages: true | string; runtime: true | string }

const POLICY: Record<string, Policy> = {
  engine: {
    packages:
      'the engine imports nothing outside itself: move the code into packages/engine, or let its caller pass the value in',
    runtime: 'the engine runs without Bun or Node: let its caller (packages/cli) pass the value in',
  },
  cli: { packages: true, runtime: true },
  ui: {
    packages: true,
    runtime: 'the page runs in a browser: move this code to packages/cli and reach it over HTTP',
  },
}

const MANIFEST = /^packages\/([^/]+)\/package\.json$/
const SOURCE = /^packages\/([^/]+)\/src\/.+\.(ts|tsx|js|mjs)$/
const TEST = /\.test\.tsx?$/
const transpiler = new Bun.Transpiler({ loader: 'tsx' })

const isRuntime = (spec: string) => spec === 'bun' || spec.startsWith('bun:') || isBuiltin(spec)
const packageName = (spec: string) =>
  spec
    .split('/')
    .slice(0, spec.startsWith('@') ? 2 : 1)
    .join('/')

type Declared = { all: Set<string>; dev: Set<string> }

function declared(root: string, pkg: string): Declared {
  const manifest = JSON.parse(readFileSync(join(root, 'packages', pkg, 'package.json'), 'utf8'))
  const names = (fields: string[]) => new Set(fields.flatMap((field) => Object.keys(manifest[field] ?? {})))
  return {
    all: names(['dependencies', 'devDependencies', 'peerDependencies', 'optionalDependencies']),
    dev: names(['devDependencies']),
  }
}

// The page's folders: sync/, the one module that talks to the server, then commands/, the gestures and the command
// table every feature reads, are shared, each importing only the layers below it; a feature imports only itself
// and the shared layers; app/ composes the features. So a feature can be read, changed or deleted without opening
// another.
const FOLDER = /^packages\/ui\/src\/([^/]+)\//
const SHARED = ['sync', 'commands']
const COMPOSER = 'app'

function crossesFeatures(file: string, target: string): { message: string; fix: string } | undefined {
  const from = FOLDER.exec(file)?.[1]
  const to = FOLDER.exec(target)?.[1]
  if (!from || !to || from === to || from === COMPOSER) return undefined
  const [layer, below] = [SHARED.indexOf(from), SHARED.indexOf(to)]
  if (below >= 0 && (layer < 0 || below < layer)) return undefined
  const message = `packages/ui/src/${from}/ imports ${to}/`
  if (layer >= 0) {
    const allowed = SHARED.slice(0, layer).map((one) => `${one}/`)
    return {
      message,
      fix: `${from}/ is shared by every feature: it imports ${allowed.length > 0 ? `only ${allowed.join(' and ')}` : 'no other folder of the page'}`,
    }
  }
  return {
    message,
    fix:
      to === COMPOSER
        ? `app/ composes the features and nothing imports it: pass the value down from app/ as a prop`
        : `features never import each other: move what both need to commands/ or sync/, or compose them in app/`,
  }
}

function breach(
  pkg: string,
  policy: Policy,
  deps: Declared,
  file: string,
  spec: string,
): { message: string; fix: string } | undefined {
  if (spec.startsWith('.')) {
    const target = normalize(join(dirname(file), spec))
    if (target.startsWith(`packages/${pkg}/`)) return crossesFeatures(file, target)
    const other = /^packages\/([^/]+)\//.exec(target)?.[1]
    return {
      message: `${spec} leaves packages/${pkg}`,
      fix:
        policy.packages === true
          ? `import ${other ? `@aplat/${other}` : 'it'} by its package name, declared in packages/${pkg}/package.json`
          : policy.packages,
    }
  }
  if (spec === 'bun:test') {
    return TEST.test(file)
      ? undefined
      : { message: 'bun:test imported outside a test', fix: 'move the test into a *.test.ts file next to the code' }
  }
  if (isRuntime(spec)) {
    return policy.runtime === true ? undefined : { message: `${spec} imported in packages/${pkg}`, fix: policy.runtime }
  }
  const name = packageName(spec)
  // A package that imports nothing may still test with its declared devDependencies (fast-check in the engine).
  if (policy.packages !== true) {
    if (!TEST.test(file)) return { message: `${spec} imported in packages/${pkg}`, fix: policy.packages }
    if (deps.dev.has(name)) return undefined
    return {
      message: `${spec} imported in packages/${pkg}`,
      fix: `declare ${name} in the devDependencies of packages/${pkg}/package.json, or test without it`,
    }
  }
  if (deps.all.has(name)) return undefined
  return {
    message: `${name} is not declared in packages/${pkg}/package.json`,
    fix: `add ${name} to the dependencies of packages/${pkg}/package.json`,
  }
}

export function check(root: string): Violation[] {
  const files = listFiles(root)
  const violations: Violation[] = []
  for (const manifest of files) {
    const pkg = MANIFEST.exec(manifest)?.[1]
    if (pkg && !POLICY[pkg]) {
      violations.push({
        file: manifest,
        rule: 'deps',
        message: `packages/${pkg} has no import policy`,
        fix: `add a row for ${pkg} to POLICY in scripts/guards/deps.ts`,
      })
    }
  }
  for (const file of files) {
    const pkg = SOURCE.exec(file)?.[1]
    const policy = pkg && POLICY[pkg]
    if (!pkg || !policy) continue
    const source = readFileSync(join(root, file), 'utf8')
    const lines = source.split('\n')
    const deps = declared(root, pkg)
    // The transpiler reads modules, not scripts: a shebang (the CLI's entry point) is blanked first.
    for (const { path: spec } of transpiler.scanImports(source.replace(/^#!.*/, ''))) {
      const found = breach(pkg, policy, deps, file, spec)
      if (!found) continue
      const index = lines.findIndex((line) => line.includes(`'${spec}'`) || line.includes(`"${spec}"`))
      violations.push({ file, line: index + 1 || undefined, rule: 'deps', ...found })
    }
  }
  return violations
}
