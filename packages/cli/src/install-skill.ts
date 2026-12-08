// Installs the agent-agnostic `aplat` skill (agentskills.io format) into standard agent directories.
import { existsSync, lstatSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'
import { embedded } from './embedded.ts'

function readSkill(): string {
  const fromBinary = embedded()?.skill
  if (fromBinary !== undefined) return fromBinary
  const checkoutSkill = join(import.meta.dir, '../../../plugin/skills/aplat/SKILL.md')
  return readFileSync(checkoutSkill, 'utf8')
}

function defaultTargets(home: string): string[] {
  const targets = [join(home, '.agents', 'skills')]
  if (existsSync(join(home, '.claude'))) targets.push(join(home, '.claude', 'skills'))
  return targets
}

/**
 * Writes `aplat/SKILL.md` into `dir` (when given) or the detected agent skill roots under `home`.
 * Leaves existing symlinks untouched so a local checkout link is never clobbered.
 */
export function installSkill(dir?: string, home = homedir()): { installed: string[]; skipped: string[] } {
  const content = readSkill()
  const roots = dir ? [dir] : defaultTargets(home)
  const installed: string[] = []
  const skipped: string[] = []
  for (const root of roots) {
    const destDir = join(root, 'aplat')
    if (existsSync(destDir) && lstatSync(destDir).isSymbolicLink()) {
      skipped.push(destDir)
      continue
    }
    mkdirSync(destDir, { recursive: true })
    const file = join(destDir, 'SKILL.md')
    writeFileSync(file, content, 'utf8')
    installed.push(file)
  }
  return { installed, skipped }
}
