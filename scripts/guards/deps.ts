import { readFileSync } from 'node:fs'
import { isBuiltin } from 'node:module'
import { dirname, join, normalize } from 'node:path'
import { listFiles, type Violation } from './guard.ts'

// Each workspace imports only what its policy row allows. Bun's isolated installs still resolve
// packages declared at the root, and a Claude Code worktree resolves the main checkout's
// node_modules: an undeclared import can work locally and break elsewhere.
//
// `true` allows the kind of import (a package only once declared in the workspace's
// package.json); a string forbids it and is the fix.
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

const SOURCE = /^packages\/([^/]+)\/src\/.+\.(ts|tsx|js|mjs)$/
const TEST = /\.test\.tsx?$/
const transpiler = new Bun.Transpiler({ loader: 'tsx' })

const isRuntime = (spec: string) => spec === 'bun' || spec.startsWith('bun:') || isBuiltin(spec)
const packageName = (spec: string) =>
  spec
    .split('/')
    .slice(0, spec.startsWith('@') ? 2 : 1)
    .join('/')

function declared(root: string, pkg: string): Set<string> {
  const manifest = JSON.parse(readFileSync(join(root, 'packages', pkg, 'package.json'), 'utf8'))
  return new Set(
    ['dependencies', 'devDependencies', 'peerDependencies', 'optionalDependencies'].flatMap((field) =>
      Object.keys(manifest[field] ?? {}),
    ),
  )
}

/** Why `spec`, imported by `file` of packages/`pkg`, breaks the policy, and the fix; undefined when allowed. */
function breach(
  pkg: string,
  deps: Set<string>,
  file: string,
  spec: string,
): { message: string; fix: string } | undefined {
  const policy = POLICY[pkg]!
  if (spec.startsWith('.')) {
    const target = normalize(join(dirname(file), spec))
    if (target.startsWith(`packages/${pkg}/`)) return undefined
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
  if (policy.packages !== true) return { message: `${spec} imported in packages/${pkg}`, fix: policy.packages }
  if (deps.has(name)) return undefined
  return {
    message: `${name} is not declared in packages/${pkg}/package.json`,
    fix: `add ${name} to the dependencies of packages/${pkg}/package.json`,
  }
}

export function check(root: string): Violation[] {
  const files = listFiles(root)
  const violations: Violation[] = []
  for (const manifest of files.filter((file) => /^packages\/[^/]+\/package\.json$/.test(file))) {
    const pkg = manifest.split('/')[1]!
    if (!POLICY[pkg]) {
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
    if (!pkg || !POLICY[pkg]) continue
    const source = readFileSync(join(root, file), 'utf8')
    const lines = source.split('\n')
    const deps = declared(root, pkg)
    for (const { path: spec } of transpiler.scanImports(source)) {
      const found = breach(pkg, deps, file, spec)
      if (!found) continue
      const index = lines.findIndex((line) => line.includes(`'${spec}'`) || line.includes(`"${spec}"`))
      violations.push({ file, line: index + 1 || undefined, rule: 'deps', ...found })
    }
  }
  return violations
}
