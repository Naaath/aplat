import { execFileSync } from 'node:child_process'
import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { connect } from 'node:net'
import { join, resolve } from 'node:path'
import process from 'node:process'
import { chromium } from '@playwright/test'

// `mise run doctor`: is this machine and checkout ready for `mise run dev`, `check` and `e2e`?
// One line per check, OK, ATTENTION or KO, and under each KO the command that fixes it, run
// from the repository root. Exits 1 on a KO. Read-only: it installs, starts and stops nothing.
// Modelled on tcd's scripts/doctor.sh.
type Result = { level: 'OK' | 'ATTENTION' | 'KO'; label: string; fix?: string }

const root = resolve(import.meta.dir, '..')
const read = (path: string) => readFileSync(join(root, path), 'utf8')
const run = (command: string, ...args: string[]) => {
  try {
    return execFileSync(command, args, { cwd: root, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim()
  } catch {
    return undefined
  }
}
const pinned = (tool: string) => new RegExp(`^${tool} = "([^"]+)"`, 'm').exec(read('mise.toml'))?.[1]

function bun(): Result {
  const wanted = pinned('bun')
  return Bun.version === wanted
    ? { level: 'OK', label: `bun ${Bun.version}` }
    : { level: 'KO', label: `bun ${Bun.version}, mise.toml pins ${wanted}`, fix: 'mise install' }
}

function node(): Result {
  const version = run('node', '--version')
  const wanted = pinned('node')
  if (!version) return { level: 'KO', label: 'node: not found', fix: 'mise install' }
  return version.startsWith(`v${wanted}.`)
    ? { level: 'OK', label: `node ${version}` }
    : { level: 'KO', label: `node ${version}, mise.toml pins ${wanted}`, fix: 'mise install' }
}

function installed(): Result {
  const workspaces = ['.', ...readdirSync(join(root, 'packages')).map((name) => `packages/${name}`)].filter((dir) =>
    existsSync(join(root, dir, 'package.json')),
  )
  const missing = workspaces.flatMap((dir) => {
    const { dependencies = {}, devDependencies = {} } = JSON.parse(read(join(dir, 'package.json')))
    return Object.keys({ ...dependencies, ...devDependencies })
      .filter((name) => !existsSync(join(root, dir, 'node_modules', name)))
      .map((name) => `${name} (${dir})`)
  })
  return missing.length
    ? { level: 'KO', label: `dependencies missing: ${missing.join(', ')}`, fix: 'bun install --frozen-lockfile' }
    : { level: 'OK', label: 'dependencies installed' }
}

function browser(): Result {
  return existsSync(chromium.executablePath())
    ? { level: 'OK', label: 'Playwright Chromium installed' }
    : { level: 'KO', label: 'Playwright Chromium: not installed', fix: 'bunx playwright install chromium' }
}

function hooks(): Result {
  const hook = run('git', 'rev-parse', '--path-format=absolute', '--git-path', 'hooks/pre-commit')
  return hook && existsSync(hook) && readFileSync(hook, 'utf8').includes('pre-commit')
    ? { level: 'OK', label: 'git hooks of .pre-commit-config.yaml installed' }
    : { level: 'KO', label: 'git hooks of .pre-commit-config.yaml missing', fix: 'pre-commit install --install-hooks' }
}

/** Whether something accepts connections on localhost:`port`, over IPv4 or IPv6. */
const listening = (port: number) =>
  Promise.all(
    ['127.0.0.1', '::1'].map(
      (host) =>
        new Promise<boolean>((done) => {
          const socket = connect({ host, port })
          socket.once('connect', () => {
            socket.destroy()
            done(true)
          })
          socket.once('error', () => done(false))
        }),
    ),
  ).then((answers) => answers.includes(true))

async function ports(): Promise<Result[]> {
  // vite dev moves to the next port when 5180 is taken; Playwright reuses whatever serves 5181
  // locally, so e2e would test another checkout's page.
  const [dev, preview] = await Promise.all([listening(5180), listening(5181)])
  return [
    dev
      ? { level: 'ATTENTION', label: 'port 5180 busy: mise run dev will pick another port', fix: 'lsof -i tcp:5180' }
      : { level: 'OK', label: 'port 5180 free (mise run dev)' },
    preview
      ? { level: 'KO', label: 'port 5181 busy: mise run e2e would test what listens there', fix: 'lsof -i tcp:5181' }
      : { level: 'OK', label: 'port 5181 free (mise run e2e)' },
  ]
}

const results = [bun(), node(), installed(), browser(), hooks(), ...(await ports())]
for (const { level, label, fix } of results) {
  console.log(`${level.padEnd(10)} ${label}`)
  if (fix) console.log(`${''.padEnd(10)} → ${fix}`)
}
if (results.some(({ level }) => level === 'KO')) process.exit(1)
