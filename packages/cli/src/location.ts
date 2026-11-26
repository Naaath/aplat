// Where a subject lives: docs/format.md, "Where a subject lives".
import { spawnSync } from 'node:child_process'
import { homedir } from 'node:os'
import { join } from 'node:path'
import process from 'node:process'

export const SLUG = /^[a-z0-9-]+$/

/** `<git-common-dir>/aplat` inside a git repository, shared by its worktrees; `~/.aplat` outside any. */
export function subjectsRoot(cwd = process.cwd()): string {
  const git = spawnSync('git', ['rev-parse', '--path-format=absolute', '--git-common-dir'], { cwd, encoding: 'utf8' })
  return git.status === 0 ? join(git.stdout.trim(), 'aplat') : join(homedir(), '.aplat')
}
