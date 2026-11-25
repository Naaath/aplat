import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { listFiles, type Violation } from './guard.ts'

// A comment that silences the linter or the type checker hides the problem instead of fixing it.
const SOURCE = /\.(ts|tsx|js|mjs|cjs|jsx)$/
const SUPPRESSION = /(?:oxlint|eslint)-disable|@ts-(?:ignore|expect-error|nocheck)/

export function check(root: string): Violation[] {
  return listFiles(root)
    .filter((file) => SOURCE.test(file))
    .flatMap((file) =>
      readFileSync(join(root, file), 'utf8')
        .split('\n')
        .flatMap((text, index) => {
          const found = SUPPRESSION.exec(text)?.[0]
          if (!found) return []
          return [
            {
              file,
              line: index + 1,
              rule: 'suppressions',
              message: `${found} silences a check`,
              fix: 'fix the code, or delete the rule from .oxlintrc.json or tsconfig; a suppression needs the owner’s sign-off',
            },
          ]
        }),
    )
}
