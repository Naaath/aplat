import { execFileSync } from 'node:child_process'
import { existsSync } from 'node:fs'
import { join } from 'node:path'

export type Violation = { file: string; line?: number; rule: string; message: string; fix: string }

const FIXTURES = 'scripts/guards/fixtures/'

export function listFiles(root: string): string[] {
  return execFileSync('git', ['ls-files', '-z', '--cached', '--others', '--exclude-standard'], {
    cwd: root,
    encoding: 'utf8',
  })
    .split('\0')
    .filter((file) => file && !file.startsWith(FIXTURES) && existsSync(join(root, file)))
}
